#!/usr/bin/env python3
"""Strip meshes/textures from a GLB and keep only the node hierarchy + animations.

The Quaternius Universal Animation Library ships each pack as a fully skinned
mannequin. The game only needs the skeleton and its animation curves, so this
utility drops every renderable payload and rebuilds a compact binary chunk with
just the accessors referenced by the animation samplers.
"""
import json
import struct
import sys


def load_glb(path):
    with open(path, 'rb') as f:
        magic, version, length = struct.unpack('<III', f.read(12))
        if magic != 0x46546C67:
            raise ValueError('not a GLB')
        chunks = {}
        while f.tell() < length:
            clen, ctype = struct.unpack('<II', f.read(8))
            chunks[ctype] = f.read(clen)
    gltf = json.loads(chunks[0x4E4F534A].decode('utf-8'))
    bin_chunk = chunks.get(0x004E4942, b'')
    return gltf, bin_chunk


def strip(gltf, bin_chunk, only=None):
    animations = gltf.get('animations', [])
    if only:
        wanted = set(only)
        animations = [a for a in animations if a.get('name') in wanted]
    used_accessors = set()
    for anim in animations:
        for sampler in anim.get('samplers', []):
            used_accessors.add(sampler['input'])
            used_accessors.add(sampler['output'])

    old_accessors = gltf.get('accessors', [])
    old_views = gltf.get('bufferViews', [])

    # Rebuild the binary chunk view by view, preserving 4-byte alignment.
    view_remap = {}
    new_views = []
    new_bin = bytearray()
    for old_index, view in enumerate(old_views):
        if not any(
            old_accessors[ai].get('bufferView') == old_index
            for ai in used_accessors
        ):
            continue
        start = view.get('byteOffset', 0)
        end = start + view['byteLength']
        data = bin_chunk[start:end]
        while len(new_bin) % 4:
            new_bin.append(0)
        new_view = dict(view)
        new_view['buffer'] = 0
        new_view['byteOffset'] = len(new_bin)
        new_view['byteLength'] = len(data)
        view_remap[old_index] = len(new_views)
        new_views.append(new_view)
        new_bin.extend(data)
    while len(new_bin) % 4:
        new_bin.append(0)

    acc_remap = {}
    new_accessors = []
    for old_index in sorted(used_accessors):
        acc = dict(old_accessors[old_index])
        if 'bufferView' in acc:
            acc['bufferView'] = view_remap[acc['bufferView']]
        acc_remap[old_index] = len(new_accessors)
        new_accessors.append(acc)

    new_animations = []
    for anim in animations:
        new_anim = dict(anim)
        new_anim['samplers'] = [
            {
                **s,
                'input': acc_remap[s['input']],
                'output': acc_remap[s['output']],
            }
            for s in anim.get('samplers', [])
        ]
        new_animations.append(new_anim)

    for node in gltf.get('nodes', []):
        node.pop('mesh', None)
        node.pop('skin', None)
        node.pop('camera', None)

    out = {
        'asset': gltf.get('asset', {'version': '2.0'}),
        'scene': gltf.get('scene', 0),
        'scenes': gltf.get('scenes', [{'nodes': []}]),
        'nodes': gltf.get('nodes', []),
        'animations': new_animations,
        'accessors': new_accessors,
        'bufferViews': new_views,
        'buffers': [{'byteLength': len(new_bin)}],
    }
    if 'extensionsUsed' in gltf:
        out['extensionsUsed'] = gltf['extensionsUsed']
    return out, bytes(new_bin)


def write_glb(path, gltf, bin_chunk):
    json_chunk = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
    while len(json_chunk) % 4:
        json_chunk += b' '
    bin_chunk += b'\x00' * ((4 - len(bin_chunk) % 4) % 4)
    total = 12 + 8 + len(json_chunk) + (8 + len(bin_chunk) if bin_chunk else 0)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total))
        f.write(struct.pack('<II', len(json_chunk), 0x4E4F534A))
        f.write(json_chunk)
        if bin_chunk:
            f.write(struct.pack('<II', len(bin_chunk), 0x004E4942))
            f.write(bin_chunk)


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    only = None
    for a in sys.argv[1:]:
        if a.startswith('--only='):
            only = [n for n in a.split('=', 1)[1].split(',') if n]
    if len(args) != 2:
        print('usage: strip_glb.py <in.glb> <out.glb> [--only=ClipA,ClipB]', file=sys.stderr)
        raise SystemExit(2)
    gltf, bin_chunk = load_glb(args[0])
    gltf, bin_chunk = strip(gltf, bin_chunk, only)
    write_glb(args[1], gltf, bin_chunk)
    print(f'wrote {args[1]}: {len(gltf["animations"])} animations, {len(bin_chunk)} bytes')
