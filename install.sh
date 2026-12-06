#!/usr/bin/env bash
# Install Rubedo Revived into a Bedrock Dedicated Server world.
#
# Usage: ./install.sh /path/to/bedrock-server [world-name] [--stable] [--enable-beta-apis]
#   (default)            beta build: chat commands, mutes, cancellable hacks
#   --stable             stable build: no experiments needed
#   --enable-beta-apis   also turn on "Beta APIs" in the world's level.dat
#                        (stop the server first; a backup is kept)
set -euo pipefail

POS=(); VARIANT=beta; ENABLE_BETA=0
for a in "$@"; do
  case "$a" in
    --stable) VARIANT=stable ;;
    --enable-beta-apis) ENABLE_BETA=1 ;;
    *) POS+=("$a") ;;
  esac
done
BDS="${POS[0]:?usage: $0 /path/to/bedrock-server [world-name] [--stable] [--enable-beta-apis]}"
WORLD="${POS[1]:-$(grep -E '^level-name=' "$BDS/server.properties" | cut -d= -f2-)}"
WORLD_DIR="$BDS/worlds/$WORLD"
HERE="$(cd "$(dirname "$0")" && pwd)"
OLD_RUBEDO_UUID="9e255ad4-41ad-4e89-891a-a01ed183e5ef"
BETA_UUID=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["header"]["uuid"])' "$HERE/manifest.json")
STABLE_UUID=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["header"]["uuid"])' "$HERE/manifest.stable.json")

[[ -d "$WORLD_DIR" ]] || { echo "World not found: $WORLD_DIR (start the server once first)"; exit 1; }

if [[ $ENABLE_BETA == 1 ]] && pgrep -f bedrock_server >/dev/null 2>&1; then
  echo "bedrock_server is running. Stop it first: it rewrites level.dat on shutdown."; exit 1
fi

DEST="$BDS/development_behavior_packs/RubedoRevived"
echo "-> Installing $VARIANT build to $DEST"
rm -rf "$DEST"
mkdir -p "$DEST"
cp -r "$HERE/scripts" "$HERE/items" "$HERE/functions" "$HERE/pack_icon.png" "$HERE/LICENSE" "$DEST/"
RP_DEST="$BDS/development_resource_packs/RubedoRevived"
rm -rf "$RP_DEST" && mkdir -p "$(dirname "$RP_DEST")" && cp -r "$HERE/resource_pack" "$RP_DEST"
echo "-> Installed resource pack to $RP_DEST"
if [[ $VARIANT == beta ]]; then cp "$HERE/manifest.json" "$DEST/manifest.json"; else cp "$HERE/manifest.stable.json" "$DEST/manifest.json"; fi

JSON="$WORLD_DIR/world_behavior_packs.json"
[[ -f "$JSON" ]] || echo "[]" > "$JSON"
python3 - "$JSON" "$DEST/manifest.json" "$OLD_RUBEDO_UUID" "$BETA_UUID" "$STABLE_UUID" <<'PY'
import json, sys
path, manifest, old, beta, stable = sys.argv[1:6]
header = json.load(open(manifest))["header"]
packs = json.load(open(path))
if any(p.get("pack_id") == old for p in packs):
    print("-> Removed old Rubedo v1 (broken on modern Bedrock)")
# only one Rubedo variant at a time
packs = [p for p in packs if p.get("pack_id") not in (old, beta, stable)]
packs.append({"pack_id": header["uuid"], "version": header["version"]})
json.dump(packs, open(path, "w"), indent=2)
import re
print("-> Registered", re.sub(r"§.", "", header["name"]), "in", path)
PY

python3 - "$WORLD_DIR/world_resource_packs.json" "$RP_DEST/manifest.json" <<'PY'
import json, os, sys
path, manifest = sys.argv[1:3]
header = json.load(open(manifest))["header"]
packs = json.load(open(path)) if os.path.exists(path) else []
packs = [p for p in packs if p.get("pack_id") != header["uuid"]]
packs.append({"pack_id": header["uuid"], "version": header["version"]})
json.dump(packs, open(path, "w"), indent=2)
print("-> Registered resource pack in", path)
PY

if [[ $ENABLE_BETA == 1 ]]; then
  python3 -I "$HERE/tools/enable-beta-apis.py" "$WORLD_DIR"
elif [[ $VARIANT == beta ]]; then
  python3 -I "$HERE/tools/enable-beta-apis.py" "$WORLD_DIR" --check || true
  echo "   The beta build needs Beta APIs ON. Stop the server and rerun with --enable-beta-apis,"
  echo "   or run: tools/enable-beta-apis.py \"$WORLD_DIR\""
fi

echo "Done. Start the server and look for '[Rubedo] Rubedo Revived ... loaded' in the output."
