"""site2.json + height.npy -> web/scene.json, web/height.bin, web/block.png, web/ground.webp"""
import json, math, shutil, numpy as np
from PIL import Image, ImageDraw
from shapely.geometry import Polygon, Point, LineString
from shapely import contains_xy

import os
D = os.path.dirname(os.path.abspath(__file__)) + '/'
W = os.path.normpath(D + '..') + '/'                          # the page folder (landscape3d/)
S = json.load(open(D + 'site2.json'))
Hm = np.load(D + 'height.npy'); G = S['grid']
rng = np.random.default_rng(5)
R2 = lambda v: round(float(v), 2)


def hgt(x, z):
    fx = (x - G['x0']); fz = (z - G['z0'])
    j = min(max(int(fx), 0), G['w'] - 2); i = min(max(int(fz), 0), G['h'] - 2); u = fx - j; v = fz - i
    return float(Hm[i, j] * (1 - u) * (1 - v) + Hm[i, j + 1] * u * (1 - v) + Hm[i + 1, j] * (1 - u) * v + Hm[i + 1, j + 1] * u * v)


def off_pt(L, k, o):
    P = np.array(L); N = len(P); a = P[max(0, k - 3)]; b = P[min(N - 1, k + 3)]
    t = (b - a) / (np.linalg.norm(b - a) + 1e-9)
    return (P[k][0] + t[1] * o, P[k][1] - t[0] * o), t


def resample(L, step):
    ls = LineString(L); n = max(2, int(ls.length / step) + 1)
    return [tuple(ls.interpolate(i * ls.length / (n - 1)).coords[0]) for i in range(n)], ls.length


bnd = Polygon(S['boundary']).buffer(0)
out = {'grid': G, 'tex': {'x0': G['x0'], 'z0': G['z0'], 'w': 409.6, 'h': 204.8}}

# ---- buildings
names = {0: '301동', 1: '302동', 2: '305·307동', 3: '303동', 4: '304동', 5: '부대시설', 6: '306동'}
blds = []
for i, b in enumerate(S['buildings']):
    fl = 1 if b['a'] < 150 else 4
    blds.append({'n': names.get(i, ''), 'p': [[R2(x), R2(z)] for x, z in b['p']], 'holes': [[[R2(x), R2(z)] for x, z in h] for h in b['holes']],
                 'base': b['base'], 'fl': fl, 'c': [R2(b['c'][0]), R2(b['c'][1])]})
out['buildings'] = blds
out['neighbors'] = [{'p': [[R2(x), R2(z)] for x, z in p], 'base': R2(min(hgt(x, z) for x, z in p)), 'fl': 5} for p in S['neighbors']]

# ---- trees: species index
SPN = sorted(set(t[3] for t in S['trees']))
out['species'] = SPN
out['trees'] = [[R2(x), R2(z), R2(r), SPN.index(sp)] for x, z, r, sp in S['trees']]

# ---- shrub masses: jittered grid sampling inside shrub polygons
sh = []
# assumed shrub mix (L-101 lists trees only): 0 evergreen (boxwood/euonymus), 1 azalea group, 2 spiraea, 3 lilac, 4 winged spindle
SHW = np.array([0.36, 0.34, 0.12, 0.08, 0.10])
for p in S['shrubs']:
    P = Polygon(p).buffer(0)
    if P.is_empty: continue
    x0, z0, x1, z1 = P.bounds; st = 1.45
    xs = np.arange(x0 + st / 2, x1, st); zs = np.arange(z0 + st / 2, z1, st)
    if len(xs) == 0 or len(zs) == 0:
        c = P.representative_point(); sh.append([R2(c.x), R2(c.y), 0.7]); continue
    gx, gz = np.meshgrid(xs, zs); gx = gx.ravel() + rng.uniform(-.35, .35, gx.size); gz = gz.ravel() + rng.uniform(-.35, .35, gz.size)
    ok = contains_xy(P.buffer(-0.3), gx, gz)
    if not ok.any():
        c = P.representative_point(); sh.append([R2(c.x), R2(c.y), 0.7]); continue
    kind = int(rng.choice(5, p=SHW))          # one assumed species per shrub mass
    for x, z in zip(gx[ok], gz[ok]): sh.append([R2(x), R2(z), R2(rng.uniform(0.75, 1.05)), kind])
out['shrubs'] = sh

# ---- low groundcover / lawn tufts in planting areas (not under shrub masses or buildings)
from shapely.ops import unary_union as _u0
plant = _u0([Polygon(p).buffer(0) for k in ('soil', 'deck', 'ground') for p in S[k]]).intersection(bnd.buffer(-0.4))
nogo = _u0([Polygon(p).buffer(0.25) for p in S['shrubs']] + [Polygon(b['p']).buffer(1.0) for b in S['buildings']])
area = plant.difference(nogo)
x0, z0, x1, z1 = area.bounds; st = 1.1
gx, gz = np.meshgrid(np.arange(x0, x1, st), np.arange(z0, z1, st))
gx = gx.ravel() + rng.uniform(-.6, .6, gx.size); gz = gz.ravel() + rng.uniform(-.6, .6, gz.size)
ok = contains_xy(area, gx, gz)
TPt = np.array([[t[0], t[1]] for t in S['trees']])
tu = []
for x, z in zip(gx[ok], gz[ok]):
    if np.min(np.hypot(TPt[:, 0] - x, TPt[:, 1] - z)) < 0.5: continue
    tu.append([round(float(x), 1), round(float(z), 1), round(float(rng.uniform(0.8, 1.25)), 2)])
out['tufts'] = tu
print('tufts', len(tu), 'area', round(area.area))

# ---- internal retaining walls (simplified)
walls = []
for L in S['walls']:
    ls = LineString(L).simplify(0.3)
    if ls.length < 2: continue
    walls.append([[R2(x), R2(z)] for x, z in ls.coords])
out['walls'] = walls

# ---- south retaining wall (뿜칠 옹벽) [x,z,ground,top]
out['wall_main'] = S['wall_main'][::2] + ([S['wall_main'][-1]] if len(S['wall_main']) % 2 == 0 else [])
out['wall_west'] = S['wall_west'][::2] + ([S['wall_west'][-1]] if len(S['wall_west']) % 2 == 0 else [])

# ---- proposal strip planting
PL = {'bamboo': [], 'hyd': [], 'box': [], 'peren': [], 'grass': [], 'hedge': [], 'sage': []}
HYD = {'annabelle': 0, 'endless': 1, 'rose': 2, 'redtwig': 3}
PER = {'astilbe': 0, 'hosta': 1, 'hellebore': 2, 'liriope': 3, 'sage': 4, 'gujeol': 5, 'phlox': 6}
zones = []


def strip(key, d0, d1, kind, zid, zname):
    L = S[key]; P = np.array(L); seg = np.hypot(*np.diff(P, axis=0).T); cum = np.concatenate([[0], np.cumsum(seg)])
    scale = (225.0 / cum[-1]) if key == 'strip_main' else (63.0 / cum[-1])
    def at(d, o):
        dd = d / scale; k = int(np.searchsorted(cum, dd)); k = min(max(k, 0), len(L) - 1)
        (x, z), t = off_pt(L, k, o); return x, z, t
    def width(d):
        x, z, t = at(d, 0); n = np.array([t[1], -t[0]])
        for o in np.arange(0.5, 9, 0.1):
            if bnd.buffer(0).contains(Point(x + n[0] * o, z + n[1] * o)): return o - 0.25
        return 3.5
    d = d0 + 0.6
    while d < d1 - 0.3:
        w = max(2.0, min(width(d), 5.0)); f = lambda fr: fr * w / 3.85
        # bamboo band (two staggered rows) along the wall
        x, z, t = at(d + rng.uniform(-.15, .15), f(1.25))
        PL['bamboo'].append([R2(x), R2(z), R2(rng.uniform(0.85, 1.1)), R2(rng.uniform(0, 6.28))])
        d += 1.15
    u = d0
    while u < d1 - 1:
        mod = int((u - d0) // 5); w = max(2.0, min(width(u + 2.5), 5.0)); f = lambda fr: fr * w / 3.85
        for j in range(5):
            dd = u + 0.5 + j
            if dd > d1 - 0.3: break
            xb, zb, _ = at(dd, f(2.35)); xf, zf, _ = at(dd + 0.5, f(3.0)); xe, ze, _ = at(dd, f(3.55)); xe2, ze2, _ = at(dd + 0.5, f(3.55))
            if j == 2:
                PL['box'].append([R2(xb), R2(zb), R2(rng.uniform(0.9, 1.1)), 0])
            elif kind == 'shade':
                if j in (0, 4): PL['hyd'].append([R2(xb), R2(zb), R2(rng.uniform(0.9, 1.1)), R2(rng.uniform(0, 6.28)), HYD['annabelle']])
                else: PL['peren'].append([R2(xb), R2(zb), R2(rng.uniform(0.9, 1.2)), R2(rng.uniform(0, 6.28)), PER['astilbe']])
                PL['peren'].append([R2(xf), R2(zf), R2(rng.uniform(0.9, 1.2)), R2(rng.uniform(0, 6.28)), PER['hosta' if j % 2 else 'hellebore']])
            elif kind == 'semi':
                if j in (0, 4): PL['hyd'].append([R2(xb), R2(zb), R2(rng.uniform(0.9, 1.1)), R2(rng.uniform(0, 6.28)), HYD['endless']])
                elif j == 1: PL['hyd'].append([R2(xb), R2(zb), R2(rng.uniform(1.0, 1.2)), R2(rng.uniform(0, 6.28)), HYD['redtwig']])
                else: PL['grass'].append([R2(xb), R2(zb), R2(rng.uniform(0.9, 1.1)), R2(rng.uniform(0, 6.28))])
                PL['peren'].append([R2(xf), R2(zf), R2(rng.uniform(0.9, 1.2)), R2(rng.uniform(0, 6.28)), PER['hosta']])
            else:  # sun
                if j in (0, 4): PL['hyd'].append([R2(xb), R2(zb), R2(rng.uniform(0.8, 0.95)), R2(rng.uniform(0, 6.28)), HYD['rose']])
                else: PL['sage'].append([R2(xb), R2(zb), R2(rng.uniform(0.75, 0.95)), R2(rng.uniform(0, 6.28))])
                PL['peren'].append([R2(xf), R2(zf), R2(rng.uniform(0.7, 0.9)), R2(rng.uniform(0, 6.28)), PER['gujeol']])
            PL['peren'].append([R2(xe), R2(ze), R2(rng.uniform(0.7, 0.85)), R2(rng.uniform(0, 6.28)), PER['liriope']])
            PL['peren'].append([R2(xe2), R2(ze2), R2(rng.uniform(0.7, 0.85)), R2(rng.uniform(0, 6.28)), PER['liriope']])
        u += 5
    # zone label + views
    dm = (d0 + d1) / 2; w = max(2.0, min(width(dm), 5.0))
    lx, lz, _ = at(dm, w * 0.5)
    ex, ez, _ = at(d0 + 1.0, w * 0.95); tx, tz, _ = at(min(d0 + 25, d1), w * 0.5)
    zones.append({'id': zid, 'n': zname, 'l': [R2(lx), R2(lz)], 'eye': [R2(ex), R2(ez)], 'look': [R2(tx), R2(tz)]})


strip('strip_main', 0, 50, 'shade', 'A', 'A구간 · 306·307동 남측')
strip('strip_main', 50, 135, 'semi', 'B', 'B구간 · 304동 남측')
strip('strip_main', 135, 225, 'sun', 'C', 'C구간 · 놀이터 남측~입구')
strip('strip_west', 0, 63, 'shade', 'E', 'E구간 · 306동 남측 맹지')

# G: narrow stone-wall bed inside (strip_g), plants at o=+0.35 toward 306
Lg = S['strip_g']; pts, Lng = resample(Lg, 1.0)
for i, (x, z) in enumerate(pts):
    k = int(round(i / (len(pts) - 1) * (len(Lg) - 1)))
    (px, pz), _ = off_pt(Lg, k, 0.35)
    m = i % 5
    if m == 0: PL['box'].append([R2(px), R2(pz), 1.0, 0])
    elif m in (1, 2, 3): PL['hyd'].append([R2(px), R2(pz), 0.8, R2(rng.uniform(0, 6.28)), HYD['annabelle'] if m != 2 else HYD['annabelle']])
    else: PL['grass'].append([R2(px), R2(pz), 0.9, R2(rng.uniform(0, 6.28))])
    (qx, qz), _ = off_pt(Lg, k, 0.7)
    PL['peren'].append([R2(qx), R2(qz), 0.7, R2(rng.uniform(0, 6.28)), PER['phlox']])
gm = len(Lg) // 2; (gx_, gz_), _ = off_pt(Lg, gm, 1.0); (ex, ez), _ = off_pt(Lg, 2, 3.5); (tx, tz), _ = off_pt(Lg, len(Lg) * 2 // 3, 0.3)
zones.append({'id': 'G', 'n': 'G구간 · 306동 뒤 석재 옹벽 화단', 'l': [R2(gx_), R2(gz_)], 'eye': [R2(ex), R2(ez)], 'look': [R2(tx), R2(tz)]})

# hedge along the complex boundary next to the strips (inside, 0.6 m)
for key in ('strip_main', 'strip_west'):
    L = S[key]; pts, _ = resample(L, 0.9)
    for (x, z) in pts:
        p = Point(x, z); q = bnd.exterior.interpolate(bnd.exterior.project(p)); dx, dz = q.x - x, q.y - z; dl = math.hypot(dx, dz)
        if dl > 7: continue
        hx, hz = q.x + dx / dl * 0.55, q.y + dz / dl * 0.55
        PL['hedge'].append([R2(hx), R2(hz), R2(rng.uniform(0.55, 0.7))])
out['plants'] = PL
out['zones'] = zones

# fence: boundary segments within 7 m of the strips
fence = []
B = np.array(S['boundary'] + S['boundary'][:1])
strips = LineString(S['strip_main']).union(LineString(S['strip_west']))
cur = []
for a, b in zip(B[:-1], B[1:]):
    seg = LineString([a, b]); n = max(1, int(seg.length / 2))
    for i in range(n + 1):
        p = seg.interpolate(i / n, normalized=True)
        if strips.distance(p) < 7: cur.append([R2(p.x), R2(p.y)])
        elif cur:
            if len(cur) > 1: fence.append(cur)
            cur = []
if len(cur) > 1: fence.append(cur)
out['fence'] = fence

# labels
lab = [{'t': b['n'], 'x': b['c'][0], 'z': b['c'][1], 'y': b['base'] + b['fl'] * 3.0 + 3} for b in blds if b['n'] and b['n'] != '부대시설']
play = np.array([p for L in S['play'] for p in L])
if len(play):
    # biggest play cluster = playground
    from scipy.cluster.vq import kmeans2
    c, l = kmeans2(play, 3, seed=1, minit='++'); big = np.bincount(l).argmax(); px, pz = c[big]
    lab.append({'t': '놀이터', 'x': R2(px), 'z': R2(pz), 'y': hgt(px, pz) + 4})
for nb in out['neighbors']:
    P = Polygon(nb['p']); c = P.centroid
    if P.area > 500: lab.append({'t': '이웃 건물 (높이 어림)', 'x': R2(c.x), 'z': R2(c.y), 'y': nb['base'] + 18})
out['labels'] = lab

# views (walk): eye x,z ; look x,z
def bc(name): return next(b for b in blds if b['n'] == name)
b304 = bc('304동')
P304 = Polygon(b304['p'])
# 304 south face window: longest edge whose outward normal faces south (+z)
best = None; Pp = b304['p']
for i in range(len(Pp)):
    a_, c_ = Pp[i], Pp[(i + 1) % len(Pp)]; dx, dz = c_[0] - a_[0], c_[1] - a_[1]; L = math.hypot(dx, dz)
    if L < 4: continue
    n = (dz / L, -dx / L); mx, mz = (a_[0] + c_[0]) / 2, (a_[1] + c_[1]) / 2
    if P304.contains(Point(mx + n[0] * 0.3, mz + n[1] * 0.3)): n = (-n[0], -n[1])
    if n[1] > 0.7 and (best is None or L > best[0]): best = (L, mx, mz, n)
L_, mx, mz, n = best
out['views'] = {
    'z': zones,
    'w304': {'eye': [R2(mx + n[0] * 0.6), R2(mz + n[1] * 0.6)], 'y': b304['base'] + 10.4, 'look': [R2(mx + n[0] * 30), R2(mz + n[1] * 30)]},
}
# entrance: east tip of the boundary, stepping inside toward the centre
bx = np.array(S['boundary']); E = bx[bx[:, 0].argmax()]; C = np.array(bnd.centroid.coords[0]); u = (C - E) / np.linalg.norm(C - E)
TP = np.array([[t[0], t[1]] for t in S['trees']]); BP = [Polygon(b['p']).buffer(2) for b in S['buildings']]
gate = None
for dd in np.arange(10, 60, 1.0):
    for side in (0, 3, -3, 6, -6):
        q = E + u * dd + np.array([-u[1], u[0]]) * side
        if not bnd.buffer(-2).contains(Point(*q)) or any(b.contains(Point(*q)) for b in BP): continue
        if np.min(np.hypot(*(TP - q).T)) > 4.5 and len(S['shrubs']) and not any(Polygon(s).buffer(0.5).contains(Point(*q)) for s in S['shrubs']):
            gate = q; break
    if gate is not None: break
from shapely.ops import unary_union as _uu
BU = _uu([Polygon(b['p']).buffer(0) for b in S['buildings']])
best = None
for ang in np.arange(0, 2 * math.pi, math.pi / 36):
    d = np.array([math.cos(ang), math.sin(ang)])
    if d @ u < 0.2: continue
    ray = LineString([tuple(gate), tuple(gate + d * 150)]); hit = ray.intersection(BU)
    free = 150 if hit.is_empty else Point(*gate).distance(hit)
    sc = free + 25 * (d @ u)
    if best is None or sc > best[0]: best = (sc, d, free)
d = best[1]
out['views']['gate'] = {'eye': [R2(gate[0]), R2(gate[1])], 'look': [R2(gate[0] + d[0] * 50), R2(gate[1] + d[1] * 50)]}
print('gate free', round(best[2], 1))
# forest on the hill outside the boundary (height > 40 m), 5 m jittered grid
fo = []
bb = bnd.buffer(6)
for z in np.arange(G['z0'] + 3, G['z0'] + G['h'] - 3, 5.0):
    for x in np.arange(G['x0'] + 3, G['x0'] + G['w'] - 3, 5.0):
        X, Z = x + rng.uniform(-2, 2), z + rng.uniform(-2, 2)
        if hgt(X, Z) < 40 or bb.contains(Point(X, Z)): continue
        fo.append([R2(X), R2(Z), R2(rng.uniform(2.2, 3.4)), int(rng.random() < 0.38)])
out['forest'] = fo

import base64
out['hb64'] = base64.b64encode(open(D + 'height.bin', 'rb').read()).decode()
json.dump(out, open(W + 'scene.json', 'w'), ensure_ascii=False, separators=(',', ':'))
shutil.copy(D + 'ground.webp', W + 'ground.webp')

# collision mask 0.5 m
RES = 0.5; MW = int(G['w'] / RES); MH = int(G['h'] / RES)
im = Image.new('L', (MW, MH), 0); dr = ImageDraw.Draw(im)
T = lambda p: [((x - G['x0']) / RES, (z - G['z0']) / RES) for x, z in p]
for b in S['buildings']: dr.polygon(T(list(Polygon(b['p']).buffer(0.35).exterior.coords)), fill=255)
for nb in S['neighbors']: dr.polygon(T(list(Polygon(nb).buffer(0.35).exterior.coords)), fill=255)
for key in ('wall_main', 'wall_west'):
    dr.line(T([(x, z) for x, z, g, t in S[key]]), fill=255, width=2)
im.save(W + 'block.png', optimize=True)
print({k: len(v) for k, v in PL.items()}, 'shrubs', len(sh), 'walls', len(walls), 'fence', [len(f) for f in fence])
print('zones', [(z['id'], z['eye']) for z in zones]); print('labels', [l['t'] for l in lab])
import os
for f in sorted(os.listdir(W)): print(f, os.path.getsize(W + f))
