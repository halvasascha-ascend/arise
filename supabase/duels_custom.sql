-- =====================================================================
-- ARISE · Duelle 2: individuelle Ziele + Gegenvorschläge
-- - goal 'custom': frei vereinbartes Ziel (Text). Am Ende meldet jeder, wer gewonnen hat.
--   Gleiche Meldung → Abrechnung. Unterschiedlich → Streitfall, Admin/Mods entscheiden.
--   Meldet sich einer 3 Tage nach Ende nicht, gilt die Meldung des anderen.
-- - Gegenvorschlag: wer am Zug ist, kann Ziel/Dauer/Einsatz ändern (max. 6 Runden).
-- Voraussetzung: supabase/duels.sql, supabase/review.sql. Idempotent.
-- =====================================================================

alter table public.duels add column if not exists custom      text;
alter table public.duels add column if not exists proposer    uuid;
alter table public.duels add column if not exists rounds      int not null default 0;
alter table public.duels add column if not exists proposed_at timestamptz;
alter table public.duels add column if not exists a_claim     text;   -- Meldung Herausforderer: 'a' | 'b' | 'draw'
alter table public.duels add column if not exists b_claim     text;   -- Meldung Gegner
alter table public.duels add column if not exists judged_by   uuid;
update public.duels set proposer = challenger where proposer is null;
update public.duels set proposed_at = created_at where proposed_at is null;

alter table public.duels drop constraint if exists duels_goal_check;
alter table public.duels add constraint duels_goal_check check (goal in ('quest_days','quests','workouts','custom'));
alter table public.duels drop constraint if exists duels_days_check;
alter table public.duels add constraint duels_days_check check (days between 1 and 30);
alter table public.duels drop constraint if exists duels_status_check;
alter table public.duels add constraint duels_status_check check (status in ('pending','active','declined','expired','done','cancelled','disputed'));
alter table public.duels drop constraint if exists duels_custom_len;
alter table public.duels add constraint duels_custom_len check (custom is null or char_length(custom) between 3 and 160);
alter table public.duels drop constraint if exists duels_claims;
alter table public.duels add constraint duels_claims check (coalesce(a_claim, 'a') in ('a','b','draw') and coalesce(b_claim, 'a') in ('a','b','draw'));

-- Individuelles Duell abrechnen (v = 'a' Herausforderer gewinnt, 'b' Gegner gewinnt, 'draw')
create or replace function public.duel_resolve(p_id bigint, v text, how text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.duels; na text; nb text; w uuid; msg text;
begin
  select * into d from public.duels where id = p_id for update;
  if d.status not in ('active','disputed') then return; end if;
  select name into na from public.profiles where id = d.challenger;
  select name into nb from public.profiles where id = d.opponent;
  if v = 'draw' then
    insert into public.duel_payouts (duel_id, user_id, kind, xp) values (d.id, d.challenger, 'refund', d.stake), (d.id, d.opponent, 'refund', d.stake) on conflict do nothing;
    msg := '⚔ Duell „' || d.custom || '“ (' || na || ' vs. ' || nb || '): Unentschieden – Einsatz zurück.' || how;
  else
    w := case when v = 'a' then d.challenger else d.opponent end;
    insert into public.duel_payouts (duel_id, user_id, kind, xp) values (d.id, w, 'win', d.stake * 2) on conflict do nothing;
    msg := '⚔ Duell „' || d.custom || '“: ' || case when v = 'a' then na else nb end || ' gewinnt und holt ' || d.stake * 2 || ' XP!' || how;
  end if;
  update public.duels set status = 'done', winner = w, result = case v when 'draw' then 'unentschieden' else 'gewonnen' end where id = d.id;
  perform public.guild_post(d.guild, null, 'system', msg, null);
end $$;
revoke all on function public.duel_resolve(bigint, text, text) from public, anon, authenticated;

-- Abrechnung: Standard-Duelle wie bisher, individuelle über Meldungen
create or replace function public.duel_settle(g text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.duels; a int; b int; aw boolean; bw boolean; na text; nb text; msg text;
begin
  update public.duels set status = 'expired' where guild = g and status = 'pending' and coalesce(proposed_at, created_at) < now() - interval '24 hours';
  -- individuelle Duelle: 3 Tage nach Ende zählt eine einzelne Meldung
  for d in select * from public.duels where guild = g and status = 'active' and goal = 'custom'
             and end_day + 3 < public.berlin_today() and (a_claim is null) <> (b_claim is null) loop
    perform public.duel_resolve(d.id, coalesce(d.a_claim, d.b_claim), ' (nur eine Meldung)');
  end loop;
  for d in select * from public.duels where guild = g and status = 'active' and goal <> 'custom' and end_day < public.berlin_today() for update loop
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

-- Bedingungen prüfen (gemeinsam für Herausforderung und Gegenvorschlag)
create or replace function public.duel_check(p_a uuid, p_b uuid, p_goal text, p_mode text, p_target int, p_days int, p_stake int, p_custom text) returns void
language plpgsql stable security definer set search_path = public as $$
declare maxs int;
begin
  if p_goal not in ('quest_days','quests','workouts','custom') or p_mode not in ('race','target') or p_days not between 1 and 30 then raise exception 'Ungültiges Duell'; end if;
  if p_goal = 'custom' and char_length(btrim(coalesce(p_custom, ''))) < 3 then raise exception 'Bitte beschreibe, worum es geht'; end if;
  if p_goal <> 'custom' and p_mode = 'target' and coalesce(p_target, 0) < 1 then raise exception 'Bitte ein Ziel festlegen'; end if;
  select least(1000, floor(least(coalesce((select total_xp from public.profiles where id = p_a), 0), coalesce((select total_xp from public.profiles where id = p_b), 0)) * 0.1))::int into maxs;
  if p_stake < 10 or p_stake > maxs then raise exception 'Einsatz muss zwischen 10 und % XP liegen', greatest(maxs, 10); end if;
end $$;
revoke all on function public.duel_check(uuid, uuid, text, text, int, int, int, text) from public, anon, authenticated;

-- Herausfordern (jetzt mit individuellem Ziel)
drop function if exists public.duel_challenge(uuid, text, text, int, int, int);
create or replace function public.duel_challenge(p_opp uuid, p_goal text, p_mode text, p_target int, p_days int, p_stake int, p_custom text default null) returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); g text := public.my_guild(); na text; nb text; did bigint; c text := nullif(left(btrim(coalesce(p_custom, '')), 160), '');
begin
  if uid is null or g is null then raise exception 'Nur für Gildenmitglieder'; end if;
  if p_opp = uid then raise exception 'Du kannst dich nicht selbst herausfordern'; end if;
  select name into nb from public.profiles where id = p_opp and guild = g;
  if nb is null then raise exception 'Nicht in deiner Gilde'; end if;
  perform public.duel_check(uid, p_opp, p_goal, p_mode, p_target, p_days, p_stake, c);
  if exists (select 1 from public.duels where status in ('pending','active','disputed') and ((challenger = uid and opponent = p_opp) or (challenger = p_opp and opponent = uid))) then
    raise exception 'Gegen diesen Mitstreiter läuft schon ein Duell';
  end if;
  insert into public.duels (guild, challenger, opponent, goal, mode, target, days, stake, custom, proposer, proposed_at)
    values (g, uid, p_opp, p_goal, case when p_goal = 'custom' then 'race' else p_mode end,
            case when p_goal <> 'custom' and p_mode = 'target' then p_target else 0 end, p_days, p_stake,
            case when p_goal = 'custom' then c end, uid, now()) returning id into did;
  select name into na from public.profiles where id = uid;
  perform public.guild_post(g, uid, 'system', '⚔ ' || na || ' fordert ' || nb || ' zum Duell heraus!' || case when p_goal = 'custom' then ' „' || c || '“' else '' end || ' Einsatz: ' || p_stake || ' XP · ' || p_days || ' Tag' || case when p_days = 1 then '' else 'e' end, p_opp);
  return json_build_object('ok', true, 'id', did);
end $$;

-- Gegenvorschlag: wer am Zug ist, ändert die Bedingungen – dann ist der andere dran
create or replace function public.duel_counter(p_id bigint, p_goal text, p_mode text, p_target int, p_days int, p_stake int, p_custom text default null) returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); d public.duels; other uuid; na text; nb text; c text := nullif(left(btrim(coalesce(p_custom, '')), 160), '');
begin
  select * into d from public.duels where id = p_id for update;
  if d.id is null or uid not in (d.challenger, d.opponent) then raise exception 'Nicht dein Duell'; end if;
  perform public.duel_settle(d.guild);
  select * into d from public.duels where id = p_id;
  if d.status <> 'pending' then raise exception 'Dieses Duell ist nicht mehr offen'; end if;
  if d.proposer = uid then raise exception 'Du bist nicht am Zug – warte auf die Antwort'; end if;
  if d.rounds >= 6 then raise exception 'Genug verhandelt – annehmen oder ablehnen'; end if;
  other := case when uid = d.challenger then d.opponent else d.challenger end;
  perform public.duel_check(uid, other, p_goal, p_mode, p_target, p_days, p_stake, c);
  update public.duels set goal = p_goal, mode = case when p_goal = 'custom' then 'race' else p_mode end,
    target = case when p_goal <> 'custom' and p_mode = 'target' then p_target else 0 end, days = p_days, stake = p_stake,
    custom = case when p_goal = 'custom' then c end, proposer = uid, rounds = d.rounds + 1, proposed_at = now()
  where id = p_id;
  select name into na from public.profiles where id = uid;
  select name into nb from public.profiles where id = other;
  perform public.guild_post(d.guild, uid, 'system', '🤝 ' || na || ' macht ' || nb || ' einen Gegenvorschlag zum Duell.' || case when p_goal = 'custom' then ' „' || c || '“' else '' end || ' Einsatz: ' || p_stake || ' XP · ' || p_days || ' Tag' || case when p_days = 1 then '' else 'e' end, other);
  return json_build_object('ok', true);
end $$;

-- Annehmen / Ablehnen: wer gerade am Zug ist (nicht der letzte Vorschlagende)
create or replace function public.duel_answer(p_id bigint, p_accept boolean) returns json
language plpgsql security definer set search_path = public as $$
declare d public.duels; na text; nb text; uid uuid := auth.uid(); who text;
begin
  select * into d from public.duels where id = p_id for update;
  if d.id is null or uid not in (d.challenger, d.opponent) or coalesce(d.proposer, d.challenger) = uid then raise exception 'Du bist nicht am Zug'; end if;
  perform public.duel_settle(d.guild);
  select * into d from public.duels where id = p_id;
  if d.status <> 'pending' then raise exception 'Diese Herausforderung ist nicht mehr offen'; end if;
  select name into na from public.profiles where id = d.challenger;
  select name into nb from public.profiles where id = d.opponent;
  select name into who from public.profiles where id = uid;
  if not p_accept then
    update public.duels set status = 'declined', responded_at = now() where id = p_id;
    perform public.guild_post(d.guild, null, 'system', who || ' hat das Duell ' || na || ' vs. ' || nb || ' abgelehnt.', null);
    return json_build_object('ok', true);
  end if;
  update public.duels set status = 'active', responded_at = now(), start_day = public.berlin_today() + 1, end_day = public.berlin_today() + d.days where id = p_id;
  insert into public.duel_payouts (duel_id, user_id, kind, xp) values (p_id, d.challenger, 'stake', -d.stake), (p_id, d.opponent, 'stake', -d.stake) on conflict do nothing;
  perform public.guild_post(d.guild, null, 'system', '⚔ DUELL! ' || na || ' vs. ' || nb || case when d.goal = 'custom' then ' · „' || d.custom || '“' else '' end || ' · ' || d.days || ' Tag' || case when d.days = 1 then '' else 'e' end || ' ab morgen · Pott: ' || d.stake * 2 || ' XP', null);
  return json_build_object('ok', true);
end $$;

-- Zurückziehen: wer zuletzt vorgeschlagen hat
create or replace function public.duel_cancel(p_id bigint) returns json
language plpgsql security definer set search_path = public as $$
begin
  update public.duels set status = 'cancelled' where id = p_id and coalesce(proposer, challenger) = auth.uid() and status = 'pending';
  return json_build_object('ok', found);
end $$;

-- Ergebnis melden (individuelle Duelle): v = 'me' | 'them' | 'draw'
create or replace function public.duel_claim_result(p_id bigint, p_v text) returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); d public.duels; c text; a text; b text; na text; nb text;
begin
  select * into d from public.duels where id = p_id for update;
  if d.id is null or uid not in (d.challenger, d.opponent) then raise exception 'Nicht dein Duell'; end if;
  if d.goal <> 'custom' then raise exception 'Nur bei individuellen Duellen'; end if;
  if d.status <> 'active' then raise exception 'Dieses Duell läuft nicht'; end if;
  if d.start_day > public.berlin_today() then raise exception 'Das Duell hat noch nicht begonnen'; end if;
  if p_v not in ('me','them','draw') then raise exception 'Ungültig'; end if;
  c := case when p_v = 'draw' then 'draw' when (p_v = 'me') = (uid = d.challenger) then 'a' else 'b' end;
  if uid = d.challenger then update public.duels set a_claim = c where id = p_id; else update public.duels set b_claim = c where id = p_id; end if;
  select a_claim, b_claim into a, b from public.duels where id = p_id;
  if a is not null and b is not null then
    if a = b then
      perform public.duel_resolve(p_id, a, '');
      return json_build_object('ok', true, 'state', 'done');
    end if;
    update public.duels set status = 'disputed' where id = p_id;
    select name into na from public.profiles where id = d.challenger;
    select name into nb from public.profiles where id = d.opponent;
    perform public.guild_post(d.guild, null, 'system', '⚖ Duell „' || d.custom || '“ (' || na || ' vs. ' || nb || '): Die Meldungen widersprechen sich – ein Moderator entscheidet.', null);
    return json_build_object('ok', true, 'state', 'disputed');
  end if;
  return json_build_object('ok', true, 'state', 'waiting');
end $$;

-- Liste mit Live-Fortschritt (+ individuelle Felder)
create or replace function public.duels_list() returns json
language plpgsql security definer set search_path = public as $$
declare g text := public.my_guild();
begin
  if g is null then return '[]'; end if;
  perform public.duel_settle(g);
  return (select coalesce(json_agg(t order by t.sort, t.created_at desc), '[]') from (
    select d.id, d.goal, d.mode, d.target, d.days, d.stake, d.status, d.start_day, d.end_day, d.result, d.created_at,
      d.challenger, d.opponent, d.winner, d.custom, coalesce(d.proposer, d.challenger) as proposer, d.rounds, d.a_claim, d.b_claim,
      pa.name as a_name, pa.avatar_url as a_av, pb.name as b_name, pb.avatar_url as b_av,
      case when d.status = 'active' and d.goal <> 'custom' then public.duel_score(d.challenger, d.goal, d.start_day, least(d.end_day, public.berlin_today())) end as a_score,
      case when d.status = 'active' and d.goal <> 'custom' then public.duel_score(d.opponent,   d.goal, d.start_day, least(d.end_day, public.berlin_today())) end as b_score,
      case d.status when 'pending' then 0 when 'disputed' then 1 when 'active' then 1 else 2 end as sort
    from public.duels d left join public.profiles pa on pa.id = d.challenger left join public.profiles pb on pb.id = d.opponent
    where d.guild = g and (d.status in ('pending','active','disputed') or d.created_at > now() - interval '30 days')
    limit 30) t);
end $$;

-- Streitfälle für Admin/Mods (gildenübergreifend)
create or replace function public.duel_disputes() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_role() is null then raise exception 'keine Berechtigung'; end if;
  return coalesce((select json_agg(x order by x.end_day) from (
    select d.id, d.custom, d.days, d.stake, d.start_day, d.end_day, d.challenger, d.opponent, d.a_claim, d.b_claim,
      pa.name as a_name, pb.name as b_name
    from public.duels d left join public.profiles pa on pa.id = d.challenger left join public.profiles pb on pb.id = d.opponent
    where d.status = 'disputed') x), '[]'::json);
end $$;

-- Streitfall entscheiden: v = 'a' | 'b' | 'draw' (eigene Duelle nur durch den Admin)
create or replace function public.duel_judge(p_id bigint, p_v text) returns json
language plpgsql security definer set search_path = public as $$
declare r text := public.my_role(); d public.duels; jn text;
begin
  if r is null then raise exception 'keine Berechtigung'; end if;
  select * into d from public.duels where id = p_id;
  if d.id is null or d.status <> 'disputed' then raise exception 'Kein offener Streitfall'; end if;
  if auth.uid() in (d.challenger, d.opponent) and r <> 'admin' then raise exception 'Eigene Duelle darf ein Mod nicht entscheiden'; end if;
  if p_v not in ('a','b','draw') then raise exception 'Ungültig'; end if;
  select name into jn from public.profiles where id = auth.uid();
  update public.duels set judged_by = auth.uid() where id = p_id;
  perform public.duel_resolve(p_id, p_v, ' (entschieden von ' || coalesce(jn, 'Moderator') || ')');
  return json_build_object('ok', true);
end $$;

revoke all on function public.duel_challenge(uuid, text, text, int, int, int, text), public.duel_counter(bigint, text, text, int, int, int, text),
  public.duel_answer(bigint, boolean), public.duel_cancel(bigint), public.duel_claim_result(bigint, text), public.duels_list(),
  public.duel_disputes(), public.duel_judge(bigint, text) from public, anon;
grant execute on function public.duel_challenge(uuid, text, text, int, int, int, text), public.duel_counter(bigint, text, text, int, int, int, text),
  public.duel_answer(bigint, boolean), public.duel_cancel(bigint), public.duel_claim_result(bigint, text), public.duels_list(),
  public.duel_disputes(), public.duel_judge(bigint, text) to authenticated;
