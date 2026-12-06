import { store, actions } from './store.js';
import { h, icons, icon, parseQuickAdd, dueInfo, prefersReducedMotion, dayKey } from './util.js';
import { confetti, burst, chime } from './fx.js';
import { toast, openPalette, openSettings } from './ui.js';
import { startScheduler, snooze, systemNotify } from './scheduler.js';
import { homeView } from './views/home.js';
import { tasksView } from './views/tasks.js';
import { remindersView } from './views/reminders.js';
import { habitsView } from './views/habits.js';
import { focusView } from './views/focus.js';
import { desktopView } from './views/desktop.js';
import { desktop, EMBEDDED } from './desktop.js';
import { currentUser, signOut, deleteAccount, verifyPassword, renameUser } from './auth.js';

const viewEl = document.getElementById('view');
const account = currentUser();
// A new account starts with the name it signed up with.
if (account && !store.get().user.name) store.update((s) => { s.user.name = account.name; }, 'settings');

function doSignOut() {
  store.flush();
  signOut();
  location.hash = '';
  location.reload();
}

// Signed-in user chip at the bottom of the sidebar
if (account) {
  const name = store.get().user.name || account.name;
  document.querySelector('.sidebar-foot').append(h('div', { class: 'user-chip' },
    h('span', { class: 'avatar', text: name.trim().charAt(0).toUpperCase() }),
    h('span', { class: 'user-meta' }, h('strong', { text: name }), h('span', { class: 'muted small', text: account.email })),
    h('button', { class: 'icon-btn', title: 'Sign out', 'aria-label': 'Sign out', onclick: doSignOut }, icon('logout'))));
}
const reduced = prefersReducedMotion();

// Static icons in index.html
document.querySelectorAll('[data-icon]').forEach((el) => { el.classList.add('icon'); el.innerHTML = icons[el.dataset.icon] || ''; });

// ---------------------------------------------------------------------------
// Theme + 3D scene
// ---------------------------------------------------------------------------
let scene = null;
let currentName = null, currentView = null;
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]').content = t === 'night' ? '#050b1a' : '#dff1ff';
  scene?.setTheme(t);
}
applyTheme(store.get().settings.theme);

async function initScene() {
  const { quality, theme } = store.get().settings;
  if (quality === 'off') { document.body.classList.add('no-3d'); return; }
  try {
    const { createScene } = await import('./scene.js');
    scene = createScene(document.getElementById('scene'), { quality, theme, reducedMotion: reduced });
    scene.setRoute(currentName || 'home');
    requestAnimationFrame(() => document.body.classList.add('scene-ready'));
  } catch (err) {
    console.warn('3D scene unavailable:', err);
    document.body.classList.add('no-3d');
  }
}

// ---------------------------------------------------------------------------
// Focus engine (runs app-wide so the timer keeps going on other pages)
// ---------------------------------------------------------------------------
const focus = {
  total(mode) {
    const f = store.get().settings.focus;
    return (mode === 'work' ? f.work : mode === 'short' ? f.short : f.long) * 60;
  },
  remaining() {
    const f = store.get().focus;
    if (f.running) return Math.max(0, (f.endAt - Date.now()) / 1000);
    return Math.min(f.remaining, focus.total(f.mode));
  },
  start() {
    const left = focus.remaining() || focus.total(store.get().focus.mode);
    store.update((s) => { s.focus.running = true; s.focus.endAt = Date.now() + left * 1000; }, 'focus');
    ctx.sound('tap');
    scene?.hop();
  },
  pause() {
    const left = focus.remaining();
    store.update((s) => { s.focus.running = false; s.focus.remaining = left; }, 'focus');
  },
  reset() { store.update((s) => { s.focus.running = false; s.focus.remaining = focus.total(s.focus.mode); }, 'focus'); },
  setMode(m) { store.update((s) => { s.focus.mode = m; s.focus.running = false; s.focus.remaining = focus.total(m); }, 'focus'); },
  /** What you are focusing on: free text, linked to a task when it matches one. */
  setIntent(text) {
    store.update((s) => {
      const clean = String(text || '').slice(0, 120);
      const t = s.tasks.find((x) => !x.done && x.title.trim().toLowerCase() === clean.trim().toLowerCase());
      s.focus.intent = clean;
      s.focus.taskId = t ? t.id : '';
    }, 'focus-intent');
  },
  skip() { completeFocus(false); }
};

function completeFocus(natural) {
  const st = store.get();
  const f = st.focus;
  let next = 'work';
  if (f.mode === 'work') {
    const minutes = natural ? st.settings.focus.work : Math.floor((focus.total('work') - focus.remaining()) / 60);
    if (minutes > 0) {
      actions.addFocusMinutes(minutes);
      store.update((s) => { s.focusLog = [{ at: Date.now(), minutes, intent: f.intent.trim() }, ...s.focusLog].slice(0, 200); }, 'focus');
    }
    const sessions = f.sessions + (natural ? 1 : 0);
    next = natural && sessions % st.settings.focus.longEvery === 0 ? 'long' : 'short';
    store.update((s) => { s.focus.sessions = sessions; }, 'focus');
  }
  store.update((s) => { s.focus.mode = next; s.focus.running = false; s.focus.remaining = focus.total(next); }, 'focus');
  if (!natural) return;
  const item = f.mode === 'work'
    ? { kind: 'focus', id: 'focus', emoji: '🎉', title: 'Focus session complete!', text: `${f.intent.trim() ? `You focused on “${f.intent.trim()}”. ` : 'Nice work. '}Time for a ${next === 'long' ? 'long' : 'short'} break.` }
    : { kind: 'focus', id: 'focus', emoji: '⏱️', title: 'Break is over', text: 'Ready for another focus session?' };
  ctx.sound('focus');
  if (st.settings.notifications) systemNotify(item);
  toast({ emoji: item.emoji, title: item.title, text: item.text, timeout: 9000,
    actions: [{ label: next === 'work' ? 'Start focus' : 'Start break', primary: true, onClick: () => focus.start() },
      ...(f.mode === 'work' && f.taskId && st.tasks.some((t) => t.id === f.taskId && !t.done) ? [{ label: 'Mark task done ✓', onClick: () => ctx.completeTask(f.taskId, null) }] : [])] });
  if (f.mode === 'work') { scene?.celebrate(); confetti(innerWidth / 2, innerHeight * 0.45, { count: 110, emoji: '🐧' }); }
}
setInterval(() => {
  const f = store.get().focus;
  if (f.running && Date.now() >= f.endAt) completeFocus(true);
}, 500);

// ---------------------------------------------------------------------------
// Shared context for views
// ---------------------------------------------------------------------------
const ctx = {
  get scene() { return scene; },
  focus,
  navigate: (r) => { location.hash = '#/' + r; },
  sound: (kind) => chime(kind, store.get().settings.sound),

  addFromText(text, el, opts) { return ctx.addParsed(parseQuickAdd(text, store.get().lists), el, opts); },

  addParsed(parsed, el, { quick = false } = {}) {
    if (!parsed.title) {
      if (quick) desktop.signal({ type: 'quickAddEmpty', quick: true });
      else toast({ emoji: '✏️', title: 'Add a few words for the task', tone: 'warn' });
      return null;
    }
    const t = actions.addTask(parsed);
    const list = store.get().lists.find((l) => l.id === t.listId);
    const due = dueInfo(t);
    ctx.sound('tap');
    scene?.hop();
    if (el) { el.classList.remove('added'); void el.offsetWidth; el.classList.add('added'); }
    desktop.signal({ type: 'taskAdded', title: t.title, when: due?.label || '', quick });
    toast({ emoji: list?.emoji || '✅', title: 'Task added', text: `${t.title}${due ? ' · ' + due.label : ''}`, timeout: 3000 });
    return t;
  },

  completeTask(id, checkEl, { fromDesktop = false } = {}) {
    const t = store.get().tasks.find((x) => x.id === id);
    if (!t) return;
    if (t.done) { actions.toggleTask(id); return; }
    const row = checkEl?.closest('.task');
    checkEl?.classList.add('on');
    if (checkEl) burst(checkEl, '#5eead4');
    ctx.sound('done');
    row?.classList.add('completing');
    setTimeout(() => {
      const res = actions.toggleTask(id);
      if (res === 'rolled') {
        const nt = store.get().tasks.find((x) => x.id === id);
        toast({ emoji: '🔁', title: 'Done! See you next time', text: `${t.title} · next ${dueInfo(nt)?.label || ''}`, timeout: 3200 });
      }
      const leftToday = store.get().tasks.filter((x) => !x.done && x.due && dueInfo(x).diffDays <= 0).length;
      const allDone = leftToday === 0 && t.due && dueInfo(t).diffDays <= 0;
      // The desktop penguin already cheered when you clicked Done there.
      if (!fromDesktop || allDone) desktop.signal({ type: 'taskDone', title: t.title, allDone: !!allDone });
      if (allDone) {
        scene?.celebrate();
        confetti(innerWidth / 2, innerHeight * 0.4, { count: 140, emoji: '🐧' });
        ctx.sound('goal');
        toast({ emoji: '🏆', title: 'Everything for today is done!', text: 'The penguin is very proud of you.', timeout: 5000 });
      } else if (checkEl) {
        const r = checkEl.getBoundingClientRect();
        confetti(r.left + r.width / 2, r.top, { count: 22, spread: 0.6 });
        if (Math.random() < 0.5) scene?.hop();
      }
    }, reduced ? 0 : 420);
  },

  bumpHabit(id, delta, el, { fromDesktop = false } = {}) {
    const hb = store.get().habits.find((x) => x.id === id);
    if (!hb) return;
    const { after, goal } = actions.bumpHabit(id, delta);
    if (delta <= 0) return;
    if (el) burst(el, hb.color);
    if (!fromDesktop || after === goal) desktop.signal({ type: 'habit', name: hb.name, emoji: hb.emoji, count: after, goal });
    if (after === goal) {
      ctx.sound('goal');
      scene?.celebrate();
      const r = el?.getBoundingClientRect();
      confetti(r ? r.left + r.width / 2 : innerWidth / 2, r ? r.top : innerHeight / 2, { count: 90, emoji: hb.emoji });
      toast({ emoji: hb.emoji, title: `${hb.name} goal reached!`, text: `${after}/${goal} today. Keep the streak going! 🔥`, timeout: 4200 });
    } else ctx.sound('tap');
  }
};

// ---------------------------------------------------------------------------
// Navigation + router with view transitions
// ---------------------------------------------------------------------------
const ROUTES = {
  home: { label: 'Home', icon: 'home', view: homeView },
  tasks: { label: 'Tasks', icon: 'list', view: tasksView },
  reminders: { label: 'Reminders', icon: 'bell', view: remindersView },
  habits: { label: 'Habits', icon: 'flame', view: habitsView },
  focus: { label: 'Focus', icon: 'timer', view: focusView },
  desktop: { label: EMBEDDED ? 'Penguin' : 'Desktop buddy', icon: EMBEDDED ? 'sparkle' : 'monitor', view: desktopView }
};
const nav = document.getElementById('nav');
const indicator = h('span', { class: 'nav-indicator', 'aria-hidden': 'true' });
const badges = {};
nav.append(indicator, ...Object.entries(ROUTES).map(([key, r], i) => {
  badges[key] = h('span', { class: 'nav-badge' });
  return h('a', { class: 'nav-item', href: `#/${key}`, dataset: { route: key }, title: `${r.label} (${i + 1})` },
    icon(r.icon), h('span', { class: 'nav-label', text: r.label }), badges[key]);
}));

function moveIndicator() {
  const active = nav.querySelector('.nav-item.active');
  if (!active) return;
  indicator.style.transform = `translateY(${active.offsetTop}px)`;
  indicator.style.height = active.offsetHeight + 'px';
}
addEventListener('resize', moveIndicator);

function paintBadges() {
  const s = store.get();
  const today = s.tasks.filter((t) => !t.done && t.due && dueInfo(t).diffDays <= 0).length;
  badges.tasks.textContent = today ? String(today) : '';
  const k = dayKey();
  const habitsLeft = s.habits.filter((hb) => (hb.log[k] || 0) < hb.goal).length;
  badges.habits.textContent = habitsLeft ? String(habitsLeft) : '';
  badges.focus.textContent = s.focus.running ? '●' : '';
  badges.focus.classList.toggle('live', s.focus.running);
  const ds = desktop.status();
  badges.desktop.textContent = ds === 'linked' && !EMBEDDED ? '●' : '';
  badges.desktop.classList.toggle('ok', ds === 'linked');
}

function route() {
  const name = (location.hash.match(/^#\/(\w+)/) || [])[1] || 'home';
  if (!ROUTES[name]) { location.hash = '#/home'; return; }
  if (name === currentName) return;
  currentName = name;
  const swap = () => {
    currentView?.destroy?.();
    viewEl.replaceChildren();
    viewEl.scrollTop = 0;
    currentView = ROUTES[name].view(viewEl, ctx);
  };
  // A hidden tab never paints, so a view transition there would never run its swap.
  if (document.startViewTransition && !reduced && !document.hidden && viewEl.childElementCount) document.startViewTransition(swap);
  else swap();
  nav.querySelectorAll('.nav-item').forEach((a) => a.classList.toggle('active', a.dataset.route === name));
  document.body.dataset.route = name;
  moveIndicator();
  scene?.setRoute(name);
}
addEventListener('hashchange', route);

store.subscribe((topic) => {
  currentView?.update?.(topic);
  if (topic !== 'tick') paintBadges();
});

// ---------------------------------------------------------------------------
// Reminders firing
// ---------------------------------------------------------------------------
function onFire(item) {
  ctx.sound('remind');
  scene?.wave();
  if (store.get().settings.notifications) systemNotify(item);
  currentView?.say?.(`${item.emoji} ${item.title}`);
  const acts = [
    { label: 'Done ✓', primary: true, onClick: () => {
      if (item.kind === 'task') { ctx.completeTask(item.id, null); return; }
      // If a habit shares this reminder's emoji, count it.
      const hb = store.get().habits.find((x) => x.emoji === item.emoji);
      if (hb) ctx.bumpHabit(hb.id, 1, null);
      else { ctx.sound('done'); scene?.hop(); }
    } },
    { label: 'Snooze 10m', onClick: () => snooze(item.kind, item.id, 10) }
  ];
  toast({ emoji: item.emoji, title: item.title, text: item.text, actions: acts, timeout: 120000, tone: 'reminder' });
}

// ---------------------------------------------------------------------------
// Global UI: palette, settings, shortcuts, cursor glow
// ---------------------------------------------------------------------------
const paletteOpts = { navigate: ctx.navigate, onAdd: (text) => ctx.addFromText(text, null) };
document.getElementById('openPalette').addEventListener('click', () => openPalette(paletteOpts));
document.getElementById('openSettings').addEventListener('click', () => openSettings({
  onTheme: applyTheme,
  account,
  onName: (n) => { if (account && n.trim()) renameUser(account.id, n); },
  onSignOut: doSignOut,
  onDeleteAccount: async (pw) => {
    if (!account || !(await verifyPassword(account.id, pw))) return false;
    store.detach();
    deleteAccount(account.id);
    location.hash = '';
    location.reload();
    return true;
  },
  onQuality: () => {
    toast({ emoji: '🔄', title: 'Applying 3D quality…', timeout: 1200 });
    setTimeout(() => { store.flush(); location.reload(); }, 500);
  }
}));

const typing = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(paletteOpts); return; }
  if (typing(document.activeElement) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '/') { e.preventDefault(); openPalette(paletteOpts); }
  else if (e.key.toLowerCase() === 'n') {
    e.preventDefault();
    const go = () => document.querySelector('.qa-input')?.focus();
    if (currentName !== 'home' && currentName !== 'tasks') { ctx.navigate('home'); setTimeout(go, 350); } else go();
  } else if (/^[1-6]$/.test(e.key)) ctx.navigate(Object.keys(ROUTES)[Number(e.key) - 1]);
});

// Soft glow that trails the cursor
const glow = document.getElementById('glow');
if (!reduced && matchMedia('(pointer: fine)').matches) {
  let gx = innerWidth / 2, gy = innerHeight / 2, tx = gx, ty = gy;
  let moving = false;
  // Animate only while the glow is catching up to the cursor, then go idle.
  const loop = () => {
    gx += (tx - gx) * 0.16; gy += (ty - gy) * 0.16;
    glow.style.transform = `translate(${gx}px, ${gy}px)`;
    if (Math.abs(tx - gx) + Math.abs(ty - gy) > 0.5) requestAnimationFrame(loop); else moving = false;
  };
  addEventListener('pointermove', (e) => {
    tx = e.clientX; ty = e.clientY;
    if (!moving) { moving = true; requestAnimationFrame(loop); }
  }, { passive: true });
} else glow.remove();

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
route();
paintBadges();
initScene();
// While the desktop penguin is linked, it shows reminders on the desktop instead.
startScheduler(onFire, { delegated: () => desktop.handlesReminders() });
desktop.start(applyDesktopEvents);
desktop.subscribe(paintBadges);

// What you did on the desktop penguin, applied to the planner.
function applyDesktopEvents(events) {
  for (const e of events) {
    if (e.type === 'fired') {
      store.update((s) => {
        if (e.kind === 'reminder') {
          const r = s.reminders.find((x) => x.id === e.id);
          if (!r) return;
          r.lastFired = Math.max(r.lastFired || 0, e.slot || 0);
          if (r.snoozeUntil && r.snoozeUntil <= (e.slot || 0) + 1000) r.snoozeUntil = 0;
          if (r.type === 'once') r.enabled = false;
        } else {
          const t = s.tasks.find((x) => x.id === e.id);
          if (t) t.remindedAt = Math.max(t.remindedAt || 0, e.slot || Date.now());
        }
      }, 'reminders');
    } else if (e.type === 'done') {
      if (e.kind === 'task') {
        const t = store.get().tasks.find((x) => x.id === e.id);
        if (t && !t.done) ctx.completeTask(e.id, null, { fromDesktop: true });
      } else {
        // A reminder marked done counts toward the habit with the same emoji, if there is one.
        const r = store.get().reminders.find((x) => x.id === e.id);
        const hb = r && store.get().habits.find((x) => x.emoji === r.emoji);
        if (hb) ctx.bumpHabit(hb.id, 1, null, { fromDesktop: true });
      }
    } else if (e.type === 'habit') {
      // "I just did…" on the penguin.
      if (store.get().habits.some((x) => x.id === e.id)) ctx.bumpHabit(e.id, 1, null, { fromDesktop: true });
    } else if (e.type === 'snooze') {
      store.update((s) => {
        if (e.kind === 'reminder') {
          const r = s.reminders.find((x) => x.id === e.id);
          if (r) { r.snoozeUntil = e.until; r.enabled = true; }
        } else {
          const t = s.tasks.find((x) => x.id === e.id);
          if (t) { t.due = e.until; t.hasTime = true; t.remindedAt = 0; }
        }
      }, 'reminders');
    }
  }
}
// If a focus timer finished while the page was closed, wrap it up.
if (store.get().focus.running && Date.now() >= store.get().focus.endAt) completeFocus(true);
requestAnimationFrame(() => document.body.classList.add('booted'));

// ---------------------------------------------------------------------------
// Inside the Penguin Buddy app
// ---------------------------------------------------------------------------
if (EMBEDDED) {
  const app = window.penguinApp;
  document.body.classList.add('in-app');
  document.title = 'Penguin Buddy';
  // From the tray or the penguin: "Open …" a page, or a reminder typed in the quick-add box.
  app.onNavigate((r) => { if (ROUTES[r]) ctx.navigate(r); });
  app.onQuickAdd((text) => ctx.addFromText(String(text || ''), null, { quick: true }));
  app.ready();
  // First time: a short welcome that sets up the day.
  if (!store.get().onboarded) {
    app.show();   // after an update the window starts hidden: bring the welcome to the front
    import('./onboarding.js').then(({ runOnboarding }) => runOnboarding({
      petName: desktop.pet()?.name || 'Penny',
      onDone: (v) => {
        scene?.celebrate();
        confetti(innerWidth / 2, innerHeight * 0.4, { count: 120, emoji: '🐧' });
        ctx.sound('goal');
        toast({ emoji: '🐧', title: `All set${v.name.trim() ? ', ' + v.name.trim() : ''}!`, text: 'I’ll take it from here. Close this window any time: I keep watch from your desktop.', timeout: 7000 });
        if (currentName === 'home') { currentName = null; route(); }
      }
    }));
  }
}
