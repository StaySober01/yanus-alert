-- One cumulative total per capture and Korean calendar day. A retry of the
-- same capture is idempotent, while separate devices add independent rows.
create table public.experience_sessions (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  session_id uuid not null,
  earned bigint not null check (earned > 0 and earned <= 9007199254740991),
  primary key (user_id, day, session_id)
);
alter table public.experience_sessions enable row level security;
revoke all on public.experience_sessions from public, anon, authenticated;
grant select, insert, update (earned) on public.experience_sessions to authenticated;
create policy read_own_experience on public.experience_sessions for select to authenticated
  using (user_id = (select auth.uid()));
create policy add_own_experience on public.experience_sessions for insert to authenticated
  with check (user_id = (select auth.uid()) and day <= (now() at time zone 'Asia/Seoul')::date);
create policy update_own_experience on public.experience_sessions for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create function public.sync_experience(p_user uuid, p_day date, p_session uuid, p_earned bigint)
returns void language sql security invoker set search_path = '' as $$
  insert into public.experience_sessions as s (user_id, day, session_id, earned)
  values (p_user, p_day, p_session, p_earned)
  on conflict (user_id, day, session_id) do update
    set earned = greatest(s.earned, excluded.earned);
$$;

create function public.experience_days(p_start date, p_end date)
returns table (day date, earned text) language sql stable security invoker set search_path = '' as $$
  select s.day, sum(s.earned)::text from public.experience_sessions s
  where s.user_id = (select auth.uid()) and s.day between p_start and p_end
  group by s.day order by s.day;
$$;
revoke execute on function public.sync_experience(uuid,date,uuid,bigint), public.experience_days(date,date)
  from public, anon;
grant execute on function public.sync_experience(uuid,date,uuid,bigint), public.experience_days(date,date)
  to authenticated;

-- Only the registration function can request a slot. Never persist a raw IP.
create table public.signup_limits (
  bucket text primary key,
  expires_at timestamptz not null,
  attempts integer not null
);
alter table public.signup_limits enable row level security;
revoke all on public.signup_limits from public, anon, authenticated;
grant select, insert, update, delete on public.signup_limits to service_role;
create policy server_only on public.signup_limits to service_role using (true) with check (true);
create function public.request_signup(p_bucket text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  n integer;
begin
  delete from public.signup_limits where expires_at <= now();
  insert into public.signup_limits as l values (p_bucket, now() + interval '10 minutes', 1)
    on conflict (bucket) do update set attempts = l.attempts + 1
    returning attempts into n;
  return n <= 8;
end;
$$;
revoke execute on function public.request_signup(text) from public, anon, authenticated;
grant execute on function public.request_signup(text) to service_role;
