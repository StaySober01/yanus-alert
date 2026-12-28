import { afterEach, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';

// Deno uses an npm: specifier. Run the same handler and pinned SDK under Vitest.
vi.mock('npm:@supabase/supabase-js@2.121.0', () => import('@supabase/supabase-js'));

afterEach(() => { vi.unstubAllGlobals(); });

it('runs the shipped sign-up handler and two independent login clients against an in-memory Auth service', async () => {
  const apiKey = 'public-test-key';
  const serviceKey = 'server-test-key';
  const env: Record<string, string> = {
    SUPABASE_URL: 'https://example.invalid',
    SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: apiKey }),
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: serviceKey }),
  };
  let handler!: (request: Request) => Promise<Response>;
  vi.stubGlobal('Deno', {
    env: { get: (name: string) => env[name] },
    serve: (fn: typeof handler) => { handler = fn; },
  });

  const id = 'test_player';
  const password = crypto.randomUUID();
  let member: { email: string; password: string } | undefined;
  let limited = false;
  // No fall-through to network, including the browser client's auth endpoints.
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const { pathname } = new URL(req.url);
    if (pathname === '/functions/v1/register') {
      expect(req.headers.get('apikey')).toMatch(/^sb_publishable_/);
      req.headers.set('apikey', apiKey);
      req.headers.set('origin', 'https://yanus.app');
      return handler(req);
    }
    if (pathname === '/rest/v1/rpc/request_signup') {
      expect(req.headers.get('apikey')).toBe(serviceKey);
      expect((await req.json()).p_bucket).toBeTruthy();
      return Response.json(!limited);
    }
    if (pathname === '/auth/v1/admin/users') {
      expect(req.headers.get('apikey')).toBe(serviceKey);
      const body = await req.json();
      expect(body).toEqual({ email: id + '@accounts.yanus.invalid', password, email_confirm: true });
      if (member) return Response.json({ code: 'email_exists', message: 'Taken' },
        { status: 422, headers: { 'X-Supabase-Api-Version': '2024-01-01' } });
      member = { email: body.email, password: body.password };
      return Response.json({ id: 'test', email: body.email });
    }
    if (pathname === '/auth/v1/token') {
      const body = await req.json();
      if (!member || member.email !== body.email || member.password !== body.password) {
        return Response.json({ message: 'Invalid credentials' }, { status: 400 });
      }
      return Response.json({
        access_token: 'test', refresh_token: 'test', expires_in: 3600, token_type: 'bearer',
        user: { id: 'test', email: member.email },
      });
    }
    if (pathname === '/auth/v1/logout') return new Response(null, { status: 204 });
    throw new Error('Unexpected request to ' + pathname);
  });

  await import('../supabase/functions/register/index.ts');
  const endpoint = env.SUPABASE_URL + '/functions/v1/register';
  expect((await handler(new Request(endpoint, { method: 'POST' }))).status).toBe(401);
  expect((await handler(new Request(endpoint, { method: 'POST',
    headers: { origin: 'https://untrusted.invalid', apikey: apiKey },
  }))).status).toBe(403);
  const { register, signIn, client } = await import('../src/account/client');
  await expect(register('x', password)).rejects.toThrow();
  await expect(register(id, 'short')).rejects.toThrow();
  expect(member).toBeUndefined();
  await register(id, password);
  await expect(register(id, password)).rejects.toThrow('사용 중');
  limited = true;
  await expect(register(id, password)).rejects.toThrow('10분');
  await expect(signIn(id, 'wrong-password')).rejects.toThrow('비밀번호');
  await signIn(id, password);
  const second = createClient(env.SUPABASE_URL, apiKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const other = await second.auth.signInWithPassword({ email: member!.email, password });
  expect(other.data.user?.id).toBe('test');
  expect((await client.auth.getSession()).data.session?.user.id).toBe(other.data.user?.id);
  await client.auth.signOut({ scope: 'local' });
  expect((await client.auth.getSession()).data.session).toBeNull();
  expect((await second.auth.getSession()).data.session?.user.id).toBe('test');
  await second.auth.signOut({ scope: 'local' });
});
