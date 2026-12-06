/**
 * Link to the desktop penguin.
 *
 * Inside the Penguin Buddy app (window.penguinApp), the planner is built in:
 * it syncs over the app's bridge, instantly, with no pairing and no network.
 *
 * In a browser, the desktop app can listen on 127.0.0.1:47821: pair once (the
 * penguin asks "Allow?"), then sync every few seconds.
 *
 * Either way we send a snapshot of reminders, timed tasks, focus and habits;
 * the penguin sends back what you did on the desktop (Done / Snooze / habits).
 */
import { store } from './store.js';
import { currentUser } from './auth.js';
import { dayKey, dueInfo } from './util.js';

const BASE = 'http://127.0.0.1:47821';
const bridge = window.penguinApp?.embedded ? window.penguinApp : null;
export const EMBEDDED = !!bridge;
const me = currentUser();
const KEY = `penguin-buddy.desktop.v1:${me?.id || 'guest'}`;
export const DOWNLOAD_URL = '/downloads/PenguinBuddySetup.exe';
export const OPEN_URL = 'penguin-buddy://open';

const DEFAULT_PREFS = { celebrate: true, taskAdded: true, focusBuddy: true, meetingLead: 10 };
let saved = { token: '', ack: 0, prefs: { ...DEFAULT_PREFS } };
try { saved = { ...saved, ...JSON.parse(localStorage.getItem(KEY)) }; saved.prefs = { ...DEFAULT_PREFS, ...saved.prefs }; } catch { /* defaults */ }
if (bridge) saved.token = 'built-in';   // always linked inside the app
const persist = () => localStorage.setItem(KEY, JSON.stringify(saved));

/** 'checking' | 'offline' | 'found' (running, not linked) | 'pairing' | 'denied' | 'linked' */
let status = bridge ? 'linked' : 'checking';
let pet = null;            // the penguin's current settings, as it reports them
let calendar = null;       // upcoming calendar events, from the app
let lastSync = 0;
let pendingSignals = [];
let pendingPet = null;
let onEvents = () => {};
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());
const setStatus = (s) => { if (s !== status) { status = s; emit(); } };

async function call(path, { method = 'GET', body, timeout = 2500 } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (saved.token) headers.Authorization = `Bearer ${saved.token}`;
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeout), cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, code: res.status, data };
}

function snapshot() {
  const s = store.get();
  const k = dayKey();
  const open = s.tasks.filter((t) => !t.done);
  const todays = open.filter((t) => t.due && dueInfo(t).diffDays <= 0);
  return {
    user: { name: s.user.name },
    // Inside the app, nothing fires until the welcome screen is done.
    reminders: (bridge && !s.onboarded ? [] : s.reminders).map(({ id, emoji, title, note, type, at, from, to, every, date, days, enabled, lastFired, snoozeUntil }) =>
      ({ id, emoji, title, note, type, at, from, to, every, date, days, enabled, lastFired, snoozeUntil })),
    tasks: open.filter((t) => t.due).map(({ id, title, due, hasTime, remind, remindedAt, priority }) => ({ id, title, due, hasTime, remind, remindedAt, priority })),
    habits: s.habits.map((hb) => ({ id: hb.id, name: hb.name, emoji: hb.emoji, count: hb.log[k] || 0, goal: hb.goal })),
    prefs: { meetingLead: saved.prefs.meetingLead },
    focus: saved.prefs.focusBuddy ? { mode: s.focus.mode, running: s.focus.running, endAt: s.focus.endAt, intent: s.focus.intent } : { mode: 'work', running: false },
    today: { open: todays.length, overdue: todays.filter((t) => dueInfo(t).overdue).map((t) => t.title), done: s.stats.done[k] || 0 }
  };
}

let syncing = false, syncAgain = false, syncTimer = 0, loopTimer = 0;
async function sync() {
  if (!saved.token) return;
  // One at a time; anything asked for meanwhile runs straight after.
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  const signals = pendingSignals; pendingSignals = [];
  const petPatch = pendingPet; pendingPet = null;
  try {
    const body = { ack: saved.ack, snapshot: snapshot(), signals, pet: petPatch };
    let ok, code, data;
    if (bridge) { data = await bridge.sync(body); ok = !!data; code = ok ? 200 : 500; }
    else ({ ok, code, data } = await call('/sync', { method: 'POST', body }));
    if (code === 401) { saved.token = ''; persist(); setStatus('found'); return; }
    if (!ok) throw new Error('sync failed');
    lastSync = Date.now();
    pet = data.pet || pet;
    if (data.calendar) calendar = data.calendar;
    const events = (data.events || []).filter((e) => e.seq > saved.ack);
    if (events.length) {
      onEvents(events);
      saved.ack = Math.max(...events.map((e) => e.seq));
      persist();
    }
    setStatus('linked');
    emit();
  } catch {
    // Not running right now: keep the signals for later, drop stale ones.
    pendingSignals = [...signals, ...pendingSignals].filter((x) => Date.now() - x.at < 60000).slice(-10);
    if (petPatch) pendingPet = { ...petPatch, ...pendingPet };
    setStatus('offline');
  } finally {
    syncing = false;
    if (syncAgain) { syncAgain = false; syncSoon(20); }
  }
}

async function hello() {
  try {
    const { ok } = await call('/hello', { timeout: 1500 });
    if (ok && status !== 'pairing') setStatus(saved.token ? 'linked' : 'found');
  } catch { if (status !== 'pairing') setStatus('offline'); }
}

function loop() {
  clearTimeout(loopTimer);
  const run = saved.token ? sync() : hello();
  run.finally(() => {
    // Quicker while linked and visible; gentle in the background.
    const gap = saved.token ? (document.hidden ? 10000 : 3000) : (document.hidden ? 30000 : 6000);
    loopTimer = setTimeout(loop, gap);
  });
}
const syncSoon = (ms = 400) => { clearTimeout(syncTimer); syncTimer = setTimeout(sync, ms); };

export const desktop = {
  start(handleEvents) {
    onEvents = handleEvents;
    store.subscribe((topic) => { if (topic !== 'tick' && saved.token) syncSoon(bridge ? 60 : 400); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) loop(); });
    if (bridge) {
      // Something happened on the penguin (Done, Snooze, a habit): pick it up right away.
      bridge.onPoke(() => syncSoon(30));
      bridge.onCalendar((c) => { calendar = c; emit(); });
    }
    loop();
  },
  embedded: EMBEDDED,
  bridge,
  status: () => status,
  pet: () => pet,
  calendar: () => calendar,
  prefs: () => saved.prefs,
  lastSync: () => lastSync,
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },

  /** The penguin is linked and answered recently: it takes care of reminders. */
  // While still checking on start-up, assume a linked penguin is there, so a reminder never pops up twice.
  // If the penguin turns out to be closed, the planner shows anything missed (up to 1h late).
  handlesReminders: () => !!bridge || (!!saved.token && (status === 'checking' || (status === 'linked' && Date.now() - lastSync < 20000))),

  async pair() {
    setStatus('pairing');
    try {
      const { ok, data } = await call('/pair', { method: 'POST', body: { name: 'Penguin Buddy Planner' }, timeout: 95000 });
      if (!ok || !data.token) { setStatus('denied'); return false; }
      saved.token = data.token; saved.ack = 0; persist();
      await sync();
      return true;
    } catch { setStatus('offline'); return false; }
  },
  unlink() { if (bridge) return; saved.token = ''; saved.ack = 0; persist(); pet = null; setStatus('checking'); loop(); },

  /** Launch or show the penguin through the penguin-buddy:// link, then look for it quickly. */
  open() {
    location.href = OPEN_URL;
    let n = 0;
    const fast = () => { if (++n > 12 || status === 'linked' || status === 'found') return; hello().finally(() => setTimeout(fast, 1500)); };
    setTimeout(fast, 1200);
  },
  recheck() { setStatus('checking'); loop(); },

  setPet(patch) { pendingPet = { ...pendingPet, ...patch }; pet = { ...pet, ...patch }; emit(); syncSoon(150); },
  setPref(k, v) { saved.prefs[k] = v; persist(); emit(); syncSoon(150); },
  setCalendar(c) { if (c && 'connected' in c) { calendar = c; emit(); } },

  /** Something happened in the planner the penguin can react to. */
  signal(sig) {
    if (!saved.token) return;
    if (sig.quick) { pendingSignals.push({ ...sig, at: Date.now() }); syncSoon(30); return; }
    if ((sig.type === 'taskDone' || sig.type === 'habit') && !saved.prefs.celebrate) return;
    if (sig.type === 'taskAdded' && !saved.prefs.taskAdded) return;
    pendingSignals.push({ ...sig, at: Date.now() });
    syncSoon(100);
  }
};
