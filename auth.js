// Staff authentication: password from the environment (never committed), random session token in an
// HttpOnly + SameSite=Strict cookie, constant-time comparison, and a limit on failed logins.
import crypto from 'node:crypto';

const SESSION_MS = 2 * 60 * 60 * 1000;
const MAX_FAILS = 5;
const WINDOW_MS = 5 * 60 * 1000;

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();

export function createAuth(password) {
  const sessions = new Map(); // token -> expiry time
  const fails = new Map();    // ip -> { count, resetAt }

  const cookieToken = (req) => {
    const m = /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '');
    return m ? m[1] : null;
  };
  const isStaff = (req) => {
    const t = cookieToken(req);
    const exp = t && sessions.get(t);
    if (!exp) return false;
    if (exp < Date.now()) { sessions.delete(t); return false; }
    return true;
  };

  return {
    isStaff,
    requireStaff(req, res, next) {
      if (isStaff(req)) return next();
      res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Staff login required.' } });
    },
    login(req, res) {
      const ip = req.ip;
      const rec = fails.get(ip);
      if (rec && rec.resetAt > Date.now() && rec.count >= MAX_FAILS) {
        res.set('Retry-After', String(Math.ceil((rec.resetAt - Date.now()) / 1000)));
        return res.status(429).json({ error: { code: 'TOO_MANY_ATTEMPTS', message: 'Too many failed logins. Try again later.' } });
      }
      const ok = typeof req.body?.password === 'string' && crypto.timingSafeEqual(sha(req.body.password), sha(password));
      if (!ok) {
        const fresh = !rec || rec.resetAt <= Date.now();
        fails.set(ip, { count: fresh ? 1 : rec.count + 1, resetAt: fresh ? Date.now() + WINDOW_MS : rec.resetAt });
        return res.status(401).json({ error: { code: 'BAD_CREDENTIALS', message: 'Wrong password.' } });
      }
      fails.delete(ip);
      const token = crypto.randomBytes(32).toString('hex');
      sessions.set(token, Date.now() + SESSION_MS);
      res.set('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}`);
      res.json({ ok: true });
    },
    logout(req, res) {
      const t = cookieToken(req);
      if (t) sessions.delete(t);
      res.set('Set-Cookie', 'sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
      res.status(204).end();
    },
  };
}
