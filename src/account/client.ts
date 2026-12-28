import { createClient } from '@supabase/supabase-js';

// Browser publishable key only. The admin credential stays in the registration function.
const url = 'https://algkmoxacfmfdsdoxhkj.supabase.co';
const key = 'sb_publishable_xPSyGBuxrzJ5boTz1pP4WA_1CZXKNSI';
export const client = createClient(url, key, { auth: { detectSessionInUrl: false } });

export async function register(id: string, password: string) {
  const response = await fetch(url + '/functions/v1/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json', apikey: key },
    body: JSON.stringify({ id, password }),
  });
  if (response.status === 409) throw new Error('사용 중인 아이디입니다.');
  if (response.status === 429) throw new Error('가입 요청이 많습니다. 10분 후 다시 시도해 주세요.');
  if (!response.ok) throw new Error('가입하지 못했습니다. 잠시 후 다시 시도해 주세요.');
}

export async function signIn(id: string, password: string) {
  const { error } = await client.auth.signInWithPassword({ email: id + '@accounts.yanus.invalid', password });
  if (error) throw new Error(error.status === 400 ? '아이디 또는 비밀번호를 확인해 주세요.' : '로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.');
}
