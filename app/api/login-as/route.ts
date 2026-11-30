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
  const want = q.get('next') ?? '';
  // Same-site paths only ("//x" and "/\x" would leave the site).
  const next = want.startsWith('/') && !want.startsWith('//') && !want.startsWith('/\\') ? want : '/';
  const { users, members } = await cols();

  let userId: string | null = null;
  const id = q.get('user');
  const email = q.get('email');
  if (isId(id)) userId = (await users.findOne({ _id: id }))?._id ?? null;
  else if (email && (await members.findOne({ email: email.toLowerCase() }))) userId = (await ensureUser(email, ''))._id;

  if (!userId) return redirectTo('/login?error=Unknown+user');
  await loginAs(userId);
  return redirectTo(next);
}

/**
 * Relative Location, so the browser stays on the host it came from. An absolute
 * URL built from req.url used the server's bind address: in Docker that is
 * http://0.0.0.0:3000, where the session cookie (set for localhost or the
 * tunnel domain) isn't sent, so login looped back to /login.
 */
function redirectTo(path: string) {
  return new NextResponse(null, { status: 307, headers: { Location: path } });
}
