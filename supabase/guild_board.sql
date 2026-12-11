-- ARISE · Tagesquests der Gildenmitglieder (11.12.2026)
-- Jeder Spieler meldet seine heutigen Tagesquests mit Fortschritt (Name, Stand, Ziel, erledigt).
-- Gildenmitglieder sehen sie kompakt in der Mitgliederliste. Nur die eigene Gilde, nur heute.

alter table public.daily_log add column if not exists board jsonb;

-- Eigenen Stand melden (überschreibt den heutigen Stand; daily_log.quests_done bleibt unberührt)
create or replace function public.log_board(p_board jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if p_board is null or jsonb_typeof(p_board) <> 'array' or jsonb_array_length(p_board) > 16
     or octet_length(p_board::text) > 4000 then
    raise exception 'Ungültige Quest-Liste';
  end if;
  insert into public.daily_log (user_id, day, board)
  values (auth.uid(), public.berlin_today(), p_board)
  on conflict (user_id, day) do update set board = excluded.board, updated_at = now();
end $$;

-- Heutige Quest-Stände aller Mitglieder der eigenen Gilde
create or replace function public.guild_board() returns json
language sql security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('user_id', l.user_id, 'board', l.board, 'updated_at', l.updated_at)), '[]')
  from public.daily_log l
  join public.profiles p on p.id = l.user_id
  where l.day = public.berlin_today() and l.board is not null
    and public.my_guild() is not null and p.guild = public.my_guild();
$$;

revoke all on function public.log_board(jsonb), public.guild_board() from public, anon;
grant execute on function public.log_board(jsonb), public.guild_board() to authenticated;

-- Nachtrag 11.12.2026: Mitglieder mit älterer App-Version melden noch keine Liste.
-- Für sie liefert guild_board einen Auszug aus dem gespeicherten Spielstand: nur Quest-Liste mit Zielen
-- und den heutigen Stand (Mengen, Wasser, Haken, Anzahl Dungeons) – keine weiteren Daten.
create or replace function public.guild_board() returns json
language sql security definer set search_path = public as $$
  with mem as (
    select p.id from public.profiles p where public.my_guild() is not null and p.guild = public.my_guild()
  ), t as (select public.berlin_today() as d, public.berlin_today()::text as k)
  select coalesce(json_agg(x), '[]') from (
    select l.user_id, l.board, l.updated_at, null::json as raw
      from public.daily_log l, t where l.day = t.d and l.board is not null and l.user_id in (select id from mem)
    union all
    select s.user_id, null::jsonb, s.updated_at, json_build_object(
        'quests', (select coalesce(jsonb_agg(jsonb_build_object('id', q->'id', 'name', q->'name', 'target', q->'target', 'auto', q->'auto',
                     'cat', q->'cat', 'extra', q->'extra')), '[]'::jsonb) from jsonb_array_elements(coalesce(s.data->'settings'->'quests', '[]'::jsonb)) q),
        'protein', s.data->'settings'->'protein', 'waterGoal', s.data->'settings'->'waterGoal', 'extraMode', s.data->'settings'->'extraMode',
        'q', s.data->'days'->t.k->'q', 'water', s.data->'days'->t.k->'water', 'flags', s.data->'days'->t.k->'flags',
        'dungeons', (select count(*) from jsonb_array_elements(case when jsonb_typeof(s.data->'workouts') = 'array' then s.data->'workouts' else '[]'::jsonb end) w where w->>'date' = t.k))
      from public.saves s, t
      where s.user_id in (select id from mem) and s.data->'days' ? t.k
        and not exists (select 1 from public.daily_log l where l.user_id = s.user_id and l.day = t.d and l.board is not null)
  ) x;
$$;
revoke all on function public.guild_board() from public, anon;
grant execute on function public.guild_board() to authenticated;
