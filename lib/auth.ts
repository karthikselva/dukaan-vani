import 'server-only';
import { createHmac, timingSafeEqual } from 'crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cols, isId, newId, now } from './db';
import type { User } from './types';

/**
 * Session: a cookie holding the user id, HMAC-signed with SESSION_SECRET.
 * Login is simulated for now (pick a persona on /login); replace with Google
 * sign-in (as in my-nextjs-demo) before production.
 */
const COOKIE = 'dv_session';

function secret() {
  const s = process.env.SESSION_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === 'production') throw new Error('SESSION_SECRET is not set');
  return 'dukaan-vani-local-dev-only';
}

const sign = (value: string) => createHmac('sha256', secret()).update(value).digest('base64url');

async function setSession(userId: string) {
  (await cookies()).set(COOKIE, `${userId}.${sign(userId)}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });
}

export async function clearSession() {
  (await cookies()).delete(COOKIE);
}

export async function currentUser(): Promise<User | null> {
  const raw = (await cookies()).get(COOKIE)?.value;
  const [id, sig] = raw?.split('.') ?? [];
  if (!isId(id) || !sig) return null;
  const expected = Buffer.from(sign(id));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  return (await cols()).users.findOne({ _id: id });
}

export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect('/login');
  return user;
}

export async function requireSuperAdmin(): Promise<User> {
  const user = await requireUser();
  if (!user.isSuperAdmin) redirect('/');
  return user;
}

/** Super admins can open any shop; everyone else must be on its member list. */
export async function canManageShop(user: User, shopId: string) {
  if (user.isSuperAdmin) return true;
  return Boolean(await (await cols()).members.findOne({ shopId, email: user.email }));
}

export async function requireShopAdmin(shopId: string): Promise<User> {
  const user = await requireUser();
  if (!isId(shopId) || !(await canManageShop(user, shopId))) redirect('/shops');
  return user;
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** Finds or creates the user for an email (used by simulated login and shop onboarding). */
export async function ensureUser(emailRaw: string, nameRaw: string, isSuperAdmin = false): Promise<User> {
  const email = normalizeEmail(emailRaw);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email');
  const { users } = await cols();
  const existing = await users.findOne({ email });
  if (existing) return existing;
  const user: User = { _id: newId(), email, name: nameRaw.trim() || email.split('@')[0], isSuperAdmin, createdAt: now() };
  await users.insertOne(user);
  return user;
}

/**
 * "Simulate login as" replaces real sign-in for now. Off in production
 * builds unless ALLOW_SIMULATED_LOGIN=true.
 */
export function simulatedLoginAllowed() {
  return process.env.NODE_ENV !== 'production' || process.env.ALLOW_SIMULATED_LOGIN === 'true';
}

export async function loginAs(userId: string) {
  if (!simulatedLoginAllowed()) throw new Error('Simulated login is disabled');
  await setSession(userId);
}
