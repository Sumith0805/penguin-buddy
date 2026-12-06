// ---------------------------------------------------------------------------
// DOM helpers
// ---------------------------------------------------------------------------
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/**
 * Tiny element builder. User text always goes through textContent / value, never innerHTML.
 * `html` is only used for trusted, static icon markup.
 */
export function h(tag, props = {}, ...kids) {
  const el = tag.startsWith('svg:')
    ? document.createElementNS('http://www.w3.org/2000/svg', tag.slice(4))
    : document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') {
      // Custom properties (--x) only work through setProperty, not plain assignment.
      for (const [p, val] of Object.entries(v)) {
        if (val == null) continue;
        if (p.startsWith('--')) el.style.setProperty(p, String(val)); else el.style[p] = val;
      }
    }
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'hidden') el[k] = !!v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : String(kid));
  }
  return el;
}

export const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------------------
// Icons (simple 24px stroke icons, drawn for this app)
// ---------------------------------------------------------------------------
const P = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const icons = {
  home: P('<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/><path d="M10 19.5v-5h4v5"/>'),
  check: P('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  list: P('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="18" r="1.2"/>'),
  bell: P('<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15Z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>'),
  flame: P('<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.2 1-3.6 2.2-4.6.2 1.6 1 2.6 2 2.9C10.6 8.6 11 5.5 12 3Z"/>'),
  timer: P('<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 2"/><path d="M9.5 2.5h5"/>'),
  plus: P('<path d="M12 5v14M5 12h14"/>'),
  minus: P('<path d="M5 12h14"/>'),
  trash: P('<path d="M4.5 7h15"/><path d="M9.5 7V4.5h5V7"/><path d="M6.5 7l1 13h9l1-13"/>'),
  cog: P('<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>'),
  search: P('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>'),
  calendar: P('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
  x: P('<path d="M6 6l12 12M18 6 6 18"/>'),
  chevron: P('<path d="m9 6 6 6-6 6"/>'),
  flag: P('<path d="M5.5 21V4"/><path d="M5.5 4.5h11l-2.5 4 2.5 4h-11"/>'),
  repeat: P('<path d="M4 11V9.5A3.5 3.5 0 0 1 7.5 6H19l-3-3"/><path d="M20 13v1.5a3.5 3.5 0 0 1-3.5 3.5H5l3 3"/>'),
  play: P('<path d="M7 4.5v15l12-7.5Z"/>'),
  pause: P('<path d="M8 5v14M16 5v14"/>'),
  reset: P('<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4.5h4.5"/>'),
  sparkle: P('<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>'),
  edit: P('<path d="M4 20h4L19 9l-4-4L4 16Z"/><path d="m13.5 6.5 4 4"/>'),
  inbox: P('<path d="M3.5 13.5 6 5h12l2.5 8.5V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19Z"/><path d="M3.5 13.5H8l1.5 2.5h5l1.5-2.5h4.5"/>'),
  sun: P('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>'),
  moon: P('<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/>'),
  grip: P('<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>'),
  download: P('<path d="M12 4v11m0 0-4-4m4 4 4-4"/><path d="M4.5 19.5h15"/>'),
  upload: P('<path d="M12 15V4m0 0L8 8m4-4 4 4"/><path d="M4.5 19.5h15"/>'),
  logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.5 10.5 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>',
  mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
  monitor: P('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
  note: P('<path d="M6 3.5h9l4 4v13H6Z"/><path d="M14.5 3.5V8h4.5M9 12h7M9 16h5"/>')
};
export const icon = (name, cls = 'icon') => h('span', { class: cls, html: icons[name] || '' });

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------
export const DAY = 86400000;
export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export function dayKey(d = new Date()) {
  d = new Date(d);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function startOfDay(d = new Date()) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
export function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
export const sameDay = (a, b) => dayKey(a) === dayKey(b);
export const toMin = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return (h || 0) * 60 + (m || 0); };
export const pad2 = (n) => String(n).padStart(2, '0');
export const fmtTime = (d) => new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export function fmtHHMM(hhmm) {
  const d = new Date(); d.setHours(...String(hhmm).split(':').map(Number), 0, 0);
  return fmtTime(d);
}

/** Human label for a due date, plus a tone used for colouring. */
export function dueInfo(task, now = new Date()) {
  if (!task.due) return null;
  const d = new Date(task.due);
  const diffDays = Math.round((startOfDay(d) - startOfDay(now)) / DAY);
  let label;
  if (diffDays === 0) label = 'Today';
  else if (diffDays === 1) label = 'Tomorrow';
  else if (diffDays === -1) label = 'Yesterday';
  else if (diffDays > 1 && diffDays < 7) label = DAY_SHORT[d.getDay()];
  else label = d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  if (task.hasTime) label += ' · ' + fmtTime(d);
  const overdue = !task.done && (task.hasTime ? d < now : diffDays < 0);
  const tone = overdue ? 'overdue' : diffDays === 0 ? 'today' : diffDays === 1 ? 'soon' : 'later';
  return { label, tone, diffDays, overdue };
}

export function relTime(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${pad2(s % 60)}s`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${pad2(m % 60)}m`;
  const d = Math.floor(h / 24);
  return `${d}d ${h % 24}h`;
}

export function greeting(d = new Date()) {
  const hr = d.getHours();
  if (hr < 5) return 'Still up';
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  if (hr < 21) return 'Good evening';
  return 'Good night';
}

// ---------------------------------------------------------------------------
// Quick add: "Call mom tomorrow 6pm !high #personal"
// ---------------------------------------------------------------------------
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export function parseQuickAdd(input, lists = [], now = new Date()) {
  // "Remind me to call mom" -> "call mom"
  let text = ` ${String(input).replace(/^\s*(please\s+)?remind me\s+(to\s+|about\s+|that\s+)?/i, '')} `;
  const out = { title: '', due: null, hasTime: false, priority: 0, listId: null, tags: [], repeat: 'none' };
  const take = (re, fn) => { text = text.replace(re, (...m) => { fn(...m); return ' '; }); };

  // "in 20 min", "in 2 hours", "in an hour", "in half an hour": an exact time from now
  let exact = null;
  take(/\s(?:in|after)\s+(\d+|an?|half an?)\s*(m|min|mins|minutes?|h|hr|hrs|hours?)\b/i, (_m, n, unit) => {
    const amount = /^half/i.test(n) ? 0.5 : /^an?$/i.test(n) ? 1 : Number(n);
    const mins = /^h/i.test(unit) ? amount * 60 : amount;
    exact = new Date(now.getTime() + Math.round(mins) * 60000);
    exact.setSeconds(0, 0);
  });

  // priority: !high !med !low !1 !2 !3
  take(/\s!(high|h|3|urgent)\b/i, () => { out.priority = 3; });
  take(/\s!(medium|med|m|2)\b/i, () => { out.priority = 2; });
  take(/\s!(low|l|1)\b/i, () => { out.priority = 1; });

  // repeat
  take(/\s(every ?day|daily)\b/i, () => { out.repeat = 'daily'; });
  take(/\s(every ?week|weekly)\b/i, () => { out.repeat = 'weekly'; });
  take(/\s(every ?month|monthly)\b/i, () => { out.repeat = 'monthly'; });

  // #list or #tag
  take(/\s#([\p{L}\p{N}_-]+)/gu, (_m, name) => {
    const list = lists.find((l) => l.name.toLowerCase() === name.toLowerCase());
    if (list && !out.listId) out.listId = list.id;
    else out.tags.push(name.toLowerCase());
  });

  // date words
  let date = null;
  let time = null;
  function setTime(hh, mm) { time = [hh, mm]; }
  take(/\s(today|tonight)\b/i, (_m, w) => { date = startOfDay(now); if (w.toLowerCase() === 'tonight') setTime(20, 0); });
  take(/\s(tomorrow|tmrw|tmr)\b/i, () => { date = addDays(startOfDay(now), 1); });
  take(/\snext week\b/i, () => { date = addDays(startOfDay(now), 7); });
  take(/\sin (\d+) (day|days|week|weeks)\b/i, (_m, n, unit) => {
    date = addDays(startOfDay(now), Number(n) * (unit.startsWith('week') ? 7 : 1));
  });
  take(/\s(?:on )?(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|sday|urday)?\b/i, (_m, w) => {
    const idx = WEEKDAYS.findIndex((d) => d.startsWith(w.toLowerCase().slice(0, 3)));
    let diff = (idx - now.getDay() + 7) % 7;
    if (diff === 0) diff = 7;
    date = addDays(startOfDay(now), diff);
  });
  take(/\s(?:on )?(\d{1,2})[/.-](\d{1,2})\b/, (_m, a, b) => {
    // day/month (also accepts month/day when unambiguous)
    let day = Number(a), month = Number(b);
    if (month > 12 && day <= 12) [day, month] = [month, day];
    const d = new Date(now.getFullYear(), month - 1, day);
    if (d < startOfDay(now)) d.setFullYear(d.getFullYear() + 1);
    date = d;
  });

  // time: 5pm, 5:30pm, 17:30, at 5
  take(/\s(?:at |@)?(\d{1,2})(?::(\d{2}))?\s?(am|pm)\b/i, (_m, hh, mm, ap) => {
    let hr = Number(hh) % 12;
    if (ap.toLowerCase() === 'pm') hr += 12;
    setTime(hr, Number(mm || 0));
  });
  take(/\s(?:at |@)?([01]?\d|2[0-3]):([0-5]\d)\b/, (_m, hh, mm) => setTime(Number(hh), Number(mm)));
  take(/\s(?:at|@) ?(\d{1,2})\b/i, (_m, hh) => {
    let hr = Number(hh);
    if (hr >= 1 && hr <= 7) hr += 12; // "at 5" most likely means 5 pm
    setTime(hr, 0);
  });
  take(/\s(morning)\b/i, () => setTime(9, 0));
  take(/\s(afternoon)\b/i, () => setTime(14, 0));
  take(/\s(evening)\b/i, () => setTime(18, 0));

  if (exact && !date && !time) { out.due = exact.getTime(); out.hasTime = true; }
  if (time && !date) {
    date = startOfDay(now);
    const t = new Date(date); t.setHours(time[0], time[1]);
    if (t < now) date = addDays(date, 1);
  }
  if (date) {
    const d = new Date(date);
    if (time) { d.setHours(time[0], time[1], 0, 0); out.hasTime = true; }
    out.due = d.getTime();
  }
  if (out.repeat !== 'none' && !out.due) out.due = startOfDay(now).getTime();
  if (exact && out.due === null) { out.due = exact.getTime(); out.hasTime = true; }

  out.title = text.replace(/\s+/g, ' ').trim();
  return out;
}
