"""plants.glb (from Blender) -> plants.json: per mesh base64 Float32 position/normal, Uint8 colour, Uint16/32 index."""
import json, struct, base64, sys, numpy as np
src, dst = sys.argv[1], sys.argv[2]
b = open(src, 'rb').read()
assert b[:4] == b'glTF'
o = 12; L, T = struct.unpack('<I4s', b[o:o + 8]); J = json.loads(b[o + 8:o + 8 + L]); o += 8 + L
L2, T2 = struct.unpack('<I4s', b[o:o + 8]); BIN = b[o + 8:o + 8 + L2]
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
def acc(i):
    a = J['accessors'][i]; bv = J['bufferViews'][a['bufferView']]; dt = CT[a['componentType']]; n = NC[a['type']]
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0); stride = bv.get('byteStride', 0)
    if stride and stride != n * np.dtype(dt).itemsize: raise SystemExit('strided accessor not handled')
    arr = np.frombuffer(BIN, dt, a['count'] * n, off).reshape(-1, n).astype(np.float32 if dt == np.float32 else dt)
    if a.get('normalized'): arr = arr.astype(np.float32) / np.iinfo(dt).max
    return arr
b64 = lambda a: base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()
out = {}
for nd in J['nodes']:
    if 'mesh' not in nd: continue
    assert not any(k in nd for k in ('rotation', 'scale', 'matrix')) and not any(nd.get('translation', [0, 0, 0])), nd
    prims = J['meshes'][nd['mesh']]['primitives']; P = []; N = []; C = []; I = []; base = 0
    for pr in prims:
        at = pr['attributes']; p = acc(at['POSITION']); n = acc(at['NORMAL'])
        c = acc(at['COLOR_0'])[:, :3] if 'COLOR_0' in at else np.ones((len(p), 3), np.float32)
        idx = acc(pr['indices']).ravel().astype(np.uint32) + base
        P.append(p); N.append(n); C.append(c); I.append(idx); base += len(p)
    P = np.vstack(P).astype(np.float32); N = np.vstack(N).astype(np.float32); C = np.vstack(C); I = np.concatenate(I)
    Nq = np.clip(np.round(N * 127), -127, 127).astype(np.int8)
    Cq = np.clip(np.round(C * 255), 0, 255).astype(np.uint8)
    big = I.max() > 65535
    out[nd['name']] = {'p': b64(P), 'n': b64(Nq), 'c': b64(Cq), 'i': b64(I.astype(np.uint32 if big else np.uint16)), 'i32': bool(big), 'v': int(len(P))}
json.dump(out, open(dst, 'w'), separators=(',', ':'))
print(len(out), 'meshes', sum(m['v'] for m in out.values()), 'verts')
