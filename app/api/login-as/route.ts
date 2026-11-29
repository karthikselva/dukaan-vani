import { NextRequest, NextResponse } from 'next/server';
import { ensureUser, loginAs, simulatedLoginAllowed } from '@/lib/auth';
import { cols, isId } from '@/lib/db';

/**
 * Simulated login (dev only). ?user=<id> or ?email=<shop admin email>,
 * plus ?next=/path to land on. Shop admins can be added by email before they
 * have an account, so ?email creates the account on first use.
 */
export async function GET(req: NextRequest) {
  if (!simulatedLoginAllowed()) return NextResponse.json({ error: 'Simulated login is disabled' }, { status: 403 });
  const q = req.nextUrl.searchParams;
  const next = q.get('next')?.startsWith('/') && !q.get('next')!.startsWith('//') ? q.get('next')! : '/';
  const { users, members } = await cols();

  let userId: string | null = null;
  const id = q.get('user');
  const email = q.get('email');
  if (isId(id)) userId = (await users.findOne({ _id: id }))?._id ?? null;
  else if (email && (await members.findOne({ email: email.toLowerCase() }))) userId = (await ensureUser(email, ''))._id;

  if (!userId) return NextResponse.redirect(new URL('/login?error=Unknown+user', req.url));
  await loginAs(userId);
  return NextResponse.redirect(new URL(next, req.url));
}
