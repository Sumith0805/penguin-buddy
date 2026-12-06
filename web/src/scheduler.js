import { store } from './store.js';
import { dayKey, startOfDay, addDays, toMin, DAY } from './util.js';

const GRACE = 60 * 60 * 1000; // a slot can still fire up to 1h late (e.g. tab was closed)

function slotAt(day, hhmm) {
  const d = new Date(day);
  const m = toMin(hhmm);
  d.setHours(Math.floor(m / 60), m % 60, 0, 0);
  return d.getTime();
}

/** All slot timestamps of a reminder on a given day. */
function slotsOn(r, day) {
  const d = startOfDay(day);
  if (r.type === 'once') return r.date === dayKey(d) ? [slotAt(d, r.at)] : [];
  if (!r.days.includes(d.getDay())) return [];
  if (r.type === 'daily') return [slotAt(d, r.at)];
  // interval: from, from+every, ... up to `to`
  const out = [];
  const start = toMin(r.from), end = toMin(r.to), every = Math.max(1, r.every);
  for (let m = start; m <= end; m += every) out.push(d.getTime() + m * 60000);
  return out;
}

/** Next time this reminder will fire (for countdowns), or null. */
export function nextFire(r, now = Date.now()) {
  if (!r.enabled) return null;
  if (r.snoozeUntil && r.snoozeUntil > now) return r.snoozeUntil;
  for (let i = 0; i < 400; i++) {
    const day = addDays(startOfDay(now), i);
    const s = slotsOn(r, day).find((x) => x > now);
    if (s) return s;
    if (r.type === 'once' && i > 0 && day.getTime() > new Date(r.date).getTime() + DAY) return null;
  }
  return null;
}

/** The most recent slot that is due and hasn't fired yet. */
function dueSlot(r, now) {
  const slots = [...slotsOn(r, addDays(startOfDay(now), -1)), ...slotsOn(r, startOfDay(now))];
  const due = slots.filter((s) => s <= now && s > now - GRACE && s > (r.lastFired || 0));
  return due.length ? due[due.length - 1] : null;
}

/**
 * Checks reminders and timed tasks. `onFire(item)` is called with
 * { kind: 'reminder'|'task', id, emoji, title, text }.
 */
export function startScheduler(onFire, { delegated = () => false } = {}) {
  function check() {
    if (delegated()) return;   // the desktop penguin is handling reminders
    const now = Date.now();
    const fired = [];
    store.update((s) => {
      for (const r of s.reminders) {
        if (!r.enabled) continue;
        if (r.snoozeUntil) {
          if (r.snoozeUntil <= now) {
            r.snoozeUntil = 0;
            r.lastFired = now;
            fired.push({ kind: 'reminder', id: r.id, emoji: r.emoji, title: r.title, text: r.note || 'Snooze is over!' });
          }
          continue;
        }
        const slot = dueSlot(r, now);
        if (slot) {
          r.lastFired = slot;
          if (r.type === 'once') r.enabled = false;
          fired.push({ kind: 'reminder', id: r.id, emoji: r.emoji, title: r.title, text: r.note || 'Time for this!' });
        }
      }
      for (const t of s.tasks) {
        if (t.done || !t.remind || !t.due || !t.hasTime) continue;
        if (t.due <= now && t.due > now - GRACE && (t.remindedAt || 0) < t.due) {
          t.remindedAt = now;
          fired.push({ kind: 'task', id: t.id, emoji: '✅', title: t.title, text: 'This task is due now.' });
        }
      }
    }, fired.length ? 'reminders' : 'tick');
    fired.forEach(onFire);
  }
  check();
  const timer = setInterval(check, 15000);
  return () => clearInterval(timer);
}

export function snooze(kind, id, minutes) {
  store.update((s) => {
    if (kind === 'reminder') {
      const r = s.reminders.find((x) => x.id === id);
      if (r) { r.snoozeUntil = Date.now() + minutes * 60000; r.enabled = true; }
    } else {
      const t = s.tasks.find((x) => x.id === id);
      if (t) { t.due = Date.now() + minutes * 60000; t.hasTime = true; t.remindedAt = 0; }
    }
  }, 'reminders');
}

export async function askNotificationPermission() {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  return Notification.requestPermission();
}

export function systemNotify(item) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const n = new Notification(`${item.emoji} ${item.title}`, { body: item.text, tag: `${item.kind}-${item.id}`, renotify: true });
    n.onclick = () => { window.focus(); n.close(); };
  } catch { /* some browsers only allow notifications from a service worker */ }
}
