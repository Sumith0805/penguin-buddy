'use strict';
/**
 * Calendar: reads a private calendar link (iCal / .ics) from Google Calendar,
 * Outlook or Apple Calendar, so meetings show up on the penguin by themselves.
 *
 * - Refreshes every 10 minutes (only https:// or webcal:// links).
 * - Understands time zones, all-day events, repeating events (daily, weekly,
 *   monthly, yearly) with exceptions, and moved or cancelled occurrences.
 * - Fires a heads-up a few minutes before each meeting and an urgent alert at
 *   the start, with a Join button when the invite has a Zoom / Teams / Meet link.
 */
const path = require('path');
const fs = require('fs');

const REFRESH_MS = 10 * 60 * 1000;
const DAY = 86400000;
const WINDOW_BACK = 1 * DAY, WINDOW_AHEAD = 8 * DAY;   // events kept in memory
const MAX_ICS = 8 * 1024 * 1024;

// ---------------------------------------------------------------- iCal parsing
function unfold(text) { return text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, ''); }
function unescapeText(v) { return v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1'); }

function parseLine(line) {
  const colon = findValueColon(line);
  if (colon < 0) return null;
  const head = line.slice(0, colon), value = line.slice(colon + 1);
  const parts = head.split(';');
  const params = {};
  for (const p of parts.slice(1)) {
    const i = p.indexOf('=');
    if (i > 0) params[p.slice(0, i).toUpperCase()] = p.slice(i + 1).replace(/^"|"$/g, '');
  }
  return { name: parts[0].toUpperCase(), params, value };
}
// The first colon that is not inside a quoted parameter value.
function findValueColon(line) {
  let q = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') q = !q;
    else if (line[i] === ':' && !q) return i;
  }
  return -1;
}

/** Wall-clock time in a time zone -> epoch ms. Falls back to local time for unknown zones. */
function zonedToUtc(y, mo, d, h, mi, s, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  if (!tz) return new Date(y, mo - 1, d, h, mi, s).getTime();
  let fmt;
  try { fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
  catch { return new Date(y, mo - 1, d, h, mi, s).getTime(); }
  const offsetAt = (t) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - t;
  };
  let t = guess - offsetAt(guess);
  t = guess - offsetAt(t);     // second pass settles daylight-saving edges
  return t;
}

/** Parses DTSTART / DTEND / EXDATE values. Returns { t, allDay, parts }. */
function parseDate(value, params) {
  const v = value.trim();
  let m = v.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m || params.VALUE === 'DATE') {
    m = m || v.match(/^(\d{4})(\d{2})(\d{2})/);
    if (!m) return null;
    return { t: new Date(+m[1], +m[2] - 1, +m[3]).getTime(), allDay: true, parts: [+m[1], +m[2], +m[3], 0, 0, 0], tz: '' };
  }
  m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
  if (!m) return null;
  const parts = [+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0)];
  if (m[7]) return { t: Date.UTC(parts[0], parts[1] - 1, parts[2], parts[3], parts[4], parts[5]), allDay: false, parts, tz: 'UTC' };
  const tz = params.TZID || '';
  return { t: zonedToUtc(...parts, tz), allDay: false, parts, tz };
}

function parseRRule(v) {
  const r = {};
  for (const kv of v.split(';')) { const [k, val] = kv.split('='); if (k && val) r[k.toUpperCase()] = val; }
  return r;
}

const WD = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

/** Every start time of a repeating event between `from` and `to` (epoch ms). */
function expand(ev, from, to) {
  if (!ev.rrule) return ev.start.t >= from - (ev.durationMs || 0) && ev.start.t <= to ? [ev.start.t] : [];
  const rule = parseRRule(ev.rrule);
  const freq = rule.FREQ;
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) return [];
  const interval = Math.max(1, Number(rule.INTERVAL) || 1);
  const count = rule.COUNT ? Number(rule.COUNT) : Infinity;
  const until = rule.UNTIL ? (parseDate(rule.UNTIL, {})?.t ?? Infinity) : Infinity;
  const [y0, mo0, d0, h, mi, s] = ev.start.parts;
  const tz = ev.start.tz === 'UTC' ? '' : ev.start.tz;
  const at = (y, mo, d) => (ev.start.tz === 'UTC'
    ? Date.UTC(y, mo - 1, d, h, mi, s)
    : ev.start.allDay ? new Date(y, mo - 1, d).getTime() : zonedToUtc(y, mo, d, h, mi, s, tz));
  const byDay = rule.BYDAY ? rule.BYDAY.split(',').map((x) => { const mm = x.match(/^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/); return mm ? { n: mm[1] ? Number(mm[1]) : 0, wd: WD[mm[2]] } : null; }).filter(Boolean) : [];
  const byMonthDay = rule.BYMONTHDAY ? rule.BYMONTHDAY.split(',').map(Number) : [];

  const out = [];
  let n = 0;
  const emit = (t) => {
    if (t < ev.start.t) return true;
    if (t > until || n >= count) return false;
    n++;
    if (t >= from - (ev.durationMs || 0) && t <= to) out.push(t);
    return t <= to;
  };
  const base = new Date(Date.UTC(y0, mo0 - 1, d0));      // calendar date arithmetic in UTC, no DST surprises
  const ymd = (dt) => [dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()];
  for (let i = 0, guard = 0; guard < 20000; i++, guard++) {
    if (freq === 'DAILY') {
      const dt = new Date(base); dt.setUTCDate(dt.getUTCDate() + i * interval);
      if (!emit(at(...ymd(dt)))) break;
    } else if (freq === 'WEEKLY') {
      const days = byDay.length ? byDay.map((b) => b.wd) : [base.getUTCDay()];
      const weekStart = new Date(base); weekStart.setUTCDate(weekStart.getUTCDate() - weekStart.getUTCDay() + i * 7 * interval);
      let go = true;
      for (const wd of [...days].sort()) {
        const dt = new Date(weekStart); dt.setUTCDate(dt.getUTCDate() + wd);
        if (!emit(at(...ymd(dt)))) { go = false; break; }
      }
      if (!go) break;
    } else if (freq === 'MONTHLY') {
      const first = new Date(Date.UTC(y0, mo0 - 1 + i * interval, 1));
      const y = first.getUTCFullYear(), mo = first.getUTCMonth() + 1;
      const dim = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      let dates = [];
      if (byDay.length) {
        for (const b of byDay) {
          const all = [];
          for (let d = 1; d <= dim; d++) if (new Date(Date.UTC(y, mo - 1, d)).getUTCDay() === b.wd) all.push(d);
          if (b.n > 0 && all[b.n - 1]) dates.push(all[b.n - 1]);
          else if (b.n < 0 && all[all.length + b.n]) dates.push(all[all.length + b.n]);
          else if (!b.n) dates.push(...all);
        }
      } else dates = (byMonthDay.length ? byMonthDay : [d0]).map((d) => (d < 0 ? dim + d + 1 : d)).filter((d) => d >= 1 && d <= dim);
      let go = true;
      for (const d of [...new Set(dates)].sort((a, b) => a - b)) if (!emit(at(y, mo, d))) { go = false; break; }
      if (!go) break;
    } else {
      const y = y0 + i * interval;
      const dim = new Date(Date.UTC(y, mo0, 0)).getUTCDate();
      if (d0 <= dim && !emit(at(y, mo0, d0))) break;
    }
  }
  return out;
}

function findJoinLink(...texts) {
  const all = texts.filter(Boolean).join('\n');
  const known = all.match(/https:\/\/[^\s<>"']*(zoom\.us|teams\.microsoft\.com|teams\.live\.com|meet\.google\.com|webex\.com|whereby\.com|gotomeeting\.com|chime\.aws|meet\.jit\.si)[^\s<>"']*/i);
  return known ? known[0].replace(/[).,]+$/, '') : '';
}

/** Parses an .ics file into events: { uid, title, start, end, allDay, join, where }. */
function parseIcs(text, from, to) {
  const lines = unfold(text).split('\n');
  const raw = [];
  let cur = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = { exdates: [] }; continue; }
    if (line === 'END:VEVENT') { if (cur) raw.push(cur); cur = null; continue; }
    if (!cur) continue;
    const p = parseLine(line);
    if (!p) continue;
    switch (p.name) {
      case 'UID': cur.uid = p.value; break;
      case 'SUMMARY': cur.title = unescapeText(p.value); break;
      case 'LOCATION': cur.where = unescapeText(p.value); break;
      case 'DESCRIPTION': cur.desc = unescapeText(p.value); break;
      case 'URL': cur.url = p.value; break;
      case 'STATUS': cur.status = p.value.toUpperCase(); break;
      case 'DTSTART': cur.start = parseDate(p.value, p.params); break;
      case 'DTEND': cur.end = parseDate(p.value, p.params); break;
      case 'DURATION': cur.duration = p.value; break;
      case 'RRULE': cur.rrule = p.value; break;
      case 'EXDATE': for (const v of p.value.split(',')) { const d = parseDate(v, p.params); if (d) cur.exdates.push(d.t); } break;
      case 'RECURRENCE-ID': cur.recurrenceId = parseDate(p.value, p.params); break;
      default: break;
    }
  }
  const durFrom = (d) => {
    const m = String(d || '').match(/P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/);
    return m ? ((+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0)) * 60000 : 0;
  };
  // Moved or cancelled single occurrences of a repeating event.
  const overrides = new Map();
  for (const e of raw) if (e.recurrenceId && e.uid) overrides.set(`${e.uid}@${e.recurrenceId.t}`, e);

  const out = [];
  for (const e of raw) {
    if (!e.start || e.recurrenceId) continue;
    e.durationMs = e.end ? Math.max(0, e.end.t - e.start.t) : durFrom(e.duration);
    const ex = new Set(e.exdates);
    for (const t of expand(e, from, to)) {
      if (ex.has(t)) continue;
      const ov = overrides.get(`${e.uid}@${t}`);
      const src = ov || e;
      if ((src.status || e.status) === 'CANCELLED') continue;
      const start = ov?.start ? ov.start.t : t;
      const dur = ov?.end && ov?.start ? ov.end.t - ov.start.t : e.durationMs;
      out.push(eventOut(src, e, start, dur));
    }
  }
  // Moved occurrences whose new time falls in the window but whose original did not.
  for (const ov of overrides.values()) {
    if (!ov.start || ov.status === 'CANCELLED') continue;
    if (ov.start.t < from || ov.start.t > to) continue;
    if (out.some((o) => o.uid === ov.uid && o.start === ov.start.t)) continue;
    const parent = raw.find((r) => r.uid === ov.uid && !r.recurrenceId) || ov;
    out.push(eventOut(ov, parent, ov.start.t, ov.end ? ov.end.t - ov.start.t : 0));
  }
  return out.sort((a, b) => a.start - b.start);
}

function eventOut(src, parent, start, dur) {
  const allDay = !!(src.start || parent.start).allDay;
  return {
    id: `${src.uid || parent.uid || src.title}@${start}`.slice(0, 200),
    uid: src.uid || parent.uid || '',
    title: String(src.title || parent.title || 'Busy').slice(0, 120),
    start, end: start + (dur || 0), allDay,
    where: String(src.where || parent.where || '').slice(0, 160),
    join: findJoinLink(src.url, src.where, src.desc, parent.url, parent.where, parent.desc)
  };
}

// ---------------------------------------------------------------- calendar service
function createCalendar({ userDir, fetchText, onFire, isQuiet, getLead, onChange }) {
  const FILE = path.join(userDir, 'calendar.json');
  let state = { url: '', events: [], fetchedAt: 0, error: '', fired: {} };
  try { const raw = JSON.parse(fs.readFileSync(FILE, 'utf8')); if (raw && typeof raw === 'object') state = { ...state, ...raw }; } catch { /* first run */ }
  const save = () => { try { fs.writeFileSync(FILE, JSON.stringify(state), 'utf8'); } catch { /* ignore */ } };
  const snoozed = new Map();   // event id -> time to remind again

  function normalizeUrl(u) {
    let s = String(u || '').trim();
    if (!s) return '';
    if (s.startsWith('webcal://')) s = 'https://' + s.slice(9);
    let url;
    try { url = new URL(s); } catch { throw new Error('That doesn’t look like a link.'); }
    if (url.protocol !== 'https:') throw new Error('Use the https:// calendar link.');
    return url.toString();
  }

  let busy = false;
  async function refresh() {
    if (!state.url || busy) return;
    busy = true;
    try {
      const text = await fetchText(state.url, MAX_ICS);
      if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('That link isn’t a calendar (iCal) link.');
      const now = Date.now();
      state.events = parseIcs(text, now - WINDOW_BACK, now + WINDOW_AHEAD);
      state.fetchedAt = now;
      state.error = '';
    } catch (e) {
      state.error = e.message || 'Could not read the calendar.';
    } finally {
      busy = false;
      save();
      onChange?.();
    }
  }

  function check() {
    if (!state.url) return;
    const now = Date.now();
    const lead = (getLead?.() ?? 10) * 60000;
    const quiet = isQuiet?.() || false;
    for (const ev of state.events) {
      if (ev.allDay) continue;
      const base = { kind: 'event', id: ev.id, emoji: '📅', title: ev.title, join: ev.join, where: ev.where, urgent: true, startsAt: ev.start };
      if (lead && !quiet && now >= ev.start - lead && now < ev.start - 60000 && !state.fired[`pre:${ev.id}`]) {
        state.fired[`pre:${ev.id}`] = now;
        onFire({ ...base, pre: true, text: `Starts in ${Math.max(1, Math.round((ev.start - now) / 60000))} min.${ev.where && !ev.join ? ' · ' + ev.where : ''}` });
      }
      if (now >= ev.start && now < ev.start + 15 * 60000 && !state.fired[`go:${ev.id}`]) {
        state.fired[`go:${ev.id}`] = now;
        onFire({ ...base, text: ev.join ? 'It’s starting now. Join when you’re ready.' : `It’s starting now.${ev.where ? ' · ' + ev.where : ''}` });
      }
    }
    for (const [id, until] of snoozed) {
      if (now < until) continue;
      snoozed.delete(id);
      const ev = state.events.find((e) => e.id === id);
      if (ev) onFire({ kind: 'event', id: ev.id, emoji: '📅', title: ev.title, join: ev.join, where: ev.where, urgent: true, startsAt: ev.start, text: 'Reminder: this has started.' });
    }
    for (const k of Object.keys(state.fired)) if (state.fired[k] < now - 3 * DAY) delete state.fired[k];
  }

  const timers = [setInterval(refresh, REFRESH_MS), setInterval(check, 10 * 1000)];
  if (state.url) setTimeout(refresh, 3000);

  return {
    async setUrl(u) {
      const url = normalizeUrl(u);
      state = { ...state, url, events: [], fetchedAt: 0, error: '' };
      save();
      if (url) await refresh();
      onChange?.();
      return this.status();
    },
    refresh,
    snooze(id, until) { snoozed.set(id, until); },
    stop() { timers.forEach(clearInterval); save(); },
    /** Upcoming events for the planner (no link itself: it is a private address). */
    status() {
      const now = Date.now();
      return {
        connected: !!state.url, error: state.error, fetchedAt: state.fetchedAt,
        host: state.url ? new URL(state.url).hostname : '',
        events: state.events.filter((e) => e.end > now || e.start > now - 3600000).slice(0, 40)
          .map(({ id, title, start, end, allDay, where, join }) => ({ id, title, start, end, allDay, where, join: !!join }))
      };
    },
    joinLink(id) { return state.events.find((e) => e.id === id)?.join || ''; },
    /** The (timed) event happening right now, if any. */
    current(skip) {
      if (!state.url) return null;
      const now = Date.now();
      return state.events.find((e) => !e.allDay && e.start <= now && now < e.end && e.id !== skip) || null;
    }
  };
}

module.exports = { createCalendar, parseIcs };
