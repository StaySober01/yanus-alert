import { useEffect, useRef, useState, type FormEvent } from 'react';
import { client, register, signIn } from '../account/client';
import type { Account } from '../account/useAccount';
import { ExperienceCalendar } from './ExperienceCalendar';

type Page = '회원가입' | '로그인' | '마이페이지';

export function AccountMenu({ account }: { account: Account }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [page, setPage] = useState<Page | null>(null);
  const [message, setMessage] = useState('');
  const { user, sync } = account;
  function open(next: Page) {
    setMessage('');
    setPage(next);
    if (next === '마이페이지') void sync();
    if (!dialog.current?.open) dialog.current?.showModal();
  }

  useEffect(() => {
    if (user && page && page !== '마이페이지') setPage('마이페이지');
  }, [user, page]);

  async function logout() {
    await sync();
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) setMessage('로그아웃하지 못했습니다. 네트워크 연결을 확인해 주세요.');
    else dialog.current?.close();
  }
  return <>
    {!user && <>
      <button className="nav-link" onClick={() => open('회원가입')}>회원가입</button>
      <button className="nav-link" onClick={() => open('로그인')}>로그인</button>
    </>}
    <button className="my-button" aria-haspopup="dialog" onClick={() => open('마이페이지')}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        <circle cx="12" cy="7.5" r="4" /><path d="M4.5 21v-2a6 6 0 0 1 6-6h3a6 6 0 0 1 6 6v2" />
      </svg>
      마이페이지
      {user && <i className={account.failed ? 'offline' : ''} aria-label={account.failed ? '동기화 지연' : '로그인됨'} />}
    </button>
    <dialog ref={dialog} className={'account-dialog' + (page === '마이페이지' ? ' profile' : '')}
      aria-labelledby="account-title" onClose={() => setPage(null)}
      onClick={event => { if (event.target === dialog.current) dialog.current.close(); }}>
      {page && <div className="account-content">
        <div className="panel-title">
          <h2 id="account-title">{page}</h2>
          <button type="button" className="guide-close" aria-label="닫기" onClick={() => dialog.current?.close()}>×</button>
        </div>
        {page === '마이페이지' ? <>
          {user ? <div className="member">
            <strong>{user.email?.split('@')[0]}</strong>
            <span>{account.status}</span>
            <button onClick={logout}>로그아웃</button>
          </div> : <div className="member invite">
            <span>로그인하고 사냥하면 기기마다 같은 경험치 기록을 볼 수 있습니다.</span>
            <button className="primary" onClick={() => open('로그인')}>로그인</button>
          </div>}
          {message && <p role="alert">{message}</p>}
          <ExperienceCalendar key={user?.id ?? 'guest'} account={account} />
        </> : <AccountForm key={page} signup={page === '회원가입'} open={open} />}
      </div>}
    </dialog>
  </>;
}

function AccountForm({ signup, open }: { signup: boolean; open: (next: Page) => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [created, setCreated] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const id = String(form.get('id')).trim().toLowerCase();
    const password = String(form.get('password'));
    if (!/^[a-z0-9_]{4,20}$/.test(id)) return setMessage('아이디는 영문, 숫자, 밑줄 4~20자로 입력해 주세요.');
    if (signup && password !== form.get('confirm')) return setMessage('비밀번호가 일치하지 않습니다.');
    if (new TextEncoder().encode(password).length > 72) return setMessage('비밀번호는 72바이트 이내로 입력해 주세요.');
    setBusy(true);
    setMessage('');
    try {
      if (signup) {
        await register(id, password);
        setCreated(true);
      }
      await signIn(id, password);
    } catch (error) {
      setMessage(error instanceof Error && !(error instanceof TypeError) ? error.message : '네트워크 연결을 확인해 주세요.');
    } finally { setBusy(false); }
  }

  return <form className="account-form" onSubmit={submit}>
    <p>{signup ? '계정을 만들면 기기를 바꿔도 사냥 기록이 이어집니다.' : '로그인하면 화면 공유 중 획득한 경험치가 저장됩니다.'}</p>
    <label>아이디<input ref={input} name="id" autoComplete="username" autoCapitalize="off" required
      minLength={4} maxLength={20} placeholder="영문, 숫자, 밑줄 4~20자" /></label>
    <label>비밀번호<input type="password" name="password" required autoComplete={signup ? 'new-password' : 'current-password'}
      minLength={8} maxLength={72} placeholder="8자 이상" /></label>
    {signup && <>
      <label>비밀번호 확인<input type="password" name="confirm" required autoComplete="new-password" placeholder="비밀번호 다시 입력" /></label>
      <small>이메일 없이 가입하며 비밀번호 찾기는 지원하지 않습니다.</small>
    </>}
    {message && <p role="alert">{created && '가입이 완료됐습니다. '}{message}</p>}
    <button className="primary" type="submit" disabled={busy || created}>{busy ? '처리 중…' : signup ? '회원가입' : '로그인'}</button>
    <button type="button" className="nav-link" disabled={busy} onClick={() => open(signup ? '로그인' : '회원가입')}>
      {signup ? '이미 계정이 있다면 로그인' : '새 계정 만들기'}
    </button>
  </form>;
}
