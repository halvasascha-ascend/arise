-- ARISE · Raid-Treffer zurücknehmen (11.12.2026)
-- Nimmt ein Spieler eine heute abgehakte Quest wieder zurück, wird der Treffer gelöscht und der Schaden
-- dem Boss zurückgegeben. Nur eigene Treffer von heute, nur solange die Phase noch läuft:
-- Ist der Boss mit dem Treffer schon gefallen (bzw. die Raserei gebrochen), bleibt der Treffer bestehen.

create or replace function public.raid_unhit(p_quest_key text) returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); g text := public.my_guild(); r public.raids; h public.raid_hits;
  today date := public.berlin_today(); newhp int;
begin
  if uid is null then raise exception 'Nicht angemeldet'; end if;
  if g is null then return json_build_object('ok', false, 'reason', 'no_guild'); end if;
  if p_quest_key is null or char_length(p_quest_key) not between 1 and 40 then raise exception 'Ungültige Quest'; end if;
  select * into r from public.raids where guild = g and week_start = public.week_monday(today) for update;
  if not found then return json_build_object('ok', false, 'reason', 'no_raid'); end if;
  select * into h from public.raid_hits
    where raid_id = r.id and user_id = uid and day = today and quest_key = p_quest_key for update;
  if not found then return json_build_object('ok', false, 'reason', 'none'); end if;

  if h.phase = 1 and r.status = 'active' then
    delete from public.raid_hits where id = h.id;
    update public.raids set hp = least(max_hp, hp + h.damage) where id = r.id returning hp into newhp;
    return json_build_object('ok', true, 'damage', h.damage, 'hp', newhp);
  elsif h.phase = 2 and r.status = 'defeated' and r.rage_hp > 0 then
    delete from public.raid_hits where id = h.id;
    update public.raids set rage_hp = least(rage_max, rage_hp + h.damage) where id = r.id returning rage_hp into newhp;
    return json_build_object('ok', true, 'damage', h.damage, 'hp', newhp, 'rage', true);
  end if;
  return json_build_object('ok', false, 'reason', 'locked');
end $$;

revoke all on function public.raid_unhit(text) from public, anon;
grant execute on function public.raid_unhit(text) to authenticated;
