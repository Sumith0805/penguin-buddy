import { h, icon, pad2, dayKey, fmtTime } from '../util.js';
import { store } from '../store.js';
import { segmented } from '../ui.js';

const MODES = [['work', 'Focus'], ['short', 'Short break'], ['long', 'Long break']];
const LINES = {
  work: ['Deep breath. One thing at a time.', 'Phone face down. You’ve got this.', 'The penguin is studying with you. 📚'],
  short: ['Stretch, sip some water, look outside.', 'Stand up and wiggle a little. 🐧'],
  long: ['Great work! Take a real break.', 'Walk around, grab a snack, rest your eyes.']
};

export function focusView(root, ctx) {
  const F = ctx.focus;
  const size = 300, stroke = 10, r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const fg = h('svg:circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: 'url(#focusGrad)', 'stroke-width': stroke, 'stroke-linecap': 'round', 'stroke-dasharray': c, class: 'focus-fg' });
  const knob = h('svg:circle', { r: 9, fill: '#fff', class: 'focus-knob' });
  const svg = h('svg:svg', { viewBox: `0 0 ${size} ${size}`, class: 'focus-svg' },
    h('svg:defs', {}, h('svg:linearGradient', { id: 'focusGrad', x1: 0, y1: 0, x2: 1, y2: 1 },
      h('svg:stop', { offset: '0%', 'stop-color': '#7dd3fc' }), h('svg:stop', { offset: '55%', 'stop-color': '#a78bfa' }), h('svg:stop', { offset: '100%', 'stop-color': '#f9a8d4' }))),
    h('svg:circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: 'var(--ring-bg)', 'stroke-width': stroke }),
    // tick marks around the dial
    ...[...Array(60)].map((_, i) => {
      const a = (i / 60) * Math.PI * 2 - Math.PI / 2, r1 = r - 20, r2 = r - (i % 5 ? 25 : 31);
      return h('svg:line', { x1: size / 2 + Math.cos(a) * r1, y1: size / 2 + Math.sin(a) * r1, x2: size / 2 + Math.cos(a) * r2, y2: size / 2 + Math.sin(a) * r2, class: 'tick' + (i % 5 ? '' : ' major') });
    }),
    fg, knob);

  const time = h('div', { class: 'focus-time' });
  const label = h('div', { class: 'focus-label' });
  const playBtn = h('button', { class: 'btn btn-primary round huge', 'aria-label': 'Start or pause', onclick: () => (store.get().focus.running ? F.pause() : F.start()) });
  const seg = segmented(MODES, store.get().focus.mode, (m) => F.setMode(m), 'focus-seg');
  // Free-text intention, with open tasks offered as suggestions.
  const listId = 'focus-suggest';
  const suggest = h('datalist', { id: listId });
  let intentTimer = 0;
  const intentIn = h('input', {
    class: 'lf-input', list: listId, maxlength: 120, autocomplete: 'off', value: store.get().focus.intent,
    placeholder: 'What do you want to focus on?', 'aria-label': 'What do you want to focus on?',
    oninput: (e) => { clearTimeout(intentTimer); intentTimer = setTimeout(() => F.setIntent(e.target.value), 250); paintIntent(e.target.value); },
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); F.setIntent(intentIn.value); intentIn.blur(); if (!store.get().focus.running) F.start(); } }
  });
  const clearBtn = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Clear', onclick: () => { intentIn.value = ''; F.setIntent(''); paintIntent(''); intentIn.focus(); } }, icon('x'));
  const intentBox = h('label', { class: 'login-field focus-intent' }, icon('edit', 'icon lf-icon'), intentIn, clearBtn, suggest);
  const linked = h('div', { class: 'intent-linked muted small' });
  const quick = h('div', { class: 'intent-chips' });
  const log = h('div', { class: 'focus-log' });
  const sessions = h('div', { class: 'sessions' });
  const today = h('div', { class: 'focus-today' });
  const line = h('p', { class: 'focus-line' });

  root.append(h('div', { class: 'page focus-page' },
    h('div', { class: 'focus-card glass rise', style: { '--i': 0 } },
      seg,
      h('div', { class: 'dial' }, svg, h('div', { class: 'dial-center' }, label, time, line)),
      h('div', { class: 'focus-controls' },
        h('button', { class: 'btn btn-ghost round', 'aria-label': 'Reset', title: 'Reset', onclick: () => F.reset() }, icon('reset')),
        playBtn,
        h('button', { class: 'btn btn-ghost round', 'aria-label': 'Skip', title: 'Skip to next', onclick: () => F.skip() }, icon('chevron'))),
      h('div', { class: 'focus-task' }, h('span', { class: 'muted small', text: 'Working on' }), intentBox, linked, quick),
      h('div', { class: 'focus-meta' }, sessions, today),
      log)));

  // Show the intention in the middle of the dial, or an encouraging line.
  let idleLine = '';
  function paintIntent(text) {
    const t = (text ?? store.get().focus.intent).trim();
    line.textContent = t ? `🎯 ${t}` : idleLine;
    line.classList.toggle('has-intent', !!t);
    clearBtn.hidden = !t;
    const f = store.get().focus;
    linked.textContent = f.taskId && t ? '✓ Linked to your task, you can tick it off when the session ends' : '';
  }

  let lastMode = null;
  function paintStatic() {
    const st = store.get();
    const f = st.focus;
    seg.set(f.mode);
    const open = st.tasks.filter((t) => !t.done);
    suggest.replaceChildren(...open.map((t) => h('option', { value: t.title })));
    const todays = open.filter((t) => t.due && t.due <= new Date().setHours(23, 59, 59, 999)).slice(0, 3);
    quick.replaceChildren(...todays.map((t) => h('button', { type: 'button', class: 'chip-btn', onclick: () => { intentIn.value = t.title; F.setIntent(t.title); paintIntent(t.title); } }, t.title.length > 34 ? t.title.slice(0, 33) + '…' : t.title)));
    if (document.activeElement !== intentIn && intentIn.value !== f.intent) intentIn.value = f.intent;
    const k = dayKey();
    const done = st.focusLog.filter((x) => dayKey(new Date(x.at)) === k).slice(0, 4);
    log.replaceChildren(...(done.length ? [h('div', { class: 'section-label', text: 'Today’s sessions' }),
      ...done.map((x) => h('div', { class: 'log-item' }, h('span', { class: 'log-min', text: `${x.minutes}m` }),
        h('span', { class: 'log-what', text: x.intent || 'Focus session' }), h('span', { class: 'muted small', text: fmtTime(new Date(x.at)) })))] : []));
    const every = st.settings.focus.longEvery;
    sessions.replaceChildren(h('span', { class: 'muted small', text: 'Sessions' }),
      ...[...Array(every)].map((_, i) => h('i', { class: 'sess' + (i < f.sessions % every || (f.sessions && f.sessions % every === 0 && f.mode === 'long') ? ' on' : '') })));
    today.textContent = `${st.stats.focus[dayKey()] || 0} min focused today`;
    if (f.mode !== lastMode) {
      lastMode = f.mode;
      const opts = LINES[f.mode];
      idleLine = opts[Math.floor(Math.random() * opts.length)];
      label.textContent = MODES.find((m) => m[0] === f.mode)[1];
      document.body.dataset.focusMode = f.mode;
    }
    if (document.activeElement !== intentIn) paintIntent();
  }

  let raf = 0;
  function frame() {
    const st = store.get();
    const f = st.focus;
    const total = F.total(f.mode);
    const left = F.remaining();
    const p = 1 - left / total;
    fg.style.strokeDashoffset = String(c * (1 - p));
    const a = p * Math.PI * 2 - Math.PI / 2;
    knob.setAttribute('cx', size / 2 + Math.cos(a) * r);
    knob.setAttribute('cy', size / 2 + Math.sin(a) * r);
    const secs = Math.ceil(left);
    const txt = `${pad2(Math.floor(secs / 60))}:${pad2(secs % 60)}`;
    if (time.textContent !== txt) time.textContent = txt;
    if (playBtn.dataset.state !== String(f.running)) {
      playBtn.dataset.state = String(f.running);
      playBtn.replaceChildren(icon(f.running ? 'pause' : 'play'));
      playBtn.classList.toggle('running', f.running);
    }
    document.title = f.running ? `${txt} · ${label.textContent}` : 'Penguin Buddy Planner';
  }
  paintStatic();
  frame();
  raf = setInterval(frame, 100);

  return {
    update(topic) { if (topic === 'focus-intent') paintIntent(intentIn.value); else if (topic !== 'tick') paintStatic(); },
    destroy() { clearInterval(raf); clearTimeout(intentTimer); document.title = 'Penguin Buddy Planner'; delete document.body.dataset.focusMode; }
  };
}
