import type { RequestHandler } from 'express';
import { isLocalRequest } from './http';

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

// Drop expired buckets periodically so the map cannot grow without bound.
const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}, 60_000);
cleanup.unref();

export interface RateLimitOptions {
  /** Namespace so different limits never share counters. */
  name: string;
  windowMs: number;
  max: number;
  message?: string;
}

/**
 * Simple fixed-window, in-memory rate limiter keyed by client IP. This is
 * intentionally lightweight: it protects a single API instance from casual
 * abuse without adding another service to operate.
 *
 * Loopback requests without a forwarding header are skipped so local smoke
 * tests and development keep working.
 */
export function rateLimit({ name, windowMs, max, message }: RateLimitOptions): RequestHandler {
  return (req, res, next) => {
    if (isLocalRequest(req)) {
      next();
      return;
    }

    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${name}:${ip}`;
    const now = Date.now();

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;

    const remaining = Math.max(0, max - bucket.count);
    const resetSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));

    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(resetSeconds));

    if (bucket.count > max) {
      res.setHeader('Retry-After', String(resetSeconds));
      res.status(429).json({
        message: message ?? 'Too many requests. Please wait a moment and try again.',
      });
      return;
    }

    next();
  };
}
