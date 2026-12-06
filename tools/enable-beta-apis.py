#!/usr/bin/env python3
"""
Turn on the "Beta APIs" experiment in a Bedrock world's level.dat.

Bedrock Dedicated Server has no server.properties option for experiments; they
live in level.dat (little-endian NBT behind an 8-byte header). This sets:
    experiments.gametest = 1            (the "Beta APIs" toggle)
    experiments.experiments_ever_used = 1
    experiments.saved_with_toggled_experiments = 1

Safety:
  * Refuses to run unless parsing + re-writing the original file reproduces it
    byte for byte (so an unknown format is never written back).
  * Saves the untouched original as level.dat.bak the first time it runs.
  * Stop the server first; BDS rewrites level.dat when it shuts down.

Usage:
  enable-beta-apis.py <world folder or level.dat> [--check] [--disable]
"""
import struct
import sys
import shutil
from pathlib import Path

END, BYTE, SHORT, INT, LONG, FLOAT, DOUBLE, BYTE_ARRAY, STRING, LIST, COMPOUND, INT_ARRAY, LONG_ARRAY = range(13)
SIMPLE = {BYTE: "<b", SHORT: "<h", INT: "<i", LONG: "<q", FLOAT: "<f", DOUBLE: "<d"}


class Reader:
    def __init__(self, data):
        self.data, self.pos = data, 0

    def take(self, n):
        chunk = self.data[self.pos:self.pos + n]
        if len(chunk) != n:
            raise ValueError("unexpected end of file")
        self.pos += n
        return chunk

    def unpack(self, fmt):
        return struct.unpack(fmt, self.take(struct.calcsize(fmt)))[0]

    def string(self):
        return self.take(self.unpack("<H")).decode("utf-8")

    def payload(self, tag):
        if tag in SIMPLE:
            return self.unpack(SIMPLE[tag])
        if tag == STRING:
            return self.string()
        if tag in (BYTE_ARRAY, INT_ARRAY, LONG_ARRAY):
            fmt = {BYTE_ARRAY: "b", INT_ARRAY: "i", LONG_ARRAY: "q"}[tag]
            n = self.unpack("<i")
            return list(struct.unpack(f"<{n}{fmt}", self.take(n * struct.calcsize(fmt))))
        if tag == LIST:
            item_tag, n = self.unpack("<b"), self.unpack("<i")
            return (item_tag, [self.payload(item_tag) for _ in range(n)])
        if tag == COMPOUND:
            out = []  # list of (tag, name, value) keeps the original order
            while True:
                t = self.unpack("<b")
                if t == END:
                    return out
                out.append((t, self.string(), self.payload(t)))
        raise ValueError(f"unknown NBT tag {tag}")


def write_payload(tag, value, out):
    if tag in SIMPLE:
        out += struct.pack(SIMPLE[tag], value)
    elif tag == STRING:
        b = value.encode("utf-8")
        out += struct.pack("<H", len(b)) + b
    elif tag in (BYTE_ARRAY, INT_ARRAY, LONG_ARRAY):
        fmt = {BYTE_ARRAY: "b", INT_ARRAY: "i", LONG_ARRAY: "q"}[tag]
        out += struct.pack("<i", len(value)) + struct.pack(f"<{len(value)}{fmt}", *value)
    elif tag == LIST:
        item_tag, items = value
        out += struct.pack("<bi", item_tag, len(items))
        for v in items:
            write_payload(item_tag, v, out)
    elif tag == COMPOUND:
        for t, name, v in value:
            out += struct.pack("<b", t)
            write_payload(STRING, name, out)
            write_payload(t, v, out)
        out += struct.pack("<b", END)
    else:
        raise ValueError(f"unknown NBT tag {tag}")


def parse(data):
    version, length = struct.unpack("<ii", data[:8])
    body = data[8:]
    if length != len(body):
        raise ValueError(f"header length {length} != body length {len(body)}")
    r = Reader(body)
    root_tag = r.unpack("<b")
    if root_tag != COMPOUND:
        raise ValueError("root tag is not a compound")
    root_name = r.string()
    root = r.payload(COMPOUND)
    if r.pos != len(body):
        raise ValueError("trailing data after root compound")
    return version, root_name, root


def serialize(version, root_name, root):
    body = bytearray([COMPOUND])
    write_payload(STRING, root_name, body)
    write_payload(COMPOUND, root, body)
    return struct.pack("<ii", version, len(body)) + bytes(body)


def get(compound, name):
    for t, n, v in compound:
        if n == name:
            return t, v
    return None, None


def set_byte(compound, name, value):
    for i, (t, n, v) in enumerate(compound):
        if n == name:
            compound[i] = (BYTE, n, value)
            return
    compound.append((BYTE, name, value))


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        print(__doc__)
        sys.exit(1)
    path = Path(args[0])
    if path.is_dir():
        path = path / "level.dat"
    if not path.is_file():
        sys.exit(f"Not found: {path}")
    data = path.read_bytes()

    try:
        version, root_name, root = parse(data)
    except (ValueError, struct.error, UnicodeDecodeError) as e:
        sys.exit(f"Refusing to continue: {path} isn't a Bedrock level.dat I can read ({e}).")
    if serialize(version, root_name, root) != data:
        sys.exit("Refusing to continue: level.dat did not round-trip byte for byte (unknown format).")

    t, experiments = get(root, "experiments")
    current = get(experiments, "gametest")[1] if t == COMPOUND else None
    print(f"{path}: Beta APIs (experiments.gametest) is currently {'ON' if current else 'OFF'}")
    if "--check" in sys.argv:
        return

    enable = "--disable" not in sys.argv
    if t != COMPOUND:
        experiments = []
        root.append((COMPOUND, "experiments", experiments))
    set_byte(experiments, "gametest", 1 if enable else 0)
    if enable:
        set_byte(experiments, "experiments_ever_used", 1)
        set_byte(experiments, "saved_with_toggled_experiments", 1)

    backup = path.with_name(path.name + ".bak")
    if not backup.exists():  # keep the very first, untouched copy
        shutil.copy2(path, backup)
    new = serialize(version, root_name, root)
    parse(new)  # sanity check before writing
    path.write_bytes(new)
    print(f"Beta APIs {'enabled' if enable else 'disabled'}. Backup saved to {backup}")


if __name__ == "__main__":
    main()
