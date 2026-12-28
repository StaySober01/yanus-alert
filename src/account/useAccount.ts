import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import type { RecordProgress } from '../analysis/experienceCapture';
import { client } from './client';
import { ExperienceLog, type Entry } from './ExperienceLog';

async function save(userId: string, entry: Entry) {
  const { error } = await client.rpc('sync_experience', {
    p_user: userId, p_day: entry.day, p_session: entry.sessionId, p_earned: entry.earned,
  });
  if (error) throw error;
}

export function useAccount(stream: MediaStream | null) {
  const [user, setUser] = useState<User | null>(null);
  const [failed, setFailed] = useState(false);
  const [tracking, setTracking] = useState<'waiting' | 'reading' | 'unreadable'>('waiting');
  const [total, setTotal] = useState(0n);
  useEffect(() => {
    const { data } = client.auth.onAuthStateChange((_, session) => setUser(session?.user ?? null));
    return () => data.subscription.unsubscribe();
  }, []);
  const id = user?.id;
  const listeners = useMemo(() => new Set<(days: Set<string>) => void>(), [id]);
  const onSaved = useCallback((notify: (days: Set<string>) => void) => {
    listeners.add(notify);
    return () => { listeners.delete(notify); };
  }, [listeners]);
  const log = useMemo(() => id ? new ExperienceLog(id, save) : null, [id, stream]);

  const sync = useCallback(async () => {
    if (!log?.dirty) return;
    try {
      const days = await log.flush();
      setFailed(false);
      listeners.forEach(notify => notify(days));
    } catch { setFailed(true); }
  }, [log, listeners]);

  useEffect(() => {
    setTotal(0n);
    setTracking('waiting');
    setFailed(false);
    if (!log) return;
    void sync();
    const interval = window.setInterval(sync, 15_000);
    window.addEventListener('online', sync);
    window.addEventListener('pagehide', sync);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('online', sync);
      window.removeEventListener('pagehide', sync);
      void sync();
    };
  }, [log, sync]);

  const record = useCallback<RecordProgress>(result => {
    if (!log) return;
    setTracking(result ? 'reading' : 'unreadable');
    if (result && result.gain > 0n) {
      log.add(result.day, result.gain);
      setTotal(log.total);
    }
  }, [log]);

  return {
    user, onSaved, failed, total, sync, record: log && stream ? record : undefined,
    status: !stream ? '화면 공유 대기' : tracking === 'unreadable' ? '경험치 숫자 미검출'
      : tracking === 'reading' ? '경험치 기록 중' : '경험치 확인 중',
  };
}

export type Account = ReturnType<typeof useAccount>;
