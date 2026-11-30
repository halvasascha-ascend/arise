-- ============================================================
-- ARISE · Korrekturen 30.11.2026 (vorher supabase/raid.sql ausführen)
-- 1. Boss-HP des laufenden Raids neu berechnen: Mitgliederzahl × echte Stärke × Tage × Schwierigkeit.
--    Beim ersten Raid zählt die Leistung von heute als Stärke. Bereits verursachter Schaden bleibt.
-- 2. Alle Spieler aus der Strafzone holen (Spielstand + Gilden-Anzeige).
-- ============================================================
update public.raid_config set difficulty = '{"-1":0.4,"0":0.5,"1":0.6}' where id = 1;

do $$
declare ws date := public.week_monday(public.berlin_today()); t date := public.berlin_today();
  cfg public.raid_config; r public.raids; nmax int; dmg int;
begin
  select * into cfg from public.raid_config where id = 1;
  for r in select * from public.raids where week_start = ws and status = 'active' loop
    nmax := case when ws < cfg.first_day_from
                 then public.raid_calc_hp(r.guild, r.boss->>'tier', t, t, 7)
                 else public.raid_calc_hp(r.guild, r.boss->>'tier', ws - 7, ws - 1, 7) end;
    select coalesce(sum(damage), 0) into dmg from public.raid_hits where raid_id = r.id;
    update public.raids set max_hp = nmax, hp = greatest(0, nmax - dmg),
      members = (select count(*) from public.profiles where guild = r.guild) where id = r.id;
    if nmax - dmg <= 0 then
      update public.raids set status = 'defeated', defeated_at = now() where id = r.id;
      perform public.raid_award(r.id, true);
    end if;
  end loop;

  -- Strafzone für alle aufheben (Trigger setzt updated_at neu → Geräte laden den Stand beim nächsten Öffnen)
  update public.saves set data = jsonb_set(data, '{penalty}', 'null'::jsonb)
    || jsonb_build_object('log', jsonb_build_array(jsonb_build_object('t', (extract(epoch from now()) * 1000)::bigint,
         'msg', 'Das System hat die Strafzone aufgehoben.', 'cls', 'green')) || coalesce(data->'log', '[]'::jsonb))
  where jsonb_typeof(data->'penalty') = 'object';
  update public.profiles set penalty = false where penalty;
end $$;

select rd.boss->>'name' as boss, rd.boss->>'tier' as rang, rd.hp || ' / ' || rd.max_hp as hp, rd.members as mitglieder,
       (select count(*) from public.profiles where penalty) as noch_in_strafzone
from public.raids rd where rd.week_start = public.week_monday(public.berlin_today());
