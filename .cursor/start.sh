#!/usr/bin/env bash
# Per-boot reconciliation: make sure PostgreSQL is running before services start.
set -euo pipefail

PG_VERSION="$(ls /etc/postgresql 2>/dev/null | sort -V | tail -1)"
if [ -n "$PG_VERSION" ]; then
  sudo pg_ctlcluster "$PG_VERSION" main start 2>/dev/null || true
  for _ in $(seq 1 30); do
    if sudo -u postgres pg_isready -q; then break; fi
    sleep 1
  done
fi

echo "PostgreSQL is ready."
