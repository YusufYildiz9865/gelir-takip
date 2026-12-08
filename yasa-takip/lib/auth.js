// Şifre özeti (scrypt) ve imzalı oturum anahtarı.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DB_PATH } from './db.js';

const TOKEN_HOURS = 12;

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(pw), salt, 32);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(pw, stored) {
  const [kind, saltHex, hashHex] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !saltHex || !hashHex) return false;
  const hash = crypto.scryptSync(String(pw), Buffer.from(saltHex, 'hex'), 32);
  const expected = Buffer.from(hashHex, 'hex');
  return expected.length === hash.length && crypto.timingSafeEqual(hash, expected);
}

let cachedSecret;
function secret() {
  if (cachedSecret) return cachedSecret;
  if (process.env.AUTH_SECRET) return (cachedSecret = Buffer.from(process.env.AUTH_SECRET));
  // Ortam değişkeni yoksa veritabanının yanında rastgele bir anahtar üretip saklar.
  const file = DB_PATH === ':memory:' ? null : path.join(path.dirname(DB_PATH), '.auth-secret');
  if (file && fs.existsSync(file)) return (cachedSecret = fs.readFileSync(file));
  cachedSecret = crypto.randomBytes(32);
  if (file) fs.writeFileSync(file, cachedSecret, { mode: 0o600 });
  return cachedSecret;
}

const b64 = (b) => Buffer.from(b).toString('base64url');

export function signToken(user) {
  const payload = b64(JSON.stringify({ u: user.username, r: user.role, exp: Date.now() + TOKEN_HOURS * 3600e3 }));
  return `${payload}.${b64(crypto.createHmac('sha256', secret()).update(payload).digest())}`;
}

export function readToken(req) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  const [payload, sig] = token.split('.');
  if (!payload || !sig) throw new HttpError(401, 'Oturum bulunamadı. Lütfen giriş yapın.');
  const expected = b64(crypto.createHmac('sha256', secret()).update(payload).digest());
  const a = Buffer.from(sig), e = Buffer.from(expected);
  if (a.length !== e.length || !crypto.timingSafeEqual(a, e)) throw new HttpError(401, 'Oturum geçersiz.');
  let data;
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch { throw new HttpError(401, 'Oturum geçersiz.'); }
  if (!data.exp || data.exp < Date.now()) throw new HttpError(401, 'Oturum süresi doldu. Lütfen tekrar giriş yapın.');
  return { username: data.u, role: data.r };
}
