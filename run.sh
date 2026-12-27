#!/usr/bin/env bash
# Run the app on this laptop: pick Node 22+, install and build when needed, start the local server.
# Flags are passed on to local/cli.mjs (--no-open, --port).
set -euo pipefail
cd "$(dirname "$0")"

node_ok() { "$1" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' 2>/dev/null; }

if ! { command -v node >/dev/null && node_ok node; }; then
  found=""
  for candidate in "$HOME"/.nvm/versions/node/*/bin/node; do
    if [ -x "$candidate" ] && node_ok "$candidate"; then found="$candidate"; fi
  done
  if [ -z "$found" ]; then
    echo "Node 22 or newer is needed. Install it, for example: nvm install 22" >&2
    exit 1
  fi
  PATH="$(dirname "$found"):$PATH"
  export PATH
fi

# --help and --version need no build.
for arg in "$@"; do
  case "$arg" in --help | --version) exec node local/cli.mjs "$@" ;; esac
done

# Fingerprint of everything the build reads, so a pull or a local edit both trigger a new build.
source_id="$({ git ls-files -z -co --exclude-standard -- src public index.html package.json bun.lock vite.config.ts |
  xargs -0 cat; } 2>/dev/null | git hash-object --stdin 2>/dev/null || true)"
stamp=local/dist/.build-commit
if [ ! -f local/dist/index.html ] || [ "$(cat "$stamp" 2>/dev/null)" != "$source_id" ]; then
  if ! command -v bun >/dev/null; then
    echo "bun is needed to build the app: https://bun.sh" >&2
    exit 1
  fi
  bun install --frozen-lockfile
  bun run build:local
  echo "$source_id" >"$stamp"
fi

exec node local/cli.mjs "$@"
