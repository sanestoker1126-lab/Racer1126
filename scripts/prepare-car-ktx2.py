#!/usr/bin/env python3
"""Create optional KHR_texture_basisu sidecars for the six game-car GLBs.

The original image bufferViews remain as glTF fallback textures. A copy of each
original GLB is also retained as <name>.fallback.glb for runtime retry if KTX2
transcoding fails on a particular browser/device.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import struct
import subprocess
import tempfile
from pathlib import Path

MAGIC = 0x46546C67
JSON_CHUNK = 0x4E4F534A
BIN_CHUNK = 0x004E4942
EXTENSION = "KHR_texture_basisu"


def read_glb(path: Path):
    data = path.read_bytes()
    magic, version, total = struct.unpack_from("<III", data, 0)
    if magic != MAGIC or version != 2 or total != len(data):
        raise ValueError(f"Not a valid GLB 2 file: {path}")
    pos = 12
    chunks = []
    while pos < len(data):
        size, kind = struct.unpack_from("<II", data, pos)
        pos += 8
        chunks.append([kind, data[pos:pos + size]])
        pos += size
    if not chunks or chunks[0][0] != JSON_CHUNK:
        raise ValueError(f"GLB has no JSON chunk: {path}")
    doc = json.loads(chunks[0][1].rstrip(b" \0\t\r\n").decode("utf-8"))
    return doc, chunks


def write_glb(path: Path, doc: dict, chunks: list[list[object]]):
    raw_json = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    raw_json += b" " * ((-len(raw_json)) % 4)
    output = bytearray(struct.pack("<III", MAGIC, 2, 0))
    for kind, payload in chunks:
        if kind == JSON_CHUNK:
            payload = raw_json
        output.extend(struct.pack("<II", len(payload), kind))
        output.extend(payload)
    struct.pack_into("<I", output, 8, len(output))
    path.write_bytes(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cars", type=Path, default=Path("public/models/cars"))
    parser.add_argument("--basisu", default=os.environ.get("BASISU", "basisu"))
    args = parser.parse_args()
    car_files = sorted(args.cars.glob("*.glb"))
    if not car_files:
        raise SystemExit(f"No car GLBs found under {args.cars}")

    for path in car_files:
        doc, chunks = read_glb(path)
        binary = next((payload for kind, payload in chunks if kind == BIN_CHUNK), None)
        if binary is None:
            raise ValueError(f"No BIN chunk in {path}")
        buffer_views = doc.get("bufferViews", [])
        textures = doc.get("textures", [])
        images = doc.setdefault("images", [])
        generated = []
        with tempfile.TemporaryDirectory(prefix="basis-car-") as temp_dir:
            temp_dir = Path(temp_dir)
            for ti, texture in enumerate(textures):
                fallback_index = texture.get("source")
                if fallback_index is None:
                    continue
                fallback = images[fallback_index]
                existing_ext = texture.get("extensions", {}).get(EXTENSION)
                if existing_ext:
                    ktx_image = images[existing_ext["source"]]
                    if ktx_image.get("uri") and (path.parent / ktx_image["uri"]).exists():
                        continue
                view = buffer_views[fallback["bufferView"]]
                offset = view.get("byteOffset", 0)
                image_bytes = binary[offset:offset + view["byteLength"]]
                name = fallback.get("name", f"texture-{ti}")
                if "Normal" in name:
                    mode, suffix = ("-uastc", "normal")
                    mode_flags = ["-uastc", "-normal_map"]
                elif "ORM" in name:
                    mode, suffix = ("-uastc", "orm")
                    mode_flags = ["-uastc", "-linear"]
                else:
                    mode, suffix = ("-etc1s", "color")
                    mode_flags = ["-etc1s", "-quality", "100", "-srgb"]
                input_path = temp_dir / f"texture-{ti}.{ 'png' if fallback['mimeType'] == 'image/png' else 'jpg' }"
                input_path.write_bytes(image_bytes)
                sidecar_name = f"{path.stem}-{suffix}.ktx2"
                sidecar_path = path.parent / sidecar_name
                output_path = temp_dir / sidecar_name
                command = [args.basisu, *mode_flags, "-mipmap", "-max_threads", "2", "-output_file", str(output_path), str(input_path)]
                subprocess.run(command, check=True, stdout=subprocess.DEVNULL)
                if not output_path.exists():
                    raise RuntimeError(f"basisu did not create {output_path}")
                generated.append((ti, fallback_index, sidecar_path, output_path.read_bytes(), name, mode))

        if not generated and all(texture.get("extensions", {}).get(EXTENSION) for texture in textures):
            print(f"Already prepared: {path.name}")
            continue

        fallback_path = path.with_name(f"{path.stem}.fallback.glb")
        if not fallback_path.exists():
            shutil.copy2(path, fallback_path)

        for ti, fallback_index, sidecar_path, payload, name, mode in generated:
            sidecar_path.write_bytes(payload)
            ktx_image_index = len(images)
            images.append({"name": f"{name}_BasisKTX2", "uri": sidecar_path.name, "mimeType": "image/ktx2"})
            texture = textures[ti]
            texture.setdefault("extensions", {})[EXTENSION] = {"source": ktx_image_index}
        extensions_used = doc.setdefault("extensionsUsed", [])
        if EXTENSION not in extensions_used:
            extensions_used.append(EXTENSION)
        write_glb(path, doc, chunks)
        size = path.stat().st_size
        ktx_total = sum(item[3].__len__() for item in generated)
        print(f"Prepared {path.name}: {len(generated)} textures, KTX2 {ktx_total / 1024 / 1024:.2f} MiB, GLB {size / 1024 / 1024:.2f} MiB")


if __name__ == "__main__":
    main()
