-- ============================================================
-- ARISE · Tests für die Sicherheits-Korrekturen (fix_security_2026-12.sql)
-- Nach fix_security_2026-12.sql ausführen.
-- Endet IMMER mit einer Fehlermeldung:
--   "ALLE SICHERHEITS-TESTS BESTANDEN ✔" → alles ok (und alles wird zurückgerollt)
--   jede andere Meldung                  → dieser Test ist fehlgeschlagen (ebenfalls zurückgerollt)
-- Die Tests laufen teils mit der Rolle "authenticated" (wie die App), damit Spalten-Rechte greifen.
-- ============================================================
do $$
declare
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid(); u4 uuid := gen_random_uuid();
  g1 text := 'TEST-SEC-A1'; g2 text := 'TEST-SEC-B2'; g3 text := 'TEST-SEC-NEU';
  res json; lb json; ok boolean; n int; i int; pr public.profiles;
  tok text := 'TestSchluessel-0123456789abcdefXYZ';
  own_av text; as_user text := 'request.jwt.claims';
begin
  insert into auth.users (id, email, created_at, aud, role) values
    (u1, u1 || '@test.invalid', now() - interval '10 days', 'authenticated', 'authenticated'),
    (u2, u2 || '@test.invalid', now() - interval '10 days', 'authenticated', 'authenticated'),
    (u3, u3 || '@test.invalid', now() - interval '10 days', 'authenticated', 'authenticated'),
    (u4, u4 || '@test.invalid', now() - interval '10 days', 'authenticated', 'authenticated');
  insert into public.profiles (id, name, guild) values (u1, 'Führer', g1), (u2, 'Mitglied', null), (u3, 'Fremder', null), (u4, 'Waise', g2);
  insert into public.guilds (code, name, created_by) values (g1, 'Testgilde A', u1), (g2, 'Verwaiste Gilde', null);
  own_av := public.storage_public_prefix('avatars') || u1 || '/avatar-1.jpg';

  -- ===== ab hier als angemeldeter Spieler u1 (Rolle authenticated) =====
  perform set_config(as_user, json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  -- ── 1. Profile: Spielwerte nicht direkt änderbar, profile_sync prüft ──
  ok := false;
  begin update public.profiles set total_xp = 999999 where id = u1; exception when insufficient_privilege then ok := true; end;
  assert ok, '1a: total_xp darf nicht direkt änderbar sein';
  ok := false;
  begin update public.profiles set level = 99, rank = 'S', tower = 100 where id = u1; exception when insufficient_privilege then ok := true; end;
  assert ok, '1b: level/rank/tower dürfen nicht direkt änderbar sein';
  update public.profiles set name = 'Führer Neu', motto = 'Steh auf', title = 'Der Erwachte' where id = u1;
  assert (select name from public.profiles where id = u1) = 'Führer Neu', '1c: Name muss direkt änderbar bleiben';

  res := public.profile_sync(jsonb_build_object('name', 'Führer Neu', 'total_xp', 999999, 'level', 100, 'streak', 50, 'best_streak', 50,
           'bosses', 500, 'dungeons', 500, 'tower', 100, 'week_xp', 999999, 'penalty', false));
  select * into pr from public.profiles where id = u1;
  assert pr.total_xp <= 1400, '1d: 999999 XP müssen gekappt werden, war ' || pr.total_xp;
  assert pr.level = public.level_of_total(pr.total_xp) or pr.level = public.level_of_total(pr.total_xp) + 1, '1e: Level passt nicht zu den XP: ' || pr.level;
  assert pr.rank = public.rank_of_level(pr.level), '1f: Rang muss zum Level passen';
  assert pr.streak <= 1 and pr.best_streak >= pr.streak, '1g: Serie höchstens +1 je Tag: ' || pr.streak || '/' || pr.best_streak;
  assert pr.tower <= 1 and pr.dungeons <= 20 and pr.bosses <= 10, '1h: Turm/Dungeons/Bosse gekappt';
  assert pr.week_xp <= pr.total_xp, '1i: Wochen-XP nicht höher als der Zuwachs';
  assert json_array_length(res->'clamped') >= 1, '1j: Antwort nennt die gekappten Werte';

  -- ehrlicher Stand wird genau übernommen
  res := public.profile_sync(jsonb_build_object('total_xp', 500, 'level', 2, 'streak', 1, 'bosses', 2, 'dungeons', 3, 'tower', 1, 'week_xp', 500));
  select * into pr from public.profiles where id = u1;
  assert pr.total_xp = 500 and pr.level = 2 and pr.dungeons = 20, '1k: Ehrliche Werte übernehmen (Zähler sinken nicht): ' || res::text;
  -- Zähler sinken nicht, XP-Verlust (Strafzone) wird übernommen
  res := public.profile_sync(jsonb_build_object('total_xp', 450, 'level', 2, 'streak', 0, 'bosses', 0, 'dungeons', 0, 'tower', 0, 'week_xp', 450));
  select * into pr from public.profiles where id = u1;
  assert pr.total_xp = 450 and pr.streak = 0 and pr.best_streak >= 1 and pr.tower = 1 and pr.bosses = 10, '1l: Zähler/beste Serie dürfen nicht sinken';

  -- log_day: realistische Obergrenzen
  perform public.log_day(999, true, 999);
  select quests_done, workouts into n, i from public.daily_log where user_id = u1 and day = public.berlin_today();
  assert n = 20 and i = 8, '1m: log_day muss auf 20 Quests / 8 Trainings deckeln: ' || n || '/' || i;

  -- ── 4. avatar_url nur aus dem eigenen Ordner im avatars-Bucket ──
  ok := false;
  begin update public.profiles set avatar_url = 'https://tracker.example/pixel.png' where id = u1; exception when check_violation then ok := true; end;
  assert ok, '4a: Fremde Bildadresse muss abgelehnt werden';
  ok := false;
  begin update public.profiles set avatar_url = public.storage_public_prefix('avatars') || u2 || '/a.jpg' where id = u1; exception when check_violation then ok := true; end;
  assert ok, '4b: Bild aus fremdem Ordner muss abgelehnt werden';
  ok := false;
  begin update public.profiles set avatar_url = replace(own_av, 'ymyuxqmyxekwhebcbgxh', 'fremdesprojekt') where id = u1; exception when check_violation then ok := true; end;
  assert ok, '4c: Bild aus fremdem Supabase-Projekt muss abgelehnt werden';
  update public.profiles set avatar_url = own_av where id = u1;
  assert (select avatar_url from public.profiles where id = u1) = own_av, '4d: Eigenes Bild muss erlaubt sein';
  res := public.profile_sync(jsonb_build_object('total_xp', 450, 'avatar_url', 'https://tracker.example/x.gif'));
  assert (select avatar_url from public.profiles where id = u1) = own_av, '4e: profile_sync darf fremde Adresse nicht übernehmen';

  -- ── 5. title_claim: Zeitpunkt vom Server ──
  perform public.title_claim(array['zz_sec_test'], array[0::bigint]);
  assert (select at from public.title_firsts where id = 'zz_sec_test') > now() - interval '1 minute', '5a: Zeitpunkt muss vom Server kommen';

  -- ── 8. Schritte-Schlüssel nur als Hash ──
  insert into public.step_tokens (user_id, token) values (u1, tok);
  insert into public.step_tokens (user_id, token) values (u1, tok)   -- erneut, wie der Upsert der App
    on conflict (user_id) do update set user_id = excluded.user_id, token = excluded.token;
  assert (select token is null from public.step_tokens where user_id = u1), '8a: Klartext-Schlüssel darf nicht gespeichert sein';
  ok := false;
  begin update public.step_tokens set token_hash = repeat('0', 64) where user_id = u1; exception when insufficient_privilege then ok := true; end;
  assert ok, '8e: Hash darf nicht direkt gesetzt werden';

  -- ===== Spieler u3 (fremd) =====
  perform set_config(as_user, json_build_object('sub', u3, 'role', 'authenticated')::text, true);

  -- 5b: späterer Spieler mit erfundenem frühem Zeitpunkt übernimmt nicht
  perform public.title_claim(array['zz_sec_test'], array[1000::bigint]);

  -- ── 2. Kein Beitritt ohne Zustimmung, auch nicht bei verwaister Gilde ──
  ok := false;
  begin update public.profiles set guild = g1 where id = u3; exception when others then ok := true; end;
  assert ok, '2a: Direkter Beitritt zu einer Gilde mit Führer muss blockiert sein';
  ok := false;
  begin update public.profiles set guild = g2 where id = u3; exception when others then ok := true; end;
  assert ok, '2b: Direkter Beitritt zu einer verwaisten Gilde (created_by null) muss blockiert sein';
  update public.guilds set created_by = u3 where code = g2;
  get diagnostics n = row_count;
  assert n = 0, '2c: Nicht-Mitglied darf die Führung nicht übernehmen';
  update public.profiles set guild = g3 where id = u3;
  assert (select guild from public.profiles where id = u3) = g3, '2d: Neue Gilde gründen muss weiter gehen';
  update public.profiles set guild = null where id = u3;

  -- ── 3. Rangliste ohne fremde Gilden-Codes; Anfragen höchstens 5 pro Tag ──
  lb := public.leaderboard();
  select count(*) into n from json_array_elements(lb->'players') x where x->>'id' = u1::text and x->>'guild' is null and x->>'guild_id' is not null;
  assert n = 1, '3a: Fremder sieht den Gilden-Code nicht, aber die neutrale ID';
  select count(*) into n from json_array_elements(lb->'guilds') x where x->>'code' is not null;
  assert n = 0, '3b: Gildenliste darf fremden Spielern keine Codes zeigen';
  for i in 1 .. 5 loop
    res := public.guild_request(case when i = 1 then g1 else 'TEST-GIBTS-NICHT' end);
  end loop;
  res := public.guild_request(g1);
  assert res->>'status' = 'error' and res->>'reason' = 'limit', '3c: 6. Anfrage am Tag muss abgelehnt werden: ' || res::text;

  -- ===== Spieler u4 (Mitglied der verwaisten Gilde) =====
  perform set_config(as_user, json_build_object('sub', u4, 'role', 'authenticated')::text, true);
  update public.guilds set created_by = u4 where code = g2;
  get diagnostics n = row_count;
  assert n = 1, '2e: Mitglied muss die Führung der verwaisten Gilde übernehmen können';

  -- ===== Führer u1 sieht den eigenen Code =====
  perform set_config(as_user, json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  lb := public.leaderboard();
  select count(*) into n from json_array_elements(lb->'players') x where x->>'id' = u1::text and x->>'guild' = g1;
  assert n = 1, '3d: Eigener Gilden-Code muss sichtbar bleiben';

  -- ===== zurück zur Admin-Rolle für die restlichen Prüfungen =====
  execute 'reset role';
  assert (select user_id from public.title_firsts where id = 'zz_sec_test') = u1, '5b: Erfundener früher Zeitpunkt darf den Titel nicht übernehmen';
  assert (select token is null and token_hash = public.step_token_hash(tok) from public.step_tokens where user_id = u1), '8b: Nur der Hash darf gespeichert sein';
  res := public.report_steps(tok, '8.234');
  assert (res->>'schritte')::int = 8234, '8c: Kurzbefehl mit Klartext-Schlüssel muss weiter gehen: ' || res::text;
  ok := false;
  begin perform public.report_steps('FalscherSchluessel-0123456789abcdef', '100'); exception when others then ok := true; end;
  assert ok, '8d: Falscher Schlüssel muss abgelehnt werden';
  assert (select count(*) from public.guild_request_log where user_id = u3) = 5, '3e: Fehlversuche zählen mit';
  -- neuer Schlüssel (Upsert wie in der App) ersetzt den alten
  insert into public.step_tokens (user_id, token) values (u1, tok || '-neu')
    on conflict (user_id) do update set user_id = excluded.user_id, token = excluded.token;
  assert (public.report_steps(tok || '-neu', '100')->>'ok')::boolean, '8f: Neuer Schlüssel muss gelten';
  ok := false;
  begin perform public.report_steps(tok, '100'); exception when others then ok := true; end;
  assert ok, '8g: Alter Schlüssel darf nach „Neuer Schlüssel“ nicht mehr gelten';

  raise exception 'ALLE SICHERHEITS-TESTS BESTANDEN ✔ (alles zurückgerollt)';
end $$;
