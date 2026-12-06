#!/usr/bin/env python3
"""
Update the chest GUI's item icon IDs for a Minecraft version.

The chest GUI (Chest-UI) draws an item by its numeric ID, and Mojang shifts
those numbers when items are added. Mojang publishes the real numbers for every
release in https://github.com/Mojang/bedrock-samples
(metadata/vanilladata_modules/mojang-items.json, field "raw_id").

This rewrites scripts/gui/chestui/typeIds.js:
  * typeIdToID: Mojang's raw_id wins; entries Mojang doesn't list are kept
  * typeIdToDataId: entries Mojang now lists as their own item are dropped
    (they would otherwise win over the correct ID)

Usage:
  tools/update-item-ids.py <mojang-items.json> [version label]

Get the file for your game version (tags look like v1.26.60.5):
  git clone --depth 1 --branch v1.26.60.5 --filter=blob:none --sparse \\
      https://github.com/Mojang/bedrock-samples.git bs
  cd bs && git sparse-checkout set metadata/vanilladata_modules
"""
import json
import re
import sys
from pathlib import Path

TARGET = Path(__file__).resolve().parent.parent / "scripts/gui/chestui/typeIds.js"
ENTRY = re.compile(r"\['([^']+)',\s*([^\]]+)\]")


def parse_map(block):
    return [(m.group(1), m.group(2).strip()) for m in ENTRY.finditer(block)]


def emit(name, entries):
    body = ",\n".join(f"\t['{k}', {v}]" for k, v in entries)
    return f"export const {name} = new Map([\n{body}\n]);\n"


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    data = json.load(open(sys.argv[1]))
    label = sys.argv[2] if len(sys.argv) > 2 else Path(sys.argv[1]).parent.parent.parent.name
    mojang = {i["name"]: int(i["raw_id"]) for i in data["data_items"]}

    src = TARGET.read_text()
    a = src.index("export const typeIdToID")
    b = src.index("export const typeIdToDataId")
    header = src[:a]
    ids = parse_map(src[a:b])
    data_ids = parse_map(src[b:])

    merged = {k: v for k, v in ids}
    changed = sum(1 for k, v in mojang.items() if k in merged and merged[k] != str(v))
    added = sum(1 for k in mojang if k not in merged)
    for k, v in mojang.items():
        merged[k] = str(v)
    kept_data = [(k, v) for k, v in data_ids if k not in mojang]

    header = re.sub(r"\n \* Item IDs updated from Mojang bedrock-samples [^\n]*", "", header)
    header = header.replace("Unmodified. */", "Modified: see below. */")
    note = f"/* Item IDs updated from Mojang bedrock-samples {label} by tools/update-item-ids.py */\n"
    header = re.sub(r"/\* Item IDs updated from Mojang bedrock-samples [^\n]*\n", "", header) + note
    TARGET.write_text(header + emit("typeIdToID", sorted(merged.items(), key=lambda kv: int(kv[1]) if kv[1].lstrip("-").isdigit() else 0)) + emit("typeIdToDataId", kept_data))
    print(f"{TARGET}: {changed} IDs corrected, {added} items added, {len(data_ids) - len(kept_data)} data-value entries replaced ({label})")


if __name__ == "__main__":
    main()
