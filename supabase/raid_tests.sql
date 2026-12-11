-- ============================================================
-- ARISE · Tests für den Wochen-Raid
-- Im SQL Editor ausführen. Der Block endet IMMER mit einer Fehlermeldung:
--   "ALLE RAID-TESTS BESTANDEN ✔"  → alles ok (und alles wird zurückgerollt)
--   jede andere Meldung            → dieser Test ist fehlgeschlagen (ebenfalls zurückgerollt)
-- In der echten Datenbank bleibt nichts zurück.
-- ============================================================
do $$
declare
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid();
  g text := 'TEST-RAID-99'; res json; r public.raids; old_r bigint; cnt int; ws date := public.week_monday(public.berlin_today());
  cfg public.raid_config;
begin
  select * into cfg from public.raid_config where id = 1;
  -- Testspieler: u1 und u2 seit 10 Tagen registriert, u3 heute (Registrierungstag)
  insert into auth.users (id, email, created_at, aud, role) values
    (u1, u1 || '@test.invalid', now() - interval '10 days', 'authenticated', 'authenticated'),
    (u2, u2 || '@test.invalid', now() - interval '10 days', 'authenticated', 'authenticated'),
    (u3, u3 || '@test.invalid', now(), 'authenticated', 'authenticated');
  perform set_config('arise.allow_join', '1', true);   -- Testvorbereitung: mehrere Mitglieder direkt anlegen
  insert into public.profiles (id, name, guild) values (u1, 'Test1', g), (u2, 'Test2', g), (u3, 'Test3', g);
  perform set_config('arise.allow_join', '', true);

  -- ── 1. Spawn am Wochenanfang + HP-Skalierung (nur aktive Mitglieder) ──
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  res := public.raid_current();
  select * into r from public.raids where guild = g and week_start = ws;
  assert r.id is not null, '1a: Raid wurde nicht gespawnt';
  assert extract(isodow from r.week_start) = 1, '1b: Raid beginnt nicht an einem Montag';
  assert r.ends_at = ((ws + 7)::timestamp at time zone 'Europe/Berlin'), '1c: Ende ist nicht Sonntag 24:00 deutscher Zeit';
  assert r.members = 3, '1d: Alle Mitglieder zählen (erwartet 3, war ' || r.members || ')';
  assert r.max_hp >= 500 and r.max_hp % 100 = 0, '1e: HP müssen mind. 500 und auf 100 gerundet sein';
  assert r.max_hp <= 3 * (4 * cfg.dmg_quest + cfg.dmg_all_bonus) * 7, '1e2: Boss darf nicht mehr HP haben, als die Gilde in einer Woche schaffen kann';
  -- Stärke: ohne Spielstand 50 % eines vollen Tages
  assert public.raid_member_power(u1, ws - 7, ws - 1) = (4 * cfg.dmg_quest + cfg.dmg_all_bonus) * 0.5, '1h: Stärke ohne Verlauf sollte 50 % sein';
  assert r.hp = r.max_hp and r.status = 'active', '1f: Startzustand falsch';
  res := public.raid_current();
  select count(*) into cnt from public.raids where guild = g;
  assert cnt = 1, '1g: Zweiter Aufruf darf keinen zweiten Raid erzeugen';
  assert r.motto is not null, '1h: Raid braucht ein Motto';
  update public.raids set motto = '{"key":"__keins","name":"Test"}'::jsonb where id = r.id;   -- Schadensregeln ohne Motto-Bonus prüfen

  -- ── 2. Schaden: serverseitig, einmal pro Quest und Tag, Strafzone halbiert ──
  res := public.raid_hit('pushups', false);
  assert (res->>'ok')::boolean and (res->>'damage')::int = cfg.dmg_quest, '2a: Quest-Schaden falsch: ' || res::text;
  res := public.raid_hit('pushups', false);
  assert res->>'reason' = 'already', '2b: Gleiche Quest am selben Tag darf nicht doppelt zählen';
  res := public.raid_hit('situps', true);
  assert (res->>'damage')::int = cfg.dmg_quest / 2, '2c: Strafzone muss den Schaden halbieren';
  res := public.raid_hit('__all', false);
  assert (res->>'damage')::int = cfg.dmg_all_bonus, '2d: Tagesbonus falsch';
  select hp into cnt from public.raids where id = r.id;
  assert cnt = r.max_hp - cfg.dmg_quest - cfg.dmg_quest / 2 - cfg.dmg_all_bonus, '2e: HP wurden falsch abgezogen';

  -- ── 3. Registrierungstag: kein Schaden ──
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true);
  if public.berlin_today() >= cfg.first_day_from then
    res := public.raid_hit('pushups', false);
    assert res->>'reason' = 'first_day', '3a: Am Registrierungstag darf kein Schaden entstehen';
    res := public.raid_current();
    assert (res->>'first_day')::boolean, '3b: raid_current muss first_day melden';
  end if;

  -- ── 4. Besiegen + Loot (alle Teilnehmer, Top 3, keine Nicht-Teilnehmer) ──
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  update public.raids set hp = 60 where id = r.id;
  res := public.raid_hit('squats', false);
  assert (res->>'defeated')::boolean, '4a: Boss hätte besiegt sein müssen';
  select * into r from public.raids where id = r.id;
  assert r.status = 'defeated' and r.hp = 0 and r.defeated_at is not null, '4b: Status nach Sieg falsch';
  select count(*) into cnt from public.raid_rewards where raid_id = r.id and kind = 'win';
  assert cnt = 2, '4c: Sieg-Loot für alle mit Schaden erwartet (2), war ' || cnt;
  select count(*) into cnt from public.raid_rewards where raid_id = r.id and kind = 'top3';
  assert cnt = 2, '4d: Top-3-Loot erwartet (2 Teilnehmer), war ' || cnt;
  select count(*) into cnt from public.raid_rewards where raid_id = r.id and user_id = u3;
  assert cnt = 0, '4e: Wer keinen Schaden gemacht hat, bekommt kein Loot';
  -- Raserei-Phase: der Boss steht wieder auf
  select * into r from public.raids where id = r.id;
  assert r.rage_max >= 500 and r.rage_hp = r.rage_max, '4f: Raserei-Phase hätte starten müssen (rage ' || r.rage_hp || '/' || r.rage_max || ')';
  res := public.raid_hit('steps', false);
  assert (res->>'rage')::boolean and (res->>'damage')::int = cfg.dmg_quest, '4g: Schaden nach dem Sieg geht auf die Raserei: ' || res::text;
  assert (select phase from public.raid_hits where raid_id = r.id and quest_key = 'steps' and user_id = u2) = 2, '4h: Treffer muss als Phase 2 zählen';
  update public.raids set rage_hp = 50 where id = r.id;
  res := public.raid_hit('pullups', false);
  assert (res->>'defeated')::boolean, '4i: Raserei hätte gebrochen sein müssen';
  assert exists (select 1 from public.raid_rewards where raid_id = r.id and kind = 'rage' and user_id = u2), '4j: Raserei-Beute fehlt';
  assert not exists (select 1 from public.raid_rewards where raid_id = r.id and kind = 'rage' and user_id = u1), '4k: Raserei-Beute nur für Phase-2-Kämpfer';
  res := public.raid_hit('read', false);
  assert res->>'reason' = 'defeated', '4l: Nach der Raserei kein Schaden mehr';

  -- ── 5. Loot abholen: genau einmal ──
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  res := public.raid_claim();
  assert json_array_length(res) = 2, '5a: u1 hätte Sieg- und Top-3-Loot bekommen sollen: ' || res::text;
  res := public.raid_claim();
  assert json_array_length(res) = 0, '5b: Loot darf nur einmal abgeholt werden';

  -- ── 6. Boss entkommt: abgelaufener Raid der Vorwoche → Teilnahme-XP ──
  insert into public.raids (guild, week_start, ends_at, boss_id, boss, max_hp, hp, members)
    select g, ws - 7, now() - interval '1 minute', b.id, jsonb_build_object('name', b.name), 5000, 4000, 2
    from public.raid_bosses b limit 1 returning id into old_r;
  insert into public.raid_hits (raid_id, user_id, day, quest_key, damage) values (old_r, u1, ws - 3, 'pushups', 100);
  res := public.raid_current();
  select status into r.status from public.raids where id = old_r;
  assert r.status = 'escaped', '6a: Abgelaufener Raid muss als entkommen gelten';
  select count(*) into cnt from public.raid_rewards where raid_id = old_r and kind = 'participation' and user_id = u1;
  assert cnt = 1, '6b: Teilnahme-XP fehlt';
  assert res->'previous'->>'status' = 'escaped', '6c: raid_current muss den entkommenen Vorwochen-Boss melden';

  -- ── 7. Zugriffsschutz: Fremde sehen den Raid nicht ──
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  res := public.raid_current();
  assert res is null, '7a: Wer in keiner Gilde ist, darf keinen Raid sehen';

  raise exception 'ALLE RAID-TESTS BESTANDEN ✔ (alles zurückgerollt)';
end $$;
