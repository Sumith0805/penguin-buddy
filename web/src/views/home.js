import { h, icon, dayKey, addDays, startOfDay, greeting, parseQuickAdd, dueInfo, fmtTime, pick } from '../util.js';
import { store, actions } from '../store.js';
import { nextFire } from '../scheduler.js';
import { taskRow, ring, sparkline, emptyState } from '../components.js';
import { countUp, splitText, typewriter, tilt } from '../fx.js';

const EXAMPLES = [
  'Call mom tomorrow 6pm !high #personal',
  'Pay rent on 1/12 #home',
  'Gym every day 7am',
  'Finish slides friday 3pm !med #work',
  'Buy oat milk tonight #errands'
];
const TIPS = [
  'Click me! 🐧', 'You can drag tasks in a list to reorder them.', 'Press Ctrl+K to do anything quickly.',
  'Tip: type “every day” to make a task repeat.', 'Drink some water! 💧', 'Small steps add up. 🪜', 'I believe in you! 💙'
];

export function homeView(root, ctx) {
  const s = store.get();
  const now = new Date();

  // ---------- hero ----------
  const title = splitText(h('h1', { class: 'hero-title' }), `${greeting(now)}${s.user.name ? ', ' + s.user.name : ''}`);
  const summary = h('p', { class: 'hero-sub rise', style: { '--i': 3 } });
  const preview = h('div', { class: 'qa-preview' });
  const input = h('input', { class: 'qa-input', 'aria-label': 'Quick add a task', autocomplete: 'off' });
  const form = h('form', { class: 'quick-add glass rise', style: { '--i': 4 }, onsubmit: (e) => {
    e.preventDefault();
    if (!input.value.trim()) return;
    ctx.addFromText(input.value, form);
    input.value = '';
    paintPreview();
  } },
  icon('plus', 'icon qa-icon'), input,
  h('button', { class: 'btn btn-primary', type: 'submit' }, 'Add'));
  const stopType = typewriter(input, EXAMPLES);

  function paintPreview() {
    const p = parseQuickAdd(input.value, store.get().lists);
    const chips = [];
    if (input.value.trim()) {
      const d = dueInfo({ ...p, done: false });
      if (d) chips.push(h('span', { class: `chip due ${d.tone} pop` }, icon('calendar', 'icon xs'), d.label));
      if (p.priority) chips.push(h('span', { class: `chip pop prio-chip p${p.priority}` }, icon('flag', 'icon xs'), ['', 'Low', 'Medium', 'High'][p.priority]));
      if (p.listId) { const l = store.get().lists.find((x) => x.id === p.listId); chips.push(h('span', { class: 'chip pop list-chip', style: { '--c': l.color } }, `${l.emoji} ${l.name}`)); }
      if (p.repeat !== 'none') chips.push(h('span', { class: 'chip pop' }, icon('repeat', 'icon xs'), p.repeat));
      p.tags.forEach((t) => chips.push(h('span', { class: 'chip pop tag', text: '#' + t })));
    }
    preview.replaceChildren(...chips);
  }
  input.addEventListener('input', paintPreview);

  const tryRow = h('div', { class: 'try-row rise', style: { '--i': 5 } },
    h('span', { class: 'muted small', text: 'Try:' }),
    EXAMPLES.slice(0, 3).map((ex) => h('button', { class: 'chip-btn', type: 'button', onclick: () => { input.value = ex; paintPreview(); input.focus(); } }, ex)));

  const bubble = h('div', { class: 'penguin-bubble', 'aria-live': 'polite' });
  const stage = h('div', { class: 'hero-stage', title: 'Click the penguin', onclick: (e) => {
    if (ctx.scene?.poke(e.clientX, e.clientY)) { ctx.sound('tap'); say(pick(TIPS.slice(1))); }
  } });

  const hero = h('section', { class: 'hero' },
    h('div', { class: 'hero-copy' },
      h('div', { class: 'eyebrow rise', style: { '--i': 0 }, text: now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }) }),
      title, summary, form, preview, tryRow),
    stage);

  // ---------- stats ----------
  const statEls = {};
  function statTile(key, label, iconName, i, extra) {
    const value = h('span', { class: 'stat-value', text: '0' });
    statEls[key] = { value, extraWrap: h('div', { class: 'stat-extra' }) };
    return tilt(h('div', { class: 'stat glass rise', style: { '--i': 6 + i } },
      h('div', { class: 'stat-head' }, icon(iconName, 'icon stat-icon'), h('span', { text: label })),
      h('div', { class: 'stat-row' }, value, extra ? h('span', { class: 'stat-unit', text: extra }) : null),
      statEls[key].extraWrap));
  }
  const stats = h('section', { class: 'stats' },
    statTile('done', 'Done today', 'check', 0),
    statTile('habits', 'Habits', 'flame', 1, '%'),
    statTile('focus', 'Focus', 'timer', 2, 'min'),
    statTile('streak', 'Streak', 'sparkle', 3, 'days'));

  // ---------- up next + habits ----------
  const upNext = h('div', { class: 'timeline' });
  const habitsWrap = h('div', { class: 'mini-habits' });
  const grid = h('section', { class: 'home-grid' },
    h('div', { class: 'card glass rise', style: { '--i': 10 } },
      h('div', { class: 'card-head' }, h('h3', { text: 'Up next' }), h('a', { class: 'link', href: '#/tasks' }, 'All tasks', icon('chevron', 'icon xs'))),
      upNext),
    h('div', { class: 'card glass rise', style: { '--i': 11 } },
      h('div', { class: 'card-head' }, h('h3', { text: 'Habits today' }), h('a', { class: 'link', href: '#/habits' }, 'Open', icon('chevron', 'icon xs'))),
      habitsWrap));

  root.append(h('div', { class: 'page home' }, hero, stats, grid));
  document.body.append(bubble); // fixed-position; must not sit inside transformed/animated ancestors

  // ---------- painting ----------
  function paint() {
    const st = store.get();
    const today = dayKey();
    const open = st.tasks.filter((t) => !t.done);
    const todayTasks = open.filter((t) => t.due && (dueInfo(t).diffDays <= 0));
    const upcomingRem = st.reminders.map((r) => ({ r, at: nextFire(r) })).filter((x) => x.at && x.at - Date.now() < 86400000);
    summary.textContent = todayTasks.length || upcomingRem.length
      ? `You have ${todayTasks.length} task${todayTasks.length === 1 ? '' : 's'} for today and ${upcomingRem.length} reminder${upcomingRem.length === 1 ? '' : 's'} coming up.`
      : 'Your day is clear. Add something below, or just enjoy the aurora.';

    // stats
    const last7 = [...Array(7)].map((_, i) => st.stats.done[dayKey(addDays(startOfDay(), i - 6))] || 0);
    countUp(statEls.done.value, st.stats.done[today] || 0);
    statEls.done.extraWrap.replaceChildren(sparkline(last7));

    const goals = st.habits.length ? st.habits.reduce((a, hb) => a + Math.min(1, (hb.log[today] || 0) / hb.goal), 0) / st.habits.length : 0;
    countUp(statEls.habits.value, Math.round(goals * 100));
    statEls.habits.extraWrap.replaceChildren(h('div', { class: 'bar' }, h('i', { style: { width: Math.round(goals * 100) + '%' } })));

    const f7 = [...Array(7)].map((_, i) => st.stats.focus[dayKey(addDays(startOfDay(), i - 6))] || 0);
    countUp(statEls.focus.value, st.stats.focus[today] || 0);
    statEls.focus.extraWrap.replaceChildren(sparkline(f7, { color: 'var(--violet)' }));

    let streak = 0;
    let d = startOfDay();
    if (!(st.stats.done[dayKey(d)] > 0)) d = addDays(d, -1);
    while ((st.stats.done[dayKey(d)] || 0) > 0 && streak < 999) { streak++; d = addDays(d, -1); }
    countUp(statEls.streak.value, streak);
    statEls.streak.extraWrap.replaceChildren(h('div', { class: 'dots7' },
      [...Array(7)].map((_, i) => h('i', { class: (st.stats.done[dayKey(addDays(startOfDay(), i - 6))] || 0) > 0 ? 'on' : '' }))));

    // up next: today/overdue tasks + reminders within 24h, sorted by time
    const items = [
      ...todayTasks.map((t) => ({ at: t.due + (t.hasTime ? 0 : 86399000), type: 'task', t })),
      ...upcomingRem.map(({ r, at }) => ({ at, type: 'rem', r }))
    ].sort((a, b) => a.at - b.at).slice(0, 7);
    upNext.replaceChildren(...(items.length ? items.map((it, i) => it.type === 'task'
      ? h('div', { class: 'tl-item', style: { '--i': i } }, h('span', { class: 'tl-dot task' }), taskRow(it.t, ctx, { index: i }))
      : h('div', { class: 'tl-item', style: { '--i': i } }, h('span', { class: 'tl-dot rem' }),
        h('div', { class: 'tl-rem glass-row' }, h('span', { class: 'tl-emoji' }, it.r.emoji),
          h('div', { class: 'task-main' }, h('div', { class: 'task-title', text: it.r.title }),
            h('div', { class: 'task-meta' }, h('span', { class: 'chip due today' }, icon('bell', 'icon xs'), fmtTime(it.at)))))))
      : [emptyState('🧊', 'Nothing due today', 'Add a task above or set a reminder.')]));

    // habits
    habitsWrap.replaceChildren(...st.habits.slice(0, 6).map((hb, i) => {
      const n = hb.log[today] || 0;
      return h('button', { class: 'mini-habit', style: { '--i': i }, title: `Add one: ${hb.name}`, onclick: (e) => ctx.bumpHabit(hb.id, 1, e.currentTarget) },
        ring(n / hb.goal, { size: 58, stroke: 6, color: hb.color, label: h('span', { class: 'ring-emoji' }, hb.emoji) }),
        h('span', { class: 'mh-name', text: hb.name }),
        h('span', { class: 'mh-count', text: `${n}/${hb.goal}` }));
    }));
  }
  paint();

  // ---------- penguin speech bubble follows the 3D head ----------
  let bubbleTimer = 0, raf = 0;
  function say(text, ms = 3800) {
    bubble.textContent = text;
    bubble.classList.add('show');
    clearTimeout(bubbleTimer);
    cancelAnimationFrame(raf);
    follow();
    // Track the head only while the bubble is visible (plus its fade-out).
    bubbleTimer = setTimeout(() => { bubble.classList.remove('show'); setTimeout(() => cancelAnimationFrame(raf), 500); }, ms);
  }
  function follow() {
    raf = requestAnimationFrame(follow);
    if (!ctx.scene) return;
    const p = ctx.scene?.headScreenPos();
    if (!p || !p.visible) { bubble.style.opacity = '0'; return; }
    bubble.style.opacity = '';
    bubble.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
  }
  if (ctx.scene) {
    setTimeout(() => say(s.user.name ? `Hi ${s.user.name}! Click me 🐧` : 'Hi! Click me 🐧'), 1400);
  }

  return {
    update(topic) { if (topic !== 'tick' && topic !== 'settings') paint(); },
    say,
    destroy() { stopType(); cancelAnimationFrame(raf); clearTimeout(bubbleTimer); bubble.remove(); }
  };
}
