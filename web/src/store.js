import { uid, dayKey, startOfDay, addDays } from './util.js';
import { currentUser, dataKeyFor } from './auth.js';

// Each account keeps its own planner data.
const me = currentUser();
const KEY = me ? dataKeyFor(me.id) : 'penguin-buddy.planner.guest';
const VERSION = 1;
// Inside the Penguin Buddy app: start with a clean list (no demo tasks with times that would pop up on the desktop).
const EMBEDDED = !!window.penguinApp?.embedded;

/** A reminder with every field filled in. */
export function freshReminder(r) {
  return { id: uid(), emoji: '⏰', title: 'Reminder', note: '', type: 'daily', every: 60, from: '09:00', to: '18:00', at: '09:00',
    date: dayKey(), days: [0, 1, 2, 3, 4, 5, 6], enabled: true, lastFired: 0, snoozeUntil: 0, ...r };
}

function sampleData() {
  const today = startOfDay();
  const at = (days, h, m = 0) => { const d = addDays(today, days); d.setHours(h, m, 0, 0); return d.getTime(); };
  const t = (title, extra = {}) => ({
    id: uid(), title, notes: '', listId: 'inbox', due: null, hasTime: false, priority: 0, tags: [],
    subtasks: [], done: false, doneAt: null, createdAt: Date.now(), order: Date.now() + Math.random(),
    repeat: 'none', remind: true, ...extra
  });
  return [
    t('Try quick add: "Call mom tomorrow 6pm !high #personal"', { notes: 'Type a task in plain English. Dates, times, !priority, #list and #tags are picked up automatically.', due: today.getTime(), priority: 2 }),
    t('Drink a glass of water', { listId: 'personal', due: today.getTime(), repeat: 'daily', tags: ['health'] }),
    t('Plan the week', { listId: 'work', due: at(1, 10), hasTime: true, priority: 3,
      subtasks: [{ id: uid(), title: 'Review last week', done: true }, { id: uid(), title: 'Pick top 3 goals', done: false }, { id: uid(), title: 'Block focus time', done: false }] }),
    t('Read 10 pages', { listId: 'personal', due: at(0, 21), hasTime: true, tags: ['reading'] }),
    t('Tidy up the desk', { listId: 'personal', due: addDays(today, 3).getTime(), priority: 1 })
  ];
}

export function defaults() {
  return {
    version: VERSION,
    user: { name: '' },
    settings: {
      theme: 'night',          // 'night' (aurora) | 'day' (polar day)
      // 3D: 'high' | 'low' | 'off'. Machines with few cores or little memory start on low.
      quality: (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4 ? 'low' : 'high',
      sound: true,
      notifications: false,
      focus: { work: 25, short: 5, long: 15, longEvery: 4 }
    },
    lists: [
      { id: 'inbox', name: 'Inbox', emoji: '📥', color: '#7dd3fc', system: true },
      { id: 'personal', name: 'Personal', emoji: '🏡', color: '#f9a8d4' },
      { id: 'work', name: 'Work', emoji: '💼', color: '#a5b4fc' }
    ],
    onboarded: false,
    tasks: EMBEDDED ? [] : sampleData(),
    reminders: [
      { id: uid(), emoji: '💧', title: 'Drink water', note: 'A glass of water keeps the brain happy.', type: 'interval', every: 60, from: '09:00', to: '21:00', at: '09:00', date: dayKey(), days: [0, 1, 2, 3, 4, 5, 6], enabled: true, lastFired: 0, snoozeUntil: 0 },
      freshReminder({ emoji: '🍽️', title: 'Lunch time', note: 'Step away from the screen and eat something good.', type: 'daily', at: '13:00' }),
      { id: uid(), emoji: '🧘', title: 'Stretch break', note: 'Stand up, roll your shoulders, reach for the sky.', type: 'interval', every: 90, from: '10:00', to: '19:00', at: '10:00', date: dayKey(), days: [1, 2, 3, 4, 5], enabled: true, lastFired: 0, snoozeUntil: 0 },
      { id: uid(), emoji: '📖', title: 'Reading time', note: 'Even 10 pages counts.', type: 'daily', every: 60, from: '09:00', to: '21:00', at: '20:30', date: dayKey(), days: [0, 1, 2, 3, 4, 5, 6], enabled: true, lastFired: 0, snoozeUntil: 0 },
      { id: uid(), emoji: '😴', title: 'Wind down for bed', note: 'Screens off soon. Good sleep makes tomorrow better.', type: 'daily', every: 60, from: '09:00', to: '21:00', at: '23:00', date: dayKey(), days: [0, 1, 2, 3, 4, 5, 6], enabled: true, lastFired: 0, snoozeUntil: 0 }
    ],
    habits: [
      { id: uid(), emoji: '💧', name: 'Water', unit: 'glasses', goal: 8, color: '#38bdf8', log: {} },
      { id: uid(), emoji: '📖', name: 'Read', unit: 'sessions', goal: 1, color: '#f472b6', log: {} },
      { id: uid(), emoji: '🧘', name: 'Stretch', unit: 'times', goal: 3, color: '#a78bfa', log: {} },
      { id: uid(), emoji: '🚶', name: 'Walk', unit: 'walks', goal: 2, color: '#34d399', log: {} }
    ],
    stats: { done: {}, focus: {} },     // dayKey -> tasks completed / focus minutes
    focus: { mode: 'work', running: false, endAt: 0, remaining: 25 * 60, sessions: 0, taskId: '', intent: '' },
    focusLog: []     // finished focus sessions: { at, minutes, intent }
  };
}

function merge(def, val) {
  if (Array.isArray(def)) return Array.isArray(val) ? val : def;
  if (def && typeof def === 'object') {
    const out = {};
    for (const k of Object.keys(def)) out[k] = merge(def[k], val && typeof val === 'object' ? val[k] : undefined);
    return out;
  }
  return val === undefined || val === null || typeof val !== typeof def ? def : val;
}

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    if (raw && typeof raw === 'object') return merge(defaults(), raw);
  } catch { /* fall through */ }
  return defaults();
}

let state = load();
const listeners = new Set();
let saveTimer = null, saving = true;

function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!saving) return;
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { console.warn('Could not save', e); }
  }, 120);
}
addEventListener('beforeunload', () => { if (!saving) return; try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ } });

export const store = {
  get: () => state,
  /** Mutate state inside fn, then save and notify. `topic` lets views skip unrelated updates. */
  update(fn, topic = 'all') {
    fn(state);
    persist();
    for (const l of listeners) l(topic);
  },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  replace(next) {
    state = merge(defaults(), next);
    persist();
    for (const l of listeners) l('all');
  },
  reset() { state = defaults(); persist(); for (const l of listeners) l('all'); },
  export() { return JSON.stringify(state, null, 2); },
  /** Write now (before a reload). */
  flush() { clearTimeout(saveTimer); if (saving) localStorage.setItem(KEY, JSON.stringify(state)); },
  /** Stop saving: used when the account is deleted. */
  detach() { clearTimeout(saveTimer); saving = false; }
};

// ---------------------------------------------------------------------------
// Domain actions
// ---------------------------------------------------------------------------
export const actions = {
  addTask(data) {
    const task = {
      id: uid(), title: data.title.trim(), notes: data.notes || '', listId: data.listId || 'inbox',
      due: data.due ?? null, hasTime: !!data.hasTime, priority: data.priority || 0, tags: data.tags || [],
      subtasks: [], done: false, doneAt: null, createdAt: Date.now(), order: Date.now(),
      repeat: data.repeat || 'none', remind: true, remindedAt: 0
    };
    store.update((s) => { s.tasks.push(task); }, 'tasks');
    return task;
  },

  /** Toggle done. Repeating tasks roll forward instead of staying done. Returns 'done' | 'undone' | 'rolled'. */
  toggleTask(id) {
    let result = 'done';
    store.update((s) => {
      const t = s.tasks.find((x) => x.id === id);
      if (!t) return;
      const k = dayKey();
      if (!t.done && t.repeat !== 'none') {
        const d = new Date(t.due || startOfDay());
        if (t.repeat === 'daily') d.setDate(d.getDate() + 1);
        if (t.repeat === 'weekly') d.setDate(d.getDate() + 7);
        if (t.repeat === 'monthly') d.setMonth(d.getMonth() + 1);
        while (d < startOfDay()) d.setDate(d.getDate() + 1);
        t.due = d.getTime();
        t.remindedAt = 0;
        t.subtasks.forEach((st) => { st.done = false; });
        s.stats.done[k] = (s.stats.done[k] || 0) + 1;
        result = 'rolled';
        return;
      }
      t.done = !t.done;
      t.doneAt = t.done ? Date.now() : null;
      s.stats.done[k] = Math.max(0, (s.stats.done[k] || 0) + (t.done ? 1 : -1));
      result = t.done ? 'done' : 'undone';
    }, 'tasks');
    return result;
  },

  updateTask(id, patch) {
    store.update((s) => { const t = s.tasks.find((x) => x.id === id); if (t) Object.assign(t, patch); }, 'tasks');
  },

  deleteTask(id) {
    let removed = null;
    store.update((s) => {
      const i = s.tasks.findIndex((x) => x.id === id);
      if (i >= 0) removed = s.tasks.splice(i, 1)[0];
    }, 'tasks');
    return removed;
  },

  restoreTask(task) { store.update((s) => { s.tasks.push(task); }, 'tasks'); },

  addList(name, emoji = '📝', color = '#7dd3fc') {
    const list = { id: uid(), name: name.trim(), emoji, color };
    store.update((s) => { s.lists.push(list); }, 'tasks');
    return list;
  },

  deleteList(id) {
    store.update((s) => {
      s.lists = s.lists.filter((l) => l.id !== id || l.system);
      s.tasks.forEach((t) => { if (t.listId === id) t.listId = 'inbox'; });
    }, 'tasks');
  },

  habitCount(h, key = dayKey()) { return h.log[key] || 0; },

  bumpHabit(id, delta) {
    let after = 0, goal = 0;
    store.update((s) => {
      const hb = s.habits.find((x) => x.id === id);
      if (!hb) return;
      const k = dayKey();
      hb.log[k] = Math.max(0, (hb.log[k] || 0) + delta);
      after = hb.log[k]; goal = hb.goal;
    }, 'habits');
    return { after, goal };
  },

  streak(h) {
    let d = startOfDay();
    if ((h.log[dayKey(d)] || 0) < h.goal) d = addDays(d, -1);
    let n = 0;
    while ((h.log[dayKey(d)] || 0) >= h.goal && n < 999) { n++; d = addDays(d, -1); }
    return n;
  },

  addFocusMinutes(min) {
    store.update((s) => { const k = dayKey(); s.stats.focus[k] = (s.stats.focus[k] || 0) + min; }, 'focus');
  }
};
