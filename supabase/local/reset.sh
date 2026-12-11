#!/usr/bin/env bash
# ARISE · NUR LOKAL: lokale Supabase komplett neu aufsetzen (Schema + Test-Logins + Testdaten).
# Voraussetzung: Docker läuft, `supabase start` wurde im arise-Ordner ausgeführt.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=supabase_db_arise
API=http://127.0.0.1:54321
KEY=$(supabase status -o env 2>/dev/null | grep '^SERVICE_ROLE_KEY' | cut -d'"' -f2)
ADMIN_PROD=2024535d-a45a-41e0-9bc8-dc8a07398497
ADMIN_LOCAL=00000000-0000-0000-0000-00000000000a
sql() { docker exec -i "$DB" psql -U postgres -d postgres -q "$@"; }

echo "→ Datenbank leeren"
supabase db reset --local >/dev/null

echo "→ Test-Logins anlegen (Passwort: arise-test-1)"
for pair in a:daniel b:mia c:tom; do
  curl -sf -o /dev/null -X POST "$API/auth/v1/admin/users" -H "apikey: $KEY" -H "Authorization: Bearer $KEY" \
    -H 'Content-Type: application/json' \
    -d "{\"id\":\"00000000-0000-0000-0000-00000000000${pair%%:*}\",\"email\":\"${pair#*:}@arise.test\",\"password\":\"arise-test-1\",\"email_confirm\":true}"
done

echo "→ Schema einspielen"
# setup.sql: Zeile 186 ist im Repo zerbrochen (Regex abgeschnitten, Rest doppelt) → hier repariert
awk 'NR==186{printf "%s$'"'"'", $0; skip=1; next} skip && /^, '"''"'\);/{skip=0; print; next} skip{next} {print}' supabase/setup.sql | sql -v ON_ERROR_STOP=1
for f in leaderboard guild2 duels duels_custom raid raid boss_images raid_first_raid review titles meal_scan; do
  # review.sql: role_list hat "as $" statt "as $$"; Admin-ID der echten DB → lokaler Test-Admin
  sed -e "s/$ADMIN_PROD/$ADMIN_LOCAL/" -e '/function public.role_list/{n;s/as \$$/as $$/;}' "supabase/$f.sql" | sql 2>&1 | grep -v 'raid_rewards" does not exist' || true
done

echo "→ Testdaten"
sql < supabase/local/seed.sql
echo "✔ Fertig. App: http://localhost:5197 · Studio: http://127.0.0.1:54323 · Mails: http://127.0.0.1:54324"
