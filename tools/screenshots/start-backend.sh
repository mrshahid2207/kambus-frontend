#!/usr/bin/env bash
# Start a local KAMBUS backend on 127.0.0.1:8765 with a fresh demo database.
# Needs a checkout of KAMBUS_BACKEND with its Python dependencies installed.
#   KAMBUS_BACKEND_DIR  backend checkout (default: ../KAMBUS_BACKEND next to this repo)
#   PYTHON              Python with the backend's requirements (default: python3)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
export KAMBUS_BACKEND_DIR="${KAMBUS_BACKEND_DIR:-$(cd "$HERE/../../.." && pwd)/KAMBUS_BACKEND}"
PYTHON="${PYTHON:-python3}"
[ -f "$KAMBUS_BACKEND_DIR/main.py" ] || { echo "No backend at $KAMBUS_BACKEND_DIR (set KAMBUS_BACKEND_DIR)" >&2; exit 1; }

mkdir -p "$HERE/out"
DB="$HERE/out/kambus-demo.db"
rm -f "$DB"
export DATABASE_URL="sqlite:///$DB"
export JWT_SECRET="local-screenshot-secret-0123456789abcdef0123456789"
export TZ="${TZ:-Asia/Kolkata}"

"$PYTHON" "$HERE/seed.py"
echo "Backend on http://127.0.0.1:8765 (Ctrl+C to stop)"
cd "$KAMBUS_BACKEND_DIR"
exec "$PYTHON" -m uvicorn main:app --host 127.0.0.1 --port 8765 --log-level warning
