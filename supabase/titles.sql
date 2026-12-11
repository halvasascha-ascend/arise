-- =====================================================================
-- ARISE · Titel: „Erster der Welt“ und Sondereinstufung
-- - title_firsts: wer einen Titel als Erstes freigeschaltet hat (frühester Zeitpunkt gewinnt)
-- - special_titles: vom Admin verliehene Sondertitel
-- Idempotent.
-- =====================================================================

create table if not exists public.title_firsts (
  id text primary key check (id ~ '^[a-z0-9_]{2,40}$'),
  user_id uuid not null references auth.users on delete cascade,
  at timestamptz not null
);
alter table public.title_firsts enable row level security;
drop policy if exists title_firsts_read on public.title_firsts;
create policy title_firsts_read on public.title_firsts for select to authenticated using (true);

-- Client meldet seine freigeschalteten Titel samt Zeitpunkt (ms). Früherer Zeitpunkt übernimmt den Platz.
create or replace function public.title_claim(p_ids text[], p_ats bigint[]) returns void
language plpgsql security definer set search_path = public as $$
declare i int; v_at timestamptz;
begin
  if auth.uid() is null then raise exception 'nicht angemeldet'; end if;
  if coalesce(array_length(p_ids, 1), 0) > 300 then raise exception 'zu viele'; end if;
  for i in 1 .. coalesce(array_length(p_ids, 1), 0) loop
    continue when p_ids[i] is null or p_ids[i] !~ '^[a-z0-9_]{2,40}$';
    v_at := greatest(timestamptz '2026-10-01', least(now(), to_timestamp(coalesce(p_ats[i], 0) / 1000.0)));
    insert into public.title_firsts (id, user_id, at) values (p_ids[i], auth.uid(), v_at)
    on conflict (id) do update set user_id = excluded.user_id, at = excluded.at
      where excluded.at < public.title_firsts.at;
  end loop;
end $$;
revoke all on function public.title_claim(text[], bigint[]) from public, anon;
grant execute on function public.title_claim(text[], bigint[]) to authenticated;

create or replace function public.title_firsts_list() returns table (id text, user_id uuid, name text, at timestamptz)
language sql stable security definer set search_path = public as $$
  select f.id, f.user_id, p.name, f.at from public.title_firsts f left join public.profiles p on p.id = f.user_id
  where auth.uid() is not null
$$;
revoke all on function public.title_firsts_list() from public, anon;
grant execute on function public.title_firsts_list() to authenticated;

-- Sondereinstufung
create table if not exists public.special_titles (
  id bigserial primary key,
  user_id uuid not null references auth.users on delete cascade,
  title text not null check (char_length(title) between 3 and 40),
  badge text not null default '✦' check (char_length(badge) between 1 and 4),
  note text check (char_length(note) <= 80),
  granted_by uuid references auth.users,
  at timestamptz not null default now()
);
alter table public.special_titles enable row level security;
drop policy if exists special_titles_read on public.special_titles;
create policy special_titles_read on public.special_titles for select to authenticated using (true);

create or replace function public.special_title_grant(p_user uuid, p_title text, p_badge text, p_note text) returns bigint
language plpgsql security definer set search_path = public as $$
declare v bigint;
begin
  if public.my_role() is distinct from 'admin' then raise exception 'nur Admin'; end if;
  insert into public.special_titles (user_id, title, badge, note, granted_by)
  values (p_user, trim(p_title), coalesce(nullif(trim(p_badge), ''), '✦'), nullif(trim(p_note), ''), auth.uid())
  returning id into v;
  return v;
end $$;
revoke all on function public.special_title_grant(uuid, text, text, text) from public, anon;
grant execute on function public.special_title_grant(uuid, text, text, text) to authenticated;

create or replace function public.special_title_revoke(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() is distinct from 'admin' then raise exception 'nur Admin'; end if;
  delete from public.special_titles where id = p_id;
end $$;
revoke all on function public.special_title_revoke(bigint) from public, anon;
grant execute on function public.special_title_revoke(bigint) to authenticated;
