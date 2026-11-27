#!/bin/sh
# Driftpage — serve this folder on http://localhost:8080
# Browsers refuse to load JavaScript modules over file://, so open it this way.
PORT="${1:-8080}"
echo "Driftpage → http://localhost:$PORT"
if command -v python3 >/dev/null 2>&1; then exec python3 -m http.server "$PORT"
elif command -v npx >/dev/null 2>&1; then exec npx --yes serve -l "$PORT" .
else echo "Install Python 3 or Node.js, or copy this folder to any web server."; exit 1
fi
