/**
 * Local accounts for Penguin Buddy Planner.
 *
 * The app has no server, so accounts live on this device. Each account gets
 * its own planner data. Passwords are never stored: only a salted
 * PBKDF2-SHA-256 hash is kept.
 */
const ACCOUNTS = 'penguin-buddy.accounts.v1';
const SESSION = 'penguin-buddy.session.v1';
const LEGACY_DATA = 'penguin-buddy.planner.v1';   // data saved before accounts existed
const ITERATIONS = 150000;

export const dataKeyFor = (userId) => `${LEGACY_DATA}:${userId}`;

function readAccounts() {
  try { const a = JSON.parse(localStorage.getItem(ACCOUNTS)); return Array.isArray(a) ? a : []; } catch { return []; }
}
function writeAccounts(list) { localStorage.setItem(ACCOUNTS, JSON.stringify(list)); }

const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function hashPassword(password, saltB64) {
  if (!crypto?.subtle) throw new AuthError('Sign-in needs a secure page. Open the app at http://localhost or over https.');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(saltB64), iterations: ITERATIONS }, key, 256);
  return b64(bits);
}

// Compares two strings without stopping at the first difference.
function sameString(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export class AuthError extends Error {
  constructor(message, field) { super(message); this.field = field; }
}

const normEmail = (e) => String(e || '').trim().toLowerCase();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function passwordStrength(pw) {
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  return Math.min(4, score);   // 0..4
}

export function hasAccounts() { return readAccounts().length > 0; }

export function currentUser() {
  let s = null;
  try { s = JSON.parse(sessionStorage.getItem(SESSION) || localStorage.getItem(SESSION)); } catch { /* none */ }
  if (!s?.userId) return null;
  const u = readAccounts().find((x) => x.id === s.userId);
  return u ? { id: u.id, name: u.name, email: u.email, createdAt: u.createdAt } : null;
}

function startSession(userId, remember) {
  signOut();
  (remember ? localStorage : sessionStorage).setItem(SESSION, JSON.stringify({ userId, at: Date.now() }));
}

export function signOut() {
  localStorage.removeItem(SESSION);
  sessionStorage.removeItem(SESSION);
}

export async function signUp({ name, email, password, remember = true }) {
  name = String(name || '').trim();
  email = normEmail(email);
  if (!name) throw new AuthError('What should the penguin call you?', 'name');
  if (!EMAIL_RE.test(email)) throw new AuthError('That email doesn’t look right.', 'email');
  if (password.length < 8) throw new AuthError('Use at least 8 characters for your password.', 'password');
  const list = readAccounts();
  if (list.some((u) => u.email === email)) throw new AuthError('There’s already an account with that email. Try signing in.', 'email');

  const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
  const user = {
    id: (crypto.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2)),
    name, email, salt, hash: await hashPassword(password, salt), createdAt: Date.now()
  };
  // The first account keeps the planner data made before sign-in existed.
  const legacy = localStorage.getItem(LEGACY_DATA);
  if (!list.length && legacy) {
    try {
      const data = JSON.parse(legacy);
      if (data?.user && !data.user.name) data.user.name = name;
      localStorage.setItem(dataKeyFor(user.id), JSON.stringify(data));
      localStorage.removeItem(LEGACY_DATA);
    } catch { /* start fresh */ }
  }
  writeAccounts([...list, user]);
  startSession(user.id, remember);
  return { id: user.id, name: user.name, email: user.email };
}

// Slow down repeated wrong guesses.
let failures = 0, lockedUntil = 0;

export async function signIn({ email, password, remember = true }) {
  if (Date.now() < lockedUntil) {
    throw new AuthError(`Too many tries. Wait ${Math.ceil((lockedUntil - Date.now()) / 1000)}s and try again.`, 'password');
  }
  email = normEmail(email);
  if (!email || !password) throw new AuthError('Enter your email and password.', !email ? 'email' : 'password');
  const user = readAccounts().find((u) => u.email === email);
  // Hash even when the email is unknown so both cases take the same time.
  const hash = await hashPassword(password, user?.salt || 'AAAAAAAAAAAAAAAAAAAAAA==');
  if (!user || !sameString(hash, user.hash)) {
    failures++;
    if (failures >= 5) { lockedUntil = Date.now() + 30000; failures = 0; }
    throw new AuthError('Email or password is incorrect.', 'password');
  }
  failures = 0;
  startSession(user.id, remember);
  return { id: user.id, name: user.name, email: user.email };
}

export async function verifyPassword(userId, password) {
  const user = readAccounts().find((u) => u.id === userId);
  if (!user) return false;
  return sameString(await hashPassword(password, user.salt), user.hash);
}

export function renameUser(userId, name) {
  const list = readAccounts();
  const u = list.find((x) => x.id === userId);
  if (u && name.trim()) { u.name = name.trim(); writeAccounts(list); }
}

export function deleteAccount(userId) {
  writeAccounts(readAccounts().filter((u) => u.id !== userId));
  localStorage.removeItem(dataKeyFor(userId));
  signOut();
}
