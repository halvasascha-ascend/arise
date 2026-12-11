-- =====================================================================
-- ARISE · Moderation: Rollen (Admin/Mod) und Prüf-Warteschlange
-- Auffällige Einträge (z. B. 9 Std. Laufen mit 0 km) bekommen erst XP,
-- wenn der Admin oder ein Mod sie freigibt.
-- Idempotent: kann mehrfach ausgeführt werden.
-- =====================================================================

-- ---------- Rollen ----------
create table if not exists public.app_roles (
  user_id  uuid primary key references auth.users on delete cascade,
  role     text not null check (role in ('admin', 'mod')),
  added_by uuid,
  added_at timestamptz not null default now()
);
alter table public.app_roles enable row level security;
revoke all on public.app_roles from anon, authenticated;
grant select on public.app_roles to authenticated;
drop policy if exists "rollen_lesen" on public.app_roles;
create policy "rollen_lesen" on public.app_roles for select to authenticated using (true);

-- Admin = Entwickler (Sascha H19)
insert into public.app_roles (user_id, role) values ('2024535d-a45a-41e0-9bc8-dc8a07398497', 'admin')
on conflict (user_id) do update set role = 'admin';

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public
as $$ select role from public.app_roles where user_id = auth.uid() $$;
revoke all on function public.my_role() from public, anon;
grant execute on function public.my_role() to authenticated;

-- ---------- Prüf-Warteschlange ----------
create table if not exists public.reviews (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users on delete cascade,
  client_id  text not null,
  kind       text not null default 'workout',
  payload    jsonb not null,
  reasons    text[] not null default '{}',
  xp         int not null default 0,
  status     text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  decided_by uuid,
  decided_at timestamptz,
  note       text,
  created_at timestamptz not null default now(),
  unique (user_id, client_id)
);
alter table public.reviews enable row level security;
revoke all on public.reviews from anon, authenticated;
grant select on public.reviews to authenticated;
drop policy if exists "review_lesen" on public.reviews;
create policy "review_lesen" on public.reviews for select to authenticated
  using (user_id = auth.uid() or public.my_role() is not null);

-- Spieler reicht einen auffälligen Eintrag ein
create or replace function public.review_submit(p_client_id text, p_payload jsonb, p_reasons text[], p_xp int) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if auth.uid() is null then raise exception 'nicht angemeldet'; end if;
  if length(p_payload::text) > 8000 then raise exception 'zu groß'; end if;
  insert into public.reviews (user_id, client_id, payload, reasons, xp)
  values (auth.uid(), left(p_client_id, 40), p_payload, coalesce(p_reasons[1:6], '{}'), least(greatest(coalesce(p_xp, 0), 0), 400))
  on conflict (user_id, client_id) do nothing
  returning id into v_id;
  return v_id;
end $$;

-- Spieler löscht den Eintrag selbst
create or replace function public.review_withdraw(p_client_id text) returns void
language sql security definer set search_path = public as $$
  update public.reviews set status = 'withdrawn', decided_at = now()
  where user_id = auth.uid() and client_id = p_client_id and status = 'pending'
$$;

-- Offene + zuletzt entschiedene Prüfungen (nur Admin/Mods)
create or replace function public.review_queue() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_role() is null then raise exception 'keine Berechtigung'; end if;
  return json_build_object(
    'open', coalesce((select json_agg(x order by x.created_at) from (
      select r.id, r.user_id, p.name, p.guild, r.payload, r.reasons, r.xp, r.created_at
      from public.reviews r left join public.profiles p on p.id = r.user_id
      where r.status = 'pending') x), '[]'::json),
    'done', coalesce((select json_agg(x order by x.decided_at desc) from (
      select r.id, p.name, r.payload->>'name' as what, r.xp, r.status, r.decided_at, d.name as by_name, r.note
      from public.reviews r left join public.profiles p on p.id = r.user_id left join public.profiles d on d.id = r.decided_by
      where r.status in ('approved', 'rejected') order by r.decided_at desc limit 20) x), '[]'::json));
end $$;

-- Freigeben / Ablehnen (Mods dürfen eigene Einträge nicht selbst freigeben)
create or replace function public.review_decide(p_id bigint, p_ok boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_role text := public.my_role(); v_r public.reviews;
begin
  if v_role is null then raise exception 'keine Berechtigung'; end if;
  select * into v_r from public.reviews where id = p_id for update;
  if not found then raise exception 'nicht gefunden'; end if;
  if v_r.status <> 'pending' then raise exception 'schon entschieden'; end if;
  if v_r.user_id = auth.uid() and v_role <> 'admin' then raise exception 'eigene Einträge darf ein Mod nicht freigeben'; end if;
  update public.reviews set status = case when p_ok then 'approved' else 'rejected' end,
    decided_by = auth.uid(), decided_at = now(), note = left(p_note, 200)
  where id = p_id;
end $$;

-- Rollenliste (für alle angemeldeten Spieler sichtbar: Abzeichen + Moderation-Team)
create or replace function public.role_list() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'nicht angemeldet'; end if;
  return coalesce((select json_agg(x order by x.role, x.name) from (
    select a.user_id, a.role, p.name, p.guild, a.added_at from public.app_roles a left join public.profiles p on p.id = a.user_id) x), '[]'::json);
end $$;

-- Spieler suchen (nur Admin)
create or replace function public.player_search(p_q text) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_role() is distinct from 'admin' then raise exception 'nur Admin'; end if;
  return coalesce((select json_agg(x) from (
    select p.id, p.name, p.guild, p.level, (select role from public.app_roles a where a.user_id = p.id) as role
    from public.profiles p where p.name ilike '%' || coalesce(p_q, '') || '%' order by p.name limit 30) x), '[]'::json);
end $$;

-- Mod hinzufügen / entfernen (nur Admin, Admin-Rolle selbst bleibt unangetastet)
create or replace function public.role_set(p_user uuid, p_mod boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() is distinct from 'admin' then raise exception 'nur Admin'; end if;
  if exists (select 1 from public.app_roles where user_id = p_user and role = 'admin') then raise exception 'Admin kann nicht geändert werden'; end if;
  if p_mod then
    insert into public.app_roles (user_id, role, added_by) values (p_user, 'mod', auth.uid()) on conflict (user_id) do nothing;
  else
    delete from public.app_roles where user_id = p_user and role = 'mod';
  end if;
end $$;

revoke all on function public.review_submit(text, jsonb, text[], int), public.review_withdraw(text), public.review_queue(),
  public.review_decide(bigint, boolean, text), public.role_list(), public.player_search(text), public.role_set(uuid, boolean) from public, anon;
grant execute on function public.review_submit(text, jsonb, text[], int), public.review_withdraw(text), public.review_queue(),
  public.review_decide(bigint, boolean, text), public.role_list(), public.player_search(text), public.role_set(uuid, boolean) to authenticated;

-- ---------- Team-Chat (nur Admin/Mods, gildenübergreifend) ----------
create table if not exists public.mod_messages (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users on delete cascade,
  body       text not null,
  created_at timestamptz not null default now()
);
alter table public.mod_messages enable row level security;
revoke all on public.mod_messages from anon, authenticated;
grant select on public.mod_messages to authenticated;
drop policy if exists "team_chat_lesen" on public.mod_messages;
create policy "team_chat_lesen" on public.mod_messages for select to authenticated using (public.my_role() is not null);

create or replace function public.mod_chat_send(p_text text) returns void
language plpgsql security definer set search_path = public as $$
declare t text := btrim(coalesce(p_text, ''));
begin
  if public.my_role() is null then raise exception 'nur für Admin und Mods'; end if;
  if t = '' then return; end if;
  if (select count(*) from public.mod_messages where user_id = auth.uid() and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Zu viele Nachrichten – kurz warten';
  end if;
  insert into public.mod_messages (user_id, body) values (auth.uid(), left(t, 500));
end $$;
revoke all on function public.mod_chat_send(text) from public, anon;
grant execute on function public.mod_chat_send(text) to authenticated;
