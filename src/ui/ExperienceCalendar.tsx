import { useEffect, useRef, useState } from 'react';
import { client } from '../account/client';
import type { Account } from '../account/useAccount';
import { colorLevel, formatExperience, koreaDay, shiftDay, STEP } from '../domain/experience';

const exact = (value: bigint) => value.toLocaleString('ko-KR') + ' EXP';
const dateLabel = (date: string) => date.replace(/-/g, '. ');
const levels = ['기록 없음', '8,000억 미만', ...[1, 2, 3, 4].map(i => formatExperience(BigInt(i) * STEP) + ' 이상')];

export function ExperienceCalendar({ account }: { account: Account }) {
  const [today, setToday] = useState(() => koreaDay());
  const [year, setYear] = useState('');
  const [selected, setSelected] = useState(today);
  const [hover, setHover] = useState('');
  const [history, setHistory] = useState<Record<string, bigint>>({});
  const [loading, setLoading] = useState(!!account.user);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const scroll = useRef<HTMLDivElement>(null);
  const user = account.user;
  const currentYear = Number(today.slice(0, 4));
  const firstYear = user ? Number(koreaDay(Date.parse(user.created_at)).slice(0, 4)) : currentYear;
  const start = year ? year + '-01-01' : shiftDay(today, -364);
  const end = year && Number(year) < currentYear ? year + '-12-31' : today;

  useEffect(() => {
    const clock = window.setInterval(() => setToday(koreaDay()), 30_000);
    return () => clearInterval(clock);
  }, []);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollLeft = scroll.current.scrollWidth;
    setSelected(end);
    setHover('');
  }, [start, end]);
  useEffect(() => {
    if (!user) return;
    let stopped = false;
    let fetching = false;
    async function refresh() {
      if (fetching) return;
      fetching = true;
      try {
        const { data, error } = await client.rpc('experience_days', { p_start: start, p_end: end });
        if (error) throw error;
        const next: Record<string, bigint> = {};
        for (const row of data) next[row.day] = BigInt(row.earned);
        if (!stopped) { setHistory(next); setError(false); }
      } catch { if (!stopped) setError(true); }
      finally { fetching = false; if (!stopped) setLoading(false); }
    }
    void refresh();
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener('focus', refresh);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [user, start, end, account.revision, retry]);

  const first = shiftDay(start, -new Date(start).getUTCDay());
  const dates: string[] = [];
  for (let date = first; date <= end; date = shiftDay(date, 1)) dates.push(date);
  const weeks = Math.max(53, Math.ceil(dates.length / 7));
  const values = Object.values(history);
  const total = values.reduce((sum, n) => sum + n, 0n);
  const active = hover || selected;
  const daily = history[active] ?? 0n;
  const stats = [
    [year ? year + '년 획득량' : '최근 1년 획득량', total],
    ['사냥한 날', values.length + '일'],
    ['이번 화면 공유', account.total],
  ] as const;

  return <>
    <div className="xp-stats">
      {stats.map(([label, value]) => <div key={label}>
        <span>{label}</span>
        <strong title={typeof value === 'bigint' ? exact(value) : undefined}>
          {typeof value === 'bigint' ? formatExperience(value) : value}
        </strong>
      </div>)}
    </div>
    <section className="xp-calendar" aria-label="일별 경험치">
      <div className="panel-title">
        <h3>일별 획득 경험치</h3>
        <select aria-label="기록 기간" value={year} onChange={e => {
          setYear(e.currentTarget.value);
          setHistory({});
          setLoading(!!user);
        }}>
          <option value="">최근 1년</option>
          {Array.from({ length: Math.max(1, currentYear - firstYear + 1) }, (_, i) =>
            <option key={i} value={currentYear - i}>{currentYear - i}년</option>)}
        </select>
      </div>
      <div className="xp-scroll" ref={scroll}>
        <div className="xp-grid" style={{ gridTemplateColumns: '22px repeat(' + weeks + ', 1fr)', minWidth: 22 + 14 * weeks }}>
          {['월', '수', '금'].map((label, i) => <span key={label} style={{ gridArea: (i * 2 + 3) + ' / 1' }}>{label}</span>)}
          {dates.map((date, i) => {
            const col = 2 + Math.floor(i / 7);
            if (date < start || (!date.endsWith('-01') && date !== start) || col > weeks ||
                (date === start && Number(date.slice(8)) > 17)) return null;
            return <span key={date} style={{ gridColumn: col, gridRow: 1 }}>{Number(date.slice(5, 7))}월</span>;
          })}
          {dates.map((date, i) => {
            if (date < start) return null;
            const value = history[date] ?? 0n;
            const label = dateLabel(date) + ' · ' + exact(value);
            return <button type="button" key={date} data-date={date} data-level={colorLevel(value)}
              title={label} aria-label={label} aria-pressed={date === selected} tabIndex={date === selected ? 0 : -1}
              style={{ gridColumn: Math.floor(i / 7) + 2, gridRow: i % 7 + 2 }}
              onMouseEnter={() => setHover(date)} onMouseLeave={() => setHover('')}
              onClick={() => { setSelected(date); setHover(''); }}
              onKeyDown={e => {
                const delta = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[e.key];
                if (!delta) return;
                e.preventDefault();
                const next = shiftDay(date, delta);
                if (next < start || next > end) return;
                setHover('');
                setSelected(next);
                scroll.current?.querySelector<HTMLButtonElement>('[data-date="' + next + '"]')?.focus();
              }}
            />;
          })}
        </div>
      </div>
      <div className="xp-legend">
        <span>한국 시간 기준</span>
        <div>8,000억 단위 {levels.map((label, i) => <i key={label} title={label} aria-label={label} data-level={i} />)} 3조 2,000억+</div>
      </div>
    </section>
    <div className="xp-selection" aria-live="polite">
      <span>{dateLabel(active)} {active === today ? ' · 오늘' : ''}</span>
      <strong>{loading ? '기록 불러오는 중…' : error ? '기록 확인 불가' : exact(daily)}</strong>
    </div>
    {(error || account.failed) && <p role="alert">
      {error ? '기록을 불러오지 못했습니다.' : '동기화가 지연되고 있습니다.'}
      <button onClick={() => { void account.sync(); setRetry(v => v + 1); }}>다시 시도</button>
    </p>}
  </>;
}
