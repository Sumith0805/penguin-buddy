'use strict';
/**
 * Planner link: the planner drives the desktop penguin.
 *
 * - Built in (embedded): the planner runs inside this app and syncs over IPC.
 *   No server, no pairing.
 * - Optional HTTP mode (start()): a tiny server on 127.0.0.1 for a planner in a
 *   browser. Only localhost pages, only after pairing ("Allow?" on the desktop).
 * - The planner sends a snapshot of reminders, timed tasks, focus and habits.
 *   The penguin schedules those itself, so reminders pop up even with the
 *   planner window closed, and reports Done / Snooze back on the next sync.
 * - Meetings and calls (detected from the title) get a heads-up a few minutes
 *   early and an urgent alert when they start.
 */
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

const PORT = 47821;
const GRACE = 60 * 60 * 1000;          // a slot may fire up to 1h late (same as the planner)
const ALIVE_MS = 20 * 1000;            // planner counts as "open" if it synced this recently
const MAX_BODY = 512 * 1024;
const DAY = 86400000;

// Words that make a task or reminder a meeting or call: these get a heads-up and an urgent alert.
const MEETING_RE = /\b(meet(ing)?s?|call(s|ing)?|stand-?ups?|standup|sync|1:1|1-on-1|one[- ]on[- ]one|interview|zoom|teams|webex|google meet|appointment|appt|doctor|dentist|webinar|huddle|catch[- ]?up|demo|presentation|lecture|class)\b/i;
const isMeeting = (title) => MEETING_RE.test(String(title || ''));

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const str = (v, max = 200) => String(v ?? '').slice(0, max);
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function defaultOriginOk(origin) {
  try {
    const u = new URL(origin);
    return (u.protocol === 'http:' || u.protocol === 'https:') && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
  } catch { return false; }
}

// ---------------------------------------------------------------- snapshot cleaning
function cleanReminder(r) {
  if (!isObj(r)) return null;
  const type = ['once', 'daily', 'interval'].includes(r.type) ? r.type : 'daily';
  return {
    id: str(r.id, 60), emoji: str(r.emoji, 8) || '⏰', title: str(r.title, 80) || 'Reminder', note: str(r.note, 200),
    type, at: TIME_RE.test(r.at) ? r.at : '09:00', from: TIME_RE.test(r.from) ? r.from : '09:00', to: TIME_RE.test(r.to) ? r.to : '21:00',
    every: Math.max(1, Math.min(1440, Math.round(num(r.every, 60)))), date: str(r.date, 10),
    days: Array.isArray(r.days) ? r.days.map(Number).filter((d) => d >= 0 && d <= 6) : [0, 1, 2, 3, 4, 5, 6],
    enabled: !!r.enabled, lastFired: num(r.lastFired), snoozeUntil: num(r.snoozeUntil)
  };
}
function cleanTask(t) {
  if (!isObj(t)) return null;
  return { id: str(t.id, 60), title: str(t.title, 120), due: num(t.due) || null, hasTime: !!t.hasTime, remind: !!t.remind,
    remindedAt: num(t.remindedAt), priority: Math.round(num(t.priority)) };
}
function cleanSnapshot(s) {
  if (!isObj(s)) return null;
  const f = isObj(s.focus) ? s.focus : {};
  const p = isObj(s.prefs) ? s.prefs : {};
  return {
    at: Date.now(),
    prefs: { meetingLead: Math.max(0, Math.min(60, Math.round(num(p.meetingLead, 10)))) },
    user: { name: str(s.user?.name, 30) },
    reminders: (Array.isArray(s.reminders) ? s.reminders : []).slice(0, 100).map(cleanReminder).filter(Boolean),
    tasks: (Array.isArray(s.tasks) ? s.tasks : []).slice(0, 300).map(cleanTask).filter(Boolean),
    habits: (Array.isArray(s.habits) ? s.habits : []).slice(0, 30).map((hb) => ({ id: str(hb?.id, 60), name: str(hb?.name, 40), emoji: str(hb?.emoji, 8), count: num(hb?.count), goal: num(hb?.goal, 1) })),
    focus: { mode: ['work', 'short', 'long'].includes(f.mode) ? f.mode : 'work', running: !!f.running, endAt: num(f.endAt), intent: str(f.intent, 120) },
    today: { open: num(s.today?.open), overdue: (Array.isArray(s.today?.overdue) ? s.today.overdue : []).slice(0, 5).map((x) => str(x, 80)), done: num(s.today?.done) }
  };
}

// ---------------------------------------------------------------- scheduling (mirrors the planner)
function slotAt(day, hhmm) { const m = toMin(hhmm); return startOfDay(day) + m * 60000; }
function slotsOn(r, day) {
  const d = startOfDay(day);
  if (r.type === 'once') return r.date === dayKey(d) ? [slotAt(d, r.at)] : [];
  if (!r.days.includes(new Date(d).getDay())) return [];
  if (r.type === 'daily') return [slotAt(d, r.at)];
  const out = [];
  for (let m = toMin(r.from); m <= toMin(r.to); m += r.every) out.push(d + m * 60000);
  return out;
}
function dueSlot(r, now, lastFired) {
  const slots = [...slotsOn(r, startOfDay(now) - DAY / 2), ...slotsOn(r, now)];
  const due = slots.filter((s) => s <= now && s > now - GRACE && s > lastFired);
  return due.length ? due[due.length - 1] : null;
}

// ============================================================================
function createPlannerLink({ userDir, version, embedded = false, onPairRequest, onFire, onSignal, onPetSettings, getPetSettings, onChange, onEvent, isQuiet }) {
  const FILE = path.join(userDir, 'planner-link.json');
  let state = { tokens: [], snapshot: null, fired: {}, events: [], seq: 0, extraOrigins: [] };
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (isObj(raw)) state = { ...state, ...raw, events: Array.isArray(raw.events) ? raw.events.slice(-200) : [] };
  } catch { /* first run */ }

  let saveTimer = null;
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        const tmp = FILE + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(state), 'utf8');
        fs.renameSync(tmp, FILE);
      } catch (e) { console.warn('planner-link save failed:', e.message); }
    }, 300);
  };

  let server = null, listening = false, listenError = '', lastSeen = 0, pendingPair = null;
  const originOk = (o) => !!o && (defaultOriginOk(o) || state.extraOrigins.includes(o));
  const tokenFor = (req) => {
    const h = req.headers.authorization || '';
    const t = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
    return t && state.tokens.find((x) => x.hash === sha(t));
  };

  function pushEvent(e) {
    state.seq += 1;
    state.events.push({ seq: state.seq, at: Date.now(), ...e });
    if (state.events.length > 200) state.events = state.events.slice(-200);
    save();
    onEvent?.();
  }
  const linked = () => (embedded || state.tokens.length > 0) && !!state.snapshot;

  // ---------------------------------------------------------- scheduler
  let lastFocusKey = '', focusEndedKey = '';
  function check() {
    const snap = state.snapshot;
    if (!linked()) return;
    const now = Date.now();
    const quiet = isQuiet?.() || false;
    const lead = (snap.prefs?.meetingLead ?? 10) * 60000;
    // Heads-up before a meeting or call: fires once, a few minutes early. Never during quiet time.
    const headsUp = (key, at, item) => {
      if (!lead || quiet || state.fired[key] === at) return;
      if (now >= at - lead && now < at - 60000) {
        state.fired[key] = at;
        const mins = Math.max(1, Math.round((at - now) / 60000));
        onFire?.({ ...item, pre: true, startsAt: at, text: `Starts in ${mins} min.` });
      }
    };
    for (const r of snap.reminders) {
      if (!r.enabled) continue;
      const key = `r:${r.id}`;
      // Snoozed: fire once when the snooze ends.
      const snz = Math.max(r.snoozeUntil || 0, state.fired[`snz:${r.id}`] || 0);
      if (snz) {
        if (snz <= now && snz > now - GRACE && state.fired[`snzdone:${r.id}`] !== snz) {
          state.fired[`snzdone:${r.id}`] = snz;
          if (!quiet) fire({ kind: 'reminder', id: r.id, emoji: r.emoji, title: r.title, text: r.note || 'Snooze is over!' }, snz);
        }
        if (snz > now) continue;
      }
      const last = Math.max(r.lastFired || 0, state.fired[key] || 0);
      const meeting = isMeeting(r.title) && r.type !== 'interval';
      if (meeting) {
        const next = [...slotsOn(r, now), ...slotsOn(r, startOfDay(now) + DAY * 1.5)].find((x) => x > now);
        if (next) headsUp(`pre:r:${r.id}`, next, { kind: 'reminder', id: r.id, emoji: r.emoji, title: r.title, urgent: true });
      }
      const slot = dueSlot(r, now, last);
      if (slot) {
        state.fired[key] = slot;
        if (!quiet || meeting) fire({ kind: 'reminder', id: r.id, emoji: r.emoji, title: r.title, text: r.note || (meeting ? 'It’s starting now!' : 'Time for this!'), once: r.type === 'once', urgent: meeting }, slot);
      }
    }
    for (const t of snap.tasks) {
      if (!t.remind || !t.due || !t.hasTime) continue;
      const key = `t:${t.id}`;
      const meeting = isMeeting(t.title);
      if (meeting) headsUp(`pre:t:${t.id}`, t.due, { kind: 'task', id: t.id, emoji: '📞', title: t.title, urgent: true });
      const last = Math.max(t.remindedAt || 0, state.fired[key] || 0);
      if (t.due <= now && t.due > now - GRACE && last < t.due) {
        state.fired[key] = now;
        if (!quiet || meeting) fire({ kind: 'task', id: t.id, emoji: meeting ? '📞' : '✅', title: t.title, text: meeting ? 'It’s starting now!' : 'This task is due now.', urgent: meeting }, now);
      }
    }
    // Focus: the penguin studies along, and cheers when the session ends.
    const f = snap.focus;
    const fkey = f.running ? `${f.mode}:${f.endAt}` : '';
    if (fkey !== lastFocusKey) {
      lastFocusKey = fkey;
      if (f.running && f.endAt > now) onSignal?.({ type: 'focus-start', mode: f.mode, intent: f.intent, endAt: f.endAt });
      else if (!f.running) onSignal?.({ type: 'focus-stop' });
    }
    if (f.running && f.endAt <= now && focusEndedKey !== fkey && now - f.endAt < GRACE) {
      focusEndedKey = fkey;
      onSignal?.({ type: 'focus-end', mode: f.mode, intent: f.intent });
    }
    // Drop old fired keys
    for (const k of Object.keys(state.fired)) if (state.fired[k] < now - 3 * DAY) delete state.fired[k];
  }
  function fire(item, at) {
    pushEvent({ type: 'fired', kind: item.kind, id: item.id, slot: at });
    onFire?.(item);
  }
  const timer = setInterval(check, 10 * 1000);

  // ---------------------------------------------------------- HTTP
  function send(res, code, body, origin) {
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (origin && originOk(origin)) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers.Vary = 'Origin';
    }
    res.writeHead(code, headers);
    res.end(body === undefined ? '' : JSON.stringify(body));
  }
  function readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new Error('bad json')); } });
      req.on('error', reject);
    });
  }

  async function handle(req, res) {
    const origin = req.headers.origin || '';
    const url = new URL(req.url, 'http://127.0.0.1');
    // Only browser pages from allowed origins. Requests without an Origin (other programs) are refused too.
    if (!originOk(origin)) return send(res, 403, { error: 'origin not allowed' });
    // DNS-rebinding guard: the Host must be our loopback address.
    const host = (req.headers.host || '').split(':')[0];
    if (host !== '127.0.0.1' && host !== 'localhost') return send(res, 403, { error: 'bad host' });

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': origin, Vary: 'Origin',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Allow-Private-Network': 'true',
        'Access-Control-Max-Age': '600'
      });
      return res.end();
    }

    if (req.method === 'GET' && url.pathname === '/hello') {
      return send(res, 200, { app: 'penguin-buddy', version, paired: !!tokenFor(req) }, origin);
    }

    if (req.method === 'POST' && url.pathname === '/pair') {
      const body = await readBody(req).catch(() => ({}));
      if (pendingPair) return send(res, 409, { error: 'already asking' }, origin);
      const who = str(body.name, 40) || 'Penguin Buddy Planner';
      let allowed = false;
      try {
        pendingPair = onPairRequest(origin, who);
        allowed = await Promise.race([pendingPair, new Promise((r) => setTimeout(() => r(false), 90 * 1000))]);
      } finally { pendingPair = null; }
      if (!allowed) return send(res, 403, { error: 'denied' }, origin);
      const token = crypto.randomBytes(32).toString('hex');
      state.tokens = [...state.tokens.filter((t) => t.origin !== origin), { hash: sha(token), origin, name: who, created: Date.now() }].slice(-5);
      save();
      onChange?.();
      return send(res, 200, { token }, origin);
    }

    if (req.method === 'POST' && url.pathname === '/sync') {
      const tok = tokenFor(req);
      if (!tok) return send(res, 401, { error: 'not paired' }, origin);
      if (tok.origin !== origin) return send(res, 401, { error: 'token belongs to another site' }, origin);
      return send(res, 200, applySync(await readBody(req)), origin);
    }

    send(res, 404, { error: 'not found' }, origin);
  }

  /** One sync from the planner: take its snapshot and signals, hand back what happened on the desktop. */
  function applySync(body) {
    if (!isObj(body)) body = {};
    const wasAlive = Date.now() - lastSeen < ALIVE_MS;
    lastSeen = Date.now();
    // Planner confirms what it has applied: drop those events.
    const ack = num(body.ack, 0);
    if (ack) state.events = state.events.filter((e) => e.seq > ack);
    if (isObj(body.snapshot)) {
      const first = !state.snapshot;
      state.snapshot = cleanSnapshot(body.snapshot);
      if (!embedded && (first || !wasAlive)) onSignal?.({ type: 'hello', snapshot: state.snapshot, first });
    }
    if (Array.isArray(body.signals)) body.signals.slice(0, 20).forEach((s) => isObj(s) && onSignal?.({ ...s, type: str(s.type, 30) }));
    if (isObj(body.pet)) onPetSettings?.(body.pet);
    save();
    if (!wasAlive) onChange?.();
    check();
    return { events: state.events, seq: state.seq, pet: getPetSettings?.() };
  }

  function start() {
    server = http.createServer((req, res) => {
      handle(req, res).catch((e) => { try { send(res, 400, { error: e.message }); } catch { /* closed */ } });
    });
    server.on('error', (e) => { listening = false; listenError = e.code === 'EADDRINUSE' ? `Port ${PORT} is busy` : e.message; onChange?.(); });
    server.listen(PORT, '127.0.0.1', () => { listening = true; listenError = ''; onChange?.(); });
  }

  return {
    start,
    stop() { clearInterval(timer); server?.close(); clearTimeout(saveTimer); try { fs.writeFileSync(FILE, JSON.stringify(state)); } catch { /* ignore */ } },
    pushEvent,
    applySync,
    /** Linked = paired (or built in) and holding a snapshot: planner reminders replace the built-in ones. */
    isLinked: linked,
    isAlive: () => Date.now() - lastSeen < ALIVE_MS,
    snapshot: () => state.snapshot,
    /** Snooze locally too, so it works even while the planner is closed. */
    snoozeLocal(kind, id, until) {
      if (kind === 'reminder') state.fired[`snz:${id}`] = until;
      else if (state.snapshot) {
        const t = state.snapshot.tasks.find((x) => x.id === id);
        if (t) { t.due = until; t.hasTime = true; t.remindedAt = 0; delete state.fired[`t:${id}`]; }
      }
      save();
    },
    /** Remove a finished task from the local copy so it is not reminded again. */
    dropTask(id) { if (state.snapshot) { state.snapshot.tasks = state.snapshot.tasks.filter((t) => t.id !== id); save(); } },
    status: () => ({
      port: PORT, listening, error: listenError,
      linked: linked(), paired: embedded || state.tokens.length > 0, embedded,
      alive: Date.now() - lastSeen < ALIVE_MS, lastSeen,
      clients: state.tokens.map((t) => ({ origin: t.origin, name: t.name, created: t.created })),
      user: state.snapshot?.user?.name || ''
    }),
    unlinkAll() { state = { ...state, tokens: [], snapshot: null, events: [], fired: {} }; save(); onChange?.(); }
  };
}

module.exports = { createPlannerLink, PORT, isMeeting };
