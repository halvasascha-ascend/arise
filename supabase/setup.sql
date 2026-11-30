-- ============================================================
-- ARISE · Cloud-Einrichtung für Supabase
-- Einmal im Supabase-Dashboard unter "SQL Editor" ausführen.
-- Kann gefahrlos mehrfach ausgeführt werden.
-- ============================================================

-- ---------- Profile (sichtbar nur innerhalb der eigenen Gilde) ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users on delete cascade,
  name        text not null default 'Spieler',
  motto       text not null default '',
  avatar_url  text,
  guild       text,
  level       int  not null default 1,
  rank        text not null default 'E',
  title       text not null default '',
  total_xp    int  not null default 0,
  week_xp     int  not null default 0,
  week_start  date,
  streak      int  not null default 0,
  best_streak int  not null default 0,
  bosses      int  not null default 0,
  dungeons    int  not null default 0,
  penalty     boolean not null default false,
  updated_at  timestamptz not null default now(),
  constraint name_len  check (char_length(name)  <= 30),
  constraint motto_len check (char_length(motto) <= 80),
  constraint guild_fmt check (guild is null or guild ~ '^[A-Z0-9-]{4,20}$')
);
alter table public.profiles enable row level security;

-- Gilde des angemeldeten Nutzers (security definer, damit die Policy nicht rekursiv wird)
create or replace function public.my_guild() returns text
language sql stable security definer set search_path = public
as $$ select guild from public.profiles where id = auth.uid() $$;
revoke all on function public.my_guild() from public, anon;
grant execute on function public.my_guild() to authenticated;

drop policy if exists "profil_selbst_lesen"   on public.profiles;
drop policy if exists "profil_gilde_lesen"    on public.profiles;
drop policy if exists "profil_selbst_anlegen" on public.profiles;
drop policy if exists "profil_selbst_aendern" on public.profiles;
drop policy if exists "profil_selbst_loeschen" on public.profiles;
create policy "profil_selbst_lesen"   on public.profiles for select to authenticated using (id = auth.uid());
create policy "profil_gilde_lesen"    on public.profiles for select to authenticated using (guild is not null and guild = public.my_guild());
create policy "profil_selbst_anlegen" on public.profiles for insert to authenticated with check (id = auth.uid());
create policy "profil_selbst_aendern" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy "profil_selbst_loeschen" on public.profiles for delete to authenticated using (id = auth.uid());

-- ---------- Spielstände (nur der Besitzer hat Zugriff) ----------
create table if not exists public.saves (
  user_id    uuid primary key references auth.users on delete cascade,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.saves enable row level security;
drop policy if exists "spielstand_selbst" on public.saves;
create policy "spielstand_selbst" on public.saves for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Server-Zeitstempel bei jeder Änderung (für die Konflikterkennung zwischen Geräten)
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists saves_touch on public.saves;
create trigger saves_touch before insert or update on public.saves
  for each row execute function public.touch_updated_at();
drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before insert or update on public.profiles
  for each row execute function public.touch_updated_at();

-- ---------- Profilbilder ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 1048576, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "avatar_hochladen" on storage.objects;
drop policy if exists "avatar_aendern"   on storage.objects;
drop policy if exists "avatar_loeschen"  on storage.objects;
create policy "avatar_hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatar_aendern" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatar_loeschen" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- Tabellenrechte (neue Projekte vergeben diese nicht mehr automatisch) ----------
-- Nur angemeldete Nutzer; welche Zeilen sie sehen/ändern dürfen, regeln die Policies oben.
revoke all on public.profiles, public.saves from anon;
grant select, insert, update, delete on public.profiles, public.saves to authenticated;
revoke truncate, references, trigger on public.profiles, public.saves from authenticated;

-- Eigenen Bilder-Ordner lesen dürfen (nötig, um alte Profilbilder zu löschen)
drop policy if exists "avatar_lesen" on storage.objects;
create policy "avatar_lesen" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- Gilden-Namen (lesen und umbenennen dürfen nur Mitglieder) ----------
create table if not exists public.guilds (
  code       text primary key,
  name       text not null default 'Gilde',
  created_by uuid default auth.uid() references auth.users on delete set null,
  updated_at timestamptz not null default now(),
  constraint guild_code_fmt check (code ~ '^[A-Z0-9-]{4,20}$'),
  constraint guild_name_len check (char_length(btrim(name)) between 1 and 30)
);
alter table public.guilds enable row level security;
revoke all on public.guilds from anon;
grant select, insert, update on public.guilds to authenticated;
drop policy if exists "gilde_lesen"      on public.guilds;
drop policy if exists "gilde_anlegen"    on public.guilds;
drop policy if exists "gilde_umbenennen" on public.guilds;
create policy "gilde_lesen"      on public.guilds for select to authenticated using (code = public.my_guild());
create policy "gilde_anlegen"    on public.guilds for insert to authenticated with check (code = public.my_guild());
create policy "gilde_umbenennen" on public.guilds for update to authenticated using (code = public.my_guild()) with check (code = public.my_guild());
drop trigger if exists guilds_touch on public.guilds;
create trigger guilds_touch before insert or update on public.guilds
  for each row execute function public.touch_updated_at();

-- ---------- Nur der Gildenführer (Gründer) darf umbenennen ----------
-- Hat der Führer die Gilde verlassen, darf ein Mitglied die Führung übernehmen (created_by = sich selbst).
drop policy if exists "gilde_anlegen"    on public.guilds;
drop policy if exists "gilde_umbenennen" on public.guilds;
create policy "gilde_anlegen" on public.guilds for insert to authenticated
  with check (code = public.my_guild() and created_by = auth.uid());
create policy "gilde_umbenennen" on public.guilds for update to authenticated
  using (code = public.my_guild() and (
    created_by = auth.uid()
    or not exists (select 1 from public.profiles p where p.id = guilds.created_by and p.guild = guilds.code)))
  with check (code = public.my_guild() and created_by = auth.uid());

-- ---------- Schritte aus Apple Health (über einen iPhone-Kurzbefehl) ----------
-- Jeder Nutzer erzeugt in der App einen geheimen Schlüssel. Der Kurzbefehl meldet damit die Tagesschritte
-- an report_steps(); die Funktion ordnet den Schlüssel dem Nutzer zu. Ohne Schlüssel kein Zugriff.
create table if not exists public.step_tokens (
  user_id    uuid primary key references auth.users on delete cascade,
  token      text not null unique check (char_length(token) >= 24),
  created_at timestamptz not null default now()
);
alter table public.step_tokens enable row level security;
revoke all on public.step_tokens from anon;
grant select, insert, update, delete on public.step_tokens to authenticated;
drop policy if exists "schritt_schluessel_selbst" on public.step_tokens;
create policy "schritt_schluessel_selbst" on public.step_tokens for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists public.step_logs (
  user_id    uuid not null references auth.users on delete cascade,
  day        date not null,
  steps      int  not null check (steps between 0 and 200000),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.step_logs enable row level security;
revoke all on public.step_logs from anon;
grant select on public.step_logs to authenticated;
drop policy if exists "schritte_selbst_lesen" on public.step_logs;
create policy "schritte_selbst_lesen" on public.step_logs for select to authenticated using (user_id = auth.uid());

create or replace function public.report_steps(p_token text, p_day date, p_steps numeric)
returns json language plpgsql security definer set search_path = public as $$
declare uid uuid; s int;
begin
  select user_id into uid from public.step_tokens where token = p_token;
  if uid is null then raise exception 'Ungültiger Schlüssel' using errcode = '28000'; end if;
  if p_day is null or p_day < current_date - 2 or p_day > current_date + 1 then raise exception 'Ungültiges Datum'; end if;
  s := greatest(0, least(round(coalesce(p_steps, 0))::int, 200000));
  insert into public.step_logs (user_id, day, steps, updated_at) values (uid, p_day, s, now())
  on conflict (user_id, day) do update set steps = greatest(public.step_logs.steps, excluded.steps), updated_at = now();
  return json_build_object('ok', true, 'tag', p_day, 'schritte', s);
end $$;
revoke all on function public.report_steps(text, date, numeric) from public;
grant execute on function public.report_steps(text, date, numeric) to anon, authenticated;

-- ---------- Schritte v2: einfacher Kurzbefehl (kein Datum, kein Header nötig) ----------
-- Datum optional (sonst heute in Europe/Berlin); Schritte als Zahl oder Text ("8234", "8.234", "8,234", "8234,0").
drop function if exists public.report_steps(text, date, numeric);
create or replace function public.report_steps(p_token text, p_steps text, p_day date default null)
returns json language plpgsql security definer set search_path = public as $$
declare uid uuid; s int; d date; raw text;
begin
  select user_id into uid from public.step_tokens where token = p_token;
  if uid is null then raise exception 'Ungültiger Schlüssel' using errcode = '28000'; end if;
  d := coalesce(p_day, (now() at time zone 'Europe/Berlin')::date);
  if d < current_date - 2 or d > current_date + 1 then raise exception 'Ungültiges Datum'; end if;
  raw := regexp_replace(coalesce(p_steps, '0'), '[^0-9.,]', '', 'g');
  raw := regexp_replace(raw, '[.,][0-9]{1,2}
  s := greatest(0, least(coalesce(nullif(raw, '')::bigint, 0), 200000))::int;
  insert into public.step_logs (user_id, day, steps, updated_at) values (uid, d, s, now())
  on conflict (user_id, day) do update set steps = greatest(public.step_logs.steps, excluded.steps), updated_at = now();
  return json_build_object('ok', true, 'tag', d, 'schritte', s);
end $$;
revoke all on function public.report_steps(text, text, date) from public;
grant execute on function public.report_steps(text, text, date) to anon, authenticated;
, '');   -- Nachkommastellen (1–2 Ziffern) weg
  raw := regexp_replace(raw, '[.,]', '', 'g');          -- Tausendertrennzeichen weg
  s := greatest(0, least(coalesce(nullif(raw, '')::bigint, 0), 200000))::int;
  insert into public.step_logs (user_id, day, steps, updated_at) values (uid, d, s, now())
  on conflict (user_id, day) do update set steps = greatest(public.step_logs.steps, excluded.steps), updated_at = now();
  return json_build_object('ok', true, 'tag', d, 'schritte', s);
end $$;
revoke all on function public.report_steps(text, text, date) from public;
grant execute on function public.report_steps(text, text, date) to anon, authenticated;
