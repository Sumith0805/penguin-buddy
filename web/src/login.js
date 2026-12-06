// Login / sign-up screen. The penguin watches you type, covers its eyes
// for the password, and celebrates when you get in.
import { h, icon, icons, prefersReducedMotion, greeting } from './util.js';
import { confetti, splitText, chime } from './fx.js';
import { signIn, signUp, hasAccounts, passwordStrength, AuthError } from './auth.js';

const reduced = prefersReducedMotion();
document.body.dataset.route = 'login';
document.body.classList.add('login-mode');
document.querySelectorAll('[data-icon]').forEach((el) => { el.classList.add('icon'); el.innerHTML = icons[el.dataset.icon] || ''; });

// ---------------------------------------------------------------- 3D backdrop
let scene = null;
const lowEnd = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
import('./scene.js').then(({ createScene }) => {
  scene = createScene(document.getElementById('scene'), { quality: lowEnd ? 'low' : 'high', theme: 'night', reducedMotion: reduced });
  scene.setRoute('login');
  requestAnimationFrame(() => document.body.classList.add('scene-ready'));
  setTimeout(() => { scene?.wave(); say(mode === 'signup' ? 'Hi! I’m your penguin buddy 🐧' : `${greeting()}! Welcome back 🐧`); }, 900);
}).catch(() => document.body.classList.add('no-3d'));

// ---------------------------------------------------------------- speech bubble
const bubble = h('div', { class: 'penguin-bubble', role: 'status' });
document.body.append(bubble);
let bubbleTimer = 0, bubbleRaf = 0;
function follow() {
  bubbleRaf = requestAnimationFrame(follow);
  const p = scene?.headScreenPos();
  if (!p || !p.visible || innerWidth < 860) { bubble.style.opacity = '0'; return; }
  bubble.style.opacity = '';
  bubble.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
}
function say(text, ms = 3200) {
  if (!scene) return;
  bubble.textContent = text;
  bubble.classList.add('show');
  cancelAnimationFrame(bubbleRaf);
  follow();
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => { bubble.classList.remove('show'); setTimeout(() => cancelAnimationFrame(bubbleRaf), 500); }, ms);
}

// ---------------------------------------------------------------- form
let mode = hasAccounts() ? 'signin' : 'signup';
let showPw = false, busy = false;

const title = h('h1', { class: 'login-title' });
const sub = h('p', { class: 'login-sub' });
const tabs = h('div', { class: 'segmented login-tabs', role: 'radiogroup', 'aria-label': 'Sign in or create account' });
const pill = h('span', { class: 'seg-pill' });
const tabBtns = [['signin', 'Sign in'], ['signup', 'Create account']].map(([v, label]) =>
  h('button', { type: 'button', class: 'seg-btn', role: 'radio', dataset: { v }, onclick: () => setMode(v) }, label));
tabs.append(pill, ...tabBtns);

const field = (iconName, input, extra = null) => h('label', { class: 'login-field' }, icon(iconName, 'icon lf-icon'), input, extra);
const nameIn = h('input', { class: 'lf-input', name: 'name', autocomplete: 'name', placeholder: 'Your name', maxlength: 30, 'aria-label': 'Your name' });
const emailIn = h('input', { class: 'lf-input', name: 'email', type: 'email', autocomplete: 'email', placeholder: 'Email', 'aria-label': 'Email', spellcheck: 'false' });
const pwIn = h('input', { class: 'lf-input', name: 'password', type: 'password', placeholder: 'Password', 'aria-label': 'Password' });
const eyeBtn = h('button', { type: 'button', class: 'icon-btn lf-eye', 'aria-label': 'Show password', onclick: () => {
  showPw = !showPw;
  pwIn.type = showPw ? 'text' : 'password';
  eyeBtn.setAttribute('aria-label', showPw ? 'Hide password' : 'Show password');
  eyeBtn.replaceChildren(icon(showPw ? 'eyeOff' : 'eye'));
  if (document.activeElement === pwIn || document.activeElement === eyeBtn) scene?.setMood(showPw ? 'peek' : 'shy');
  if (showPw) say('I’ll just peek a tiny bit 👀', 1800);
  pwIn.focus();
} }, icon('eye'));

const nameRow = field('user', nameIn);
const meter = h('div', { class: 'pw-meter', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'));
const meterLabel = h('span', { class: 'pw-label muted small' });
const meterRow = h('div', { class: 'pw-row' }, meter, meterLabel);
const remember = h('input', { type: 'checkbox', checked: true });
const rememberRow = h('label', { class: 'remember' }, remember, h('span', { class: 'tick' }), h('span', { text: 'Keep me signed in' }));
const errorEl = h('div', { class: 'form-error', role: 'alert' });
const submit = h('button', { class: 'btn btn-primary login-submit', type: 'submit' }, h('span', { class: 'ls-label' }), h('span', { class: 'spinner', 'aria-hidden': 'true' }));
const switchLink = h('p', { class: 'login-switch muted' });

const form = h('form', { class: 'login-form', novalidate: true, onsubmit: onSubmit },
  nameRow, field('mail', emailIn), field('lock', pwIn, eyeBtn), meterRow,
  h('div', { class: 'login-row' }, rememberRow), errorEl, submit, switchLink);

const card = h('section', { class: 'login-card glass' },
  h('div', { class: 'login-brand' }, h('span', { class: 'brand-mark', 'aria-hidden': 'true' }), h('span', { class: 'brand-text', html: 'Penguin<b>Buddy</b>' })),
  title, sub, tabs, form,
  h('p', { class: 'login-note muted small', text: 'Your account and planner are stored privately in this browser on this device.' }));

const features = h('ul', { class: 'login-features' },
  ...[['✅', 'Tasks in plain English'], ['⏰', 'Gentle reminders'], ['🔥', 'Habit streaks'], ['⏱️', 'Focus timer']]
    .map(([e, t], i) => h('li', { style: { '--i': i } }, h('span', { text: e }), t)));

const root = h('div', { class: 'login-screen' }, card, features);
document.getElementById('overlay-root').before(root);

function setMode(m) {
  mode = m;
  const up = m === 'signup';
  splitText(title, up ? 'Create your account' : 'Welcome back');
  sub.textContent = up ? 'Plan your day with a little penguin cheering you on.' : 'Sign in to see your tasks, reminders and habits.';
  tabBtns.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === m)));
  requestAnimationFrame(movePill);
  nameRow.hidden = !up;
  meterRow.hidden = !up;
  pwIn.autocomplete = up ? 'new-password' : 'current-password';
  submit.querySelector('.ls-label').textContent = up ? 'Create account' : 'Sign in';
  switchLink.replaceChildren(up ? 'Already have an account? ' : 'New here? ',
    h('button', { type: 'button', class: 'linkish', onclick: () => setMode(up ? 'signin' : 'signup') }, up ? 'Sign in' : 'Create one'));
  clearError();
  (up ? nameIn : emailIn).focus({ preventScroll: true });
}

function movePill() {
  const active = tabBtns.find((b) => b.dataset.v === mode);
  pill.style.width = active.offsetWidth + 'px';
  pill.style.transform = `translateX(${active.offsetLeft}px)`;
}

function paintMeter() {
  const s = pwIn.value ? passwordStrength(pwIn.value) : -1;
  meter.dataset.level = String(s);
  meterLabel.textContent = s < 0 ? 'At least 8 characters' : ['Too weak', 'Weak', 'Okay', 'Good', 'Strong 💪'][s];
}

function clearError() {
  errorEl.textContent = '';
  form.querySelectorAll('.login-field.bad').forEach((f) => f.classList.remove('bad'));
}
function showError(msg, fieldName) {
  errorEl.textContent = msg;
  const input = { name: nameIn, email: emailIn, password: pwIn }[fieldName];
  input?.closest('.login-field').classList.add('bad');
  card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
  scene?.nope();
  say(fieldName === 'password' ? 'Hmm, that didn’t work 🤔' : 'Let’s fix that one ✏️', 2200);
  input?.focus();
}

async function onSubmit(e) {
  e.preventDefault();
  if (busy) return;
  clearError();
  busy = true;
  card.classList.add('busy');
  try {
    const creds = { email: emailIn.value, password: pwIn.value, remember: remember.checked };
    const user = mode === 'signup' ? await signUp({ ...creds, name: nameIn.value }) : await signIn(creds);
    success(user);
  } catch (err) {
    busy = false;
    card.classList.remove('busy');
    if (err instanceof AuthError) showError(err.message, err.field);
    else { console.error(err); showError('Something went wrong. Please try again.'); }
  }
}

function success(user) {
  scene?.setMood('watch');
  scene?.celebrate();
  chime('goal', true);
  say(`Yay, ${user.name.split(' ')[0]}! Let’s go 🎉`, 2000);
  const r = submit.getBoundingClientRect();
  confetti(r.left + r.width / 2, r.top, { count: 120, emoji: '🐧' });
  card.classList.add('done');
  setTimeout(() => { location.hash = '#/home'; location.reload(); }, reduced ? 300 : 1400);
}

// The penguin reacts to what you are typing.
const focusIn = (el, fn) => el.addEventListener('focus', fn);
focusIn(nameIn, () => { scene?.setMood('watch'); say('What should I call you?', 2200); });
focusIn(emailIn, () => { scene?.setMood('watch'); });
focusIn(pwIn, () => { scene?.setMood(showPw ? 'peek' : 'shy'); say(showPw ? 'Peeking… just a little 👀' : 'I’m not looking! 🙈', 1800); });
pwIn.addEventListener('blur', () => setTimeout(() => {
  if (document.activeElement !== pwIn && document.activeElement !== eyeBtn) scene?.setMood('watch');
}, 0));
pwIn.addEventListener('input', () => { paintMeter(); if (errorEl.textContent) clearError(); });
emailIn.addEventListener('input', () => { if (errorEl.textContent) clearError(); });
nameIn.addEventListener('input', () => { if (errorEl.textContent) clearError(); });

paintMeter();
setMode(mode);
addEventListener('resize', movePill);
