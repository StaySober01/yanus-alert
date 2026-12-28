import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllGlobals(); });

it('uses the same username namespace for registration and login and clears the local session', async () => {
  const id = 'local_test';
  const password = crypto.randomUUID();
  const email = id + '@accounts.yanus.invalid';
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const route = new URL(String(input));
    if (route.pathname === '/functions/v1/register') {
      expect(JSON.parse(String(init?.body))).toEqual({ id, password });
      return Response.json({ code: 'created' }, { status: 201 });
    }
    if (route.pathname === '/auth/v1/token' && route.searchParams.get('grant_type') === 'password') {
      expect(JSON.parse(String(init?.body))).toMatchObject({ email, password });
      return Response.json({
        access_token: 'test', refresh_token: 'test', expires_in: 3600, token_type: 'bearer',
        user: { id: 'local', email },
      });
    }
    if (route.pathname === '/auth/v1/logout') return new Response(null, { status: 204 });
    throw new Error('unexpected request');
  });
  vi.stubGlobal('fetch', fetch);
  const { client, register, signIn } = await import('./client');
  await register(id, password);
  await signIn(id, password);
  expect((await client.auth.getSession()).data.session?.user.email).toBe(email);
  await client.auth.signOut({ scope: 'local' });
  expect((await client.auth.getSession()).data.session).toBeNull();
});

it('gives separate feedback for a duplicate name and a registration limit', async () => {
  const request = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(new Response(null, { status: 429 }));
  vi.stubGlobal('fetch', request);
  const { register } = await import('./client');
  await expect(register('local_test', 'temporary')).rejects.toThrow('사용 중');
  await expect(register('local_test', 'temporary')).rejects.toThrow('10분');
});
