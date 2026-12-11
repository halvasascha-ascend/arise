-- ============================================================
-- ARISE · NUR LOKAL: Testdaten für die lokale Supabase (supabase start)
-- Niemals in der echten Datenbank ausführen.
-- Logins (Passwort jeweils arise-test-1): daniel@arise.test (Admin, Gildenführer), mia@arise.test, tom@arise.test
-- ============================================================
select set_config('arise.allow_join', '1', false);

insert into public.guilds (code, name, created_by) values ('ARISE-DEV1', 'Die Schattenjäger', '00000000-0000-0000-0000-00000000000a')
on conflict (code) do update set name = excluded.name, created_by = excluded.created_by;

insert into public.profiles (id, name, motto, guild, level, rank, title, total_xp, week_xp, week_start, streak, best_streak, bosses, dungeons, tower) values
 ('00000000-0000-0000-0000-00000000000a', 'Daniel', 'Arise.',              'ARISE-DEV1', 12, 'D', 'Wolfsjäger', 4200, 640, public.week_monday(public.berlin_today()), 9, 14, 6, 31, 8),
 ('00000000-0000-0000-0000-00000000000b', 'Mia',    'Kein Tag ohne Quest', 'ARISE-DEV1', 17, 'C', 'Eisenwille', 7900, 910, public.week_monday(public.berlin_today()), 21, 21, 11, 58, 14),
 ('00000000-0000-0000-0000-00000000000c', 'Tom',    '',                    'ARISE-DEV1',  5, 'E', '',           1100, 120, public.week_monday(public.berlin_today()), 2, 6, 1, 9, 2)
on conflict (id) do update set name = excluded.name, motto = excluded.motto, guild = excluded.guild, level = excluded.level, rank = excluded.rank,
  title = excluded.title, total_xp = excluded.total_xp, week_xp = excluded.week_xp, week_start = excluded.week_start, streak = excluded.streak,
  best_streak = excluded.best_streak, bosses = excluded.bosses, dungeons = excluded.dungeons, tower = excluded.tower;

insert into public.daily_log (user_id, day, quests_done, all_done, workouts)
select u, public.berlin_today() - d, 3 + (d % 2), d % 3 <> 0, d % 2
from unnest(array['00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000c']::uuid[]) u,
     generate_series(1, 10) d
on conflict do nothing;

insert into public.guild_messages (guild, user_id, kind, body)
select 'ARISE-DEV1', '00000000-0000-0000-0000-00000000000b', 'chat', 'Wer ist heute beim Training dabei? 💪'
where not exists (select 1 from public.guild_messages where guild = 'ARISE-DEV1');

-- Lokal fehlen die Standard-Tabellenrechte der Cloud: Titel-Tabellen lesbar machen (RLS regelt die Zeilen)
grant select on public.title_firsts, public.special_titles to authenticated;
