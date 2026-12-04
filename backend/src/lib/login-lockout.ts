import { ApiError } from './http';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 10;
const LOCKOUT_MS = 15 * 60 * 1000;

interface Entry {
  failures: number;
  firstFailureAt: number;
  lockedUntil: number;
}

const entries = new Map<string, Entry>();

const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [email, entry] of entries) {
    if (entry.lockedUntil <= now && now - entry.firstFailureAt > WINDOW_MS) {
      entries.delete(email);
    }
  }
}, 60_000);
cleanup.unref();

function normalize(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Blocks repeated failed passwords for one account, regardless of how many IPs
 * the attacker uses. Unknown addresses are tracked too, so the response does
 * not reveal whether an account exists.
 */
export function assertLoginAllowed(email: string): void {
  const key = normalize(email);
  const entry = entries.get(key);
  if (!entry) return;

  const now = Date.now();
  if (entry.lockedUntil > now) {
    const seconds = Math.ceil((entry.lockedUntil - now) / 1000);
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    throw new ApiError(
      429,
      `Too many failed sign-in attempts for this account. Please try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      { retryAfterSeconds: seconds },
    );
  }

  if (now - entry.firstFailureAt > WINDOW_MS) {
    entries.delete(key);
  }
}

export function recordLoginFailure(email: string): void {
  const key = normalize(email);
  const now = Date.now();
  let entry = entries.get(key);

  if (!entry || (entry.lockedUntil <= now && now - entry.firstFailureAt > WINDOW_MS)) {
    entry = { failures: 0, firstFailureAt: now, lockedUntil: 0 };
    entries.set(key, entry);
  }

  entry.failures += 1;
  if (entry.failures >= MAX_FAILURES) {
    entry.lockedUntil = now + LOCKOUT_MS;
  }
}

export function clearLoginFailures(email: string): void {
  entries.delete(normalize(email));
}
