-- ============================================================
-- ARISE · Essen per Foto (KI) – Tageslimit pro Spieler
-- Einmal im Supabase SQL Editor ausführen; kann mehrfach ausgeführt werden.
-- Die Edge Function "meal-scan" ruft meal_scan_take() mit dem Login des Spielers auf.
-- ============================================================
create table if not exists public.meal_scans (
  user_id uuid not null references auth.users on delete cascade,
  day     date not null,
  count   int  not null default 0,
  primary key (user_id, day)
);
alter table public.meal_scans enable row level security;
revoke all on public.meal_scans from anon, authenticated;
grant select on public.meal_scans to authenticated;
drop policy if exists "meal_scans_selbst" on public.meal_scans;
create policy "meal_scans_selbst" on public.meal_scans for select to authenticated using (user_id = auth.uid());

-- Zählt einen Foto-Scan; gibt ok=false zurück, wenn das Tageslimit erreicht ist.
create or replace function public.meal_scan_take(p_limit int default 15) returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); t date := public.berlin_today(); n int;
begin
  if uid is null then raise exception 'Nicht angemeldet'; end if;
  insert into public.meal_scans (user_id, day, count) values (uid, t, 1)
  on conflict (user_id, day) do update set count = meal_scans.count + 1
  where meal_scans.count < greatest(p_limit, 1)
  returning count into n;
  if n is null then
    return json_build_object('ok', false, 'used', p_limit, 'limit', p_limit);
  end if;
  return json_build_object('ok', true, 'used', n, 'limit', p_limit);
end $$;
revoke all on function public.meal_scan_take(int) from public, anon;
grant execute on function public.meal_scan_take(int) to authenticated;
