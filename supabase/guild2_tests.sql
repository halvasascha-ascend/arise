-- ============================================================
-- ARISE · Tests für Gilde 2.0 (Chat, Push, Support, Anfragen, Admin, Raid-Motto)
-- Endet IMMER mit einer Fehlermeldung:
--   "ALLE GILDEN-TESTS BESTANDEN ✔" → alles ok (und alles wird zurückgerollt)
--   jede andere Meldung             → dieser Test ist fehlgeschlagen (ebenfalls zurückgerollt)
-- ============================================================
do $$
declare
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid(); u4 uuid := gen_random_uuid();
  g text := 'TEST-GILDE-77'; res json; ok boolean; n int; amt numeric;
  as_user text := 'request.jwt.claims';
begin
  insert into auth.users (id, email, created_at, aud, role) values
    (u1, u1 || '@test.invalid', now() - interval '10 days', 'authenticated', 'authenticated'),
    (u2, u2 || '@test.invalid', now() - interval '10 days', 'authenticated', 'authenticated'),
    (u3, u3 || '@test.invalid', now() - interval '10 days', 'authenticated', 'authenticated'),
    (u4, u4 || '@test.invalid', now() - interval '10 days', 'authenticated', 'authenticated');
  insert into public.profiles (id, name, guild) values (u1, 'Führer', g), (u2, 'Mitglied', null), (u3, 'Neuling', null), (u4, 'Fremder', null);
  insert into public.guilds (code, name, created_by) values (g, 'Testgilde', u1);
  -- u2 kommt per Annahme dazu (Testvorbereitung)
  perform set_config('arise.allow_join', '1', true);
  update public.profiles set guild = g where id = u2;
  perform set_config('arise.allow_join', '', true);
  insert into public.saves (user_id, data) values (u2, '{"settings":{"quests":[{"id":"q1","key":"pushups","name":"Liegestütze","unit":"Wdh.","target":50},{"id":"q5","key":"water","name":"Wasser","auto":"water"}]}}');

  -- ── 1. Beitritt nur mit Zustimmung ──
  ok := false;
  begin update public.profiles set guild = g where id = u3; exception when others then ok := true; end;
  assert ok, '1a: Direkter Beitritt zu einer bestehenden Gilde muss blockiert sein';
  perform set_config(as_user, json_build_object('sub', u3, 'role', 'authenticated')::text, true);
  res := public.guild_request(g);
  assert res->>'status' = 'pending', '1b: Anfrage sollte offen sein: ' || res::text;
  assert (public.guild_my_request())->>'code' = g, '1c: Eigene Anfrage nicht gefunden';
  perform set_config(as_user, json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  assert json_array_length(public.guild_requests_list()) = 0, '1d: Nur der Führer darf Anfragen sehen';
  ok := false;
  begin perform public.guild_answer(u3, true); exception when others then ok := true; end;
  assert ok, '1e: Nur der Führer darf annehmen';
  perform set_config(as_user, json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  assert json_array_length(public.guild_requests_list()) = 1, '1f: Führer sieht die Anfrage nicht';
  res := public.guild_answer(u3, true);
  assert (select guild from public.profiles where id = u3) = g, '1g: Angenommener Spieler ist nicht in der Gilde';
  assert exists (select 1 from public.guild_messages where guild = g and body like '%Neuling ist der Gilde beigetreten%'), '1h: Beitritt fehlt im Chat';

  -- ── 2. Push ──
  res := public.push_send(u2);
  assert (res->>'ok')::boolean, '2a: Push sollte klappen';
  res := public.push_send(u2);
  assert res->>'reason' = 'already', '2b: Nur 1 Push pro Person und Tag';
  ok := false;
  begin perform public.push_send(u1); exception when others then ok := true; end;
  assert ok, '2c: Sich selbst pushen darf nicht gehen';

  -- ── 3. Support: 2 zählen als 1, max. 50 % des Ziels, max. 2 pro Tag ──
  res := public.support_options(u2);
  assert json_array_length(res->'quests') = 1, '3a: Nur nicht-automatische Quests unterstützbar: ' || res::text;
  res := public.support_send(u2, 'pushups', 20);
  assert (res->>'amount')::numeric = 10, '3b: 20 Wiederholungen müssen 10 ergeben: ' || res::text;
  res := public.support_send(u2, 'pushups', 60);
  assert (res->>'amount')::numeric = 15, '3c: Deckel bei 50 % des Ziels (25) erwartet 15: ' || res::text;
  res := public.support_send(u2, 'pushups', 10);
  assert res->>'reason' = 'limit', '3d: Max. 2 Supports pro Tag';
  perform set_config(as_user, json_build_object('sub', u3, 'role', 'authenticated')::text, true);
  res := public.support_send(u2, 'pushups', 10);
  assert res->>'reason' = 'cap', '3e: Ziel-Deckel gilt für alle Unterstützer zusammen';
  perform set_config(as_user, json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  res := public.support_claim();
  select coalesce(sum((x->>'amount')::numeric), 0) into amt from json_array_elements(res) x;
  assert amt = 25, '3f: Empfänger sollte 25 erhalten, war ' || amt;
  assert json_array_length(public.support_claim()) = 0, '3g: Support nur einmal abholbar';

  -- ── 4. Chat ──
  res := public.chat_send('Hallo Gilde!');
  assert (res->>'ok')::boolean, '4a: Chat senden';
  perform set_config(as_user, json_build_object('sub', u4, 'role', 'authenticated')::text, true);
  ok := false;
  begin perform public.chat_send('Spam'); exception when others then ok := true; end;
  assert ok, '4b: Fremde dürfen nicht schreiben';
  select count(*) into n from public.guild_messages where guild = g and public.my_guild() = g;
  assert n = 0, '4c: Fremde dürfen den Chat nicht lesen';

  -- ── 5. Admin: entfernen und Führung übergeben ──
  perform set_config(as_user, json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  ok := false;
  begin perform public.guild_kick(u3); exception when others then ok := true; end;
  assert ok, '5a: Nur der Führer darf entfernen';
  perform set_config(as_user, json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  res := public.guild_kick(u3);
  assert (select guild from public.profiles where id = u3) is null, '5b: Entfernter Spieler ist noch drin';
  res := public.guild_transfer(u2);
  assert (select created_by from public.guilds where code = g) = u2, '5c: Führung wurde nicht übergeben';

  -- ── 6. Raid-Motto ──
  assert public.raid_pick_motto(g)->>'key' = 'pushups', '6a: Motto sollte die gemeinsame Quest sein';
  perform set_config(as_user, json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  res := public.raid_current();
  assert (res->'raid'->'motto'->>'key') = 'pushups', '6b: Raid hat kein Motto: ' || coalesce(res->'raid'->>'motto', 'null');
  res := public.raid_hit('pushups', false);
  assert (res->>'damage')::int = 200, '6c: Motto-Quest muss doppelten Schaden machen: ' || res::text;
  res := public.raid_hit('water', false);
  assert (res->>'damage')::int = 100, '6d: Andere Quests normaler Schaden: ' || res::text;
  assert exists (select 1 from public.guild_messages where guild = g and kind = 'raid'), '6e: Boss-Meldung fehlt im Chat';

  raise exception 'ALLE GILDEN-TESTS BESTANDEN ✔ (alles zurückgerollt)';
end $$;
