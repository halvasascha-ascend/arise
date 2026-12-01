-- ============================================================
-- ARISE · Gilde 2.0: Chat, Push, Support, Beitrittsanfragen, Admin-Rechte
-- Im Supabase SQL Editor ausführen (vor raid.sql); kann mehrfach ausgeführt werden.
-- Alle Schreibzugriffe laufen über security-definer-Funktionen.
-- ============================================================

-- ---------- Gilden-Chat ----------
create table if not exists public.guild_messages (
  id         bigserial primary key,
  guild      text not null,
  user_id    uuid references auth.users on delete set null,   -- null = System
  kind       text not null default 'chat' check (kind in ('chat','system','raid','push','support')),
  body       text not null check (char_length(body) between 1 and 500),
  target     uuid references auth.users on delete set null,   -- bei Push/Support: Empfänger
  created_at timestamptz not null default now()
);
create index if not exists guild_messages_idx on public.guild_messages (guild, id desc);
alter table public.guild_messages enable row level security;
revoke all on public.guild_messages from anon, authenticated;
grant select on public.guild_messages to authenticated;
drop policy if exists "chat_lesen" on public.guild_messages;
create policy "chat_lesen" on public.guild_messages for select to authenticated using (guild = public.my_guild());

-- interne Hilfsfunktion (nicht direkt aufrufbar)
create or replace function public.guild_post(g text, uid uuid, k text, b text, tgt uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.guild_messages (guild, user_id, kind, body, target) values (g, uid, k, left(b, 500), tgt);
$$;
revoke all on function public.guild_post(text, uuid, text, text, uuid) from public, anon, authenticated;

create or replace function public.chat_send(p_text text) returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); g text := public.my_guild(); t text := btrim(coalesce(p_text, ''));
begin
  if uid is null or g is null then raise exception 'Nur für Gildenmitglieder'; end if;
  if char_length(t) = 0 then return json_build_object('ok', false); end if;
  if (select count(*) from public.guild_messages where user_id = uid and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Zu viele Nachrichten – kurz warten';
  end if;
  perform public.guild_post(g, uid, 'chat', left(t, 500), null);
  return json_build_object('ok', true);
end $$;

-- Zahl ohne überflüssige Nachkommastellen (20 → "20", 2.5 → "2.5")
create or replace function public.num_txt(n numeric) returns text
language sql immutable as $$ select case when n = trunc(n) then trunc(n)::bigint::text else round(n, 2)::text end $$;

-- ---------- Push: Mitstreiter anfeuern (1× pro Person und Tag) ----------
create or replace function public.push_send(p_to uuid) returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); g text := public.my_guild(); me text; you text;
begin
  if uid is null or g is null then raise exception 'Nur für Gildenmitglieder'; end if;
  if p_to = uid then raise exception 'Du kannst dich nicht selbst pushen'; end if;
  select name into you from public.profiles where id = p_to and guild = g;
  if you is null then raise exception 'Nicht in deiner Gilde'; end if;
  if exists (select 1 from public.guild_messages where kind = 'push' and user_id = uid and target = p_to
             and (created_at at time zone 'Europe/Berlin')::date = public.berlin_today()) then
    return json_build_object('ok', false, 'reason', 'already');
  end if;
  select name into me from public.profiles where id = uid;
  perform public.guild_post(g, uid, 'push', '💪 ' || me || ' pusht ' || you || ': Hol dir heute deine Quests!', p_to);
  return json_build_object('ok', true);
end $$;

-- ---------- Support: Wiederholungen für einen Mitstreiter (2 zählen als 1) ----------
create table if not exists public.guild_support (
  id         bigserial primary key,
  guild      text not null,
  from_id    uuid not null references auth.users on delete cascade,
  to_id      uuid not null references auth.users on delete cascade,
  day        date not null,
  quest_key  text not null,
  quest_name text not null,
  reps       numeric not null check (reps > 0),
  amount     numeric not null check (amount > 0),     -- gutgeschrieben (= reps / 2, gedeckelt)
  claimed    boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists guild_support_to_idx on public.guild_support (to_id, claimed);
alter table public.guild_support enable row level security;
revoke all on public.guild_support from anon, authenticated;
grant select on public.guild_support to authenticated;
drop policy if exists "support_lesen" on public.guild_support;
create policy "support_lesen" on public.guild_support for select to authenticated using (from_id = auth.uid() or to_id = auth.uid());

-- Welche Quests des Empfängers kann ich unterstützen, und wie viel geht noch?
create or replace function public.support_options(p_to uuid) returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); g text := public.my_guild(); t date := public.berlin_today(); sent int;
begin
  if uid is null or g is null or p_to = uid or not exists (select 1 from public.profiles where id = p_to and guild = g) then return null; end if;
  select count(*) into sent from public.guild_support where from_id = uid and day = t;
  return json_build_object('sends_left', greatest(0, 2 - sent), 'quests', (
    select coalesce(json_agg(json_build_object('key', k.key, 'name', k.name, 'unit', k.unit, 'target', k.target,
        'left', greatest(0, floor(k.target * 0.5 * 100) / 100 - coalesce((select sum(amount) from public.guild_support s2
                 where s2.to_id = p_to and s2.day = t and s2.quest_key = k.key), 0)))), '[]')
    from (select coalesce(q->>'key', 'q:' || (q->>'id')) as key, q->>'name' as name, q->>'unit' as unit, (q->>'target')::numeric as target
          from public.saves s, jsonb_array_elements(coalesce(s.data->'settings'->'quests', '[]'::jsonb)) q
          where s.user_id = p_to and q->>'auto' is null and (q->>'target')::numeric > 0) k));
end $$;

create or replace function public.support_send(p_to uuid, p_key text, p_reps numeric) returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); g text := public.my_guild(); t date := public.berlin_today();
  q record; capleft numeric; give numeric; me text; you text;
begin
  if uid is null or g is null then raise exception 'Nur für Gildenmitglieder'; end if;
  if p_to = uid then raise exception 'Du kannst dich nicht selbst unterstützen'; end if;
  select name into you from public.profiles where id = p_to and guild = g;
  if you is null then raise exception 'Nicht in deiner Gilde'; end if;
  if p_reps is null or p_reps <= 0 or p_reps > 100000 then raise exception 'Ungültige Menge'; end if;
  if (select count(*) from public.guild_support where from_id = uid and day = t) >= 2 then
    return json_build_object('ok', false, 'reason', 'limit');
  end if;
  select coalesce(x->>'key', 'q:' || (x->>'id')) as key, x->>'name' as name, x->>'unit' as unit, (x->>'target')::numeric as target into q
    from public.saves s, jsonb_array_elements(coalesce(s.data->'settings'->'quests', '[]'::jsonb)) x
    where s.user_id = p_to and x->>'auto' is null and coalesce(x->>'key', 'q:' || (x->>'id')) = p_key limit 1;
  if q.key is null then raise exception 'Diese Quest hat dein Mitstreiter nicht'; end if;
  capleft := floor(q.target * 0.5 * 100) / 100 - coalesce((select sum(amount) from public.guild_support
               where to_id = p_to and day = t and quest_key = p_key), 0);
  give := least(round(p_reps / 2, 2), capleft);
  if give <= 0 then return json_build_object('ok', false, 'reason', 'cap'); end if;
  insert into public.guild_support (guild, from_id, to_id, day, quest_key, quest_name, reps, amount)
    values (g, uid, p_to, t, p_key, q.name, p_reps, give);
  select name into me from public.profiles where id = uid;
  perform public.guild_post(g, uid, 'support', '🤝 ' || me || ' unterstützt ' || you || ': ' || public.num_txt(p_reps) || ' ' || q.name
          || ' → +' || public.num_txt(give) || ' ' || coalesce(q.unit, ''), p_to);
  return json_build_object('ok', true, 'amount', give);
end $$;

-- Empfänger holt seine Unterstützung ab (einmalig)
create or replace function public.support_claim() returns json
language plpgsql security definer set search_path = public as $$
declare res json;
begin
  if auth.uid() is null then return '[]'; end if;
  with c as (
    update public.guild_support s set claimed = true where s.to_id = auth.uid() and not s.claimed
    returning s.day, s.quest_key, s.quest_name, s.amount, (select name from public.profiles p where p.id = s.from_id) as from_name)
  select coalesce(json_agg(c), '[]') into res from c;
  return res;
end $$;

-- ---------- Beitrittsanfragen & Admin-Rechte des Gildenführers ----------
create table if not exists public.guild_requests (
  user_id    uuid primary key references auth.users on delete cascade,   -- eine offene Anfrage pro Spieler
  guild      text not null,
  created_at timestamptz not null default now()
);
alter table public.guild_requests enable row level security;
revoke all on public.guild_requests from anon, authenticated;
grant select on public.guild_requests to authenticated;
drop policy if exists "anfrage_selbst" on public.guild_requests;
create policy "anfrage_selbst" on public.guild_requests for select to authenticated using (user_id = auth.uid());

-- Beitritt zu einer bestehenden Gilde nur noch über Annahme durch den Gildenführer
create or replace function public.guild_join_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.guild is not null and new.guild is distinct from (case when tg_op = 'UPDATE' then old.guild else null end)
     and coalesce(current_setting('arise.allow_join', true), '') <> '1'
     and exists (select 1 from public.guilds gl where gl.code = new.guild and gl.created_by <> new.id) then
    raise exception 'Beitritt nur mit Zustimmung des Gildenführers';
  end if;
  return new;
end $$;
drop trigger if exists profiles_join_guard on public.profiles;
create trigger profiles_join_guard before insert or update of guild on public.profiles
  for each row execute function public.guild_join_guard();

create or replace function public.guild_leader_of(g text) returns uuid
language sql stable security definer set search_path = public as $$ select created_by from public.guilds where code = g $$;
revoke all on function public.guild_leader_of(text) from public, anon, authenticated;

create or replace function public.guild_request(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); c text := upper(btrim(coalesce(p_code, ''))); gl public.guilds; nm text;
begin
  if uid is null then raise exception 'Nicht angemeldet'; end if;
  if c !~ '^[A-Z0-9-]{4,20}$' then raise exception 'Ungültiger Gilden-Code'; end if;
  select * into gl from public.guilds where code = c;
  if not found then raise exception 'Diese Gilde gibt es nicht'; end if;
  if gl.created_by = uid then
    perform set_config('arise.allow_join', '1', true);
    update public.profiles set guild = c where id = uid;
    return json_build_object('status', 'joined', 'name', gl.name);
  end if;
  if (select guild from public.profiles where id = uid) = c then return json_build_object('status', 'member', 'name', gl.name); end if;
  insert into public.guild_requests (user_id, guild) values (uid, c)
    on conflict (user_id) do update set guild = excluded.guild, created_at = now();
  select name into nm from public.profiles where id = uid;
  perform public.guild_post(c, null, 'system', '📨 ' || coalesce(nm, 'Ein Spieler') || ' möchte der Gilde beitreten.', gl.created_by);
  return json_build_object('status', 'pending', 'name', gl.name);
end $$;

create or replace function public.guild_my_request() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('code', r.guild, 'name', g.name, 'since', r.created_at)
  from public.guild_requests r left join public.guilds g on g.code = r.guild where r.user_id = auth.uid();
$$;

create or replace function public.guild_cancel_request() returns void
language sql security definer set search_path = public as $$ delete from public.guild_requests where user_id = auth.uid(); $$;

create or replace function public.guild_requests_list() returns json
language plpgsql security definer set search_path = public as $$
declare g text := public.my_guild();
begin
  if g is null or public.guild_leader_of(g) is distinct from auth.uid() then return '[]'; end if;
  return (select coalesce(json_agg(json_build_object('user_id', r.user_id, 'name', p.name, 'avatar_url', p.avatar_url,
            'level', p.level, 'rank', p.rank, 'created_at', r.created_at) order by r.created_at), '[]')
          from public.guild_requests r left join public.profiles p on p.id = r.user_id where r.guild = g);
end $$;

create or replace function public.guild_answer(p_user uuid, p_accept boolean) returns json
language plpgsql security definer set search_path = public as $$
declare g text := public.my_guild(); nm text;
begin
  if g is null or public.guild_leader_of(g) is distinct from auth.uid() then raise exception 'Nur der Gildenführer'; end if;
  if not exists (select 1 from public.guild_requests where user_id = p_user and guild = g) then raise exception 'Keine offene Anfrage'; end if;
  delete from public.guild_requests where user_id = p_user;
  if p_accept then
    perform set_config('arise.allow_join', '1', true);
    update public.profiles set guild = g where id = p_user returning name into nm;
    perform public.guild_post(g, null, 'system', '🎉 ' || coalesce(nm, 'Ein neuer Mitstreiter') || ' ist der Gilde beigetreten. Willkommen!', null);
  end if;
  return json_build_object('ok', true);
end $$;

create or replace function public.guild_kick(p_user uuid) returns json
language plpgsql security definer set search_path = public as $$
declare g text := public.my_guild(); nm text;
begin
  if g is null or public.guild_leader_of(g) is distinct from auth.uid() then raise exception 'Nur der Gildenführer'; end if;
  if p_user = auth.uid() then raise exception 'Du kannst dich nicht selbst entfernen'; end if;
  update public.profiles set guild = null where id = p_user and guild = g returning name into nm;
  if nm is null then raise exception 'Nicht in deiner Gilde'; end if;
  perform public.guild_post(g, null, 'system', nm || ' wurde aus der Gilde entfernt.', null);
  return json_build_object('ok', true);
end $$;

create or replace function public.guild_transfer(p_user uuid) returns json
language plpgsql security definer set search_path = public as $$
declare g text := public.my_guild(); nm text;
begin
  if g is null or public.guild_leader_of(g) is distinct from auth.uid() then raise exception 'Nur der Gildenführer'; end if;
  select name into nm from public.profiles where id = p_user and guild = g;
  if nm is null or p_user = auth.uid() then raise exception 'Nicht in deiner Gilde'; end if;
  update public.guilds set created_by = p_user where code = g;
  perform public.guild_post(g, null, 'system', '👑 ' || nm || ' ist jetzt Gildenführer.', null);
  return json_build_object('ok', true);
end $$;

-- ---------- Rechte ----------
revoke all on function public.chat_send(text), public.push_send(uuid), public.support_options(uuid), public.support_send(uuid, text, numeric),
  public.support_claim(), public.guild_request(text), public.guild_my_request(), public.guild_cancel_request(), public.guild_requests_list(),
  public.guild_answer(uuid, boolean), public.guild_kick(uuid), public.guild_transfer(uuid) from public, anon;
grant execute on function public.chat_send(text), public.push_send(uuid), public.support_options(uuid), public.support_send(uuid, text, numeric),
  public.support_claim(), public.guild_request(text), public.guild_my_request(), public.guild_cancel_request(), public.guild_requests_list(),
  public.guild_answer(uuid, boolean), public.guild_kick(uuid), public.guild_transfer(uuid) to authenticated;
