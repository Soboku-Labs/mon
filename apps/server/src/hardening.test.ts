import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { request as rawRequest } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from './app.ts';
import { RateLimiter, clientKey } from './http/limit.ts';
import { MemoryServerStore } from './store/memory.ts';

/**
 * The things a hostile caller can do to this server without an account.
 *
 * Each test here is a request somebody could send from a terminal with no
 * credentials at all. The first one is the reason the file exists: a single
 * GET with a malformed escape in the path used to stop the whole process,
 * for every learner, until something restarted it.
 */
const servers: Server[] = [];

function start(options: Partial<Parameters<typeof createApp>[0]> = {}) {
  const server = createApp({ store: new MemoryServerStore(), ...options });
  server.listen(0);
  servers.push(server);
  const { port } = server.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${port}`, port };
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});

const json = { 'Content-Type': 'application/json' };

describe('a request that cannot be read', () => {
  it('answers a malformed escape with a 400 and stays up', async () => {
    const { url } = start();
    const bad = await fetch(`${url}/grammar/%E0%A4%A`);
    expect(bad.status).toBe(400);

    // The point: the next caller is still served.
    const after = await fetch(`${url}/health`);
    expect(after.status).toBe(200);
  });

  it('survives every malformed escape it has a route for', async () => {
    const { url } = start();
    for (const path of ['/vocabulary/%', '/settings/languages/%zz', '/auth/sessions/%E0', '/grammar/%C3']) {
      const response = await fetch(`${url}${path}`);
      expect(response.status, path).toBeLessThan(500);
    }
    expect((await fetch(`${url}/health`)).status).toBe(200);
  });

  it('does not describe itself when something does go wrong', async () => {
    const { url } = start();
    const body = await (await fetch(`${url}/grammar/%E0%A4%A`)).text();
    // A stack trace in a response is a map of the server for whoever asked.
    expect(body).not.toMatch(/at \w+ \(|node:|\.ts:\d+/);
  });
});

describe('what a browser is told about every response', () => {
  it('says the response is not a page, on success and on failure alike', async () => {
    const { url } = start();
    for (const path of ['/health', '/nothing-here', '/auth/me']) {
      const response = await fetch(`${url}${path}`);
      expect(response.headers.get('x-content-type-options'), path).toBe('nosniff');
      expect(response.headers.get('x-frame-options'), path).toBe('DENY');
      expect(response.headers.get('referrer-policy'), path).toBe('no-referrer');
      expect(response.headers.get('content-security-policy'), path).toContain("default-src 'none'");
      expect(response.headers.get('strict-transport-security'), path).toContain('max-age=');
    }
  });

  it('never lets account data be cached', async () => {
    const { url } = start();
    expect((await fetch(`${url}/auth/me`)).headers.get('cache-control')).toBe('no-store');
  });
});

describe('a body has to say what it is', () => {
  it('refuses a body sent as text, which a browser may send cross-site unasked', async () => {
    /*
     * `text/plain` is exempt from the preflight, so any page could post to
     * this API from a visitor's browser. Requiring JSON forces the preflight,
     * and the preflight is where the origin list is enforced.
     */
    const { url } = start();
    const response = await fetch(`${url}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ email: 'a@example.com', password: 'whatever-it-is' }),
    });
    expect(response.status).toBe(415);
  });

  it('still accepts JSON with a charset on it', async () => {
    const { url } = start();
    const response = await fetch(`${url}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ email: 'nobody@example.com', password: 'not-the-password' }),
    });
    expect(response.status).toBe(401);
  });

  it('still accepts a POST that carries no body at all', async () => {
    const { url } = start();
    const response = await fetch(`${url}/auth/logout`, { method: 'POST' });
    // Unauthenticated, not unsupported: the missing body was never the problem.
    expect(response.status).toBe(401);
  });
});

describe('an origin that was not invited', () => {
  it('is not told it may read the response', async () => {
    const { url } = start({ allowedOrigins: ['https://app.example'] });
    const response = await fetch(`${url}/health`, { headers: { Origin: 'https://evil.example' } });
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('is, when it was', async () => {
    const { url } = start({ allowedOrigins: ['https://app.example'] });
    const response = await fetch(`${url}/health`, { headers: { Origin: 'https://app.example' } });
    expect(response.headers.get('access-control-allow-origin')).toBe('https://app.example');
  });
});

describe('guessing and registering in a loop', () => {
  it('stops one caller spraying a password across many emails', async () => {
    /*
     * Sign-in was limited by email, which never sees a second attempt when
     * every attempt is a different email — and each one costs a full scrypt.
     */
    const { url } = start({ rateLimits: { auth: 5, all: 1000 } });
    const statuses: number[] = [];
    for (let i = 0; i < 8; i += 1) {
      const response = await fetch(`${url}/auth/login`, {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ email: `victim${i}@example.com`, password: 'Winter2026!' }),
      });
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 5).every((status) => status === 401)).toBe(true);
    expect(statuses.slice(5).every((status) => status === 429)).toBe(true);
  });

  it('says how long to wait', async () => {
    const { url } = start({ rateLimits: { auth: 1, all: 1000 } });
    const send = () =>
      fetch(`${url}/auth/login`, {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ email: 'a@example.com', password: 'not-the-password' }),
      });
    await send();
    const limited = await send();
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('stops account creation in a loop', async () => {
    const { url } = start({ rateLimits: { auth: 3, all: 1000 } });
    const statuses: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const response = await fetch(`${url}/auth/register`, {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ email: `bot${i}@example.com`, password: 'a-long-enough-password' }),
      });
      statuses.push(response.status);
    }
    expect(statuses.filter((status) => status === 429)).toHaveLength(2);
  });

  it('does not let the auth limit lock a signed-out reader out of everything else', async () => {
    const { url } = start({ rateLimits: { auth: 1, all: 1000 } });
    for (let i = 0; i < 3; i += 1) {
      await fetch(`${url}/auth/login`, {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ email: 'a@example.com', password: 'not-the-password' }),
      });
    }
    expect((await fetch(`${url}/health`)).status).toBe(200);
  });

  it('has a ceiling on everything', async () => {
    const { url } = start({ rateLimits: { auth: 100, all: 4 } });
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) statuses.push((await fetch(`${url}/health`)).status);
    expect(statuses.filter((status) => status === 429)).toHaveLength(2);
  });
});

describe('who a caller is', () => {
  const fake = (address: string, forwarded?: string) =>
    ({
      socket: { remoteAddress: address },
      headers: forwarded ? { 'x-forwarded-for': forwarded } : {},
    }) as never;

  it('is the socket, whatever the caller claims, by default', () => {
    // Otherwise anybody resets their own limit by sending a different number.
    expect(clientKey(fake('10.0.0.1', '1.2.3.4'), false)).toBe('10.0.0.1');
  });

  it('is what the proxy vouches for, when a proxy is trusted', () => {
    // The last entry: a proxy appends what it saw to whatever list arrived.
    expect(clientKey(fake('10.0.0.1', '6.6.6.6, 1.2.3.4'), true)).toBe('1.2.3.4');
  });

  it('falls back to the socket when a trusted proxy sent nothing', () => {
    expect(clientKey(fake('10.0.0.1'), true)).toBe('10.0.0.1');
  });

  it('cannot be spoofed past the limit through the header', async () => {
    const { url } = start({ rateLimits: { auth: 2, all: 1000 } });
    const statuses: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const response = await fetch(`${url}/auth/login`, {
        method: 'POST',
        headers: { ...json, 'X-Forwarded-For': `9.9.9.${i}` },
        body: JSON.stringify({ email: 'a@example.com', password: 'not-the-password' }),
      });
      statuses.push(response.status);
    }
    expect(statuses.slice(2).every((status) => status === 429)).toBe(true);
  });
});

describe('the limiter itself', () => {
  it('opens again when the window passes', () => {
    let now = 0;
    const limiter = new RateLimiter({ limit: 1, windowMs: 1000, now: () => now });
    expect(limiter.take('a').allowed).toBe(true);
    expect(limiter.take('a').allowed).toBe(false);
    now = 1001;
    expect(limiter.take('a').allowed).toBe(true);
  });

  it('keeps callers apart', () => {
    const limiter = new RateLimiter({ limit: 1, windowMs: 1000, now: () => 0 });
    limiter.take('a');
    expect(limiter.take('b').allowed).toBe(true);
  });

  it('cannot be made to remember everybody', () => {
    // A limiter with unbounded memory is itself the attack.
    const limiter = new RateLimiter({ limit: 1, windowMs: 60_000, now: () => 0, maxKeys: 100 });
    for (let i = 0; i < 5000; i += 1) limiter.take(`caller-${i}`);
    expect(limiter.size).toBeLessThanOrEqual(100);
  });
});

describe('a connection that says nothing', () => {
  it('is not held open indefinitely', () => {
    const { server } = start();
    expect(server.headersTimeout).toBeLessThanOrEqual(15_000);
    expect(server.requestTimeout).toBeLessThanOrEqual(60_000);
  });

  it('is refused a body larger than the limit, and told so', async () => {
    const { port } = start({ maxBodyBytes: { default: 64, state: 64 } });
    const status = await new Promise<number>((resolve, reject) => {
      const request = rawRequest(
        { port, host: '127.0.0.1', path: '/auth/login', method: 'POST', headers: json },
        (response) => {
          response.resume();
          resolve(response.statusCode ?? 0);
        },
      );
      request.on('error', reject);
      request.end(JSON.stringify({ email: 'a@example.com', password: 'x'.repeat(500) }));
    });
    expect(status).toBe(413);
  });
});
