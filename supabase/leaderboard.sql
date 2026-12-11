-- =====================================================================
-- ARISE · Globale Rangliste (Spieler + Gilden, gildenübergreifend)
-- Liefert nur öffentliche Spielwerte (Name, Bild, Level, XP, Turm, Quests …),
-- keine Spielstände, keine E-Mails. Idempotent.
-- =====================================================================

-- Turm-Fortschritt (höchste bezwungene Welt) im Profil
alter table public.profiles add column if not exists tower int not null default 0;
alter table public.profiles drop constraint if exists tower_range;
alter table public.profiles add constraint tower_range check (tower between 0 and 100);

create or replace function public.leaderboard() returns json
language plpgsql stable security definer set search_path = public as $$
declare ws date := public.week_monday(public.berlin_today());
begin
  if auth.uid() is null then raise exception 'nicht angemeldet'; end if;
  return json_build_object(
    'week_start', ws,
    'players', coalesce((select json_agg(x) from (
      select p.id, p.name, p.avatar_url, p.guild, g.name as guild_name,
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
      select p.guild as code, coalesce(g.name, 'Gilde') as name, count(*) as members,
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
