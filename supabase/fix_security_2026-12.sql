-- =====================================================================
-- ARISE · Sicherheits-Korrekturen Dezember 2026 (Security Audit)
--
-- Reihenfolge: NACH allen anderen Dateien ausführen (setup, guild2, duels, duels_custom,
-- raid, review, leaderboard, titles …). Wird eine ältere Datei später erneut ausgeführt,
-- überschreibt sie Teile dieser Korrekturen → danach diese Datei noch einmal ausführen.
--
-- Kann gefahrlos mehrfach ausgeführt werden. Spielstände (saves) werden nicht verändert,
-- bestehende Profilwerte bleiben erhalten (sie bilden die Ausgangsbasis für die neuen Prüfungen).
--
--  1. Profile: Spielwerte nur noch über profile_sync() mit Plausibilitätsprüfung; log_day() enger gedeckelt
--  2. Gildenbeitritt: auch bei verwaister Gilde nur mit Zustimmung; Führung übernehmen nur als Mitglied
--  3. Rangliste: fremde Gilden-Codes nicht mehr sichtbar (neutrale ID); Rate-Limit für Beitrittsanfragen
--  4. avatar_url: nur eigene Bilder aus dem avatars-Bucket dieses Projekts
--  5. title_claim(): Zeitpunkt setzt der Server (now())
--  8. step_tokens: Schlüssel nur noch als SHA-256-Hash gespeichert
--  (6. CSP in index.html und 7. CORS in der Edge Function meal-scan sind keine SQL-Änderungen.)
-- =====================================================================

-- Supabase-Projekt, aus dem Bilder stammen dürfen (Profilbilder, Boss-Bilder)
create or replace function public.storage_public_prefix(bucket text) returns text
language sql immutable as $$
  select 'https://ymyuxqmyxekwhebcbgxh.supabase.co/storage/v1/object/public/' || bucket || '/'
$$;

-- Ganzzahl aus Client-JSON lesen: ungültig → null, sonst auf [lo, hi] begrenzt
create or replace function public.safe_int(v text, lo bigint, hi bigint) returns bigint
language sql immutable as $$
  select case when v ~ '^\s*-?[0-9]{1,15}(\.[0-9]+)?\s*$' then greatest(lo, least(hi, round(btrim(v)::numeric)::bigint)) end
$$;


-- =====================================================================
-- 4. avatar_url: nur https://<projekt>.supabase.co/storage/v1/object/public/avatars/<eigene uid>/<datei>
--    (vor Fix 1, weil profile_sync() dieselbe Prüfung nutzt)
-- =====================================================================
create or replace function public.avatar_url_ok(u text, uid uuid) returns boolean
language sql immutable as $$
  select u is null
      or (uid is not null
          and left(u, char_length(public.storage_public_prefix('avatars') || uid::text || '/'))
              = public.storage_public_prefix('avatars') || uid::text || '/'
          and substr(u, char_length(public.storage_public_prefix('avatars') || uid::text || '/') + 1) ~ '^[A-Za-z0-9._-]{1,100}$')
$$;

-- Fremde Adressen (Tracking-Pixel o. Ä.) entfernen; Bilder aus dem eigenen Ordner bleiben unverändert.
update public.profiles set avatar_url = null where not public.avatar_url_ok(avatar_url, id);
alter table public.profiles drop constraint if exists avatar_url_own;
alter table public.profiles add constraint avatar_url_own check (public.avatar_url_ok(avatar_url, id));

-- Boss-Bilder: ebenfalls nur aus diesem Projekt (vorher war jedes *.supabase.co erlaubt)
create or replace function public.raid_set_image(p_raid bigint, p_url text) returns json
language plpgsql security definer set search_path = public as $$
declare g text := public.my_guild();
begin
  if not exists (select 1 from public.guilds gl where gl.code = g and gl.created_by = auth.uid()) then
    raise exception 'Nur der Gildenführer darf das Boss-Bild ändern';
  end if;
  if p_url is not null and (left(p_url, char_length(public.storage_public_prefix('boss-images'))) <> public.storage_public_prefix('boss-images')
                            or substr(p_url, char_length(public.storage_public_prefix('boss-images')) + 1) !~ '^[A-Za-z0-9._/-]{1,200}$'
                            or p_url like '%..%') then
    raise exception 'Ungültige Bildadresse';
  end if;
  update public.raids set boss = boss || jsonb_build_object('image', p_url) where id = p_raid and guild = g;
  return json_build_object('ok', found);
end $$;
revoke all on function public.raid_set_image(bigint, text) from public, anon;
grant execute on function public.raid_set_image(bigint, text) to authenticated;


-- =====================================================================
-- 1a. Profile: direkt änderbar sind nur noch name, motto, avatar_url, title (und guild,
--     deren Wechsel guild_join_guard prüft). Spielwerte laufen über profile_sync().
-- =====================================================================
revoke insert, update on public.profiles from authenticated;   -- entfernt auch alte Spalten-Rechte
grant insert (id, name, motto, avatar_url, title, guild) on public.profiles to authenticated;
grant update (name, motto, avatar_url, title, guild)     on public.profiles to authenticated;

-- Abgleich-Fenster: Tag des ersten Abgleichs und die Werte zu Beginn dieses Tages
alter table public.profiles add column if not exists sync_day date;
alter table public.profiles add column if not exists sync_base jsonb;

alter table public.profiles drop constraint if exists title_len;
alter table public.profiles add constraint title_len check (char_length(title) <= 80) not valid;

-- Rang aus dem Level (gleiche Schwellen wie rankOf in app.js)
create or replace function public.rank_of_level(l int) returns text
language sql immutable as $$
  select case when l >= 70 then 'S' when l >= 50 then 'A' when l >= 32 then 'B' when l >= 28 then 'C' when l >= 16 then 'D' else 'E' end
$$;

-- Level aus Gesamt-XP (wie levelFromTotal in app.js: 300 XP für Level 1, je Level +457,93)
create or replace function public.level_of_total(total bigint) returns int
language plpgsql immutable as $$
declare l int := 1; rest bigint := greatest(0, coalesce(total, 0)); need bigint;
begin
  loop
    exit when l >= 100;
    need := round(300 + 457.93 * (l - 1));
    exit when rest < need;
    rest := rest - need; l := l + 1;
  end loop;
  return l;
end $$;

-- Die App meldet ihren Stand; der Server übernimmt ihn nur, soweit er plausibel ist.
-- Grenzen pro Tag (seit dem letzten Abgleich-Tag, auch über Offline-Tage hinweg):
--   Gesamt-XP  + 1.400 je Tag (600 Tageslimit + Spielraum für Turm-Bosse ohne Limit)
--              + alle XP, die der Server selbst ausgezahlt hat (Duelle, Raids, freigegebene Dungeons)
--   Serie +1, Turm +1, Dungeons +20, Bosse +10 je Tag
-- Was darüber liegt, wird gekappt (kein Fehler); die Rangliste holt in den nächsten Tagen auf.
-- Level, Rang, beste Serie und Wochen-XP berechnet der Server aus diesen Werten.
-- Turm, Bosse, Dungeons, beste Serie und Level sinken nicht – außer bei „Alles zurücksetzen“ (Gesamt-XP 0, Level 1).
create or replace function public.profile_sync(p jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  t date := public.berlin_today(); ws date := public.week_monday(public.berlin_today());
  o public.profiles; r public.profiles;
  d0 date; base jsonb; days int; since timestamptz; payout bigint; budget bigint; is_reset boolean;
  c_xp bigint; c_lvl bigint; c_streak bigint; c_bosses bigint; c_dung bigint; c_tower bigint; c_week bigint;
  n_xp bigint; n_lvl int; calc int; n_streak int; n_best int; n_bosses int; n_dung int; n_tower int; n_week bigint;
  n_name text; n_motto text; n_title text; n_avatar text; clamped text[] := '{}';
begin
  if uid is null then raise exception 'nicht angemeldet'; end if;
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'ungültige Daten'; end if;

  insert into public.profiles (id, name) values (uid, left(coalesce(nullif(btrim(p->>'name'), ''), 'Spieler'), 30))
    on conflict (id) do nothing;
  select * into o from public.profiles where id = uid for update;

  -- Fenster: ab dem letzten Abgleich-Tag; beim ersten Aufruf nach dem Update gelten die bisherigen Werte als Basis
  if o.sync_day is null or o.sync_base is null then
    d0 := least(coalesce((o.updated_at at time zone 'Europe/Berlin')::date, t), t);
    base := jsonb_build_object('xp', o.total_xp, 'streak', o.streak, 'bosses', o.bosses, 'dungeons', o.dungeons, 'tower', o.tower);
  else
    d0 := least(o.sync_day, t); base := o.sync_base;
  end if;
  days := t - d0 + 1;
  since := d0::timestamp at time zone 'Europe/Berlin';

  -- XP, die der Server seit Fensterbeginn selbst gutgeschrieben hat (in der App ohne Tageslimit)
  select coalesce(sum(x), 0) into payout from (
    select xp as x from public.duel_payouts where user_id = uid and xp > 0 and created_at >= since
    union all select xp from public.raid_rewards where user_id = uid and xp > 0 and created_at >= since
    union all select xp from public.reviews where user_id = uid and status = 'approved' and xp > 0 and decided_at >= since
  ) z;

  c_xp     := public.safe_int(p->>'total_xp', 0, 100000000);
  c_lvl    := public.safe_int(p->>'level', 1, 100);
  c_streak := public.safe_int(p->>'streak', 0, 100000);
  c_bosses := public.safe_int(p->>'bosses', 0, 1000000);
  c_dung   := public.safe_int(p->>'dungeons', 0, 1000000);
  c_tower  := public.safe_int(p->>'tower', 0, 100);
  c_week   := public.safe_int(p->>'week_xp', 0, 100000000);
  is_reset := c_xp = 0 and coalesce(c_lvl, 1) = 1 and o.total_xp > 0;

  -- Gesamt-XP
  budget := coalesce((base->>'xp')::bigint, o.total_xp) + days * 1400 + payout;
  n_xp := coalesce(c_xp, o.total_xp);
  if n_xp > budget then n_xp := least(n_xp, greatest(o.total_xp, budget)); clamped := clamped || 'total_xp'::text; end if;

  -- Level passend zu den Gesamt-XP (±1 Toleranz für Rundung); ein schon gespeichertes höheres Level bleibt
  calc := public.level_of_total(n_xp);
  n_lvl := least(greatest(coalesce(c_lvl, calc)::int, calc - 1, 1),                    -- nicht unter die Gesamt-XP
                 greatest(calc + 1, case when is_reset then 1 else o.level end));      -- nicht darüber (altes Level bleibt gültig)
  if c_lvl is not null and n_lvl <> c_lvl then clamped := clamped || 'level'::text; end if;

  -- Serie: höchstens +1 je Tag; beste Serie ≥ Serie und sinkt nicht
  n_streak := least(coalesce(c_streak, o.streak), greatest(o.streak, coalesce((base->>'streak')::int, o.streak) + days))::int;
  if c_streak is not null and n_streak < c_streak then clamped := clamped || 'streak'::text; end if;
  n_best := greatest(case when is_reset then 0 else o.best_streak end, n_streak);

  -- Zähler: begrenzter Zuwachs je Tag, kein Absinken (außer beim Zurücksetzen)
  n_bosses := least(coalesce(c_bosses, o.bosses), greatest(o.bosses, coalesce((base->>'bosses')::int, o.bosses) + days * 10))::int;
  n_dung   := least(coalesce(c_dung, o.dungeons), greatest(o.dungeons, coalesce((base->>'dungeons')::int, o.dungeons) + days * 20))::int;
  n_tower  := least(coalesce(c_tower, o.tower), greatest(o.tower, coalesce((base->>'tower')::int, o.tower) + days), 100)::int;
  if c_bosses is not null and n_bosses < c_bosses then clamped := clamped || 'bosses'::text; end if;
  if c_dung   is not null and n_dung   < c_dung   then clamped := clamped || 'dungeons'::text; end if;
  if c_tower  is not null and n_tower  < c_tower  then clamped := clamped || 'tower'::text; end if;
  if not is_reset then
    n_bosses := greatest(n_bosses, o.bosses); n_dung := greatest(n_dung, o.dungeons); n_tower := greatest(n_tower, o.tower);
  end if;

  -- Wochen-XP: nie mehr als der bestätigte Zuwachs seit dem letzten Abgleich (plus der bisherige Wochenwert)
  n_week := least(coalesce(c_week, 0),
                  (case when o.week_start = ws then o.week_xp else 0 end) + greatest(0, n_xp - o.total_xp));
  if is_reset then n_week := 0; end if;

  -- Anzeige-Felder (gleiche Regeln wie bei direkten Änderungen)
  n_name  := left(coalesce(nullif(btrim(p->>'name'), ''), o.name), 30);
  n_motto := case when p ? 'motto' then left(coalesce(p->>'motto', ''), 80) else o.motto end;
  n_title := case when p ? 'title' then left(coalesce(p->>'title', ''), 80) else o.title end;
  n_avatar := o.avatar_url;
  if p ? 'avatar_url' then
    if nullif(p->>'avatar_url', '') is null then n_avatar := null;
    elsif public.avatar_url_ok(p->>'avatar_url', uid) then n_avatar := p->>'avatar_url';
    end if;   -- ungültige Adresse: alte bleibt
  end if;

  update public.profiles set
    name = n_name, motto = n_motto, title = n_title, avatar_url = n_avatar,
    total_xp = n_xp, level = n_lvl, rank = public.rank_of_level(n_lvl),
    week_xp = n_week, week_start = ws, streak = n_streak, best_streak = n_best,
    bosses = n_bosses, dungeons = n_dung, tower = n_tower,
    penalty = case when p->>'penalty' in ('true', 'false') then (p->>'penalty')::boolean else o.penalty end,
    -- neuer Tag → die zuletzt bestätigten Werte sind die Basis für heute
    sync_base = case when o.sync_day is distinct from t or is_reset
                     then jsonb_build_object('xp', case when is_reset then 0 else o.total_xp end,
                                             'streak', case when is_reset then 0 else o.streak end,
                                             'bosses', n_bosses, 'dungeons', n_dung, 'tower', n_tower)
                     else o.sync_base end,
    sync_day = t
  where id = uid
  returning * into r;

  return (to_jsonb(r) - 'sync_base' - 'sync_day') || jsonb_build_object('clamped', to_jsonb(clamped));
end $$;
revoke all on function public.profile_sync(jsonb) from public, anon;
grant execute on function public.profile_sync(jsonb) to authenticated;


-- =====================================================================
-- 1b. log_day(): realistischere Obergrenzen.
--     ACHTUNG: Das ist nur eine Begrenzung, keine echte Prüfung. Der Server kann nicht nachprüfen,
--     ob die Quests/Trainings wirklich erledigt wurden; er verhindert nur absurde Werte.
--     Höchstens 20 erledigte Quests und 8 Trainings pro Tag; „alle erledigt“ nur mit mind. 1 Quest.
-- =====================================================================
create or replace function public.log_day(p_quests int, p_all boolean, p_workouts int) returns void
language plpgsql security definer set search_path = public as $$
declare q int := least(greatest(coalesce(p_quests, 0), 0), 20);
        w int := least(greatest(coalesce(p_workouts, 0), 0), 8);
begin
  if auth.uid() is null then return; end if;
  insert into public.daily_log (user_id, day, quests_done, all_done, workouts)
  values (auth.uid(), public.berlin_today(), q, coalesce(p_all, false) and q > 0, w)
  on conflict (user_id, day) do update set
    quests_done = greatest(daily_log.quests_done, excluded.quests_done),
    all_done    = daily_log.all_done or excluded.all_done,
    workouts    = greatest(daily_log.workouts, excluded.workouts),
    updated_at  = now();
end $$;
revoke all on function public.log_day(int, boolean, int) from public, anon;
grant execute on function public.log_day(int, boolean, int) to authenticated;


-- =====================================================================
-- 2. Gildenbeitritt ohne Zustimmung
--    Direkt beitreten (guild setzen) nur noch, wenn die Gilde noch nicht existiert (Gründung),
--    man selbst Führer ist, oder arise.allow_join gesetzt ist (guild_answer / guild_request).
--    Verwaiste Gilde (created_by = null): Vergleich mit „is distinct from“ → Beitritt blockiert.
--    Gilde ohne Namen (Mitglieder, aber keine Zeile in guilds) gilt ebenfalls als bestehend.
-- =====================================================================
create or replace function public.guild_join_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.guild is not null and new.guild is distinct from (case when tg_op = 'UPDATE' then old.guild else null end)
     and coalesce(current_setting('arise.allow_join', true), '') <> '1'
     and (exists (select 1 from public.guilds gl where gl.code = new.guild and gl.created_by is distinct from new.id)
          or (not exists (select 1 from public.guilds gl where gl.code = new.guild)
              and exists (select 1 from public.profiles p where p.guild = new.guild and p.id <> new.id))) then
    raise exception 'Beitritt nur mit Zustimmung des Gildenführers';
  end if;
  return new;
end $$;
drop trigger if exists profiles_join_guard on public.profiles;
create trigger profiles_join_guard before insert or update of guild on public.profiles
  for each row execute function public.guild_join_guard();

-- Führung übernehmen (verwaiste Gilde oder Führer ist nicht mehr Mitglied): nur, wer schon Mitglied ist.
-- Mitglied wird man nur noch über Gründung oder Annahme (siehe Trigger oben).
drop policy if exists "gilde_umbenennen" on public.guilds;
create policy "gilde_umbenennen" on public.guilds for update to authenticated
  using (code = public.my_guild() and (
    created_by = auth.uid()
    or created_by is null
    or not exists (select 1 from public.profiles p where p.id = guilds.created_by and p.guild = guilds.code)))
  with check (code = public.my_guild() and created_by = auth.uid());


-- =====================================================================
-- 3a. Beitrittsanfragen: höchstens 5 pro Tag und Spieler (auch Fehlversuche mit falschem Code zählen).
--     Fehler kommen als {"status":"error"} zurück statt als Exception, damit der Versuch gezählt bleibt.
-- =====================================================================
create table if not exists public.guild_request_log (
  id         bigserial primary key,
  user_id    uuid not null references auth.users on delete cascade,
  guild      text not null,
  created_at timestamptz not null default now()
);
create index if not exists guild_request_log_idx on public.guild_request_log (user_id, created_at desc);
alter table public.guild_request_log enable row level security;
revoke all on public.guild_request_log from public, anon, authenticated;

create or replace function public.guild_request(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); c text := upper(btrim(coalesce(p_code, ''))); gl public.guilds; nm text; n int;
begin
  if uid is null then raise exception 'Nicht angemeldet'; end if;
  if c !~ '^[A-Z0-9-]{4,20}$' then return json_build_object('status', 'error', 'message', 'Ungültiger Gilden-Code'); end if;

  -- eigene Gilde: kein Limit
  select * into gl from public.guilds where code = c;
  if found and gl.created_by = uid then
    perform set_config('arise.allow_join', '1', true);
    update public.profiles set guild = c where id = uid;
    return json_build_object('status', 'joined', 'name', gl.name);
  end if;
  if (select guild from public.profiles where id = uid) = c then
    return json_build_object('status', 'member', 'name', coalesce(gl.name, 'Gilde'));
  end if;

  select count(*) into n from public.guild_request_log
   where user_id = uid and (created_at at time zone 'Europe/Berlin')::date = public.berlin_today();
  if n >= 5 then
    return json_build_object('status', 'error', 'reason', 'limit', 'message', 'Heute schon 5 Beitrittsanfragen – morgen wieder.');
  end if;
  insert into public.guild_request_log (user_id, guild) values (uid, c);

  if gl.code is null then
    -- Gilde ohne Namen (nur Mitglieder): das älteste Mitglied wird Führer, damit Anfragen beantwortet werden können
    insert into public.guilds (code, name, created_by)
      select c, 'Gilde', p.id from public.profiles p join auth.users u on u.id = p.id
       where p.guild = c order by u.created_at limit 1
      on conflict (code) do nothing;
    select * into gl from public.guilds where code = c;
    if not found then return json_build_object('status', 'error', 'message', 'Diese Gilde gibt es nicht'); end if;
  end if;

  insert into public.guild_requests (user_id, guild) values (uid, c)
    on conflict (user_id) do update set guild = excluded.guild, created_at = now();
  select name into nm from public.profiles where id = uid;
  perform public.guild_post(c, null, 'system', '📨 ' || coalesce(nm, 'Ein Spieler') || ' möchte der Gilde beitreten.', gl.created_by);
  return json_build_object('status', 'pending', 'name', gl.name);
end $$;
revoke all on function public.guild_request(text) from public, anon;
grant execute on function public.guild_request(text) to authenticated;


-- =====================================================================
-- 3b. Rangliste: Gilden-Code nur noch für die eigene Gilde.
--     Alle Gilden bekommen eine neutrale ID (Hash mit geheimem Salz, nicht zurückrechenbar).
-- =====================================================================
create table if not exists public.app_secrets (
  k text primary key,
  v text not null
);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from public, anon, authenticated;
insert into public.app_secrets (k, v)
values ('guild_id_salt', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (k) do nothing;

create or replace function public.guild_public_id(c text) returns text
language sql stable security definer set search_path = public as $$
  select case when c is null then null else
    left(encode(sha256(convert_to((select v from public.app_secrets where k = 'guild_id_salt') || ':' || c, 'UTF8')), 'hex'), 16) end
$$;
revoke all on function public.guild_public_id(text) from public, anon, authenticated;

create or replace function public.leaderboard() returns json
language plpgsql stable security definer set search_path = public as $$
declare ws date := public.week_monday(public.berlin_today()); mg text := public.my_guild();
begin
  if auth.uid() is null then raise exception 'nicht angemeldet'; end if;
  return json_build_object(
    'week_start', ws,
    'players', coalesce((select json_agg(x) from (
      select p.id, p.name, p.avatar_url,
             case when p.guild = mg then p.guild end as guild,        -- Code nur bei der eigenen Gilde
             public.guild_public_id(p.guild) as guild_id, g.name as guild_name,
             p.level, p.rank, p.title, p.total_xp,
             case when p.week_start = ws then p.week_xp else 0 end as week_xp,
             p.streak, p.best_streak, p.bosses, p.dungeons, p.tower, p.penalty, p.updated_at,
             coalesce(q.quests, 0) as quests, coalesce(q.perfect, 0) as perfect_days,
             coalesce(d.won, 0) as duels_won, coalesce(d.played, 0) as duels_played,
             coalesce(h.dmg, 0) as raid_dmg,
             (select role from public.app_roles a where a.user_id = p.id) as role
      from public.profiles p
      left join public.guilds g on g.code = p.guild
      left join (select user_id, sum(quests_done) as quests, count(*) filter (where all_done) as perfect
                 from public.daily_log group by user_id) q on q.user_id = p.id
      left join (select u, count(*) filter (where won) as won, count(*) as played from (
                   select challenger as u, winner = challenger as won from public.duels where status = 'done'
                   union all
                   select opponent, winner = opponent from public.duels where status = 'done') z group by u) d on d.u = p.id
      left join (select user_id, sum(damage) as dmg from public.raid_hits group by user_id) h on h.user_id = p.id
      where p.total_xp > 0 or p.level > 1
    ) x), '[]'::json),
    'guilds', coalesce((select json_agg(y) from (
      select public.guild_public_id(p.guild) as id,
             case when p.guild = mg then p.guild end as code,
             coalesce(g.name, 'Gilde') as name, count(*) as members,
             sum(p.total_xp) as total_xp,
             sum(case when p.week_start = ws then p.week_xp else 0 end) as week_xp,
             round(avg(p.level), 1) as avg_level, max(p.tower) as tower_max,
             (select count(*) from public.raids r where r.guild = p.guild and r.status = 'defeated') as raids_won,
             (select coalesce(sum(h.damage), 0) from public.raid_hits h join public.raids r on r.id = h.raid_id where r.guild = p.guild) as raid_dmg
      from public.profiles p left join public.guilds g on g.code = p.guild
      where p.guild is not null
      group by p.guild, g.name
    ) y), '[]'::json)
  );
end $$;
revoke all on function public.leaderboard() from public, anon;
grant execute on function public.leaderboard() to authenticated;


-- Moderations-Team (role_list) zeigte bisher ebenfalls die Gilden-Codes von Admin/Mods → nur noch die eigene Gilde
create or replace function public.role_list() returns json
language plpgsql stable security definer set search_path = public as $$
declare mg text := public.my_guild();
begin
  if auth.uid() is null then raise exception 'nicht angemeldet'; end if;
  return coalesce((select json_agg(x order by x.role, x.name) from (
    select a.user_id, a.role, p.name, case when p.guild = mg then p.guild end as guild, a.added_at
    from public.app_roles a left join public.profiles p on p.id = a.user_id) x), '[]'::json);
end $$;
revoke all on function public.role_list() from public, anon;
grant execute on function public.role_list() to authenticated;


-- =====================================================================
-- 5. title_claim(): Zeitpunkt nur noch vom Server (now()). p_ats bleibt als Parameter für ältere
--    App-Versionen bestehen, wird aber ignoriert. Wer zuerst meldet, ist Erster der Welt.
--    Bereits vergebene „Erster der Welt“-Titel bleiben unverändert.
-- =====================================================================
create or replace function public.title_claim(p_ids text[], p_ats bigint[]) returns void
language plpgsql security definer set search_path = public as $$
declare i int;
begin
  if auth.uid() is null then raise exception 'nicht angemeldet'; end if;
  if coalesce(array_length(p_ids, 1), 0) > 300 then raise exception 'zu viele'; end if;
  for i in 1 .. coalesce(array_length(p_ids, 1), 0) loop
    continue when p_ids[i] is null or p_ids[i] !~ '^[a-z0-9_]{2,40}$';
    insert into public.title_firsts (id, user_id, at) values (p_ids[i], auth.uid(), now())
    on conflict (id) do nothing;
  end loop;
end $$;
revoke all on function public.title_claim(text[], bigint[]) from public, anon;
grant execute on function public.title_claim(text[], bigint[]) to authenticated;


-- =====================================================================
-- 8. step_tokens: nur noch SHA-256-Hash speichern.
--    Die App schreibt weiterhin {user_id, token}; ein Trigger ersetzt den Klartext sofort durch den Hash.
--    Bestehende Schlüssel werden umgerechnet → vorhandene iPhone-Kurzbefehle funktionieren weiter.
--    (sha256() ist in Postgres eingebaut; pgcrypto wird dafür nicht gebraucht.)
-- =====================================================================
create or replace function public.step_token_hash(t text) returns text
language sql immutable as $$ select encode(sha256(convert_to(t, 'UTF8')), 'hex') $$;

alter table public.step_tokens add column if not exists token_hash text;
alter table public.step_tokens alter column token drop not null;

-- Beim INSERT bleibt der Klartext bis zum Ende der Anweisung stehen: Nur so landet er beim Upsert der App
-- (insert … on conflict do update set token = excluded.token) im UPDATE-Zweig, der dann den neuen Hash setzt.
-- Ein AFTER-INSERT-Trigger leert ihn sofort danach – gespeichert (committed) wird nie Klartext.
create or replace function public.step_tokens_hash() returns trigger
language plpgsql as $$
begin
  if new.token is not null then
    if char_length(new.token) < 24 then raise exception 'Schlüssel zu kurz'; end if;
    new.token_hash := public.step_token_hash(new.token);
    if tg_op = 'UPDATE' then new.token := null; end if;
  end if;
  if new.token_hash is null or new.token_hash !~ '^[0-9a-f]{64}$' then raise exception 'Schlüssel fehlt'; end if;
  return new;
end $$;
create or replace function public.step_tokens_clear() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.step_tokens set token = null where user_id = new.user_id and token is not null;
  return null;
end $$;
revoke all on function public.step_tokens_clear() from public, anon, authenticated;
drop trigger if exists step_tokens_hash on public.step_tokens;
create trigger step_tokens_hash before insert or update on public.step_tokens
  for each row execute function public.step_tokens_hash();
drop trigger if exists step_tokens_clear on public.step_tokens;
create trigger step_tokens_clear after insert on public.step_tokens
  for each row execute function public.step_tokens_clear();

update public.step_tokens set token = token where token is not null;   -- Trigger hasht und löscht den Klartext
create unique index if not exists step_tokens_hash_idx on public.step_tokens (token_hash);

revoke all on public.step_tokens from anon, authenticated;
-- Lesen bleibt erlaubt (eigene Zeile; die Spalte token ist immer leer) – nötig für den Upsert der App.
grant select, delete on public.step_tokens to authenticated;
grant insert (user_id, token), update (user_id, token) on public.step_tokens to authenticated;

create or replace function public.report_steps(p_token text, p_steps text, p_day date default null)
returns json language plpgsql security definer set search_path = public as $$
declare uid uuid; s int; d date; raw text;
begin
  if p_token is null or char_length(p_token) < 24 then raise exception 'Ungültiger Schlüssel' using errcode = '28000'; end if;
  select user_id into uid from public.step_tokens where token_hash = public.step_token_hash(p_token);
  if uid is null then raise exception 'Ungültiger Schlüssel' using errcode = '28000'; end if;
  d := coalesce(p_day, (now() at time zone 'Europe/Berlin')::date);
  if d < current_date - 2 or d > current_date + 1 then raise exception 'Ungültiges Datum'; end if;
  raw := regexp_replace(coalesce(p_steps, '0'), '[^0-9.,]', '', 'g');
  raw := regexp_replace(raw, '[.,][0-9]{1,2}$', '');   -- Nachkommastellen (1–2 Ziffern) weg
  raw := regexp_replace(raw, '[.,]', '', 'g');          -- Tausendertrennzeichen weg
  s := greatest(0, least(coalesce(nullif(left(raw, 12), '')::bigint, 0), 200000))::int;
  insert into public.step_logs (user_id, day, steps, updated_at) values (uid, d, s, now())
  on conflict (user_id, day) do update set steps = greatest(public.step_logs.steps, excluded.steps), updated_at = now();
  return json_build_object('ok', true, 'tag', d, 'schritte', s);
end $$;
revoke all on function public.report_steps(text, text, date) from public;
grant execute on function public.report_steps(text, text, date) to anon, authenticated;


-- ---------- Kontrolle ----------
select
  (select count(*) from public.profiles where not public.avatar_url_ok(avatar_url, id)) as fremde_avatare,   -- 0
  (select count(*) from public.step_tokens where token is not null)                    as klartext_schluessel, -- 0
  has_column_privilege('authenticated', 'public.profiles', 'total_xp', 'UPDATE')        as xp_direkt_aenderbar, -- false
  has_column_privilege('authenticated', 'public.profiles', 'name', 'UPDATE')            as name_aenderbar,      -- true
  (select count(*) from pg_proc where proname in ('profile_sync', 'guild_public_id', 'step_token_hash')) as neue_funktionen; -- 3
