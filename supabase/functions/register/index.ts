import { createClient } from 'npm:@supabase/supabase-js@2.121.0';

const url = Deno.env.get('SUPABASE_URL')!;
const keys = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '{}');
const secret = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default
  ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const origins = new Set(['https://yanus.app', 'https://www.yanus.app']);

Deno.serve(async request => {
  const origin = request.headers.get('origin');
  if (origin && !origins.has(origin) && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) {
    return new Response(null, { status: 403 });
  }
  const headers = {
    'Access-Control-Allow-Origin': origin ?? 'https://yanus.app',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Cache-Control': 'no-store', 'Vary': 'Origin',
  };
  const reply = (status: number, code: string) => Response.json({ code }, { status, headers });
  if (request.method === 'OPTIONS') return new Response(null, { headers });
  if (request.method !== 'POST') return reply(405, 'method');
  if (!keys.default || request.headers.get('apikey') !== keys.default) return reply(401, 'key');
  if (Number(request.headers.get('content-length')) > 2048) return reply(413, 'invalid');
  const body = await request.json().catch(() => null);
  const id = typeof body?.id === 'string' ? body.id.trim().toLowerCase() : '';
  const password = body?.password;
  if (!/^[a-z0-9_]{4,20}$/.test(id) || typeof password !== 'string' ||
      password.length < 8 || new TextEncoder().encode(password).length > 72) return reply(400, 'invalid');

  const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const ip = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0] ?? 'unknown';
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret + ':' + ip));
  const bucket = btoa(String.fromCharCode(...new Uint8Array(hash)));
  const limit = await admin.rpc('request_signup', { p_bucket: bucket });
  if (limit.error) return reply(503, 'service');
  if (!limit.data) return reply(429, 'limit');

  // A fixed, non-deliverable namespace for username-only accounts. A caller
  // cannot supply an email address, role, metadata or confirmation settings.
  const { error } = await admin.auth.admin.createUser({
    email: id + '@accounts.yanus.invalid', password, email_confirm: true,
  });
  if (error?.code === 'email_exists' || error?.code === 'user_already_exists') return reply(409, 'taken');
  if (error) return reply(error.status === 422 ? 400 : 503, 'failed');
  return reply(201, 'created');
});
