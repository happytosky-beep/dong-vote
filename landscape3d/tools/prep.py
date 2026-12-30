"""site2.json + height.npy -> ../scene.json (geometry and planting) and ../block.png (where walking is blocked)"""
import json, math, numpy as np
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

# ---- internal retaining walls (simplified): [x, z, foot, top]; the drop is capped so a wall never shoots up beside a cliff
Gs = np.array(S['strip_g']); gu = (Gs[-1] - Gs[0]) / np.linalg.norm(Gs[-1] - Gs[0]); gn = np.array([gu[1], -gu[0]]); GLEN = 60.0     # G bed: 30 m drawn in rev4 + 30 m requested towards 305
gat = lambda d, o: tuple(Gs[0] + gu * d + gn * o)
gline = LineString([gat(-1, 1.0), gat(GLEN + 1, 1.0)])
walls = []
for L in S['walls']:
    ls = LineString(L).simplify(0.3)
    if ls.length < 2: continue
    if ls.intersection(gline.buffer(2.0)).length > .5 * ls.length: continue            # replaced by the stone wall of the G bed
    n = max(2, int(ls.length / 1.2) + 1); P = np.array([ls.interpolate(i * ls.length / (n - 1)).coords[0] for i in range(n)]); T_ = np.gradient(P, axis=0); T_ /= np.linalg.norm(T_, axis=1, keepdims=True) + 1e-9
    a = np.array([hgt(x + t[1] * 1.2, z - t[0] * 1.2) for (x, z), t in zip(P, T_)]); b = np.array([hgt(x - t[1] * 1.2, z + t[0] * 1.2) for (x, z), t in zip(P, T_)])
    lo = np.minimum(a, b); hi = np.minimum(np.maximum(a, b), lo + 2.2)
    k = np.ones(5) / 5; sm = lambda v: np.convolve(np.pad(v, 2, mode='edge'), k, 'valid') if n > 4 else v
    lo, hi = sm(lo), sm(hi); walls.append([[R2(x), R2(z), R2(l - .5), R2(h + .35)] for (x, z), l, h in zip(P, lo, hi)])
out['walls'] = walls

# ---- south retaining wall (뿜칠 옹벽) [x,z,ground,top]
out['wall_main'] = S['wall_main'][::2] + ([S['wall_main'][-1]] if len(S['wall_main']) % 2 == 0 else [])
out['wall_west'] = S['wall_west'][::2] + ([S['wall_west'][-1]] if len(S['wall_west']) % 2 == 0 else [])

# ---- proposal strip planting
PL = {'bamboo': [], 'hyd': [], 'box': [], 'peren': [], 'grass': [], 'hedge': [], 'sage': [], 'climb': [], 'lights': []}
BAR = []                                                       # edges of the bamboo root barrier
HYD = {'annabelle': 0, 'endless': 1, 'rose': 2, 'redtwig': 3, 'limelight': 4, 'littlelime': 5}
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
    # across the bed (nominal 3.85 m): trench and 0.5 m service path, 1 m of black bamboo inside a root barrier, 1.5 m of garden, lilyturf edge
    nominal = lambda d: max(2.0, min(width(d), 5.0)) / 3.85
    d = d0 + 0.5; i = 0
    while d < d1 - 0.3:
        if not (kind == 'sun' and d > d1 - 8):                 # keep the view open near the car entrance
            x, z, t = at(d + rng.uniform(-.12, .12), nominal(d) * (1.22 if i % 2 else 1.52))
            PL['bamboo'].append([R2(x), R2(z), R2(rng.uniform(0.86, 1.08)), R2(rng.uniform(0, 6.28))])
        d += 0.85; i += 1
    for o in (.88, 1.88):
        e = d1 - (7.6 if kind == 'sun' else .2); BAR.append([[R2(v) for v in at(q, nominal(q) * o)[:2]] for q in np.arange(d0 + .1, e, 1.0)])
    J = lambda a, b: rng.uniform(a, b)
    u = d0; mod = 0
    def put(k, dd, fr, sc, *sp):
        if dd > d1 - .3: return
        x, z, _ = at(dd, nominal(dd) * fr); PL[k].append([R2(x), R2(z), R2(sc), R2(J(0, 6.28)), *sp])
    while u < d1 - 1:                                          # one 5 m unit: round boxwood, a drift of three shrubs, perennials in front
        put('box', u + .45, 2.45, J(.95, 1.1), 0)
        if kind == 'shade':
            for q, o in ((1.35, 2.35), (2.25, 2.62), (3.15, 2.35)): put('hyd', u + q, o, J(.92, 1.1), HYD['annabelle'])
            for q, o in ((3.95, 2.35), (4.4, 2.72), (4.75, 2.3), (.95, 2.95)): put('peren', u + q, o, J(.95, 1.2), PER['astilbe'])
            for k in range(8): put('peren', u + .3 + k * .62, 3.12 + (.1 if k % 2 else -.06), J(.85, 1.1), PER['hosta' if k % 3 else 'hellebore'])
        elif kind == 'semi':
            for q, o in ((1.3, 2.35), (2.2, 2.62), (3.1, 2.35)): put('hyd', u + q, o, J(.95, 1.12), HYD['endless'])
            put('hyd', u + 4.1, 2.3, J(.95, 1.1), HYD['redtwig']); put('grass', u + 4.65, 2.65, J(.85, 1.0))
            for k in range(8): put('peren', u + .3 + k * .62, 3.12 + (.1 if k % 2 else -.06), J(.85, 1.1), PER['hosta' if k % 3 else 'astilbe'])
        else:
            if mod % 2 == 0:
                for q, o in ((1.45, 2.35), (2.75, 2.45), (4.05, 2.35)): put('hyd', u + q, o, J(.95, 1.08), HYD['limelight'])
            else:
                for q, o in ((1.2, 2.35), (2.0, 2.65), (2.8, 2.35)): put('hyd', u + q, o, J(.95, 1.1), HYD['rose'])
                for q, o in ((3.6, 2.3), (4.15, 2.6), (4.65, 2.3)): put('sage', u + q, o, J(.8, .95))
            for k in range(8): put('peren', u + .3 + k * .62, 3.10 + (.1 if k % 2 else -.06), J(.8, 1.0), PER['gujeol' if k % 4 else 'sage'])
        for k in range(11): put('peren', u + .22 + k * .455, 3.55 + J(-.05, .05), J(.72, .9), PER['liriope'])
        u += 5; mod += 1
    # zone label + views
    dm = (d0 + d1) / 2; w = max(2.0, min(width(dm), 5.0))
    lx, lz, _ = at(dm, w * 0.5)
    ex, ez, _ = at(d0 + 1.0, w * 0.95); tx, tz, _ = at(min(d0 + 25, d1), w * 0.5)
    zones.append({'id': zid, 'n': zname, 'l': [R2(lx), R2(lz)], 'eye': [R2(ex), R2(ez)], 'look': [R2(tx), R2(tz)]})


strip('strip_main', 0, 50, 'shade', 'A', 'A구간 · 306·307동 남측')
strip('strip_main', 50, 135, 'semi', 'B', 'B구간 · 304동 남측')
strip('strip_main', 135, 225, 'sun', 'C', 'C구간 · 놀이터 남측~입구')
strip('strip_west', 0, 63, 'shade', 'E', 'E구간 · 306동 남측 맹지')

# G: narrow bed at the foot of the stone wall behind 306, continued towards 305 (the same 5 m unit all along)
def gput(k, d, o, sc, *sp):
    x, z = gat(d, o); PL[k].append([R2(x), R2(z), R2(sc), R2(rng.uniform(0, 6.28)), *sp])
for i in range(int(GLEN // 5)):
    d = i * 5.0; gput('box', d + .1, .2, 1.05, 0)
    for q, o in ((1.05, .30), (1.95, .05), (2.85, .30)): gput('hyd', d + q, o, rng.uniform(.9, 1.0), HYD['annabelle'])
    gput('grass', d + 3.95, .25, .9)
    for q in (4.35, 4.7): gput('peren', d + q, .30, .95, PER['liriope'])
    for k in range(10): gput('peren', d + .2 + k * .5, -.62, rng.uniform(.8, .95), PER['phlox' if (k // 2) % 2 == 0 else 'liriope'])
    PL['lights'].append([R2(v) for v in gat(d + 4.95, -.45)])
gput('box', GLEN + .1, .2, 1.05, 0)
gw = []
for d in np.arange(-1, GLEN + 1.01, 1.5): x, z = gat(d, 1.0); gw.append([R2(x), R2(z), R2(min(hgt(*gat(d, .4)), hgt(*gat(d, -.5))) - .5), R2(hgt(*gat(d, .2)) + 1.25)])
out['wall_g'] = gw
ga = float(R2(math.atan2(-gu[1], gu[0])))
for k in range(int(GLEN + 1)):                                # climbing roses on the fence above the wall: pale pink and white in drifts
    if k % 5 == 4: continue
    x, z = gat(k + .3, 1.12); PL['climb'].append([R2(x), R2(z), R2(rng.uniform(.95, 1.08)), ga, (k // 5) % 2])
gm = gat(GLEN * .45, .2); ge = gat(3.0, -2.1); gt = gat(20, .1)
zones.append({'id': 'G', 'n': 'G구간 · 305~306동 뒤 석재 옹벽 화단', 'l': [R2(gm[0]), R2(gm[1])], 'eye': [R2(ge[0]), R2(ge[1])], 'look': [R2(gt[0]), R2(gt[1])]})

# D1-D4: hydrangeas between 301-303 (already in the building contract), drawn with the requested varieties
kx = lambda p: (380.5 + (p[0] + 1000 - 1884) * .1972, 22.2 + (p[1] + 20 - 29) * .1929)     # read off the marked key plan
DROW = {'D1': [[(124, 296), (177, 292)]], 'D2': [[(292, 288), (262, 300), (242, 330)]], 'D3': [[(402, 182), (434, 168)], [(452, 158), (468, 146)], [(536, 172), (532, 206), (498, 238)]], 'D4': [[(772, 80), (800, 104), (812, 134), (806, 186)]]}
BX = [Polygon(b['p']).buffer(.7) for b in S['buildings']]; nD = 0
for did, rows in DROW.items():
    for row in rows:
        ls = LineString([kx(p) for p in row]); L_ = ls.length; k = 0
        for back in (0, 1):
            for q in [g + j * .95 for g in np.arange(.3 + back * .5, L_, 4.1) for j in range(3) if g + j * .95 < L_]:
                a = ls.interpolate(q); b_ = ls.interpolate(min(L_, q + .3)) if q + .3 < L_ else ls.interpolate(q - .3); t = np.array([b_.x - a.x, b_.y - a.y]) * (1 if q + .3 < L_ else -1); t /= np.linalg.norm(t) + 1e-9
                x, z = a.x + t[1] * (back * 1.0 - .5), a.y - t[0] * (back * 1.0 - .5); k += 1
                if any(p.contains(Point(x, z)) for p in BX) or np.min(np.hypot(TPt[:, 0] - x, TPt[:, 1] - z)) < .55: continue
                PL['hyd'].append([R2(x), R2(z), R2(rng.uniform(.9, 1.08)), R2(rng.uniform(0, 6.28)), HYD['annabelle'] if (int(q / 4.1) + back) % 2 == 0 else HYD['endless']]); nD += 1
out['barrier'] = BAR
print('north hydrangeas', nD)

# hedge along the complex boundary next to the strips (inside, 0.6 m)
for key in ('strip_main', 'strip_west'):
    L = S[key]; pts, _ = resample(L, 0.95)
    for (x, z) in pts:
        p = Point(x, z); q = bnd.exterior.interpolate(bnd.exterior.project(p)); dx, dz = q.x - x, q.y - z; dl = math.hypot(dx, dz)
        if dl > 7: continue
        hx, hz = q.x + dx / dl * 0.55, q.y + dz / dl * 0.55
        PL['hedge'].append([R2(hx), R2(hz), R2(rng.uniform(.92, 1.06)), R2(math.atan2(dx / dl, dz / dl))])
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

# ---- street furniture (places are assumed; L-101 marks only the play area and paths)
pr = {'play': [], 'pergola': [], 'bench': [], 'lamp': []}
pc = np.array([p for l in S['play'] for p in l]).mean(0); pr['play'].append([R2(pc[0]), R2(pc[1]), .9])
hard = bnd.buffer(-1.0).difference(_u0([Polygon(p).buffer(.4) for k in ('soil', 'deck', 'ground', 'shrubs') for p in S[k]] + [Polygon(b['p']).buffer(1.6) for b in S['buildings']]))
edge = hard.buffer(-.55); last = []
for g_ in (edge.geoms if edge.geom_type == 'MultiPolygon' else [edge]):
    for ring_ in [g_.exterior, *g_.interiors]:
        for q in np.arange(2, ring_.length, 1.5):
            p = ring_.interpolate(q); b_ = ring_.interpolate((q + .5) % ring_.length)
            if hard.exterior.distance(p) > 40 if hard.geom_type == 'Polygon' else False: continue
            if min([math.hypot(p.x - x, p.y - z) for x, z in last] or [99]) < 15 or np.min(np.hypot(TPt[:, 0] - p.x, TPt[:, 1] - p.y)) < 1.0 or math.hypot(p.x - pc[0], p.y - pc[1]) < 8: continue
            last.append((p.x, p.y)); pr['lamp'].append([R2(p.x), R2(p.y), R2(math.atan2(-(b_.y - p.y), b_.x - p.x) + math.pi / 2)])
for ang, rad in ((2.5, 9.2), (3.2, 9.6), (.35, 8.8)):
    x, z = pc[0] + math.cos(ang) * rad, pc[1] + math.sin(ang) * rad
    if bnd.contains(Point(x, z)) and not any(p.contains(Point(x, z)) for p in BX): pr['bench'].append([R2(x), R2(z), R2(math.atan2(pc[0] - x, pc[1] - z) + math.pi)])
out['props'] = pr
print('lamps', len(pr['lamp']), 'benches', len(pr['bench']))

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
out['views']['gate'] = {'eye': [343.0, 93.5], 'look': [320.0, 78.0]}      # on the entrance road, looking into the complex
# forest on the hill outside the boundary (height > 40 m), 5 m jittered grid
fo = []
bb = bnd.buffer(6); NBU = _u0([Polygon(p).buffer(7) for p in S['neighbors']] + [Polygon(off_line_).buffer(1) for off_line_ in [[off_pt(S[k], i, o)[0] for i in range(0, len(S[k]), 6) for o in (0,)] + [off_pt(S[k], i, -6)[0] for i in range(len(S[k]) - 1, 0, -6)] for k in ('strip_main', 'strip_west')]] + [LineString(p).buffer(4) for p in S['roads_out'] if len(p) > 1])
for z in np.arange(G['z0'] + 3, G['z0'] + G['h'] - 3, 5.0):
    for x in np.arange(G['x0'] + 3, G['x0'] + G['w'] - 3, 5.0):
        X, Z = x + rng.uniform(-2, 2), z + rng.uniform(-2, 2)
        if bb.contains(Point(X, Z)) or NBU.contains(Point(X, Z)): continue
        if hgt(X, Z) < 40 and rng.random() > (.30 if Z < 120 and X < 330 else .10): continue
        fo.append([R2(X), R2(Z), R2(rng.uniform(2.2, 3.4)), int(rng.random() < 0.38)])
out['forest'] = fo

import base64
out['hb64'] = base64.b64encode(open(D + 'height.bin', 'rb').read()).decode()
json.dump(out, open(W + 'scene.json', 'w'), ensure_ascii=False, separators=(',', ':'))

# collision mask 0.5 m
RES = 0.5; MW = int(G['w'] / RES); MH = int(G['h'] / RES)
im = Image.new('L', (MW, MH), 0); dr = ImageDraw.Draw(im)
T = lambda p: [((x - G['x0']) / RES, (z - G['z0']) / RES) for x, z in p]
for b in S['buildings']: dr.polygon(T(list(Polygon(b['p']).buffer(0.35).exterior.coords)), fill=255)
for nb in S['neighbors']: dr.polygon(T(list(Polygon(nb).buffer(0.35).exterior.coords)), fill=255)
for key in ('wall_main', 'wall_west'):
    dr.line(T([(x, z) for x, z, g, t in S[key]]), fill=255, width=2)
dr.line(T([(q[0], q[1]) for q in gw]), fill=255, width=2)
im.save(W + 'block.png', optimize=True)
print({k: len(v) for k, v in PL.items()}, 'shrubs', len(sh), 'walls', len(walls), 'fence', [len(f) for f in fence])
print('zones', [(z['id'], z['eye']) for z in zones]); print('labels', [l['t'] for l in lab])
import os
for f in sorted(os.listdir(W)): print(f, os.path.getsize(W + f))
