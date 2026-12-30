"""site2.json + ao.png -> ../ground.webp (colour, 0.1 m/px, ambient occlusion included) and ../mask.webp (which detail tile goes where)
mask: R paving, G lawn and hillside grass, B planting soil; what is left is gravel, play surface or asphalt"""
import json, os, numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as ndi
from shapely.geometry import Polygon, LineString
D = os.path.dirname(os.path.abspath(__file__)) + '/'; W = os.path.normpath(D + '..') + '/'; S = json.load(open(D + 'site2.json')); X0, Z0 = S['grid']['x0'], S['grid']['z0']; RES = .1; TW, TH = 4096, 2048; rng = np.random.default_rng(3)
T = lambda p: [((x - X0) / RES, (z - Z0) / RES) for x, z in p]


def fill(polys, width=0):
    im = Image.new('L', (TW, TH), 0); d = ImageDraw.Draw(im)
    for p in polys: d.line(T(p), fill=255, width=width) if width else d.polygon(T(p), fill=255)
    return np.array(im) > 0


def off(line, o):
    P = np.array(line); N = len(P); a = P[np.maximum(0, np.arange(N) - 3)]; b = P[np.minimum(N - 1, np.arange(N) + 3)]; t = b - a; t /= np.linalg.norm(t, axis=1, keepdims=True) + 1e-9; return [(x + ty * o, z - tx * o) for (x, z), (tx, ty) in zip(P, t)]


band = lambda key, a, b: list(Polygon(off(S[key], a) + off(S[key], b)[::-1]).buffer(0).exterior.coords)
def noise(sc_, amp): n = rng.random((TH // sc_ + 2, TW // sc_ + 2)).astype(np.float32); return (np.array(Image.fromarray((n * 255).astype(np.uint8)).resize((TW, TH), Image.BICUBIC)).astype(np.float32) / 255 - .5) * amp


inside = fill([S['boundary']]); cls = np.full((TH, TW), 1, np.uint8); img = np.zeros((TH, TW, 3), np.float32); img[:] = (122, 136, 94)         # 0 paving, 1 grass, 2 soil, 3 other
def put(mk, c, col): cls[mk] = c; img[mk] = col
put(inside, 0, (188, 181, 169))
for k, c, col in (('soil', 1, (110, 138, 82)), ('deck', 1, (114, 142, 86)), ('ground', 1, (100, 133, 74)), ('shrubs', 2, (88, 74, 56))): put(fill(S[k]) & inside, c, col)
for key in ('strip_main', 'strip_west'):
    out = ~inside; put(fill([band(key, 0, 9)]) & out, 2, (92, 72, 54)); put(fill([band(key, .1, .85)]) & out, 3, (168, 162, 150))
G = S['strip_g']; g0, g1 = np.array(G[0]), np.array(G[-1]); u = (g1 - g0) / np.linalg.norm(g1 - g0); g2 = g1 + u * 31; bed = LineString([tuple(g0 - u * .6), tuple(g2)])
put(fill([list(bed.buffer(.95, cap_style=2).exterior.coords)]) & inside, 2, (92, 72, 54))
put(fill([list(Polygon(p).buffer(4).exterior.coords) for p in S['neighbors']]) & ~inside, 3, (142, 141, 138))
# play area: soft surface around the play equipment drawn on L-101
pc = np.array([p for l in S['play'] for p in l]).mean(0); a = np.linspace(0, 2 * np.pi, 60); blob = [(pc[0] + np.cos(t) * (7.2 + .9 * np.sin(3 * t + 1)), pc[1] + np.sin(t) * (6.0 + .8 * np.cos(2 * t))) for t in a]
put(fill([blob]) & (cls == 0), 3, (186, 148, 118)); put(fill([[(pc[0] + (x - pc[0]) * .55 + 1.2, pc[1] + (z - pc[1]) * .5 - .6) for x, z in blob]]) & (cls == 3) & inside, 3, (142, 160, 160))
im = Image.fromarray(img.astype(np.uint8)); d = ImageDraw.Draw(im)
for p in S['roads_out']: d.line(T(p), fill=(146, 143, 137), width=2)
for p in S['paths']: d.line(T(p), fill=(140, 135, 126), width=1)
img = np.array(im.filter(ImageFilter.GaussianBlur(.6))).astype(np.float32); img *= (1 + noise(20, .06) + noise(110, .07) + noise(420, .05))[..., None]
gr = ndi.gaussian_filter((cls == 1).astype(np.float32), 3); hue = noise(330, .045) * gr; img[..., 0] *= 1 + hue; img[..., 2] *= 1 - hue * .6                                              # grass drifts between fresher and drier
ao = np.asarray(Image.open(D + 'ao.png')).astype(np.float32); ao = ao / np.percentile(ao, 97); ao = np.array(Image.fromarray(np.clip(ao, 0, 1)).resize((TW, TH), Image.BICUBIC)); ao = ndi.gaussian_filter(ao, 1.5)
roof = fill([b['p'] for b in S['buildings']] + S['neighbors']); idx = ndi.distance_transform_edt(ndi.binary_dilation(roof, iterations=3), return_distances=False, return_indices=True); ao = ao[tuple(idx)]                # under roofs: take the value beside the wall
img *= (.40 + .60 * np.clip(ao, 0, 1) ** 1.1)[..., None]
Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(W + 'ground.webp', quality=74, method=6)
m = np.stack([ndi.gaussian_filter((cls == c).astype(np.float32), 2.6)[::2, ::2] for c in (0, 1, 2)], -1); Image.fromarray((np.round(m * 63) * 4.05).astype(np.uint8)).save(W + 'mask.webp', lossless=True, quality=100, method=6)      # smooth and exact: the kerb line follows it
print({f: os.path.getsize(W + f) for f in ('ground.webp', 'mask.webp')}, 'play', pc)
