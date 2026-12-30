"""Heightmap (1 m grid) for the walkthrough: site.json -> site2.json, height.bin, height.npy (ground.py paints the surface)"""
import json, math, numpy as np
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
