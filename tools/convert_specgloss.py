#!/usr/bin/env python3
"""Convert the archived KHR_materials_pbrSpecularGlossiness extension to core
metallic-roughness while preserving the authored diffuse texture and factor.

The Sketchfab 2B asset stores all of its colour in spec-gloss diffuse maps. Three
r184 no longer implements that extension, so without this pass the model loads
white. We deliberately keep the conversion simple and lossless for colour:
diffuse -> baseColor, glossiness -> 1 - roughness, specular -> metallic hint.
Complex spec/gloss textures are ignored rather than guessing a bake.
"""
import argparse
import json
import struct

GLB_MAGIC = 0x46546C67
JSON_CHUNK = 0x4E4F534A
BIN_CHUNK = 0x004E4942


def read_glb(path):
    with open(path, 'rb') as f:
        magic, version, length = struct.unpack('<III', f.read(12))
        if magic != GLB_MAGIC:
            raise SystemExit('not a GLB')
        chunks = []
        while f.tell() < length:
            clen, ctype = struct.unpack('<II', f.read(8))
            chunks.append((ctype, f.read(clen)))
    return chunks


def write_glb(path, chunks):
    body = b''
    for ctype, data in chunks:
        pad = (-len(data)) % 4
        data = data + (b' ' if ctype == JSON_CHUNK else b'\0') * pad
        body += struct.pack('<II', len(data), ctype) + data
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', GLB_MAGIC, 2, 12 + len(body)))
        f.write(body)


def convert_chunks(chunks):
    out = []
    converted = 0
    for ctype, data in chunks:
        if ctype == JSON_CHUNK:
            doc = json.loads(data.decode('utf-8').rstrip('\0 '))
            for mat in doc.get('materials', []):
                ext = (mat.get('extensions') or {}).pop(
                    'KHR_materials_pbrSpecularGlossiness', None)
                if not ext:
                    continue
                converted += 1
                pbr = mat.setdefault('pbrMetallicRoughness', {})
                if 'diffuseTexture' in ext:
                    pbr['baseColorTexture'] = ext['diffuseTexture']
                if 'diffuseFactor' in ext:
                    pbr['baseColorFactor'] = ext['diffuseFactor']
                gloss = ext.get('glossinessFactor', 1.0)
                pbr['roughnessFactor'] = max(0.05, min(1.0, 1.0 - gloss))
                spec = ext.get('specularFactor', [0.0, 0.0, 0.0])
                # Spec-gloss specular is not the same as metallic, but zero
                # specular means dielectric; a light metal hint keeps armour
                # and boots from reading flat.
                pbr['metallicFactor'] = 0.0 if max(spec) <= 0.08 else 0.18
                if not mat['extensions']:
                    del mat['extensions']
            for key in ('extensionsUsed', 'extensionsRequired'):
                values = doc.get(key, [])
                if 'KHR_materials_pbrSpecularGlossiness' in values:
                    values.remove('KHR_materials_pbrSpecularGlossiness')
                    if not values:
                        del doc[key]
            data = json.dumps(doc, separators=(',', ':')).encode('utf-8')
        out.append((ctype, data))
    return out, converted


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('input')
    ap.add_argument('output')
    args = ap.parse_args()
    chunks, n = convert_chunks(read_glb(args.input))
    write_glb(args.output, chunks)
    print(f'converted {n} spec-gloss materials -> {args.output}')


if __name__ == '__main__':
    main()
