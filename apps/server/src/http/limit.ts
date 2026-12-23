import type { IncomingMessage } from 'node:http';

/**
 * A request limiter keyed by who is calling, not by what they claim to be.
 *
 * Sign-in was already limited — by email. That stops somebody guessing one
 * account's password and does nothing about the other two things an open
 * auth endpoint invites: guessing one password across ten thousand emails,
 * and registering accounts in a loop. Each of those is a fresh email every
 * time, so a limit keyed on the email never sees a second attempt, and each
 * one costs this server a full scrypt derivation, which is deliberately the
 * most expensive thing it does.
 *
 * A fixed window rather than a token bucket. The difference matters when a
 * limit has to be fair to a burst; here it only has to make an attack slow,
 * and a counter and a timestamp are easy to be certain about.
 */
export interface RateLimiterOptions {
  /** Requests allowed per window. */
  limit: number;
  windowMs: number;
  now?: () => number;
  /**
   * How many callers to remember.
   *
   * A limiter that remembers everybody is itself the memory-exhaustion attack:
   * send one request each from a million addresses. Past this, the oldest
   * windows are dropped — which lets a very distributed attacker through, and
   * that attacker was never going to be stopped by a per-address limit anyway.
   */
  maxKeys?: number;
}

export class RateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  private readonly maxKeys: number;

  constructor(options: RateLimiterOptions) {
    this.limit = options.limit;
    this.windowMs = options.windowMs;
    this.now = options.now ?? Date.now;
    this.maxKeys = options.maxKeys ?? 50_000;
  }

  /** Count a request. Returns the seconds to wait when it is one too many. */
  take(key: string): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
    const now = this.now();
    const held = this.windows.get(key);

    if (!held || held.resetAt <= now) {
      if (!held && this.windows.size >= this.maxKeys) this.evict(now);
      this.windows.set(key, { count: 1, resetAt: now + this.windowMs });
      return { allowed: true };
    }

    held.count += 1;
    if (held.count <= this.limit) return { allowed: true };
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((held.resetAt - now) / 1000)) };
  }

  get size(): number {
    return this.windows.size;
  }

  /** Expired windows first; if none have expired, the oldest tenth. */
  private evict(now: number): void {
    for (const [key, window] of this.windows) {
      if (window.resetAt <= now) this.windows.delete(key);
    }
    if (this.windows.size < this.maxKeys) return;

    let drop = Math.ceil(this.maxKeys / 10);
    for (const key of this.windows.keys()) {
      if (drop <= 0) break;
      this.windows.delete(key);
      drop -= 1;
    }
  }
}

/**
 * Who is calling.
 *
 * The socket's address, unless the operator has said there is a proxy in
 * front. `X-Forwarded-For` is a header, and a header is whatever the caller
 * typed: trusting it by default would let anybody reset their own limit by
 * sending a different number with every request. Behind a real proxy the
 * socket address is the proxy's, so every learner shares one limit — which is
 * why the switch exists, and why it is off until somebody turns it on.
 *
 * The *last* entry is used, not the first. A proxy appends the address it saw
 * to whatever list arrived, so the last entry is the one the proxy vouches
 * for and everything before it is the caller's own claim.
 */
export function clientKey(request: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = request.headers['x-forwarded-for'];
    const list = (Array.isArray(forwarded) ? forwarded.join(',') : (forwarded ?? ''))
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    const last = list[list.length - 1];
    if (last) return last;
  }
  return request.socket.remoteAddress ?? 'unknown';
}
