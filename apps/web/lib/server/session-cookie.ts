import 'server-only';

export function sessionCookieSecure(): boolean {
  const flag = process.env['COOKIE_SECURE'];
  if (flag === 'true') return true;
  if (flag === 'false') return false;
  return process.env.NODE_ENV === 'production';
}
