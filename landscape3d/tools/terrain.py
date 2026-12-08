"""Heightmap (1 m grid) + ground texture (0.1 m/px) for the walkthrough."""
import json, math, numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as ndi
from scipy.interpolate import LinearNDInterpolator, NearestNDInterpolator
from shapely.geometry import Polygon, LineString, Point
from shapely.ops import unary_union
from shapely import contains_xy


class MPath:
    def __init__(self, coords): self.poly = Polygon(coords).buffer(0)
    def contains_points(self, P): return contains_xy(self.poly, P[:, 0], P[:, 1])

import os
D = os.path.dirname(os.path.abspath(__file__)) + '/'          # inputs (site.json) and intermediate files live next to this script
S = json.load(open(D + 'site.json'))
X0, Z0, GW, GH = -4.0, -6.0, 410, 205          # grid origin & size (m), 1 m cells
xs = X0 + np.arange(GW + 1); zs = Z0 + np.arange(GH + 1)
GX, GZ = np.meshgrid(xs, zs)
pts = np.c_[GX.ravel(), GZ.ravel()]

bnd = Polygon(S['boundary']).buffer(0)


def off_line(line, o):
    """offset polyline by o metres (+ toward complex, like the keyplan's at(s,o))."""
    P = np.array(line); N = len(P); out = []
    for i in range(N):
        a = P[max(0, i - 3)]; b = P[min(N - 1, i + 3)]; t = (b - a) / (np.linalg.norm(b - a) + 1e-9)
        out.append((P[i][0] + t[1] * o, P[i][1] - t[0] * o))
    return out


# strip band: strip line = wall foot (o=0), + toward complex. low ground from o=-0.2 to +9
def band(line, o0, o1):
    a = off_line(line, o0); b = off_line(line, o1)
    return Polygon(a + b[::-1]).buffer(0)


def arclen(line):
    P = np.array(line); return np.concatenate([[0], np.cumsum(np.hypot(*np.diff(P, axis=0).T))])


PTS = [[0, 6.5], [78, 4.0], [133, 1.6], [160, 3], [225, 3]]
def wallH_main(d): return float(np.interp(d * 225 / arclen(S['strip_main'])[-1], [p[0] for p in PTS], [p[1] for p in PTS]))
def wallH_west(d): return 6.0


bands = [band(S['strip_main'], -1.6, 9.0), band(S['strip_west'], -1.6, 9.0)]
low = unary_union([bnd.buffer(0.3)] + bands)
inside = np.zeros(GX.shape, bool)
for g in (low.geoms if low.geom_type == 'MultiPolygon' else [low]):
    inside |= MPath(np.array(g.exterior.coords)).contains_points(pts).reshape(GX.shape)

lv = np.array(S['levels'])
in_lv = np.array([low.contains(Point(x, z)) for x, z, _ in lv])
print('levels inside', in_lv.sum(), 'outside', (~in_lv).sum())


def surf(P, extra=()):
    P = np.vstack([P] + list(extra)) if len(extra) else P
    li = LinearNDInterpolator(P[:, :2], P[:, 2]); ni = NearestNDInterpolator(P[:, :2], P[:, 2])
    v = li(pts); bad = np.isnan(v); v[bad] = ni(pts[bad]); return v.reshape(GX.shape)


Hin = ndi.gaussian_filter(surf(lv[in_lv]), 6)
def hin_at(x, z):
    i = min(max(int(round(z - Z0)), 0), GH); j = min(max(int(round(x - X0)), 0), GW); return float(Hin[i, j])
wtop = []
walls = {}
for key, fh in (('strip_main', wallH_main), ('strip_west', wallH_west)):
    L = S[key]; dd = arclen(L); w0 = off_line(L, -0.25); w1 = off_line(L, -3.4); out = []
    for k, ((x, z), (x1, z1), d) in enumerate(zip(w0, w1, dd)):
        g = hin_at(*off_line(L, 1.0)[k]); t = g + fh(d)
        out.append([round(x, 2), round(z, 2), round(g, 2), round(t, 2)])
        if k % 3 == 0: wtop += [[x1, z1, t], [*off_line(L, -8.0)[k], t]]
    walls[key] = out
Hout = ndi.gaussian_filter(surf(np.vstack([lv[~in_lv], np.array(wtop)])), 3)
Hm = np.where(inside, Hin, np.maximum(Hout, Hin))      # outside never below inside surface
# flatten building pads
pads = []
for b in S['buildings']:
    poly = Polygon(b['p']).buffer(0)
    mk = MPath(np.array(poly.buffer(2.5).exterior.coords)).contains_points(pts).reshape(GX.shape)
    base = float(np.median(Hm[MPath(np.array(poly.exterior.coords)).contains_points(pts).reshape(GX.shape)]))
    base = round(base * 2) / 2
    Hm[mk] = base; b['base'] = base; pads.append(base)
Hm = np.where(inside, ndi.gaussian_filter(Hm, 1.0), Hm)
for b in S['buildings']:  # re-flatten after smoothing
    mk = MPath(np.array(Polygon(b['p']).buffer(1.5).exterior.coords)).contains_points(pts).reshape(GX.shape)
    Hm[mk] = b['base']
print('building bases', pads, 'H range', Hm.min(), Hm.max())

S['wall_main'] = walls['strip_main']; S['wall_west'] = walls['strip_west']
S['grid'] = {'x0': X0, 'z0': Z0, 'w': GW + 1, 'h': GH + 1, 'step': 1.0}
H16 = np.round(Hm * 20).astype(np.uint16)   # 5 cm steps
open(D + 'height.bin', 'wb').write(H16.tobytes())
json.dump(S, open(D + 'site2.json', 'w'), ensure_ascii=False, separators=(',', ':'))
np.save(D + 'height.npy', Hm)

# ---------------- ground texture
RES = 0.1; TW, TH = 4096, 2048
TX0, TZ0 = X0, Z0
def T(p): return [((x - TX0) / RES, (z - TZ0) / RES) for x, z in p]
rng = np.random.default_rng(3)
def noise(sc, amp):
    n = rng.random((TH // sc + 2, TW // sc + 2)).astype(np.float32)
    n = np.array(Image.fromarray((n * 255).astype(np.uint8)).resize((TW, TH), Image.BICUBIC)).astype(np.float32) / 255
    return (n - 0.5) * amp

# region masks
def mask(polys, width=None, lines=False):
    im = Image.new('L', (TW, TH), 0); d = ImageDraw.Draw(im)
    for p in polys:
        if lines: d.line(T(p), fill=255, width=width or 1)
        else: d.polygon(T(p), fill=255)
    return np.array(im) > 0

# base outside: grass/soil, north hill darker
img = np.zeros((TH, TW, 3), np.float32)
img[:] = np.array([124, 138, 96]) / 255
inside_m = mask([S['boundary']])
img[inside_m] = np.array([196, 190, 178]) / 255          # paving
# paving joints (0.6 m grid) faint
jj = np.zeros((TH, TW), bool); jj[:, ::6] = True; jj[::6, :] = True
img[inside_m & jj] *= 0.93
for k, col in (('soil', (112, 140, 84)), ('deck', (118, 146, 88)), ('ground', (96, 132, 70)), ('shrubs', (70, 104, 58))):
    mk = mask(S[k]); img[mk & inside_m] = np.array(col) / 255
# strips: mulch band + gravel path
for key in ('strip_main', 'strip_west'):
    for o0, o1, col in ((0.0, 9.0, (92, 70, 52)), (0.1, 0.6, (170, 166, 156))):
        mk = mask([list(band(S[key], o0, o1).exterior.coords)]) & ~inside_m; img[mk] = np.array(col) / 255
# neighbours' paved yards
for p in S['neighbors']:
    mk = mask([list(Polygon(p).buffer(4).exterior.coords)]); img[mk] = np.array([170, 168, 160]) / 255
# lines: paths/curbs, outside roads, play, facilities, walls
lim = Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)); d = ImageDraw.Draw(lim)
for p in S['roads_out']: d.line(T(p), fill=(150, 146, 140), width=2)
for p in S['paths']: d.line(T(p), fill=(120, 116, 108), width=2)
for p in S['play']: d.line(T(p), fill=(176, 104, 78), width=1)
for p in S['facilities']: d.line(T(p), fill=(110, 92, 70), width=2)
for p in S['stonewalls']: d.line(T(p), fill=(150, 130, 100), width=3)
img = np.array(lim).astype(np.float32) / 255
grain = noise(3, 0.10) + noise(24, 0.10) + noise(120, 0.08)
img = np.clip(img * (1 + grain[..., None]), 0, 1)
Image.fromarray((img * 255).astype(np.uint8)).save(D + 'ground.webp', 'WEBP', quality=82, method=6)
print('texture done')
