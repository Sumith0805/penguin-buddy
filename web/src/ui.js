import { h, icon, $, uid, dayKey, pad2, parseQuickAdd, dueInfo } from './util.js';
import { store, actions } from './store.js';
import { askNotificationPermission } from './scheduler.js';

const overlayRoot = document.getElementById('overlay-root');

// ---------------------------------------------------------------------------
// Small controls
// ---------------------------------------------------------------------------
export function switchEl(checked, onChange, label = '') {
  const input = h('input', { type: 'checkbox', checked, 'aria-label': label, onchange: (e) => onChange(e.target.checked) });
  return h('label', { class: 'switch' }, input, h('span', { class: 'switch-track' }, h('span', { class: 'switch-thumb' })));
}

/** Segmented control with a sliding highlight. */
export function segmented(options, value, onChange, cls = '') {
  const wrap = h('div', { class: 'segmented ' + cls, role: 'radiogroup' });
  const pill = h('span', { class: 'seg-pill', 'aria-hidden': 'true' });
  wrap.append(pill);
  const btns = options.map(([val, label]) => h('button', {
    type: 'button', role: 'radio', class: 'seg-btn', 'aria-checked': String(val === value), dataset: { val },
    onclick: () => { set(val); onChange(val); }
  }, label));
  wrap.append(...btns);
  function set(val) {
    btns.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.val === String(val))));
    requestAnimationFrame(movePill);
  }
  function movePill() {
    const on = btns.find((b) => b.getAttribute('aria-checked') === 'true');
    if (!on) return;
    pill.style.width = on.offsetWidth + 'px';
    pill.style.transform = `translateX(${on.offsetLeft}px)`;
  }
  requestAnimationFrame(() => requestAnimationFrame(movePill));
  addEventListener('resize', movePill);
  wrap.set = set;
  return wrap;
}

export const EMOJIS = ['✅', '💧', '📖', '🧘', '🚶', '😴', '🍎', '💊', '☕', '🎯', '💼', '🏡', '📞', '🛒', '🎵', '💪', '🧹', '🌱', '✍️', '🎨', '📝', '🐧', '⭐', '🔥'];

export function emojiPicker(value, onPick) {
  const btn = h('button', { type: 'button', class: 'emoji-btn', 'aria-label': 'Choose emoji' }, value);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    document.querySelectorAll('.emoji-pop').forEach((p) => p.remove());
    const pop = h('div', { class: 'emoji-pop glass' }, EMOJIS.map((em) => h('button', {
      type: 'button', onclick: () => { btn.textContent = em; onPick(em); pop.remove(); }
    }, em)));
    btn.after(pop);
    const close = (ev) => { if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener('click', close); } };
    setTimeout(() => document.addEventListener('click', close));
  });
  return btn;
}

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------
const toastRoot = document.getElementById('toasts');

export function toast({ emoji = '🐧', title, text = '', actions: acts = [], timeout = 4200, tone = '' }) {
  const bar = h('i', { class: 'toast-bar' });
  const el = h('div', { class: `toast glass ${tone}`, role: 'status' },
    h('div', { class: 'toast-emoji' }, emoji),
    h('div', { class: 'toast-body' },
      h('div', { class: 'toast-title', text: title }),
      text ? h('div', { class: 'toast-text', text }) : null,
      acts.length ? h('div', { class: 'toast-actions' }, acts.map((a) => h('button', {
        class: 'btn ' + (a.primary ? 'btn-primary' : 'btn-ghost') + ' btn-sm',
        onclick: () => { a.onClick?.(); close(); }
      }, a.label))) : null),
    h('button', { class: 'toast-x', 'aria-label': 'Dismiss', onclick: () => close(), html: '' }, icon('x')),
    timeout ? bar : null);
  toastRoot.append(el);
  if (timeout) bar.style.animationDuration = timeout + 'ms';
  let timer = timeout ? setTimeout(close, timeout) : 0;
  el.addEventListener('pointerenter', () => { clearTimeout(timer); bar.style.animationPlayState = 'paused'; });
  el.addEventListener('pointerleave', () => {
    if (!timeout) return;
    bar.style.animationPlayState = 'running';
    timer = setTimeout(close, 1800);
  });
  function close() {
    clearTimeout(timer);
    el.classList.add('leaving');
    el.addEventListener('animationend', () => el.remove(), { once: true });
    setTimeout(() => el.remove(), 600);
  }
  return close;
}

// ---------------------------------------------------------------------------
// Modal shell
// ---------------------------------------------------------------------------
export function modal(content, { cls = '', onClose } = {}) {
  const panel = h('div', { class: `modal glass ${cls}`, role: 'dialog', 'aria-modal': 'true' }, content);
  const scrim = h('div', { class: 'scrim', onclick: (e) => { if (e.target === scrim) close(); } }, panel);
  overlayRoot.append(scrim);
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  requestAnimationFrame(() => scrim.classList.add('open'));
  function close() {
    document.removeEventListener('keydown', onKey);
    scrim.classList.remove('open');
    scrim.classList.add('closing');
    setTimeout(() => scrim.remove(), 320);
    onClose?.();
  }
  return { close, panel };
}

// ---------------------------------------------------------------------------
// Task drawer
// ---------------------------------------------------------------------------
let drawerClose = null;

export function openTaskDrawer(id) {
  drawerClose?.();
  const s = store.get();
  const task = s.tasks.find((t) => t.id === id);
  if (!task) return;
  const save = (patch) => actions.updateTask(id, patch);

  const due = task.due ? new Date(task.due) : null;
  const dateIn = h('input', { type: 'date', class: 'field', value: due ? dayKey(due) : '' });
  const timeIn = h('input', { type: 'time', class: 'field', value: due && task.hasTime ? `${pad2(due.getHours())}:${pad2(due.getMinutes())}` : '' });
  const syncDue = () => {
    if (!dateIn.value) { save({ due: null, hasTime: false }); return; }
    const [y, m, d] = dateIn.value.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    let hasTime = false;
    if (timeIn.value) { const [hh, mm] = timeIn.value.split(':').map(Number); dt.setHours(hh, mm); hasTime = true; }
    save({ due: dt.getTime(), hasTime, remindedAt: 0 });
  };
  dateIn.addEventListener('change', syncDue);
  timeIn.addEventListener('change', () => { if (!dateIn.value) dateIn.value = dayKey(); syncDue(); });

  const subList = h('div', { class: 'subtasks' });
  function renderSubs() {
    const t = store.get().tasks.find((x) => x.id === id);
    if (!t) return;
    subList.replaceChildren(...t.subtasks.map((st) => h('div', { class: 'subtask' + (st.done ? ' done' : '') },
      h('button', { class: 'mini-check' + (st.done ? ' on' : ''), 'aria-label': 'Toggle subtask', onclick: () => {
        store.update((s2) => { const x = s2.tasks.find((y) => y.id === id).subtasks.find((y) => y.id === st.id); x.done = !x.done; }, 'tasks');
        renderSubs();
      } }, icon('check')),
      h('input', { class: 'subtask-in', value: st.title, oninput: (e) => {
        store.update((s2) => { s2.tasks.find((y) => y.id === id).subtasks.find((y) => y.id === st.id).title = e.target.value; }, 'tasks');
      } }),
      h('button', { class: 'icon-btn', 'aria-label': 'Remove subtask', onclick: () => {
        store.update((s2) => { const tt = s2.tasks.find((y) => y.id === id); tt.subtasks = tt.subtasks.filter((y) => y.id !== st.id); }, 'tasks');
        renderSubs();
      } }, icon('x')))));
  }
  renderSubs();
  const subIn = h('input', { class: 'field', placeholder: 'Add a step and press Enter', onkeydown: (e) => {
    if (e.key !== 'Enter' || !e.target.value.trim()) return;
    const title = e.target.value.trim();
    e.target.value = '';
    store.update((s2) => { s2.tasks.find((y) => y.id === id).subtasks.push({ id: uid(), title, done: false }); }, 'tasks');
    renderSubs();
  } });

  const panel = h('aside', { class: 'drawer glass', role: 'dialog', 'aria-label': 'Task details' },
    h('div', { class: 'drawer-head' },
      h('span', { class: 'eyebrow', text: 'Task details' }),
      h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => close() }, icon('x'))),
    h('textarea', { class: 'drawer-title', rows: 2, value: task.title, oninput: (e) => save({ title: e.target.value }) }),
    h('label', { class: 'form-row' }, h('span', { text: 'List' }),
      h('select', { class: 'field', onchange: (e) => save({ listId: e.target.value }) },
        s.lists.map((l) => h('option', { value: l.id, selected: l.id === task.listId }, `${l.emoji} ${l.name}`)))),
    h('div', { class: 'form-row' }, h('span', { text: 'Due' }), h('div', { class: 'row-inline' }, dateIn, timeIn,
      h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { dateIn.value = ''; timeIn.value = ''; syncDue(); } }, 'Clear'))),
    h('div', { class: 'form-row' }, h('span', { text: 'Priority' }),
      segmented([['0', 'None'], ['1', 'Low'], ['2', 'Medium'], ['3', 'High']], String(task.priority), (v) => save({ priority: Number(v) }), 'prio-seg')),
    h('label', { class: 'form-row' }, h('span', { text: 'Repeat' }),
      h('select', { class: 'field', onchange: (e) => save({ repeat: e.target.value }) },
        [['none', 'Does not repeat'], ['daily', 'Every day'], ['weekly', 'Every week'], ['monthly', 'Every month']]
          .map(([v, l]) => h('option', { value: v, selected: v === task.repeat }, l)))),
    h('div', { class: 'form-row' }, h('span', { text: 'Remind me when due' }), switchEl(task.remind, (v) => save({ remind: v }), 'Remind me')),
    h('label', { class: 'form-row' }, h('span', { text: 'Tags' }),
      h('input', { class: 'field', value: task.tags.join(', '), placeholder: 'health, errands', oninput: (e) => save({
        tags: e.target.value.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)
      }) })),
    h('div', { class: 'form-block' }, h('span', { class: 'form-label', text: 'Steps' }), subList, subIn),
    h('div', { class: 'form-block' }, h('span', { class: 'form-label', text: 'Notes' }),
      h('textarea', { class: 'field notes', rows: 5, value: task.notes, placeholder: 'Anything worth remembering…', oninput: (e) => save({ notes: e.target.value }) })),
    h('div', { class: 'drawer-foot' },
      h('span', { class: 'muted small', text: 'Created ' + new Date(task.createdAt).toLocaleDateString() }),
      h('button', { class: 'btn btn-danger btn-sm', onclick: () => { close(); deleteWithUndo(id); } }, icon('trash'), 'Delete'))
  );
  const scrim = h('div', { class: 'drawer-scrim', onclick: () => close() });
  overlayRoot.append(scrim, panel);
  requestAnimationFrame(() => { panel.classList.add('open'); scrim.classList.add('open'); });
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  function close() {
    document.removeEventListener('keydown', onKey);
    panel.classList.remove('open');
    scrim.classList.remove('open');
    setTimeout(() => { panel.remove(); scrim.remove(); }, 380);
    drawerClose = null;
  }
  drawerClose = close;
}

export function deleteWithUndo(id) {
  const removed = actions.deleteTask(id);
  if (!removed) return;
  toast({ emoji: '🗑️', title: 'Task deleted', text: removed.title, actions: [{ label: 'Undo', primary: true, onClick: () => actions.restoreTask(removed) }], timeout: 6000 });
}

// ---------------------------------------------------------------------------
// Command palette
// ---------------------------------------------------------------------------
export function openPalette({ navigate, onAdd }) {
  if (document.querySelector('.palette')) return;
  const input = h('input', { class: 'palette-in', placeholder: 'Type a command, search tasks, or add a task…', 'aria-label': 'Command' });
  const list = h('div', { class: 'palette-list', role: 'listbox' });
  const m = modal(h('div', { class: 'palette' }, h('div', { class: 'palette-top' }, icon('search'), input, h('kbd', {}, 'Esc')), list), { cls: 'palette-modal' });
  let items = [], sel = 0;

  const NAV = [
    ['home', '🏠', 'Go to Home'], ['tasks', '✅', 'Go to Tasks'], ['reminders', '🔔', 'Go to Reminders'],
    ['habits', '🔥', 'Go to Habits'], ['focus', '⏱️', 'Start a focus session']
  ];
  function compute() {
    const q = input.value.trim().toLowerCase();
    const s = store.get();
    items = [];
    if (q) {
      const parsed = parseQuickAdd(input.value, s.lists);
      if (parsed.title) items.push({ emoji: '➕', label: `Add task “${parsed.title}”`, hint: dueInfo({ ...parsed, done: false })?.label || '', run: () => onAdd(input.value) });
    }
    for (const [route, emoji, label] of NAV) if (!q || label.toLowerCase().includes(q)) items.push({ emoji, label, hint: 'Page', run: () => navigate(route) });
    if (q) {
      for (const t of s.tasks.filter((x) => x.title.toLowerCase().includes(q)).slice(0, 6)) {
        items.push({ emoji: t.done ? '☑️' : '⬜', label: t.title, hint: 'Task', run: () => { navigate('tasks'); setTimeout(() => openTaskDrawer(t.id), 250); } });
      }
    }
    sel = Math.min(sel, Math.max(0, items.length - 1));
    list.replaceChildren(...items.map((it, i) => h('button', {
      class: 'palette-item' + (i === sel ? ' sel' : ''), role: 'option', style: { '--i': i },
      onclick: () => { it.run(); m.close(); }, onmouseenter: () => { sel = i; paint(); }
    }, h('span', { class: 'pi-emoji' }, it.emoji), h('span', { class: 'pi-label', text: it.label }), h('span', { class: 'pi-hint', text: it.hint }))));
  }
  function paint() { [...list.children].forEach((c, i) => c.classList.toggle('sel', i === sel)); }
  input.addEventListener('input', () => { sel = 0; compute(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { sel = (sel + 1) % Math.max(1, items.length); paint(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { sel = (sel - 1 + items.length) % Math.max(1, items.length); paint(); e.preventDefault(); }
    if (e.key === 'Enter' && items[sel]) { items[sel].run(); m.close(); }
  });
  compute();
  setTimeout(() => input.focus(), 30);
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
export function openSettings({ onTheme, onQuality, account, onName, onSignOut, onDeleteAccount }) {
  const s = store.get();
  const set = (fn) => store.update(fn, 'settings');
  const notifState = h('span', { class: 'muted small' });
  const paintNotif = () => {
    notifState.textContent = !('Notification' in window) ? 'Not supported in this browser'
      : Notification.permission === 'granted' ? 'Allowed' : Notification.permission === 'denied' ? 'Blocked in browser settings' : 'Not asked yet';
  };
  paintNotif();

  const fileIn = h('input', { type: 'file', accept: 'application/json', hidden: true, onchange: async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      store.replace(JSON.parse(await f.text()));
      toast({ emoji: '📦', title: 'Backup restored' });
      m.close();
    } catch { toast({ emoji: '⚠️', title: 'That file could not be read', tone: 'warn' }); }
  } });

  const num = (val, min, max, fn) => h('input', { type: 'number', class: 'field num', min, max, value: val, onchange: (e) => {
    const v = Math.min(max, Math.max(min, Math.round(Number(e.target.value) || min)));
    e.target.value = v;
    set((st) => fn(st, v));
  } });

  const m = modal(h('div', { class: 'settings' },
    h('div', { class: 'modal-head' }, h('h2', { text: 'Settings' }), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => m.close() }, icon('x'))),
    h('label', { class: 'form-row' }, h('span', { text: 'Your name' }),
      h('input', { class: 'field', value: s.user.name, placeholder: 'What should the penguin call you?', oninput: (e) => { set((st) => { st.user.name = e.target.value.slice(0, 30); }); onName?.(e.target.value.slice(0, 30)); } })),
    h('div', { class: 'form-row' }, h('span', { text: 'Scene' }),
      segmented([['night', '🌌 Aurora night'], ['day', '☀️ Polar day']], s.settings.theme, (v) => { set((st) => { st.settings.theme = v; }); onTheme(v); })),
    h('div', { class: 'form-row' }, h('span', { text: '3D quality' }),
      segmented([['high', 'High'], ['low', 'Battery saver'], ['off', 'Off']], s.settings.quality, (v) => { set((st) => { st.settings.quality = v; }); onQuality(v); })),
    h('div', { class: 'form-row' }, h('span', { text: 'Sounds' }), switchEl(s.settings.sound, (v) => set((st) => { st.settings.sound = v; }), 'Sounds')),
    window.penguinApp?.embedded ? null : h('div', { class: 'form-row' }, h('span', {}, 'Desktop notifications', h('br'), notifState),
      switchEl(s.settings.notifications, async (v) => {
        if (v) await askNotificationPermission();
        paintNotif();
        set((st) => { st.settings.notifications = v; });
      }, 'Desktop notifications')),
    h('div', { class: 'form-row' }, h('span', { text: 'Focus / short / long break (min)' }),
      h('div', { class: 'row-inline' },
        num(s.settings.focus.work, 1, 180, (st, v) => { st.settings.focus.work = v; }),
        num(s.settings.focus.short, 1, 60, (st, v) => { st.settings.focus.short = v; }),
        num(s.settings.focus.long, 1, 90, (st, v) => { st.settings.focus.long = v; }))),
    account ? accountSection(account, onSignOut, onDeleteAccount) : null,
    h('div', { class: 'modal-foot' },
      h('button', { class: 'btn btn-ghost btn-sm', onclick: () => {
        const blob = new Blob([store.export()], { type: 'application/json' });
        const a = h('a', { href: URL.createObjectURL(blob), download: `penguin-buddy-backup-${dayKey()}.json` });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      } }, icon('download'), 'Export backup'),
      h('button', { class: 'btn btn-ghost btn-sm', onclick: () => fileIn.click() }, icon('upload'), 'Import backup'),
      fileIn,
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn btn-danger btn-sm', onclick: () => {
        if (!confirm('Erase all tasks, reminders and habits and start fresh?')) return;
        store.reset();
        m.close();
        toast({ emoji: '🧊', title: 'Fresh start', text: 'Everything has been reset.' });
      } }, icon('trash'), 'Reset everything'))
  ), { cls: 'settings-modal' });
}

// Signed-in account: sign out, or delete the account after re-entering the password.
function accountSection(account, onSignOut, onDeleteAccount) {
  const err = h('div', { class: 'form-error', role: 'alert' });
  const pw = h('input', { class: 'field', type: 'password', placeholder: 'Your password', autocomplete: 'current-password', 'aria-label': 'Password to confirm' });
  const confirmBox = h('form', { class: 'danger-zone', hidden: true, onsubmit: async (e) => {
    e.preventDefault();
    err.textContent = '';
    if (!(await onDeleteAccount(pw.value))) { err.textContent = 'That password is not right.'; pw.select(); }
  } },
    h('p', { class: 'small', text: 'This deletes your account and all of its tasks, reminders and habits from this device. It cannot be undone.' }),
    h('div', { class: 'row-inline' }, pw, h('button', { class: 'btn btn-danger btn-sm', type: 'submit' }, 'Delete forever')),
    err);
  return h('div', { class: 'account-box' },
    h('div', { class: 'row-inline' },
      h('span', { class: 'avatar', text: (account.name || '?').trim().charAt(0).toUpperCase() }),
      h('div', { class: 'account-meta' }, h('strong', { text: account.name }), h('span', { class: 'muted small', text: account.email })),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn btn-ghost btn-sm', onclick: onSignOut }, icon('logout', 'icon xs'), 'Sign out'),
      h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { confirmBox.hidden = !confirmBox.hidden; if (!confirmBox.hidden) pw.focus(); } }, 'Delete account')),
    confirmBox);
}
