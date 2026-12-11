-- ============================================================
-- ARISE · Tests für Duelle. Endet IMMER mit einer Fehlermeldung:
--   "ALLE DUELL-TESTS BESTANDEN ✔" → alles ok (alles wird zurückgerollt)
-- ============================================================
do $$
declare
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid();
  g text := 'TEST-DUELL-55'; res json; ok boolean; did bigint; d public.duels; t date := public.berlin_today(); s int;
  claim text := 'request.jwt.claims';
begin
  insert into auth.users (id, email, created_at, aud, role) values
    (u1, u1 || '@test.invalid', now() - interval '20 days', 'authenticated', 'authenticated'),
    (u2, u2 || '@test.invalid', now() - interval '20 days', 'authenticated', 'authenticated'),
    (u3, u3 || '@test.invalid', now() - interval '20 days', 'authenticated', 'authenticated');
  perform set_config('arise.allow_join', '1', true);   -- Testvorbereitung: mehrere Mitglieder direkt anlegen
  insert into public.profiles (id, name, guild, total_xp) values (u1, 'Eins', g, 2000), (u2, 'Zwei', g, 3000), (u3, 'Drei', null, 5000);
  perform set_config('arise.allow_join', '', true);

  -- ── 1. Herausfordern: Einsatz-Grenzen ──
  perform set_config(claim, json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  ok := false; begin perform public.duel_challenge(u2, 'quest_days', 'race', 0, 7, 500); exception when others then ok := true; end;
  assert ok, '1a: Einsatz über 10 % der XP muss abgelehnt werden';
  ok := false; begin perform public.duel_challenge(u3, 'quest_days', 'race', 0, 7, 50); exception when others then ok := true; end;
  assert ok, '1b: Nur Gildenmitglieder herausfordern';
  ok := false; begin perform public.duel_challenge(u1, 'quest_days', 'race', 0, 7, 50); exception when others then ok := true; end;
  assert ok, '1c: Nicht sich selbst herausfordern';
  res := public.duel_challenge(u2, 'quest_days', 'race', 0, 7, 150);
  did := (res->>'id')::bigint;
  assert did is not null, '1d: Herausforderung fehlt';
  ok := false; begin perform public.duel_challenge(u2, 'quests', 'race', 0, 7, 20); exception when others then ok := true; end;
  assert ok, '1e: Nur ein offenes Duell pro Paar';

  -- ── 2. Annehmen ──
  ok := false; begin perform public.duel_answer(did, true); exception when others then ok := true; end;
  assert ok, '2a: Nur der Herausgeforderte darf annehmen';
  perform set_config(claim, json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  res := public.duel_answer(did, true);
  select * into d from public.duels where id = did;
  assert d.status = 'active' and d.start_day = t + 1 and d.end_day = t + 7, '2b: Duell nicht korrekt gestartet';
  assert (select count(*) from public.duel_payouts where duel_id = did and kind = 'stake' and xp = -150) = 2, '2c: Einsätze nicht abgezogen';

  -- ── 3. Fortschritt + Abrechnung (Wettrennen) ──
  update public.duels set start_day = t - 8, end_day = t - 1 where id = did;
  insert into public.daily_log (user_id, day, quests_done, all_done) values
    (u1, t - 5, 5, true), (u1, t - 4, 5, true), (u1, t - 3, 4, true), (u2, t - 5, 5, true), (u2, t - 2, 3, false);
  res := public.duels_list();
  select * into d from public.duels where id = did;
  assert d.status = 'done' and d.winner = u1 and d.result = '3:1', '3a: Falscher Sieger/Ergebnis: ' || coalesce(d.result, 'null');
  assert (select xp from public.duel_payouts where duel_id = did and kind = 'win' and user_id = u1) = 300, '3b: Gewinner bekommt den Pott (300)';
  perform set_config(claim, json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  res := public.duel_claim();
  select coalesce(sum((x->>'xp')::int), 0) into s from json_array_elements(res) x;
  assert s = 150, '3c: Netto für den Sieger +150 erwartet, war ' || s;
  assert json_array_length(public.duel_claim()) = 0, '3d: Auszahlung nur einmal';

  -- ── 4. Ziel-Duell: keiner schafft es → beide verlieren ──
  res := public.duel_challenge(u2, 'quests', 'target', 100, 7, 40);
  did := (res->>'id')::bigint;
  perform set_config(claim, json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  res := public.duel_answer(did, true);
  update public.duels set start_day = t - 8, end_day = t - 1 where id = did;
  res := public.duels_list();
  assert not exists (select 1 from public.duel_payouts where duel_id = did and kind in ('win','refund')), '4a: Ziel verfehlt = Einsatz weg';

  -- ── 5. Unbeantwortet nach 24 Std. verfällt ──
  perform set_config(claim, json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  res := public.duel_challenge(u2, 'workouts', 'race', 0, 14, 20);
  did := (res->>'id')::bigint;
  update public.duels set created_at = now() - interval '25 hours', proposed_at = now() - interval '25 hours' where id = did;
  res := public.duels_list();
  assert (select status from public.duels where id = did) = 'expired', '5a: Herausforderung muss verfallen';

  -- ── 6. Tagesprotokoll: nur heute, Werte können nicht sinken ──
  perform public.log_day(4, false, 1);
  perform public.log_day(2, false, 0);
  assert (select quests_done from public.daily_log where user_id = u1 and day = t) = 4, '6a: Werte dürfen nicht sinken';

  raise exception 'ALLE DUELL-TESTS BESTANDEN ✔ (alles zurückgerollt)';
end $$;
