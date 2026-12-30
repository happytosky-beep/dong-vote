"""sprites (atlas.py) -> ../leaf_l.webp (luminance) + ../leaf_a.webp (coverage) + atlas.json (cell rectangles, used by the page)
Two grey images instead of one RGBA one: WebP keeps the grey channel at full resolution and small, and no browser premultiplies it."""
import sys, json, os, numpy as np
from PIL import Image
from scipy import ndimage as ndi
src, out = sys.argv[1], sys.argv[2]
N = 2048
BIG = ['broad', 'small', 'glossy', 'droop', 'maple', 'ginkgo', 'conif', 'pine', 'bamboo', 'twig', 'blossom', 'turf', 'clump']
SML = ['anna', 'mophead', 'panicle', 'rose', 'floret', 'hydleaf', 'hosta', 'plume', 'spike', 'silver', 'fern', 'berry']
rect = {}
for i, n in enumerate(BIG): rect[n] = (i % 4 * 512, i // 4 * 512, 512)
for i, n in enumerate(SML): rect[n] = (512 + (i % 6) * 256, 1536 + i // 6 * 256, 256)
A = np.zeros((N, N), np.float32); Lm = np.full((N, N), .5, np.float32)
for n, (x, y, s) in rect.items():
    im = np.asarray(Image.open(os.path.join(src, n + '.png')).convert('RGBA').resize((s, s), Image.LANCZOS)).astype(np.float32) / 255
    a = im[..., 3]; l = im[..., :3].mean(-1); e = max(2, s // 170)
    if n not in ('turf',): a[:, :e] = a[:, -e:] = 0      # keep neighbours apart
    a[:e] = 0
    m = a > .6; lo, hi = np.percentile(l[m], [2, 98]); l = np.clip((l - lo) / (hi - lo), 0, 1.15) * .62 + .34      # same contrast for every sprite
    idx = ndi.distance_transform_edt(~m, return_distances=False, return_indices=True); l = l[tuple(idx)]          # bleed colour outwards so mip levels have no dark rim
    A[y:y + s, x:x + s] = a; Lm[y:y + s, x:x + s] = l
Image.fromarray((np.clip(A, 0, 1) * 255).astype(np.uint8)).save(os.path.join(out, 'leaf_a.webp'), quality=72, method=6)
Image.fromarray((np.clip(Lm, 0, 1) * 255).astype(np.uint8)).save(os.path.join(out, 'leaf_l.webp'), quality=66, method=6)
json.dump({n: [x / N, y / N, s / N] for n, (x, y, s) in rect.items()}, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'atlas.json'), 'w'), separators=(',', ':'))
print({f: os.path.getsize(os.path.join(out, f)) for f in ('leaf_a.webp', 'leaf_l.webp')}, 'coverage', {n: round(float(A[y:y + s, x:x + s].mean()), 2) for n, (x, y, s) in rect.items()})
