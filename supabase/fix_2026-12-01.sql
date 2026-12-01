-- ============================================================
-- ARISE · 01.12.2026: Motto für den laufenden Raid nachtragen (nach guild2.sql und raid.sql ausführen)
-- Motto-Quest macht doppelten Schaden → HP des laufenden Raids um 10 % anheben (bereits verursachter Schaden bleibt).
-- ============================================================
update public.raids r
   set motto = public.raid_pick_motto(r.guild),
       max_hp = round(r.max_hp * 1.1 / 100) * 100,
       hp = greatest(0, round(r.max_hp * 1.1 / 100) * 100 - coalesce((select sum(h.damage) from public.raid_hits h where h.raid_id = r.id), 0))
 where r.status = 'active' and r.motto is null;
insert into public.guild_messages (guild, kind, body)
select r.guild, 'raid', '⚔ Motto der Woche gegen ' || (r.boss->>'name') || ': ' || (r.motto->>'name') || ' – macht doppelten Schaden!'
  from public.raids r where r.status = 'active' and r.week_start = public.week_monday(public.berlin_today())
   and not exists (select 1 from public.guild_messages m where m.guild = r.guild and m.kind = 'raid' and m.body like '⚔ Motto der Woche%');
select r.guild, r.boss->>'name' as boss, r.motto, r.hp, r.max_hp from public.raids r where r.status = 'active';
