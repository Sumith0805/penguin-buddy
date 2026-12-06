import { prefersReducedMotion } from './util.js';

// ---------------------------------------------------------------------------
// Confetti (2D overlay canvas, physics-based)
// ---------------------------------------------------------------------------
const canvas = document.getElementById('confetti');
const ctx = canvas.getContext('2d');
let parts = [];
let running = false;

function sizeCanvas() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener('resize', sizeCanvas);
sizeCanvas();

const PALETTE = ['#7dd3fc', '#a5f3fc', '#f9a8d4', '#fde68a', '#c4b5fd', '#86efac', '#ffb37a'];

export function confetti(x, y, { count = 70, spread = 1, emoji = null } = {}) {
  if (prefersReducedMotion()) return;
  for (let i = 0; i < count; i++) {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1 * spread;
    const v = 6 + Math.random() * 9;
    parts.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
      w: 5 + Math.random() * 6, h: 8 + Math.random() * 8,
      color: PALETTE[i % PALETTE.length],
      shape: emoji && Math.random() < 0.35 ? 'emoji' : Math.random() < 0.3 ? 'circle' : 'rect',
      emoji, life: 0, max: 90 + Math.random() * 60
    });
  }
  if (!running) { running = true; requestAnimationFrame(tick); }
}

function tick() {
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  parts = parts.filter((p) => p.life < p.max && p.y < innerHeight + 40);
  for (const p of parts) {
    p.life++;
    p.vy += 0.32;
    p.vx *= 0.985;
    p.vy *= 0.985;
    p.x += p.vx;
    p.y += p.vy;
    p.rot += p.vr;
    const fade = 1 - Math.max(0, (p.life - p.max * 0.7) / (p.max * 0.3));
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    if (p.shape === 'emoji') {
      ctx.font = '18px "Segoe UI Emoji", sans-serif';
      ctx.fillText(p.emoji, -9, 6);
    } else if (p.shape === 'circle') {
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = p.color;
      ctx.scale(1, Math.cos(p.life * 0.15)); // tumbling paper
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
    }
    ctx.restore();
  }
  if (parts.length) requestAnimationFrame(tick);
  else { running = false; ctx.clearRect(0, 0, innerWidth, innerHeight); }
}

/** Small radial burst used when ticking a checkbox. */
export function burst(el, color = '#7dd3fc') {
  if (prefersReducedMotion()) return;
  const r = el.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const dot = document.createElement('span');
    dot.className = 'burst-dot';
    dot.style.cssText = `left:${cx}px;top:${cy}px;background:${color}`;
    document.body.append(dot);
    dot.animate([
      { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * 26}px), calc(-50% + ${Math.sin(a) * 26}px)) scale(.2)`, opacity: 0 }
    ], { duration: 520, easing: 'cubic-bezier(.2,.8,.2,1)' }).onfinish = () => dot.remove();
  }
}

// ---------------------------------------------------------------------------
// Number count-up
// ---------------------------------------------------------------------------
export function countUp(el, to, { duration = 900, suffix = '' } = {}) {
  const from = Number(el.dataset.value || 0);
  el.dataset.value = to;
  if (prefersReducedMotion() || from === to) { el.textContent = to + suffix; return; }
  const start = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - start) / duration);
    const e = 1 - Math.pow(1 - p, 4);
    el.textContent = Math.round(from + (to - from) * e) + suffix;
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------------------------------------------------------------------------
// 3D tilt + glare for cards
// ---------------------------------------------------------------------------
export function tilt(el, { max = 9, lift = 6 } = {}) {
  if (prefersReducedMotion()) return el;
  el.classList.add('tilt');
  el.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    el.style.setProperty('--rx', `${(0.5 - y) * max}deg`);
    el.style.setProperty('--ry', `${(x - 0.5) * max}deg`);
    el.style.setProperty('--tz', `${lift}px`);
    el.style.setProperty('--gx', `${x * 100}%`);
    el.style.setProperty('--gy', `${y * 100}%`);
  });
  el.addEventListener('pointerleave', () => {
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--tz', '0px');
  });
  return el;
}

// ---------------------------------------------------------------------------
// Ripple on any .btn
// ---------------------------------------------------------------------------
document.addEventListener('pointerdown', (e) => {
  const btn = e.target.closest('.btn, .chip-btn, .nav-item');
  if (!btn || prefersReducedMotion()) return;
  const r = btn.getBoundingClientRect();
  const s = document.createElement('span');
  s.className = 'ripple';
  const size = Math.max(r.width, r.height) * 2;
  s.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
  btn.append(s);
  s.animate([{ transform: 'scale(0)', opacity: 0.45 }, { transform: 'scale(1)', opacity: 0 }], { duration: 600, easing: 'ease-out' }).onfinish = () => s.remove();
});

// ---------------------------------------------------------------------------
// Split text into letters for staggered entrance
// ---------------------------------------------------------------------------
export function splitText(el, text) {
  el.textContent = '';
  el.setAttribute('aria-label', text);
  // Letters of one word stay together, so a name never breaks across lines.
  let i = 0;
  text.split(/( )/).forEach((part) => {
    if (!part) return;
    const word = document.createElement('span');
    word.className = part === ' ' ? 'char-space' : 'word';
    word.setAttribute('aria-hidden', 'true');
    for (const ch of part) {
      const s = document.createElement('span');
      s.className = 'char';
      s.style.setProperty('--i', i++);
      s.textContent = ch === ' ' ? ' ' : ch;
      word.append(s);
    }
    el.append(word);
  });
  return el;
}

// ---------------------------------------------------------------------------
// Typewriter placeholder rotation
// ---------------------------------------------------------------------------
export function typewriter(input, phrases) {
  if (prefersReducedMotion()) { input.placeholder = phrases[0]; return () => {}; }
  let i = 0, j = 0, deleting = false, timer = 0, alive = true;
  const step = () => {
    if (!alive) return;
    const p = phrases[i];
    if (document.activeElement === input || input.value) { timer = setTimeout(step, 600); return; }
    j += deleting ? -1 : 1;
    input.placeholder = p.slice(0, j) + (deleting ? '' : '▍');
    let delay = deleting ? 22 : 45;
    if (!deleting && j >= p.length) { deleting = true; delay = 1800; input.placeholder = p; }
    else if (deleting && j <= 0) { deleting = false; i = (i + 1) % phrases.length; delay = 300; }
    timer = setTimeout(step, delay);
  };
  step();
  return () => { alive = false; clearTimeout(timer); };
}

// ---------------------------------------------------------------------------
// Sounds (tiny synthesized chimes, no audio files)
// ---------------------------------------------------------------------------
let audio = null;
export function chime(kind = 'done', enabled = true) {
  if (!enabled) return;
  try {
    audio = audio || new AudioContext();
    if (audio.state === 'suspended') audio.resume();
    const t = audio.currentTime;
    const notes = {
      done: [[880, 0], [1320, 0.08]],
      goal: [[660, 0], [880, 0.09], [1320, 0.18], [1760, 0.27]],
      remind: [[988, 0], [1318, 0.14], [988, 0.28]],
      focus: [[523, 0], [659, 0.15], [784, 0.3], [1046, 0.45]],
      tap: [[1400, 0]]
    }[kind] || [[880, 0]];
    for (const [f, d] of notes) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(f, t + d);
      g.gain.setValueAtTime(0.0001, t + d);
      g.gain.exponentialRampToValueAtTime(kind === 'tap' ? 0.05 : 0.13, t + d + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.35);
      o.connect(g).connect(audio.destination);
      o.start(t + d);
      o.stop(t + d + 0.4);
    }
  } catch { /* audio not available */ }
}
