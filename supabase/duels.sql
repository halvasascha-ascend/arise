-- ============================================================
-- ARISE · Duelle mit XP-Einsatz
-- Im SQL Editor ausführen (nach guild2.sql); kann mehrfach ausgeführt werden.
-- Fortschritt zählt der Server über das Tagesprotokoll (daily_log), Einsätze und Gewinne über duel_payouts.
-- ============================================================

-- ---------- Tagesprotokoll (die App meldet den heutigen Stand) ----------
create table if not exists public.daily_log (
  user_id     uuid not null references auth.users on delete cascade,
  day         date not null,
  quests_done int  not null default 0 check (quests_done between 0 and 50),
  all_done    boolean not null default false,
  workouts    int  not null default 0 check (workouts between 0 and 20),
  updated_at  timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.daily_log enable row level security;
revoke all on public.daily_log from anon, authenticated;
grant select on public.daily_log to authenticated;
drop policy if exists "daily_log_selbst" on public.daily_log;
create policy "daily_log_selbst" on public.daily_log for select to authenticated using (user_id = auth.uid());

-- nur der heutige Tag (deutsche Zeit) kann gemeldet werden; Werte können nur steigen
create or replace function public.log_day(p_quests int, p_all boolean, p_workouts int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  insert into public.daily_log (user_id, day, quests_done, all_done, workouts)
  values (auth.uid(), public.berlin_today(), least(greatest(coalesce(p_quests, 0), 0), 50), coalesce(p_all, false), least(greatest(coalesce(p_workouts, 0), 0), 20))
  on conflict (user_id, day) do update set
    quests_done = greatest(daily_log.quests_done, excluded.quests_done),
    all_done    = daily_log.all_done or excluded.all_done,
    workouts    = greatest(daily_log.workouts, excluded.workouts),
    updated_at  = now();
end $$;

-- ---------- Duelle ----------
create table if not exists public.duels (
  id           bigserial primary key,
  guild        text not null,
  challenger   uuid not null references auth.users on delete cascade,
  opponent     uuid not null references auth.users on delete cascade,
  goal         text not null check (goal in ('quest_days','quests','workouts')),
  mode         text not null check (mode in ('race','target')),
  target       int  not null default 0,
  days         int  not null check (days in (7, 14, 30)),
  stake        int  not null check (stake between 10 and 1000),
  status       text not null default 'pending' check (status in ('pending','active','declined','expired','done','cancelled')),
  start_day    date,
  end_day      date,
  winner       uuid,
  result       text,
  created_at   timestamptz not null default now(),
  responded_at timestamptz
);
create index if not exists duels_guild_idx on public.duels (guild, status);
alter table public.duels enable row level security;
revoke all on public.duels from anon, authenticated;
grant select on public.duels to authenticated;
drop policy if exists "duelle_gilde" on public.duels;
create policy "duelle_gilde" on public.duels for select to authenticated using (guild = public.my_guild());

create table if not exists public.duel_payouts (
  id       bigserial primary key,
  duel_id  bigint not null references public.duels on delete cascade,
  user_id  uuid not null references auth.users on delete cascade,
  kind     text not null check (kind in ('stake','win','refund')),
  xp       int  not null,              -- negativ = Einsatz abziehen
  claimed  boolean not null default false,
  created_at timestamptz not null default now(),
  unique (duel_id, user_id, kind)
);
alter table public.duel_payouts enable row level security;
revoke all on public.duel_payouts from anon, authenticated;
grant select on public.duel_payouts to authenticated;
drop policy if exists "duell_auszahlung_selbst" on public.duel_payouts;
create policy "duell_auszahlung_selbst" on public.duel_payouts for select to authenticated using (user_id = auth.uid());

-- Punkte eines Spielers im Duell-Zeitraum
create or replace function public.duel_score(p_user uuid, p_goal text, p_from date, p_to date) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(case p_goal
    when 'quest_days' then (select count(*) from public.daily_log where user_id = p_user and day between p_from and p_to and all_done)::int
    when 'quests'     then (select sum(quests_done) from public.daily_log where user_id = p_user and day between p_from and p_to)::int
    else                   (select sum(workouts)    from public.daily_log where user_id = p_user and day between p_from and p_to)::int end, 0);
$$;
revoke all on function public.duel_score(uuid, text, date, date) from public, anon, authenticated;

-- Abgelaufene Anfragen und beendete Duelle abrechnen (wird bei jedem Abruf erledigt)
create or replace function public.duel_settle(g text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.duels; a int; b int; aw boolean; bw boolean; na text; nb text; msg text;
begin
  update public.duels set status = 'expired' where guild = g and status = 'pending' and created_at < now() - interval '24 hours';
  for d in select * from public.duels where guild = g and status = 'active' and end_day < public.berlin_today() for update loop
    a := public.duel_score(d.challenger, d.goal, d.start_day, d.end_day);
    b := public.duel_score(d.opponent,   d.goal, d.start_day, d.end_day);
    select name into na from public.profiles where id = d.challenger;
    select name into nb from public.profiles where id = d.opponent;
    if d.mode = 'race' then
      if a = b then
        insert into public.duel_payouts (duel_id, user_id, kind, xp) values (d.id, d.challenger, 'refund', d.stake), (d.id, d.opponent, 'refund', d.stake) on conflict do nothing;
        msg := '⚔ Duell ' || na || ' vs. ' || nb || ': Unentschieden (' || a || ':' || b || ') – beide bekommen ihren Einsatz zurück.';
        update public.duels set status = 'done', result = a || ':' || b where id = d.id;
      else
        insert into public.duel_payouts (duel_id, user_id, kind, xp) values (d.id, case when a > b then d.challenger else d.opponent end, 'win', d.stake * 2) on conflict do nothing;
        msg := '⚔ Duell entschieden: ' || case when a > b then na else nb end || ' gewinnt ' || greatest(a, b) || ':' || least(a, b) || ' und holt ' || d.stake * 2 || ' XP!';
        update public.duels set status = 'done', winner = case when a > b then d.challenger else d.opponent end, result = a || ':' || b where id = d.id;
      end if;
    else
      aw := a >= d.target; bw := b >= d.target;
      if aw and bw then
        insert into public.duel_payouts (duel_id, user_id, kind, xp) values (d.id, d.challenger, 'refund', d.stake), (d.id, d.opponent, 'refund', d.stake) on conflict do nothing;
        msg := '⚔ Ziel-Duell ' || na || ' vs. ' || nb || ': beide haben das Ziel geschafft – Einsatz zurück.';
      elsif aw or bw then
        insert into public.duel_payouts (duel_id, user_id, kind, xp) values (d.id, case when aw then d.challenger else d.opponent end, 'win', d.stake * 2) on conflict do nothing;
        msg := '⚔ Ziel-Duell: nur ' || case when aw then na else nb end || ' hat das Ziel (' || d.target || ') geschafft und holt ' || d.stake * 2 || ' XP!';
      else
        msg := '⚔ Ziel-Duell ' || na || ' vs. ' || nb || ': keiner hat das Ziel geschafft – beide Einsätze sind verloren.';
      end if;
      update public.duels set status = 'done', winner = case when aw and not bw then d.challenger when bw and not aw then d.opponent end, result = a || ':' || b where id = d.id;
    end if;
    perform public.guild_post(g, null, 'system', msg, null);
  end loop;
end $$;
revoke all on function public.duel_settle(text) from public, anon, authenticated;

-- Herausfordern
create or replace function public.duel_challenge(p_opp uuid, p_goal text, p_mode text, p_target int, p_days int, p_stake int) returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); g text := public.my_guild(); maxs int; na text; nb text; did bigint;
begin
  if uid is null or g is null then raise exception 'Nur für Gildenmitglieder'; end if;
  if p_opp = uid then raise exception 'Du kannst dich nicht selbst herausfordern'; end if;
  select name into nb from public.profiles where id = p_opp and guild = g;
  if nb is null then raise exception 'Nicht in deiner Gilde'; end if;
  if p_goal not in ('quest_days','quests','workouts') or p_mode not in ('race','target') or p_days not in (7, 14, 30) then raise exception 'Ungültiges Duell'; end if;
  if p_mode = 'target' and coalesce(p_target, 0) < 1 then raise exception 'Bitte ein Ziel festlegen'; end if;
  -- Einsatz: max. 10 % der eigenen und der gegnerischen Gesamt-XP, höchstens 1.000
  select least(1000, floor(least(coalesce((select total_xp from public.profiles where id = uid), 0), coalesce((select total_xp from public.profiles where id = p_opp), 0)) * 0.1))::int into maxs;
  if p_stake < 10 or p_stake > maxs then raise exception 'Einsatz muss zwischen 10 und % XP liegen', greatest(maxs, 10); end if;
  if exists (select 1 from public.duels where status in ('pending','active') and ((challenger = uid and opponent = p_opp) or (challenger = p_opp and opponent = uid))) then
    raise exception 'Gegen diesen Mitstreiter läuft schon ein Duell';
  end if;
  insert into public.duels (guild, challenger, opponent, goal, mode, target, days, stake)
    values (g, uid, p_opp, p_goal, p_mode, case when p_mode = 'target' then p_target else 0 end, p_days, p_stake) returning id into did;
  select name into na from public.profiles where id = uid;
  perform public.guild_post(g, uid, 'system', '⚔ ' || na || ' fordert ' || nb || ' zum Duell heraus! Einsatz: ' || p_stake || ' XP · ' || p_days || ' Tage', p_opp);
  return json_build_object('ok', true, 'id', did);
end $$;

-- Annehmen / Ablehnen (innerhalb von 24 Std.)
create or replace function public.duel_answer(p_id bigint, p_accept boolean) returns json
language plpgsql security definer set search_path = public as $$
declare d public.duels; na text; nb text;
begin
  select * into d from public.duels where id = p_id for update;
  if d.id is null or d.opponent <> auth.uid() then raise exception 'Keine Herausforderung an dich'; end if;
  perform public.duel_settle(d.guild);
  select * into d from public.duels where id = p_id;
  if d.status <> 'pending' then raise exception 'Diese Herausforderung ist nicht mehr offen'; end if;
  select name into na from public.profiles where id = d.challenger;
  select name into nb from public.profiles where id = d.opponent;
  if not p_accept then
    update public.duels set status = 'declined', responded_at = now() where id = p_id;
    perform public.guild_post(d.guild, null, 'system', nb || ' hat das Duell gegen ' || na || ' abgelehnt.', null);
    return json_build_object('ok', true);
  end if;
  update public.duels set status = 'active', responded_at = now(), start_day = public.berlin_today() + 1, end_day = public.berlin_today() + d.days where id = p_id;
  insert into public.duel_payouts (duel_id, user_id, kind, xp) values (p_id, d.challenger, 'stake', -d.stake), (p_id, d.opponent, 'stake', -d.stake) on conflict do nothing;
  perform public.guild_post(d.guild, null, 'system', '⚔ DUELL! ' || na || ' vs. ' || nb || ' · ' || d.days || ' Tage ab morgen · Pott: ' || d.stake * 2 || ' XP', null);
  return json_build_object('ok', true);
end $$;

create or replace function public.duel_cancel(p_id bigint) returns json
language plpgsql security definer set search_path = public as $$
begin
  update public.duels set status = 'cancelled' where id = p_id and challenger = auth.uid() and status = 'pending';
  return json_build_object('ok', found);
end $$;

-- Liste mit Live-Fortschritt
create or replace function public.duels_list() returns json
language plpgsql security definer set search_path = public as $$
declare g text := public.my_guild();
begin
  if g is null then return '[]'; end if;
  perform public.duel_settle(g);
  return (select coalesce(json_agg(t order by t.sort, t.created_at desc), '[]') from (
    select d.id, d.goal, d.mode, d.target, d.days, d.stake, d.status, d.start_day, d.end_day, d.result, d.created_at,
      d.challenger, d.opponent, d.winner, pa.name as a_name, pa.avatar_url as a_av, pb.name as b_name, pb.avatar_url as b_av,
      case when d.status = 'active' then public.duel_score(d.challenger, d.goal, d.start_day, least(d.end_day, public.berlin_today())) end as a_score,
      case when d.status = 'active' then public.duel_score(d.opponent,   d.goal, d.start_day, least(d.end_day, public.berlin_today())) end as b_score,
      case d.status when 'pending' then 0 when 'active' then 1 else 2 end as sort
    from public.duels d left join public.profiles pa on pa.id = d.challenger left join public.profiles pb on pb.id = d.opponent
    where d.guild = g and (d.status in ('pending','active') or d.created_at > now() - interval '30 days')
    limit 30) t);
end $$;

-- Auszahlungen abholen (Einsatz abziehen, Gewinn gutschreiben) – einmalig
create or replace function public.duel_claim() returns json
language plpgsql security definer set search_path = public as $$
declare res json;
begin
  if auth.uid() is null then return '[]'; end if;
  perform public.duel_settle(public.my_guild());
  with c as (update public.duel_payouts p set claimed = true where p.user_id = auth.uid() and not p.claimed returning p.duel_id, p.kind, p.xp)
  select coalesce(json_agg(c), '[]') into res from c;
  return res;
end $$;

revoke all on function public.log_day(int, boolean, int), public.duel_challenge(uuid, text, text, int, int, int), public.duel_answer(bigint, boolean),
  public.duel_cancel(bigint), public.duels_list(), public.duel_claim() from public, anon;
grant execute on function public.log_day(int, boolean, int), public.duel_challenge(uuid, text, text, int, int, int), public.duel_answer(bigint, boolean),
  public.duel_cancel(bigint), public.duels_list(), public.duel_claim() to authenticated;
