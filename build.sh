#!/usr/bin/env bash
# Build into dist/:
#   RubedoRevived-v<ver>-beta.mcaddon    behavior + resource pack (needs Beta APIs)
#   RubedoRevived-v<ver>-stable.mcaddon  behavior + resource pack (no experiments)
#   RubedoRevived-v<ver>-{beta,stable}.mcpack / -resources.mcpack  the packs on their own
set -euo pipefail
cd "$(dirname "$0")"
VER=$(grep -oP 'VERSION = "\K[^"]+' scripts/config.js)
for f in $(find scripts -name '*.js'); do node --check "$f"; done
for f in $(find items resource_pack -name '*.json' -not -path '*/ui/*') manifest.json manifest.stable.json; do python3 -c 'import json,sys;json.load(open(sys.argv[1]))' "$f"; done
mkdir -p dist && rm -f dist/*.mcpack dist/*.mcaddon
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
OUT="$PWD/dist"
(cd resource_pack && zip -qr "$OUT/RubedoRevived-v$VER-resources.mcpack" .)
for variant in beta stable; do
  rm -rf "$TMP/addon" && mkdir -p "$TMP/addon/RubedoRevived_BP"
  BP="$TMP/addon/RubedoRevived_BP"
  cp -r scripts items functions pack_icon.png LICENSE "$BP/"
  if [[ $variant == beta ]]; then cp manifest.json "$BP/manifest.json"; else cp manifest.stable.json "$BP/manifest.json"; fi
  cp -r resource_pack "$TMP/addon/RubedoRevived_RP"
  (cd "$BP" && zip -qr "$OUT/RubedoRevived-v$VER-$variant.mcpack" .)
  (cd "$TMP/addon" && zip -qr "$OUT/RubedoRevived-v$VER-$variant.mcaddon" .)
done
ls -la dist/
