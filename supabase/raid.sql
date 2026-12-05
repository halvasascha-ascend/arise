-- ============================================================
-- ARISE · Wochen-Raid (Boss-Dungeon pro Gilde)
-- Einmal im Supabase SQL Editor ausführen; kann mehrfach ausgeführt werden.
-- Alle Schreibzugriffe laufen über security-definer-Funktionen; Tabellen sind für Nutzer nur lesbar.
-- ============================================================

-- ---------- Hilfsfunktionen: Zeit in Deutschland, Wochenbeginn (Montag) ----------
create or replace function public.berlin_today() returns date
language sql stable as $$ select (now() at time zone 'Europe/Berlin')::date $$;
create or replace function public.week_monday(d date) returns date
language sql immutable as $$ select d - (extract(isodow from d)::int - 1) $$;

-- ---------- Boss-Vorlagen (im Tabelleneditor pflegbar, ohne Code) ----------
create table if not exists public.raid_bosses (
  id        serial primary key,
  name      text not null unique,
  series    text not null,
  lore      text not null,
  icon      text not null default '👹',
  color     text not null default '#ff3b5c',
  image_url text,
  tier      text not null default 'C' check (tier in ('E','D','C','B','A','S')),
  sort      int  not null default 100,
  active    boolean not null default true
);

-- ---------- Einstellungen (eine Zeile) ----------
create table if not exists public.raid_config (
  id            int primary key default 1 check (id = 1),
  base_hp       int not null default 2000,   -- HP pro aktivem Mitglied
  dmg_quest     int not null default 100,    -- Schaden pro erledigter Quest
  dmg_all_bonus int not null default 50,     -- Bonus, wenn alle Quests des Tages erledigt sind
  tier_mult     jsonb not null default '{"E":0.7,"D":0.85,"C":1,"B":1.15,"A":1.3,"S":1.6}',
  loot          jsonb not null default '{"win_xp":150,"top3_xp":100,"participation_xp":30}'
);
-- Registrierungstag-Regel gilt erst ab diesem Tag (erster Raid am 30.11.2026: alle dürfen sofort mitkämpfen)
alter table public.raid_config add column if not exists first_day_from date not null default '2026-12-01';
-- Schwierigkeit: Anteil des erwarteten Gilden-Schadens der Woche, den der Boss als HP bekommt
-- ("-1" = Boss einen Rang unter der Gilde, "0" = gleicher Rang, "1" = einen Rang darüber)
alter table public.raid_config add column if not exists difficulty jsonb not null default '{"-1":0.7,"0":0.8,"1":0.9}';
insert into public.raid_config (id) values (1) on conflict (id) do nothing;
alter table public.raid_rewards drop constraint if exists raid_rewards_kind_check;
alter table public.raid_rewards add constraint raid_rewards_kind_check check (kind in ('win','top3','participation','rage'));

-- ---------- Raids, Treffer, Belohnungen ----------
create table if not exists public.raids (
  id          bigserial primary key,
  guild       text not null,
  week_start  date not null,
  ends_at     timestamptz not null,
  boss_id     int  not null references public.raid_bosses,
  boss        jsonb not null,            -- Momentaufnahme des Bosses (Name, Lore, Symbol, Farbe, Rang, Bild)
  max_hp      int  not null,
  hp          int  not null,
  members     int  not null,
  status      text not null default 'active' check (status in ('active','defeated','escaped')),
  defeated_at timestamptz,
  created_at  timestamptz not null default now(),
  unique (guild, week_start)
);
-- Motto der Woche: diese Quest macht doppelten Schaden ({"key": "pushups", "name": "Liegestütze"})
alter table public.raids add column if not exists motto jsonb;
-- Raserei-Phase: nach dem Sieg steht der Boss als Elite-Form wieder auf (Bonus-Beute, zählt für den MVP)
alter table public.raids add column if not exists rage_max int not null default 0;
alter table public.raids add column if not exists rage_hp int not null default 0;
alter table public.raids add column if not exists rage_defeated_at timestamptz;
create table if not exists public.raid_hits (
  id         bigserial primary key,
  raid_id    bigint not null references public.raids on delete cascade,
  user_id    uuid   not null references auth.users on delete cascade,
  day        date   not null,
  quest_key  text   not null check (char_length(quest_key) between 1 and 40),
  damage     int    not null check (damage >= 0),
  created_at timestamptz not null default now(),
  unique (raid_id, user_id, day, quest_key)       -- jede Quest zählt einmal pro Tag
);
alter table public.raid_hits add column if not exists phase smallint not null default 1;   -- 2 = Raserei-Phase
create index if not exists raid_hits_raid_idx on public.raid_hits (raid_id, created_at desc);
create table if not exists public.raid_rewards (
  id         bigserial primary key,
  raid_id    bigint not null references public.raids on delete cascade,
  user_id    uuid   not null references auth.users on delete cascade,
  kind       text   not null check (kind in ('win','top3','participation','rage')),
  title      text,
  badge      text,
  xp         int    not null default 0,
  claimed    boolean not null default false,
  created_at timestamptz not null default now(),
  unique (raid_id, user_id, kind)
);

-- ---------- Zugriff: nur lesen; nur eigene Gilde bzw. eigene Belohnungen ----------
alter table public.raid_bosses  enable row level security;
alter table public.raid_config  enable row level security;
alter table public.raids        enable row level security;
alter table public.raid_hits    enable row level security;
alter table public.raid_rewards enable row level security;
revoke all on public.raid_bosses, public.raid_config, public.raids, public.raid_hits, public.raid_rewards from anon, authenticated;
grant select on public.raid_bosses, public.raid_config, public.raids, public.raid_hits, public.raid_rewards to authenticated;
drop policy if exists "raid_bosse_lesen"   on public.raid_bosses;
drop policy if exists "raid_config_lesen"  on public.raid_config;
drop policy if exists "raids_gilde_lesen"  on public.raids;
drop policy if exists "raid_hits_lesen"    on public.raid_hits;
drop policy if exists "raid_loot_selbst"   on public.raid_rewards;
create policy "raid_bosse_lesen"  on public.raid_bosses  for select to authenticated using (true);
create policy "raid_config_lesen" on public.raid_config  for select to authenticated using (true);
create policy "raids_gilde_lesen" on public.raids        for select to authenticated using (guild = public.my_guild());
create policy "raid_hits_lesen"   on public.raid_hits    for select to authenticated
  using (exists (select 1 from public.raids r where r.id = raid_id and r.guild = public.my_guild()));
create policy "raid_loot_selbst"  on public.raid_rewards for select to authenticated using (user_id = auth.uid());

-- ---------- Belohnungen verteilen ----------
create or replace function public.raid_award(p_raid bigint, p_won boolean) returns void
language plpgsql security definer set search_path = public as $$
declare cfg public.raid_config; r public.raids; bn text;
begin
  select * into cfg from public.raid_config where id = 1;
  select * into r from public.raids where id = p_raid;
  bn := r.boss->>'name';
  if p_won then
    insert into public.raid_rewards (raid_id, user_id, kind, title, badge, xp)
      select p_raid, h.user_id, 'win', 'Bezwinger: ' || bn, coalesce(r.boss->>'icon', '👑'), (cfg.loot->>'win_xp')::int
      from public.raid_hits h where h.raid_id = p_raid group by h.user_id having sum(h.damage) > 0
    on conflict do nothing;
    insert into public.raid_rewards (raid_id, user_id, kind, title, badge, xp)
      select p_raid, t.user_id, 'top3', 'Champion: ' || bn, '🏆', (cfg.loot->>'top3_xp')::int
      from (select h.user_id, sum(h.damage) s, max(h.created_at) last_hit
            from public.raid_hits h where h.raid_id = p_raid group by h.user_id having sum(h.damage) > 0
            order by s desc, last_hit asc limit 3) t
    on conflict do nothing;
  elsif p_won is null then   -- Raserei-Phase besiegt: Beute für alle mit Schaden in Phase 2
    insert into public.raid_rewards (raid_id, user_id, kind, title, badge, xp)
      select p_raid, h.user_id, 'rage', 'Raserei-Bezwinger: ' || bn, '🔥', 100
      from public.raid_hits h where h.raid_id = p_raid and h.phase = 2 group by h.user_id having sum(h.damage) > 0
    on conflict do nothing;
  else
    insert into public.raid_rewards (raid_id, user_id, kind, title, badge, xp)
      select p_raid, h.user_id, 'participation', null, null, (cfg.loot->>'participation_xp')::int
      from public.raid_hits h where h.raid_id = p_raid group by h.user_id having sum(h.damage) > 0
    on conflict do nothing;
  end if;
end $$;

-- ---------- Boss passend zum Rang der Gilde wählen ----------
-- Gilden-Rang = Durchschnitt der Ränge aller Mitglieder (E=0 … S=5).
-- 65 %: Boss im Gilden-Rang · 25 %: einen Rang höher (Herausforderung) · 10 %: einen Rang tiefer.
-- Gibt es in dem Rang keinen Boss, wird der nächstliegende Rang genommen. Bosse, gegen die die Gilde
-- am seltensten gekämpft hat, kommen zuerst dran (keine Wiederholung, solange es noch neue gibt).
create or replace function public.raid_pick_boss(g text) returns public.raid_bosses
language plpgsql security definer set search_path = public as $$
declare tiers text[] := array['E','D','C','B','A','S']; gi int; ti int; roll float := random(); b public.raid_bosses;
begin
  select coalesce(round(avg(coalesce(array_position(tiers, p.rank), 1) - 1)), 0)::int into gi from public.profiles p where p.guild = g;
  ti := case when roll < 0.65 then gi when roll < 0.90 then least(gi + 1, 5) else greatest(gi - 1, 0) end;
  select * into b from public.raid_bosses rb where rb.active
  order by abs(array_position(tiers, rb.tier) - 1 - ti),
           (select count(*) from public.raids x where x.guild = g and x.boss_id = rb.id),
           random()
  limit 1;
  return b;
end $$;
revoke all on function public.raid_pick_boss(text) from public, anon, authenticated;

-- ---------- Boss-HP: passend zu Mitgliederzahl und echter Stärke der Gilde ----------
-- Stärke eines Mitglieds = Schaden pro Tag, den es zuletzt im Schnitt gemacht hätte
-- (erledigte Quests der letzten 7 Tage aus dem Spielstand; neue Mitglieder: 50 %, mind. 20 %, max. 100 %).
create or replace function public.raid_member_power(p_user uuid, p_from date, p_to date) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare cfg public.raid_config; s jsonb; reg date; q int; full_day int; d date; f jsonb; n int := 0; got int := 0;
begin
  select * into cfg from public.raid_config where id = 1;
  select data into s from public.saves where user_id = p_user;
  select (created_at at time zone 'Europe/Berlin')::date into reg from auth.users where id = p_user;
  q := greatest(coalesce(jsonb_array_length(s->'settings'->'quests'), 4), 4);
  full_day := q * cfg.dmg_quest + cfg.dmg_all_bonus;                  -- maximaler Schaden an einem Tag
  if s is null then return full_day * 0.5; end if;                     -- noch kein Spielstand in der Cloud
  for d in select generate_series(greatest(p_from, coalesce(reg, p_from)), p_to, interval '1 day')::date loop
    f := coalesce(s->'days'->(d::text)->'flags', '{}'::jsonb);
    if f->>'rest' = '1' then continue; end if;                         -- Ruhetage zählen nicht
    n := n + 1;
    got := got + (select count(*) from jsonb_each_text(f) e where e.key like 'q\_%' and e.value = '1')::int * cfg.dmg_quest
               + case when f->>'questsDone' = '1' then cfg.dmg_all_bonus else 0 end;
  end loop;
  return full_day * case when n = 0 then 0.5 else least(1, greatest(0.2, got::numeric / (full_day * n))) end;
end $$;

-- HP = Summe der Stärke aller Mitglieder × verbleibende Tage × Schwierigkeit (je nach Boss-Rang im Vergleich
-- zum Gilden-Rang: tiefer / gleich / höher). Gerundet auf 100, mindestens 500.
create or replace function public.raid_calc_hp(g text, p_tier text, p_from date, p_to date, p_days numeric) returns int
language plpgsql stable security definer set search_path = public as $$
declare cfg public.raid_config; tiers text[] := array['E','D','C','B','A','S']; gi int; diff int; total numeric;
begin
  select * into cfg from public.raid_config where id = 1;
  select coalesce(round(avg(coalesce(array_position(tiers, p.rank), 1) - 1)), 0)::int into gi from public.profiles p where p.guild = g;
  diff := greatest(-1, least(1, array_position(tiers, p_tier) - 1 - gi));
  select coalesce(sum(public.raid_member_power(p.id, p_from, p_to)), 0) into total from public.profiles p where p.guild = g;
  return greatest(500, round(total * p_days * coalesce((cfg.difficulty->>diff::text)::numeric, 0.55) / 100) * 100)::int;
end $$;
revoke all on function public.raid_member_power(uuid, date, date), public.raid_calc_hp(text, text, date, date, numeric) from public, anon, authenticated;

-- ---------- Motto der Woche: eine Quest, die die meisten Mitglieder gewählt haben ----------
create or replace function public.raid_pick_motto(g text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m int; res jsonb;
begin
  select count(*) into m from public.profiles where guild = g;
  with picks as (
    select q->>'key' as key, count(*) as n
    from public.profiles p join public.saves s on s.user_id = p.id
    cross join lateral jsonb_array_elements(coalesce(s.data->'settings'->'quests', '[]'::jsonb)) q
    where p.guild = g and q->>'key' in ('pushups','situps','squats','steps','pullups','plank','run','stretch','nosugar','read','meditate','sleep')
    group by 1)
  select jsonb_build_object('key', key, 'name', case key
      when 'pushups' then 'Liegestütze' when 'situps' then 'Sit-ups' when 'squats' then 'Kniebeugen' when 'steps' then 'Schritte'
      when 'pullups' then 'Klimmzüge' when 'plank' then 'Plank' when 'run' then 'Laufen' when 'stretch' then 'Dehnen / Mobility'
      when 'nosugar' then 'Kein Zucker' when 'read' then 'Lesen' when 'meditate' then 'Meditation' else 'Schlaf' end)
  into res from picks
  order by n desc, random()
  limit 1;
  return coalesce(res, '{"key":"pushups","name":"Liegestütze"}'::jsonb);
end $$;
revoke all on function public.raid_pick_motto(text) from public, anon, authenticated;

-- ---------- Aktueller Raid der eigenen Gilde (spawnt bei Bedarf, beendet abgelaufene) ----------
create or replace function public.raid_current() returns json
language plpgsql security definer set search_path = public as $$
declare g text := public.my_guild(); ws date := public.week_monday(public.berlin_today());
  r public.raids; prev public.raids; b public.raid_bosses; cfg public.raid_config; x public.raids;
  n int; cnt int; m int; hp int;
begin
  if auth.uid() is null or g is null then return null; end if;
  -- abgelaufene Raids: Boss entkommt, Teilnahme-XP
  for x in select * from public.raids where guild = g and status = 'active' and ends_at <= now() for update loop
    update public.raids set status = 'escaped' where id = x.id;
    perform public.raid_award(x.id, false);
  end loop;
  select * into r from public.raids where guild = g and week_start = ws;
  if not found then
    select * into cfg from public.raid_config where id = 1;
    b := public.raid_pick_boss(g);
    if b.id is null then return null; end if;
    select count(*) into m from public.profiles p where p.guild = g;
    m := greatest(m, 1);
    -- HP aus Stärke der letzten 7 Tage × verbleibende Tage bis Sonntag 24:00 (spawnt der Raid erst mitten in der Woche, gibt es weniger HP)
    hp := public.raid_calc_hp(g, b.tier, public.berlin_today() - 7, public.berlin_today() - 1,
            greatest(1, ceil(extract(epoch from (((ws + 7)::timestamp at time zone 'Europe/Berlin') - now())) / 86400)));
    hp := round(hp * 1.1 / 100) * 100;                       -- Motto-Quest macht doppelten Schaden → etwas mehr HP
    insert into public.raids (guild, week_start, ends_at, boss_id, boss, max_hp, hp, members, motto)
    values (g, ws, ((ws + 7)::timestamp at time zone 'Europe/Berlin'), b.id,
            jsonb_build_object('name', b.name, 'series', b.series, 'lore', b.lore, 'icon', b.icon, 'color', b.color, 'tier', b.tier, 'image', b.image_url),
            hp, hp, m, public.raid_pick_motto(g))
    on conflict (guild, week_start) do nothing
    returning * into x;
    if x.id is not null then
      perform public.guild_post(g, null, 'raid', '⚔ Ein Boss ist erschienen: ' || b.name || ' (Rang ' || b.tier || ') · Motto: ' || (x.motto->>'name'), null);
    end if;
    select * into r from public.raids where guild = g and week_start = ws;
  end if;
  select * into prev from public.raids where guild = g and week_start < ws order by week_start desc limit 1;
  return json_build_object(
    'raid', to_jsonb(r),
    'ranking', (select coalesce(json_agg(t order by t.damage desc), '[]') from (
        select h.user_id, p.name, p.avatar_url, sum(h.damage)::int as damage
        from public.raid_hits h left join public.profiles p on p.id = h.user_id
        where h.raid_id = r.id group by h.user_id, p.name, p.avatar_url) t),
    'feed', (select coalesce(json_agg(t order by t.created_at desc), '[]') from (
        select p.name, h.damage, h.quest_key, h.created_at
        from public.raid_hits h left join public.profiles p on p.id = h.user_id
        where h.raid_id = r.id order by h.created_at desc limit 15) t),
    'previous', case when prev.id is null then null else
        json_build_object('id', prev.id, 'status', prev.status, 'boss', prev.boss, 'week_start', prev.week_start) end,
    'first_day', (select (u.created_at at time zone 'Europe/Berlin')::date >= public.berlin_today()
                    and public.berlin_today() >= (select c.first_day_from from public.raid_config c where c.id = 1)
                  from auth.users u where u.id = auth.uid()),
    'leader', coalesce((select gl.created_by = auth.uid() from public.guilds gl where gl.code = g), false),
    'server_now', now()
  );
end $$;

-- ---------- Schaden: Quest erledigt → Treffer (serverseitig berechnet, atomar) ----------
create or replace function public.raid_hit(p_quest_key text, p_penalty boolean default false) returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); g text := public.my_guild(); r public.raids; cfg public.raid_config;
  dmg int; hid bigint; newhp int; today date := public.berlin_today();
begin
  if uid is null then raise exception 'Nicht angemeldet'; end if;
  if g is null then return json_build_object('ok', false, 'reason', 'no_guild'); end if;
  if p_quest_key is null or char_length(p_quest_key) not between 1 and 40 then raise exception 'Ungültige Quest'; end if;
  select * into cfg from public.raid_config where id = 1;
  -- Registrierungstag: Quests (und damit Raid-Schaden) starten erst am Folgetag (Ausnahme: erster Raid)
  if today >= cfg.first_day_from and (select (u.created_at at time zone 'Europe/Berlin')::date from auth.users u where u.id = uid) >= today then
    return json_build_object('ok', false, 'reason', 'first_day');
  end if;
  perform public.raid_current();
  select * into r from public.raids where guild = g and week_start = public.week_monday(today) for update;
  if not found then return json_build_object('ok', false, 'reason', 'no_raid'); end if;
  if r.status = 'escaped' or (r.status = 'defeated' and r.rage_hp <= 0) then return json_build_object('ok', false, 'reason', r.status); end if;
  dmg := case when p_quest_key = '__all' then cfg.dmg_all_bonus else cfg.dmg_quest end;
  if r.motto->>'key' = p_quest_key then dmg := dmg * 2; end if;   -- Motto der Woche: doppelter Schaden
  if coalesce(p_penalty, false) then dmg := dmg / 2; end if;   -- Strafzone halbiert den Schaden
  insert into public.raid_hits (raid_id, user_id, day, quest_key, damage, phase) values (r.id, uid, today, p_quest_key, dmg, case when r.status = 'defeated' then 2 else 1 end)
  on conflict (raid_id, user_id, day, quest_key) do nothing returning id into hid;
  if hid is null then return json_build_object('ok', false, 'reason', 'already'); end if;
  -- Raserei-Phase: Schaden geht auf die Elite-Form
  if r.status = 'defeated' then
    update public.raids set rage_hp = greatest(0, rage_hp - dmg) where id = r.id returning rage_hp into newhp;
    if newhp = 0 then
      update public.raids set rage_defeated_at = now() where id = r.id;
      perform public.raid_award(r.id, null);
      perform public.guild_post(g, null, 'raid', '🔥 Die Raserei von ' || (r.boss->>'name') || ' ist gebrochen! Letzter Treffer: ' || coalesce((select name from public.profiles where id = uid), 'ein Mitstreiter') || '.', null);
    end if;
    return json_build_object('ok', true, 'damage', dmg, 'motto', r.motto->>'key' = p_quest_key, 'rage', true, 'hp', newhp, 'max_hp', r.rage_max, 'defeated', newhp = 0);
  end if;
  update public.raids set hp = greatest(0, hp - dmg) where id = r.id returning hp into newhp;
  if newhp = 0 then
    -- Raserei-HP: 80 % des Schadens, den die Gilde in der restlichen Woche im gleichen Tempo machen würde (mind. 500)
    update public.raids set status = 'defeated', defeated_at = now(),
      rage_max = greatest(500, round(max_hp * 0.8 * greatest(0, extract(epoch from (ends_at - now())) / 86400) / 7 / 100) * 100)::int
      where id = r.id;
    update public.raids set rage_hp = rage_max where id = r.id;
    perform public.raid_award(r.id, true);
    perform public.guild_post(g, null, 'raid', '🏆 ' || (r.boss->>'name') || ' wurde besiegt! Der letzte Treffer kam von ' || coalesce((select name from public.profiles where id = uid), 'einem Mitstreiter') || '.', null);
    perform public.guild_post(g, null, 'raid', '🔥 RASEREI! ' || (r.boss->>'name') || ' erhebt sich in Elite-Form. Weiter angreifen – Bonus-Beute für alle, die mitmachen!', null);
  end if;
  return json_build_object('ok', true, 'damage', dmg, 'motto', r.motto->>'key' = p_quest_key, 'hp', newhp, 'max_hp', r.max_hp, 'defeated', newhp = 0);
end $$;

-- ---------- Loot abholen (einmalig) ----------
create or replace function public.raid_claim() returns json
language plpgsql security definer set search_path = public as $$
declare res json;
begin
  if auth.uid() is null then return '[]'; end if;
  with c as (
    update public.raid_rewards w set claimed = true
    where w.user_id = auth.uid() and not w.claimed
    returning w.raid_id, w.kind, w.title, w.badge, w.xp,
      (select r.boss->>'name' from public.raids r where r.id = w.raid_id) as boss
  ) select coalesce(json_agg(c), '[]') into res from c;
  return res;
end $$;

-- ---------- Trophäen: vergangene Raids der Gilde ----------
create or replace function public.raid_history() returns json
language sql security definer set search_path = public as $$
  select coalesce(json_agg(t order by t.week_start desc), '[]') from (
    select r.id, r.week_start, r.status, r.boss, r.max_hp, r.hp, r.defeated_at,
      (select coalesce(sum(h.damage), 0) from public.raid_hits h where h.raid_id = r.id and h.user_id = auth.uid())::int as my_damage,
      (select coalesce(json_agg(json_build_object('kind', w.kind, 'title', w.title, 'badge', w.badge, 'xp', w.xp)), '[]')
         from public.raid_rewards w where w.raid_id = r.id and w.user_id = auth.uid()) as my_rewards
    from public.raids r where r.guild = public.my_guild() and r.status <> 'active'
    order by r.week_start desc limit 52) t;
$$;

-- ---------- Boss-Bild für den laufenden Raid (nur Gildenführer) ----------
create or replace function public.raid_set_image(p_raid bigint, p_url text) returns json
language plpgsql security definer set search_path = public as $$
declare g text := public.my_guild();
begin
  if not exists (select 1 from public.guilds gl where gl.code = g and gl.created_by = auth.uid()) then
    raise exception 'Nur der Gildenführer darf das Boss-Bild ändern';
  end if;
  if p_url is not null and p_url !~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/boss-images/' then
    raise exception 'Ungültige Bildadresse';
  end if;
  update public.raids set boss = boss || jsonb_build_object('image', p_url) where id = p_raid and guild = g;
  return json_build_object('ok', found);
end $$;

revoke all on function public.raid_award(bigint, boolean) from public, anon, authenticated;
revoke all on function public.raid_current(), public.raid_hit(text, boolean), public.raid_claim(), public.raid_history(), public.raid_set_image(bigint, text) from public, anon;
grant execute on function public.raid_current(), public.raid_hit(text, boolean), public.raid_claim(), public.raid_history(), public.raid_set_image(bigint, text) to authenticated;

-- ---------- Speicher für Boss-Bilder (Ordner = Gilden-Code, nur Gildenführer lädt hoch) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('boss-images', 'boss-images', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
drop policy if exists "boss_bild_hochladen" on storage.objects;
create policy "boss_bild_hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'boss-images' and (storage.foldername(name))[1] = public.my_guild()
    and exists (select 1 from public.guilds gl where gl.code = public.my_guild() and gl.created_by = auth.uid()));

-- ---------- Boss-Datenbank (Auswahl pro Woche zufällig) ----------
insert into public.raid_bosses (name, series, tier, sort, icon, color, lore) values
 ('Statue des Gottes','Solo Leveling','E',101,'🗿','#c9b27a','Wächter des Doppel-Dungeons. Lächelt, bevor er tötet.'),
 ('Buggy','One Piece','E',102,'🤡','#e74c3c','Clown-Pirat, der in Stücke zerfällt – und sich wieder zusammensetzt.'),
 ('Sumpf-Dämon','Demon Slayer','E',105,'🌑','#34495e','Taucht aus jedem Schatten auf und zieht seine Beute in die Tiefe.'),
 ('Raditz','Dragon Ball','E',106,'🐒','#6c3483','Saiyajin-Krieger. Kam auf die Erde, um seinen Bruder zu holen.'),
 ('Hand-Dämon','Demon Slayer','E',107,'🖐️','#556b2f','Haust seit Jahrzehnten auf dem Berg der Auswahlprüfung.'),
 ('Kuro','One Piece','D',204,'🐈‍⬛','#2c3e50','Kapitän der Schwarzen Katzen. Schneller, als das Auge folgen kann.'),
 ('Arlong','One Piece','D',205,'🦈','#16a085','Fischmensch mit Sägenase. Hält ein ganzes Dorf in Angst.'),
 ('Zabuza Momochi','Naruto','D',206,'🗡️','#95a5a6','Der Dämon aus dem Nebel. Tötet, bevor man ihn hört.'),
 ('Lächelnder Titan','Attack on Titan','D',207,'😁','#d4a373','Sein Lächeln war für viele das Letzte, was sie sahen.'),
 ('Kyogai','Demon Slayer','D',208,'🥁','#8e44ad','Trommel-Dämon. Jeder Schlag dreht den ganzen Raum.'),
 ('Crocodile','One Piece','D',201,'🐊','#d9a441','Wüstenkönig. Trocknet seine Gegner aus.'),
 ('Kargalgan','Solo Leveling','D',202,'👹','#6b8e23','Hoher Ork-Schamane. Seine Flüche brechen Panzer.'),
 ('Enel','One Piece','C',301,'⚡','#f1c40f','Selbsternannter Gott von Skypia. Herr der Blitze.'),
 ('Igris','Solo Leveling','C',302,'⚔️','#b22222','Der Blutrote Kommandant. Ritter ohne Furcht.'),
 ('Rob Lucci','One Piece','C',304,'🐆','#8e6b3a','Mörder der CP9. Kalt, präzise, gnadenlos.'),
 ('Freezer','Dragon Ball','B',401,'👽','#9b59b6','Imperator des Universums. Zerstört Planeten aus Langeweile.'),
 ('Vanica','Black Clover','B',402,'🩸','#a4161a','Blutmagierin der Dark Triad. Sucht nur den perfekten Kampf.'),
 ('Don Quijote de Flamingo','One Piece','B',403,'🕸️','#ff69b4','Himmelsdrache unter den Piraten. Spinnt Fäden um ganze Länder.'),
 ('Azula','Avatar – Der Herr der Elemente','B',404,'🔵','#1e90ff','Prinzessin der blauen Flammen. Perfektion um jeden Preis.'),
 ('Kaiju Nr. 10','Kaiju Nr. 8','B',405,'🦂','#16a085','Lebt nur für den Kampf. Gibt niemals auf.'),
 ('Katakuri','One Piece','B',407,'🍩','#8b0000','Sieht die Zukunft. Hat noch nie den Boden berührt.'),
 ('Amon','Die Legende von Korra','B',408,'🎭','#7f8c8d','Nimmt Bändigern ihre Kraft – für immer.'),
 ('Cell','Dragon Ball','A',501,'🧬','#27ae60','Das perfekte Wesen. Trägt die Kräfte der stärksten Kämpfer in sich.'),
 ('Beru','Solo Leveling','A',502,'🐜','#2c3e50','König der Ameisen. Wurde stärker mit jedem Gefressenen.'),
 ('Akainu','One Piece','A',503,'🌋','#e74c3c','Admiral der absoluten Gerechtigkeit. Magma kennt keine Gnade.'),
 ('Dante','Black Clover','A',504,'🧟','#6c5ce7','Herr der Körpermagie. Wer ihn verletzt, sieht ihn heilen.'),
 ('Feuerlord Ozai','Avatar – Der Herr der Elemente','A',505,'🔥','#d35400','Phönixkönig. Will die Welt in Flammen sehen.'),
 ('Majin Boo','Dragon Ball','A',506,'🍬','#ff8fb1','Unberechenbar. Regeneriert sich aus jedem Fetzen.'),
 ('Akaza','Demon Slayer','A',507,'💢','#e84393','Oberer Mond Drei. Lebt nur für den Kampf.'),
 ('Kamish','Solo Leveling','A',508,'🐉','#8e44ad','Der Drache, der einst fünf S-Rang-Jäger tötete.'),
 ('Megicula','Black Clover','A',509,'🌑','#636e72','Fluch-Teufel. Ihr Fluch frisst das Leben langsam auf.'),
 ('Zaheer','Die Legende von Korra','A',510,'🌪️','#95a5a6','Lernte zu fliegen, indem er alles Irdische losließ.'),
 ('Boros','One Punch Man','A',511,'👁️','#0984e3','Herrscher des Universums. Suchte einen würdigen Gegner.'),
 ('Beast-Titan','Attack on Titan','A',512,'🦍','#a0522d','Wirft Felsen wie Kanonenkugeln.'),
 ('Broly','Dragon Ball','S',601,'💚','#2ecc71','Der legendäre Super-Saiyajin. Seine Kraft kennt keine Grenze.'),
 ('Kaido','One Piece','S',602,'🐲','#3742fa','Das stärkste Lebewesen der Welt. Kann nicht sterben.'),
 ('Kaiju Nr. 9','Kaiju Nr. 8','S',604,'🧠','#00b894','Lernt und kopiert die Stärksten. Wird mit jedem Kampf gefährlicher.'),
 ('Lucifero','Black Clover','S',605,'😈','#d63031','König der Teufel. Herrscht über die Schwerkraft selbst.'),
 ('Vaatu','Die Legende von Korra','S',606,'🌀','#2d3436','Geist der Dunkelheit und des Chaos. Erwacht alle 10.000 Jahre.'),
 ('Jiren','Dragon Ball','S',607,'🔴','#e74c3c','Stärkster Kämpfer des 11. Universums. Bewegt sich kaum, verliert nie.'),
 ('Big Mom','One Piece','S',608,'🍰','#ff6b81','Kaiserin der Meere. Ihr Hunger ist unstillbar.'),
 ('Madara Uchiha','Naruto','S',609,'🌙','#6c5ce7','Legende der Uchiha. Will die Welt in einen ewigen Traum hüllen.'),
 ('Ryomen Sukuna','Jujutsu Kaisen','S',610,'👐','#b33939','König der Flüche. Vier Arme, kein Erbarmen.'),
 ('Lucius Zogratis','Black Clover','S',611,'👁️','#fdcb6e','Der Seelen-Magier. Will die Welt nach seinem Bild neu formen.'),
 ('Meruem','Hunter × Hunter','S',612,'🐜','#27ae60','König der Chimären-Ameisen. Geboren, um zu herrschen.'),
 ('Blackbeard','One Piece','S',613,'🌑','#2d3436','Träger zweier Teufelskräfte. Verschlingt alles Licht.'),
 ('Muzan Kibutsuji','Demon Slayer','S',614,'🩸','#8e1b1b','Urvater aller Dämonen. Fürchtet nur die Sonne.'),
 ('Sōsuke Aizen','Bleach','S',615,'🦋','#6c5ce7','Er hat alles vorausgesehen – auch diesen Kampf.'),
 ('Beerus','Dragon Ball','S',616,'🐈','#8e44ad','Gott der Zerstörung. Weckst du ihn, endet deine Welt.'),
 ('Rui','Demon Slayer','D',204,'🕷️','#e84393','Unterer Mond Fünf. Spinnt eine falsche Familie aus Fäden.'),
 ('Enmu','Demon Slayer','C',307,'💤','#6c5ce7','Unterer Mond Eins. Tötet seine Opfer im Traum.'),
 ('Gyutaro & Daki','Demon Slayer','B',409,'🎎','#d63031','Oberer Mond Sechs. Zwei Körper, ein Leben.'),
 ('Doma','Demon Slayer','A',513,'❄️','#74b9ff','Oberer Mond Zwei. Lächelt, während er dich einfriert.'),
 ('Kokushibo','Demon Slayer','S',617,'🌕','#a29bfe','Oberer Mond Eins. Sechs Augen, eine Klinge aus Fleisch.'),
 ('Jogo','Jujutsu Kaisen','B',410,'🌋','#e17055','Fluch des Vulkans. Hält die Menschheit für den wahren Fluch.'),
 ('Hanami','Jujutsu Kaisen','B',411,'🌳','#00b894','Fluch des Waldes. Kämpft für die Erde selbst.'),
 ('Mahito','Jujutsu Kaisen','A',514,'🖐️','#81ecec','Formt Seelen mit einer Berührung.'),
 ('Toji Fushiguro','Jujutsu Kaisen','A',515,'🗡️','#2d3436','Der Zaubererjäger. Ohne Fluchkraft, trotzdem tödlich.'),
 ('Kenjaku','Jujutsu Kaisen','S',618,'🧠','#636e72','Wandert seit tausend Jahren von Körper zu Körper.'),
 ('Mahoraga','Jujutsu Kaisen','S',619,'☸️','#dfe6e9','Der göttliche General. Passt sich an jeden Angriff an.'),
 ('Kaigaku','Demon Slayer','D',210,'🌩️','#f1c40f','Verriet die Donner-Atmung für ein Dämonenleben. Oberer Mond 6.'),
 ('Orochimaru','Naruto','C',308,'🐍','#6c3483','Legendärer Sannin. Giert nach Unsterblichkeit und wechselt Körper wie Kleidung.'),
 ('Gyokko','Demon Slayer','B',412,'🏺','#16a085','Oberer Mond 5. Hält sich für einen Künstler – seine Vasen sind Albträume.'),
 ('Hantengu','Demon Slayer','A',516,'👺','#c0392b','Oberer Mond 4. Spaltet sich in seine Gefühle auf – wer den Falschen trifft, kämpft gegen viele.'),
 ('Hisoka','Hunter × Hunter','A',517,'🃏','#e84393','Zauberkünstler und Jäger. Sucht nur Gegner, die ihn wirklich fordern.'),
 ('Ulquiorra Cifer','Bleach','A',518,'🦇','#2ecc71','Kalter Espada Nr. 4. Für ihn ist Willenskraft nur ein Wort.'),
 ('Garou','One Punch Man','S',620,'🐺','#7f8c8d','Das menschliche Monster. Wird mit jedem Kampf stärker.'),
 ('Pain','Naruto','S',621,'🌀','#e67e22','Will der Welt Schmerz lehren, damit sie Frieden versteht.'),
 ('Yhwach','Bleach','S',622,'👁️','#bdc3c7','Vater der Quincy. Sieht die Zukunft – und schreibt sie um.')
on conflict (name) do nothing;

-- Aus der Boss-Liste genommen (01.12.2026): nicht mehr auslosen, alte Raids bleiben erhalten
update public.raid_bosses set active = false where name in ('Kasaka','Captain Morgan','Stahlzahn-Lykan','Admiral Zhao','Combustion Man','Cerberus','Koh, der Gesichtsdieb','Baran','Antares');
update public.raid_bosses set active = true where name in ('Kaigaku','Orochimaru','Gyokko','Hantengu','Hisoka','Ulquiorra Cifer','Garou','Pain','Yhwach');
