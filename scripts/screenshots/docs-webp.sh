#!/usr/bin/env bash
# Converts the PNG screenshots of the docs page (.ai/docs-shots) into public/docs/img/*.webp (width 1440, quality 80).
# SHOTS_DIR and WEBP_OUT redirect it (the landing shots use them).
set -euo pipefail
cd "$(dirname "$0")/../.."
if ! command -v cwebp >/dev/null 2>&1; then
  echo "cwebp not found. Install it first (macOS: brew install webp)." >&2
  exit 1
fi
SRC="${SHOTS_DIR:-.ai/docs-shots}"
OUT="${WEBP_OUT:-public/docs/img}"
mkdir -p "$OUT"
for png in "$SRC"/*.png; do
  name="$(basename "$png" .png)"
  cwebp -quiet -q 80 -resize 1440 0 "$png" -o "$OUT/$name.webp"
done
