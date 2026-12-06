// First run inside the app: one short screen, everything pre-filled. Press "Let's go" and the
// penguin is set up for your day: water, lunch, breaks, wrap-up, and early alerts for meetings.
import { h } from './util.js';
import { store, freshReminder } from './store.js';
import { modal, segmented, switchEl } from './ui.js';

const WEEKDAYS = [1, 2, 3, 4, 5];
const ALL = [0, 1, 2, 3, 4, 5, 6];

export function buildDayPlan({ start, end, lunch, water, weekends }) {
  const work = weekends ? ALL : WEEKDAYS;
  return [
    freshReminder({ emoji: '💧', title: 'Drink water', note: 'A few sips now. Your brain runs on water.', type: 'interval', every: water, from: start, to: end, days: ALL }),
    freshReminder({ emoji: '🍽️', title: 'Lunch time', note: 'Step away from the screen and eat something good.', type: 'daily', at: lunch, days: ALL }),
    freshReminder({ emoji: '🧘', title: 'Stretch & rest your eyes', note: 'Stand up, stretch, and look far away for 20 seconds.', type: 'interval', every: 60, from: addMin(start, 60), to: end, days: work }),
    freshReminder({ emoji: '🌇', title: 'Wrap up work', note: 'Write down tomorrow’s first task, then call it a day.', type: 'daily', at: end, days: work }),
    freshReminder({ emoji: '😴', title: 'Wind down for bed', note: 'Screens off soon. Good sleep makes tomorrow easier.', type: 'daily', at: '23:00', days: ALL })
  ];
}

function addMin(hhmm, m) {
  const [h0, m0] = hhmm.split(':').map(Number);
  const t = Math.min(23 * 60 + 59, h0 * 60 + m0 + m);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

export function runOnboarding({ onDone, petName = 'Penny' } = {}) {
  const st = store.get();
  const v = { name: st.user.name || '', start: '09:00', end: '18:00', lunch: '13:00', water: 45, weekends: false };
  const time = (key, label) => h('label', { class: 'ob-time' }, h('span', { class: 'muted small', text: label }),
    h('input', { type: 'time', class: 'field', value: v[key], required: true, oninput: (e) => { v[key] = e.target.value || v[key]; } }));
  const nameIn = h('input', { class: 'field', value: v.name, maxlength: 30, placeholder: 'Your first name', autocomplete: 'given-name', oninput: (e) => { v.name = e.target.value; } });

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    store.update((s) => {
      if (v.name.trim()) s.user.name = v.name.trim().slice(0, 30);
      s.reminders = buildDayPlan(v);
      s.onboarded = true;
    }, 'all');
    onDone?.(v);
  };

  const form = h('form', { class: 'onboarding', onsubmit: (e) => { e.preventDefault(); m.close(); } },
    h('div', { class: 'ob-hero' },
      h('div', { class: 'ob-penguin', 'aria-hidden': 'true', text: '🐧' }),
      h('div', {}, h('h2', { text: `Hi! I’m ${petName}.` }),
        h('p', { class: 'muted', text: 'I live on your desktop and make sure you don’t miss meals, water, meetings or calls. Three quick questions and I’m ready.' }))),
    h('label', { class: 'form-row' }, h('span', { text: 'What should I call you?' }), nameIn),
    h('div', { class: 'form-row' }, h('span', { text: 'When do you usually work?' }),
      h('div', { class: 'row-inline' }, time('start', 'From'), time('end', 'To'))),
    h('div', { class: 'form-row' }, h('span', {}, 'Work weekends too?'), switchEl(false, (x) => { v.weekends = x; }, 'Work weekends too')),
    h('div', { class: 'form-row' }, h('span', { text: 'Lunch around' }), time('lunch', 'Time')),
    h('div', { class: 'form-row' }, h('span', { text: 'Water reminder every' }),
      segmented([['30', '30 min'], ['45', '45 min'], ['60', '1 hour'], ['90', '1.5 h']], String(v.water), (x) => { v.water = Number(x); })),
    h('div', { class: 'ob-note muted small' },
      '📞 Meetings and calls get a heads-up 10 minutes early: just add them like “Team call tomorrow 10am”, or connect your calendar on the ',
      h('b', { text: 'Penguin' }), ' page. You can change everything later.'),
    h('div', { class: 'modal-foot' }, h('span', { class: 'spacer' }),
      h('button', { class: 'btn btn-primary', type: 'submit' }, 'Let’s go 🐧')));

  const m = modal(form, { cls: 'onboarding-modal', onClose: finish });
  setTimeout(() => nameIn.focus(), 350);
  return m;
}
