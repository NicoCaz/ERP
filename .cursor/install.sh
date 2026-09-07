#!/usr/bin/env bash
# Bootstrap idempotente del monorepo Sede de Bebidas OS.
# Prepara PostgreSQL, instala dependencias, y migra + siembra la base.
# Una sola app: apps/erp-frontend (backoffice + cajas). No hay backend aparte.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

export DATABASE_URL="${DATABASE_URL:-postgresql://postgres:password@localhost:5432/erp?schema=public}"
export SEED_ADMIN_PASSWORD="${SEED_ADMIN_PASSWORD:-arenal5229}"

# --- PostgreSQL (stable system dependency) ---
if ! command -v pg_ctlcluster >/dev/null 2>&1; then
  echo "Installing PostgreSQL..."
  sudo apt-get update
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y postgresql postgresql-contrib
fi

PG_VERSION="$(ls /etc/postgresql 2>/dev/null | sort -V | tail -1)"
sudo pg_ctlcluster "$PG_VERSION" main start 2>/dev/null || true

# Wait for the server to accept connections.
for _ in $(seq 1 30); do
  if sudo -u postgres pg_isready -q; then break; fi
  sleep 1
done

# Ensure the postgres role has a password and the erp database exists.
sudo -u postgres psql -c "ALTER USER postgres PASSWORD 'password';" >/dev/null
sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname='erp'" | grep -q 1 \
  || sudo -u postgres psql -c "CREATE DATABASE erp;" >/dev/null

# --- Dependencies ---
pnpm install --frozen-lockfile

# Vite carga el .env de la app desde la raiz de apps/erp-frontend.
if [ ! -f apps/erp-frontend/.env ]; then
  cp apps/erp-frontend/.env.example apps/erp-frontend/.env
fi

# --- Database schema + seed ---
# Aplica el historial completo en orden: la base recien creada arranca vacia y
# de paso valida que la cadena de migraciones levante desde cero.
for f in migrations/*/migration.sql; do
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$f"
done
SEED_ADMIN_PASSWORD="$SEED_ADMIN_PASSWORD" pnpm --filter erp-frontend exec node scripts/seed.mjs

# Pre-build de la app para validar que compila al momento de instalar.
pnpm --filter erp-frontend run build

echo "Environment bootstrap complete."
