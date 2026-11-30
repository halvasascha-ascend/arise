-- ============================================================
-- ARISE · Erster Raid (Woche ab 30.11.2026) korrigieren
-- Vorher supabase/raid.sql erneut ausführen (Rang-passende Bosse, Ausnahme Registrierungstag).
-- 1. Passt der Boss nicht zum Gilden-Rang (mehr als 1 Rang Abstand), wird er neu ausgelost.
--    Alle Mitglieder zählen für die HP, bereits verursachter Schaden bleibt erhalten.
-- 2. Danach: Schaden aus den Spielständen nachtragen (raid_backfill.sql).
-- Kann mehrfach ausgeführt werden.
-- ============================================================
do $$
declare tiers text[] := array['E','D','C','B','A','S']; ws date := public.week_monday(public.berlin_today());
  cfg public.raid_config; r public.raids; b public.raid_bosses; gi int; m int; nhp int;
begin
  select * into cfg from public.raid_config where id = 1;
  if ws >= cfg.first_day_from then return; end if;   -- nur für den ersten Raid
  for r in select * from public.raids where week_start = ws and status = 'active' loop
    select coalesce(round(avg(coalesce(array_position(tiers, p.rank), 1) - 1)), 0)::int into gi from public.profiles p where p.guild = r.guild;
    if abs(array_position(tiers, r.boss->>'tier') - 1 - gi) <= 1 then continue; end if;
    b := public.raid_pick_boss(r.guild);
    select count(*) into m from public.profiles where guild = r.guild; m := greatest(m, 1);
    nhp := round(cfg.base_hp * m * coalesce((cfg.tier_mult->>b.tier)::numeric, 1));
    update public.raids set boss_id = b.id, members = m, max_hp = nhp,
      boss = jsonb_build_object('name', b.name, 'series', b.series, 'lore', b.lore, 'icon', b.icon, 'color', b.color, 'tier', b.tier, 'image', b.image_url),
      hp = greatest(0, nhp - coalesce((select sum(h.damage) from public.raid_hits h where h.raid_id = r.id), 0))
    where id = r.id;
  end loop;
end $$;

-- ============================================================
-- ARISE · Erster Raid: Schaden nachtragen
-- Trägt für alle Gilden den Schaden der heute schon erledigten Quests nach
-- (aus den Cloud-Spielständen), auch für Mitglieder, die die App seit dem Update
-- noch nicht geöffnet haben. Gleiche Regeln wie raid_hit():
--   100 pro Quest, 50 Bonus für alle Quests, Strafzone halbiert,
--   Registrierungstag zählt nicht, Ruhetag zählt nicht, jede Quest nur einmal pro Tag.
-- Kann gefahrlos mehrfach ausgeführt werden (nichts wird doppelt gezählt).
-- ============================================================
do $$
declare g record; t date := public.berlin_today(); ws date := public.week_monday(public.berlin_today());
  cfg public.raid_config; r record;
begin
  select * into cfg from public.raid_config where id = 1;
  -- 1. Raid für jede Gilde sicherstellen (spawnt wie beim Öffnen der App)
  for g in select distinct on (guild) guild, id from public.profiles where guild is not null order by guild, updated_at desc loop
    perform set_config('request.jwt.claims', json_build_object('sub', g.id, 'role', 'authenticated')::text, true);
    perform public.raid_current();
  end loop;
  perform set_config('request.jwt.claims', '', true);

  -- 2. Heute erledigte Quests aus den Spielständen als Treffer eintragen
  insert into public.raid_hits (raid_id, user_id, day, quest_key, damage)
  select rd.id, p.id, t, k.key,
         (case when k.key = '__all' then cfg.dmg_all_bonus else cfg.dmg_quest end)
           / (case when jsonb_typeof(s.data->'penalty') = 'object' then 2 else 1 end)
  from public.profiles p
  join auth.users u on u.id = p.id
  join public.saves s on s.user_id = p.id
  join public.raids rd on rd.guild = p.guild and rd.week_start = ws and rd.status = 'active'
  cross join lateral (
      select coalesce(q->>'key', 'q:' || (q->>'id')) as key
        from jsonb_array_elements(coalesce(s.data->'settings'->'quests', '[]'::jsonb)) q
       where (s.data->'days'->(t::text)->'flags'->>('q_' || (q->>'id'))) = '1'
      union all
      select '__all' where (s.data->'days'->(t::text)->'flags'->>'questsDone') = '1'
  ) k
  where p.guild is not null
    and ((u.created_at at time zone 'Europe/Berlin')::date < t or t < cfg.first_day_from)   -- Registrierungstag (außer beim ersten Raid)
    and coalesce(s.data->'days'->(t::text)->'flags'->>'rest', '0') <> '1'      -- kein Ruhetag
  on conflict (raid_id, user_id, day, quest_key) do nothing;

  -- 3. HP neu berechnen; besiegte Bosse beenden und Beute verteilen
  for r in select rd.id, rd.max_hp, coalesce((select sum(h.damage) from public.raid_hits h where h.raid_id = rd.id), 0) as dmg
             from public.raids rd where rd.week_start = ws and rd.status = 'active' loop
    update public.raids set hp = greatest(0, r.max_hp - r.dmg) where id = r.id;
    if r.max_hp - r.dmg <= 0 then
      update public.raids set status = 'defeated', defeated_at = now() where id = r.id;
      perform public.raid_award(r.id, true);
    end if;
  end loop;
end $$;

-- Ergebnis: Raid pro Gilde und Schaden pro Mitglied
select rd.guild, rd.boss->>'name' as boss, rd.hp || ' / ' || rd.max_hp as hp, rd.status,
       p.name, coalesce(sum(h.damage), 0) as schaden, count(h.id) as treffer
from public.raids rd
join public.profiles p on p.guild = rd.guild
left join public.raid_hits h on h.raid_id = rd.id and h.user_id = p.id
where rd.week_start = public.week_monday(public.berlin_today())
group by rd.guild, rd.boss, rd.hp, rd.max_hp, rd.status, p.name
order by rd.guild, schaden desc;
