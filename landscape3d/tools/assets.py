"""Blender: plant and prop models for the walkthrough -> ../plants.json
Plants carry sprite cards (see atlas.py) on modelled branches. Sizes are metres; y is up in the output.
Vertex colour: R = shade (depth inside the crown), G = random per card (flower / autumn mask), B = kind
  255 leaf card (sprite chosen per plant), 128 twig card, 0 solid (stems, dark inner core)
Names end in 0 (near), 1 (far) or 2 (hill forest). prop_* meshes use true colours instead.
usage: BLENDER_PY_SITE=<folder with numpy> blender -b --python assets.py -- ../plants.json"""
import os, sys
if os.environ.get('BLENDER_PY_SITE'): sys.path.insert(0, os.environ['BLENDER_PY_SITE'])
import bpy, bmesh, math, random, json, base64
import numpy as np
from mathutils import Vector, noise

OUT = sys.argv[sys.argv.index('--') + 1]
rnd = random.Random(7); U = rnd.uniform
bpy.ops.wm.read_factory_settings(use_empty=True)
UP = Vector((0, 0, 1)); TAU = 2 * math.pi
RES = {}
b64 = lambda a: base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()


class MB:
    def __init__(s): s.v, s.f, s.c, s.n, s.t = [], [], [], [], []

    def add(s, verts, faces, cols, norms=None, uvs=None):
        o = len(s.v); s.v += verts; s.f += [tuple(i + o for i in fc) for fc in faces]
        s.c += cols if isinstance(cols, list) else [cols] * len(verts)
        s.n += norms if norms else [None] * len(verts); s.t += uvs if uvs else [(0.5, 0.5)] * len(verts)

    def make(s, name):
        """triangulate and average normals in Blender, then store quantised arrays"""
        me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in s.v], [], s.f); me.update()
        me.calc_loop_triangles(); tri = np.array([t.vertices[:] for t in me.loop_triangles], np.uint32)
        N = np.array([tuple(n) if n is not None else tuple(v.normal) for v, n in zip(me.vertices, s.n)], np.float32)
        P = np.array([tuple(v) for v in s.v], np.float32); T = np.clip(np.array(s.t, np.float32), -32, 32); C = np.clip(np.array(s.c, np.float32), 0, 1)
        P = np.c_[P[:, 0], P[:, 2], -P[:, 1]]; N = np.c_[N[:, 0], N[:, 2], -N[:, 1]]; N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-6)
        k = float(np.abs(P).max()) / 32000; big = len(P) > 65535
        RES[name] = {'k': k, 'p': b64(np.round(P / k).astype(np.int16)), 'n': b64(np.round(N * 127).astype(np.int8)), 'c': b64(np.round(C * 255).astype(np.uint8)),
                     't': b64(np.round(T * 1000).astype(np.int16)), 'i': b64(tri.ravel().astype(np.uint32 if big else np.uint16)), 'i32': big, 'v': len(P)}
        bpy.data.meshes.remove(me); print('%-16s %6d verts %6d tris' % (name, len(P), len(tri)))


def basis(d, ref=UP):
    d = d.normalized(); s = d.cross(ref)
    if s.length < 1e-3: s = d.cross(Vector((1, 0, 0)))
    s.normalize(); return d, s, s.cross(d).normalized()


def tube(mb, pts, radii, shade=(0.8, 0.8), sides=5, vscale=1.0, kind=0.0, cap=False):
    n = len(pts); V, C, N, T = [], [], [], []; ln = 0.0; s = None
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
        if i: ln += (pts[i] - pts[i - 1]).length
        s = (s - t * s.dot(t)) if s else t.cross(Vector((1, 0, 0)) if abs(t.x) < .9 else Vector((0, 1, 0)))
        s.normalize(); b = t.cross(s); sh = shade[i] if len(shade) == n and n != 2 else shade[0] + (shade[-1] - shade[0]) * i / max(1, n - 1)
        for k in range(sides + 1):
            a = TAU * k / sides; q = s * math.cos(a) + b * math.sin(a); V.append(p + q * radii[i]); N.append(q); C.append((sh, .5, kind)); T.append((k / sides, ln * vscale))
    w = sides + 1; F = [(i * w + k, i * w + k + 1, (i + 1) * w + k + 1, (i + 1) * w + k) for i in range(n - 1) for k in range(sides)]
    if cap: F.append(tuple((n - 1) * w + k for k in range(sides)))
    mb.add(V, F, C, N, T)


def card(mb, p, d, L, W, nrm, shade, g=None, kind=1.0, up=None, bend=0.0, seg=1, roll=None, shade0=None):
    """sprite card: attached at p, pointing along d; nrm = shading normal shared by the card"""
    d = d.normalized(); up = up or Vector((U(-1, 1), U(-1, 1), U(-1, 1))); s = d.cross(up)
    if s.length < 1e-3: s = d.cross(UP + Vector((.1, .2, 0)))
    s.normalize(); n = s.cross(d); g = U(0.002, 0.985) if g is None else g; V, C, T, N = [], [], [], []
    s0 = shade if shade0 is None else shade0
    for i in range(seg + 1):
        t = i / seg; c = p + d * (L * t) - n * (bend * L * t * t)
        for q in (-.5, .5): V.append(c + s * (q * W)); T.append((q + .5, t)); C.append((s0 + (shade - s0) * t, g, kind)); N.append((nrm + s * q * .5).normalized())
    mb.add(V, [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(seg)], C, N, T)


_ico = {}
def ico(sub):
    if sub not in _ico:
        bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0); _ico[sub] = ([v.co.copy() for v in bm.verts], [tuple(v.index for v in f.verts) for f in bm.faces]); bm.free()
    return _ico[sub]


def blob(mb, c, r, sz=1.0, sub=2, amp=.2, freq=2.5, shade=(.2, .5), flat=None, kind=0.0):
    vs, fs = ico(sub); V, C = [], []; o = Vector((U(0, 99), U(0, 99), 0))
    for v in vs:
        k = 1 + amp * noise.noise(v * freq + o); p = c + Vector((v.x * r * k, v.y * r * k, v.z * r * sz * k))
        if flat is not None: p.z = max(p.z, flat)
        V.append(p); C.append((shade[0] + (shade[1] - shade[0]) * (v.z * .5 + .5), .995, kind))
    mb.add(V, fs, C, [v.normalized() for v in vs])


# ------------------------------------------------------------------ branching by space colonisation
def grow(trunk, inside, bounds, n_attr, step, kill, reach, up=0.12, seed=0, wander=0.25):
    """trunk: list of seed points (bottom->top) or several stems; returns nodes, parent index, radius"""
    rng = np.random.default_rng(seed); lo, hi = np.array(bounds, float); A = []
    while len(A) < n_attr:
        q = rng.uniform(lo, hi)
        if inside(q): A.append(q)
    A = np.array(A); nodes, par = [], []
    for stem in trunk:
        last = -1 if not nodes else None
        for i, p in enumerate(stem): nodes.append(np.array(p, float)); par.append(len(nodes) - 2 if i else (-1)); last = 0
    for _ in range(140):
        P = np.array(nodes); D = np.linalg.norm(A[:, None] - P[None], axis=2); near = D.argmin(1); dm = D[np.arange(len(A)), near]; A2 = dm < reach
        if not A2.any(): break
        new = []
        for i in np.unique(near[A2]):
            v = A[A2 & (near == i)] - P[i]; v = (v / np.linalg.norm(v, axis=1, keepdims=True)).sum(0); v = v / (np.linalg.norm(v) + 1e-9) + np.array([0, 0, up]) + rng.normal(0, wander, 3); v /= np.linalg.norm(v); new.append((i, P[i] + v * step))
        for i, q in new: nodes.append(q); par.append(int(i))
        P = np.array(nodes); D = np.linalg.norm(A[:, None] - P[None], axis=2).min(1); A = A[D > kill]
        if not len(A): break
    P = np.array(nodes); n = len(P); kids = [[] for _ in range(n)]
    for i, q in enumerate(par):
        if q >= 0: kids[q].append(i)
    return P, par, kids


def radii(P, par, kids, tip, r0, power=2.4):
    """pipe model: a branch carries the sum of what it feeds"""
    n = len(P); R = np.zeros(n); order = []; st = [i for i in range(n) if par[i] < 0]
    while st: i = st.pop(); order.append(i); st += kids[i]
    for i in reversed(order): R[i] = tip if not kids[i] else sum(R[k] ** power for k in kids[i]) ** (1 / power)
    m = max(R[i] for i in range(n) if par[i] < 0); return tip * .6 + (R - tip) / max(1e-6, m - tip) * (r0 - tip * .6)


def tubes(mb, P, par, kids, R, rmin, root_flare=1.35, sides=(9, 6, 4, 3), shade=lambda p: .8, skip=1):
    done = set(); starts = [i for i in range(len(P)) if par[i] < 0]
    while starts:
        i = starts.pop(); chain = [par[i]] if par[i] >= 0 else []; base = par[i] < 0
        while i is not None and R[i] >= rmin and i not in done:
            done.add(i); chain.append(i); ks = sorted(kids[i], key=lambda k: -R[k]); starts += ks[1:]; i = ks[0] if ks else None
        if len(chain) < 2: continue
        rr = [R[c] for c in chain]
        if not base: rr[0] = min(rr[0], rr[1] * 1.15)
        if skip > 1 and len(chain) > 4: keep = sorted(set(range(0, len(chain), skip)) | {len(chain) - 1}); chain = [chain[k] for k in keep]; rr = [rr[k] for k in keep]
        pts = [Vector(P[c]) for c in chain]; m = max(rr); sd = sides[0] if m > .06 else sides[1] if m > .03 else sides[2] if m > .012 else sides[3]
        if base and root_flare > 1: q = pts[0].lerp(pts[1], .35); pts.insert(1, q); rr.insert(1, rr[0]); rr[0] *= root_flare
        tube(mb, pts, rr, [shade(p) for p in pts], sd, 1 / .8)


def deciduous(name, r, H, base, r0, inside, stems=None, attr=300, cards=(400, 120), size=(.78, 1.25), twigs=60, up=.12, seed=1, droop=.0, step=None, squash=1.0):
    """r crown radius, H height, base = crown base height"""
    rnd.seed(name); step = step or max(.16, r * .11); cz = (base + H) / 2; hz = (H - base) / 2
    if stems is None:
        k = max(4, int((base + hz * .5) / step)); wob = [Vector((noise.noise(Vector((i * .35, seed, 0))) * .10, noise.noise(Vector((i * .35, seed, 9))) * .10, 0)) for i in range(k + 1)]
        stems = [[tuple(wob[i] - wob[0] + Vector((0, 0, (base + hz * .5) * i / k))) for i in range(k + 1)]]
    P, par, kids = grow(stems, inside, [(-r, -r, base), (r, r, H)], attr, step, step * 1.5, max(r * 1.1, 1.2), up, seed)
    R = radii(P, par, kids, .006, r0); tr = MB(); cr = MB(); t1 = MB(); c1 = MB()
    depth = lambda p: min(1.0, math.sqrt((p[0] / r) ** 2 + (p[1] / r) ** 2 + ((p[2] - cz) / hz) ** 2))
    bark = lambda p: .55 + .35 * min(1, max(0, 1 - (p.z - base * .6) / (H * .7)))
    tubes(tr, P, par, kids, R, .007, shade=bark); tubes(t1, P, par, kids, R, .026, sides=(5, 4, 3, 3), shade=bark, skip=3)
    tips = [i for i in range(len(P)) if len(kids[i]) == 0 or (R[i] < .014 and P[i][2] > base)]
    def shd(p, up_):
        dd = depth(p); return max(.12, min(1, .16 + .52 * dd ** 1.8 + .34 * ((p[2] - base) / (H - base)) + .06 * up_))
    def crown(mb, n, S, nb):
        for k in range(n):
            i = tips[k % len(tips)] if k < len(tips) * 3 else rnd.choice(tips); p = Vector(P[i]); q = Vector(P[par[i]]) if par[i] >= 0 else p - UP; ax = (p - q).normalized()
            out = Vector((p.x / r / r, p.y / r / r, (p.z - cz) / hz / hz)); out = out.normalized() if out.length > 1e-3 else UP
            d = (ax * .7 + out * .75 + Vector((U(-1, 1), U(-1, 1), U(-.9, .7) - droop)) * .75).normalized(); L = S * U(.75, 1.2); a = p + Vector((U(-1, 1), U(-1, 1), U(-1, 1))) * S * .16 - d * L * .28
            nn = (out * .95 + UP * .45 + Vector((U(-1, 1), U(-1, 1), U(-1, 1))) * .28).normalized(); c = a + d * L * .5; card(mb, a, d, L, L * U(.9, 1.05), nn, shd(c, nn.z), up=(out + Vector((U(-1, 1), U(-1, 1), U(-1, 1))) * .75), shade0=shd(c, nn.z) * .82)
    crown(cr, cards[0], size[0], 3); crown(c1, cards[1], size[1], 1)
    for k in range(twigs):
        i = tips[(k * 7) % len(tips)]; p = Vector(P[i]); q = Vector(P[par[i]]); d = (p - q).normalized() + Vector((U(-.5, .5), U(-.5, .5), U(-.1, .6))); L = size[0] * U(1.0, 1.35)
        card(cr, p - d.normalized() * .08, d, L, L, UP, .8, kind=.5)
        if k % 3 == 0: card(c1, p - d.normalized() * .1, d, L * 1.5, L * 1.5, UP, .8, kind=.5)
    tr.make('trunk_%s0' % name); cr.make('crown_%s0' % name); t1.make('trunk_%s1' % name); c1.make('crown_%s1' % name)


def ell(r, base, H, pw=2.0, shape=None):
    cz = (base + H) / 2; hz = (H - base) / 2
    return lambda q: (abs(math.hypot(q[0], q[1]) / (r * (shape((q[2] - base) / (H - base)) if shape else 1) + 1e-6)) ** pw + abs((q[2] - cz) / hz) ** pw) < 1


deciduous('round', 1.6, 4.8, 1.35, .075, ell(1.6, 1.35, 4.8), seed=3, attr=260, cards=(330, 100), size=(.72, 1.15))
deciduous('spread', 2.2, 4.5, 1.15, .085, ell(2.2, 1.15, 4.5, 2.2, lambda t: .75 + .3 * math.sin(math.pi * min(1, t * 1.1))), seed=5, attr=330, cards=(400, 115), size=(.78, 1.3), up=.02)
deciduous('vase', 2.8, 7.0, 1.9, .135, ell(2.8, 1.9, 7.0, 2.3, lambda t: .38 + .7 * t ** .7), seed=8, attr=380, cards=(520, 150), size=(.95, 1.55), up=.16)
deciduous('oval', 1.75, 5.6, 1.4, .085, ell(1.75, 1.4, 5.6, 2.1), seed=11, attr=300, cards=(380, 110), size=(.76, 1.25), up=.2)
deciduous('slim', 1.8, 7.2, 1.5, .095, ell(1.8, 1.5, 7.2, 2.0, lambda t: 1.08 - .62 * t), seed=13, attr=320, cards=(400, 120), size=(.78, 1.3), up=.22)
st = []
for k in range(4): a = k * TAU / 4 + .4; st.append([(math.cos(a) * (.07 + .16 * i * .5), math.sin(a) * (.07 + .16 * i * .5), .33 * i) for i in range(6)])
deciduous('multi', 2.1, 4.4, 1.1, .06, ell(2.1, 1.1, 4.4, 2.1, lambda t: .7 + .35 * t), stems=st, seed=17, attr=300, cards=(370, 110), size=(.74, 1.2))


# ------------------------------------------------------------------ conifers
def conifer(name, H, R, tiers, per, size, base=.25, droopk=.25, prof=.9, far=(9, 6, 1.35), core=.5):
    rnd.seed(name)
    for lod, (T, K, S) in enumerate(((tiers, per, 1.0), far)):
        tr = MB(); cr = MB(); tube(tr, [Vector((0, 0, 0)), Vector((0, 0, .15)), Vector((0, 0, H * .5)), Vector((0, 0, H * .97))], [.12, .085, .05, .012], (.6, .6, .5, .5), 8 if lod == 0 else 4, 1.2)
        rf = lambda t: R * (1 - t) ** prof * (1 if t > .06 else .82) + .05
        vs = [(rf(i / 7) * core, base + (H - base) * i / 7) for i in range(8)]; n = 9; V = [Vector((math.cos(TAU * k / n) * a, math.sin(TAU * k / n) * a, z)) for a, z in vs for k in range(n)]
        cr.add(V, [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(7) for k in range(n)], (.10, .995, 0.0))
        for i in range(T):
            t = i / (T - 1) * .97; z = base + (H - base) * t; r = rf(t); m = max(3, int(round(K * (1 - .62 * t)))); off = U(0, 6.28)
            for k in range(m):
                a = off + TAU * (k + U(-.22, .22)) / m; o = Vector((math.cos(a), math.sin(a), 0)); L = (r * U(.72, 1.0) + .16) * S ** .4; rise = .55 * t + .1 - droopk * (1 - t)
                d = (o + UP * (rise + U(-.16, .16))).normalized(); p = Vector((0, 0, z + U(-.06, .06))) + o * max(0, r - L) * .8; W = L * U(.72, .9) * (1.35 if lod else 1) if L > .5 else L * 1.1
                sh = min(1, .40 + .38 * t + .12 * U(0, 1)); nn = (o * .85 + UP * .65).normalized(); card(cr, p, d, L, W, nn, sh, g=U(.002, .98), up=UP + Vector((U(-.35, .35), U(-.35, .35), 0)), bend=.12, seg=2 if lod == 0 else 1, shade0=.2)
                if lod == 0 and L > .45: card(cr, p + o * L * .35, (d + Vector((U(-.25, .25), U(-.25, .25), -.32))).normalized(), L * .72, W * .72, nn, sh * .8, g=U(.002, .98), up=o.cross(UP) + UP * U(-.4, .4), shade0=.2)
        card(cr, Vector((0, 0, H - .55)), UP, .7, .42, UP, 1, g=.5, up=Vector((1, 0, 0))); card(cr, Vector((0, 0, H - .55)), UP, .7, .42, UP, 1, g=.5, up=Vector((0, 1, 0)))
        tr.make('trunk_%s%d' % (name, lod)); cr.make('crown_%s%d' % (name, lod))


conifer('cone', 4.6, 1.12, 25, 15, 1, core=.30)
conifer('yew', 3.0, 1.05, 15, 15, 1, base=.05, droopk=-.25, prof=.62, far=(8, 8, 1.3), core=.62)

# Korean red pine: bent trunk, flat cloud pads
rnd.seed('pine'); T = [Vector(p) for p in ((0, 0, 0), (.10, .03, .9), (.34, .10, 2.1), (.30, .28, 3.4), (.02, .30, 4.7), (.10, .08, 6.0), (.28, .02, 7.0), (.25, .05, 7.9))]
def spl(P, n):
    out = []
    for i in range(len(P) - 1):
        a, b, c, d = P[max(0, i - 1)], P[i], P[i + 1], P[min(len(P) - 1, i + 2)]
        for k in range(n): t = k / n; out.append(.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return out + [P[-1]]
TS = spl(T, 4); tr = MB(); t1 = MB(); cr = MB(); c1 = MB(); NT = len(TS)
tube(tr, TS, [.19 * (1 - .8 * i / NT) * (1.3 if i == 0 else 1) for i in range(NT)], (.75, 1.0), 9, 1.1); tube(t1, TS[::4] + [TS[-1]], [.17 * (1 - .8 * i / 8) for i in range(len(TS[::4]) + 1)], (.75, 1.0), 5, 1.1)
pads = [(4.3, 1.75, .2, .85), (4.7, 1.9, 2.5, .8), (5.3, 1.6, 4.3, .85), (5.9, 1.55, 1.2, .8), (6.3, 1.5, 3.3, .8), (6.8, 1.15, 5.3, .75), (7.2, 1.0, 2.0, .7), (7.6, .75, 4.0, .7), (8.0, .15, 0, .95)]
for z, out_, a, pr in pads:
    b = min(TS, key=lambda q: abs(q.z - (z - .75))); c = Vector((b.x + math.cos(a) * out_, b.y + math.sin(a) * out_, z)); mid = b.lerp(c, .55) + Vector((U(-.1, .1), U(-.1, .1), -.12 + U(0, .15)))
    pts = spl([b, mid, c], 3); tube(tr, pts, [.062 * (1 - .75 * i / 7) for i in range(7)], (.8, .7), 5, 1.2); tube(t1, [b, mid, c], [.055, .04, .015], (.8, .7), 3)
    for j in range(5): q = pts[3 + j % 3]; e = c + Vector((math.cos(j * 1.3) * pr * .7, math.sin(j * 1.3) * pr * .7, U(-.05, .15))); tube(tr, [q, q.lerp(e, .5) - UP * .04, e], [.022, .015, .007], (.7, .6), 3)
    blob(cr, c + UP * .02, pr * .62, .28, 1, .25, 2, (.12, .3)); blob(c1, c, pr * .7, .32, 1, .25, 2, (.15, .4))
    for mb, n, S in ((cr, 46, .56), (c1, 15, .95)):
        for k in range(n):
            q = math.sqrt((k + .5) / n); an = k * 2.4; v = Vector((math.cos(an) * q, math.sin(an) * q, 0)); p = c + Vector((v.x * pr, v.y * pr, .26 * (1 - q * q) * pr / .8 - .12 + U(-.05, .05)))
            d = (v * .9 + UP * U(.5, 1.0) + Vector((U(-.3, .3), U(-.3, .3), 0))).normalized(); card(mb, p - d * S * .25, d, S * U(.8, 1.1), S * U(.85, 1.1), (v * .55 + UP).normalized(), .55 + .4 * (1 - q * q) + U(-.05, .1), up=v.cross(UP) + Vector((U(-1, 1), U(-1, 1), U(-1, 1))) * .8, shade0=.3)
for m, n in ((tr, 'trunk_pine0'), (cr, 'crown_pine0'), (t1, 'trunk_pine1'), (c1, 'crown_pine1')): m.make(n)

# hill forest: light crowns only seen from outside
for nm, r, H, n, S in (('hill', 2.7, 6.6, 46, 2.1),):
    rnd.seed(nm); cr = MB(); tube(cr, [Vector((0, 0, 0)), Vector((.05, .05, 2.2)), Vector((0, .1, 4.6))], [.16, .12, .05], (.35, .35), 4)
    for k in range(3): a = k * 2.1; tube(cr, [Vector((.04, .05, 2.0)), Vector((math.cos(a) * 1.4, math.sin(a) * 1.4, 4.4))], [.08, .03], (.35, .35), 3)
    blob(cr, Vector((0, 0, 4.3)), r * .66, .72, 1, .3, 1.7, (.12, .36), kind=0)
    for k in range(n):
        v = Vector((U(-1, 1), U(-1, 1), U(-.75, 1)))
        while v.length > 1 or v.length < .2: v = Vector((U(-1, 1), U(-1, 1), U(-.75, 1)))
        v = v.normalized() * U(.72, .95); p = Vector((v.x * r, v.y * r, 4.3 + v.z * 2.2)); d = (v + Vector((U(-.8, .8), U(-.8, .8), U(-.6, .5)))).normalized(); card(cr, p - d * S * .4, d, S, S, (v + UP * .4).normalized(), min(1, .42 + .5 * (v.z * .5 + .5)), up=v + Vector((U(-.6, .6), U(-.6, .6), U(-.6, .6))), shade0=.4)
    for k in range(12): a = U(0, TAU); d = Vector((math.cos(a) * .7, math.sin(a) * .7, U(.5, 1.3))); card(cr, Vector((0, 0, 3.4)) + d * U(.2, .9), d, 2.6, 2.6, UP, .8, kind=.5)
    cr.make('crown_hill2')

# ------------------------------------------------------------------ shrubs
def mound(name, r, h, cores, lods, bottom=.02, twigs=0, box=None):
    for lod, (n, S) in enumerate(lods):
        rnd.seed(name + str(lod)); cr = MB()
        blob(cr, Vector((0, 0, h * .42)), r * cores, h / r * .52, 2 if lod == 0 else 1, .16, 2.4, (.1, .38), flat=.0)
        for k in range(n):
            y = (k + .5) / n; an = k * 2.39996; rr = math.sqrt(max(0, 1 - y * y)); v = Vector((math.cos(an) * rr, math.sin(an) * rr, y)); e = U(.78, .98); p = Vector((v.x * r * e, v.y * r * e, max(bottom, v.z * h * e - .02)))
            d = (v + Vector((U(-.6, .6), U(-.6, .6), U(-.1, .7)))).normalized(); card(cr, p - d * S * .5, d, S * U(.8, 1.15), S * U(.85, 1.1), (v * .9 + UP * .4 + Vector((U(-1, 1), U(-1, 1), U(-1, 1))) * .2).normalized(), min(1, .34 + .62 * v.z ** .8 + U(-.08, .08)), up=v + Vector((U(-1, 1), U(-1, 1), U(-1, 1))) * .7, shade0=.2 + .3 * v.z)
        for k in range(twigs if lod == 0 else twigs // 3): a = U(0, TAU); d = Vector((math.cos(a) * U(.1, .8), math.sin(a) * U(.1, .8), 1)); card(cr, Vector((math.cos(a) * r * .2, math.sin(a) * r * .2, -.05)), d, h * U(.9, 1.15), h * U(.8, 1.1), UP, .8, kind=.5)
        cr.make(name + str(lod))


mound('shrub', 1.0, .95, .78, ((150, .42), (38, .8)), twigs=12)
mound('boxwood', .34, .62, .86, ((150, .15), (34, .30)))
# clipped hedge, one metre long, running along x
for lod, (n, S) in enumerate(((210, .26), (46, .5))):
    rnd.seed('hedge' + str(lod)); cr = MB(); lx, ly, lz = .56, .33, 1.0
    V = [Vector((x * lx, y * ly * .8, z * lz * .92)) for z in (0, 1) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; cr.add(V, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7)], [(.12, .995, 0)] * 4 + [(.3, .995, 0)] * 4)
    for k in range(n):
        f = rnd.choice((0, 0, 0, 1, 1, 1, 2, 2)); x = U(-lx, lx)
        if f == 2: p = Vector((x, U(-ly, ly), lz)); v = UP
        else: p = Vector((x, ly * (1 if f else -1), lz * U(.05, .98))); v = Vector((0, 1 if f else -1, 0))
        d = (v * .8 + UP * .5 + Vector((U(-.8, .8), U(-.4, .4), U(-.4, .6)))).normalized(); card(cr, p - d * S * .55, d, S, S * U(.85, 1.05), (v + UP * .35 + Vector((U(-1, 1), U(-1, 1), U(-1, 1))) * .25).normalized(), min(1, .32 + .6 * p.z / lz + U(-.08, .08)), up=v + Vector((U(-1, 1), U(-1, 1), U(-1, 1))) * .7, shade0=.2 + .35 * p.z / lz)
    cr.make('hedge' + str(lod))

# ------------------------------------------------------------------ black bamboo (오죽): jointed culms + drooping sprays
rnd.seed('bamboo'); c0 = MB(); c1 = MB(); l0 = MB(); l1 = MB()
for i in range(7):
    a = i * 2.4 + U(-.3, .3); rr = .10 + .42 * math.sqrt((i + .3) / 7); b = Vector((math.cos(a) * rr, math.sin(a) * rr * .8, 0)); Ht = U(3.3, 4.5); r = U(.0125, .019); ld = Vector((math.cos(a + U(-.8, .8)), math.sin(a + U(-.8, .8)), 0)) * U(.05, .22)
    at = lambda t: b + UP * (Ht * t) + ld * (t ** 2.6) * Ht * .55
    z = 0.0; pts, rad, sh = [], [], []; k = 0; nodes = []
    while z < Ht - .1:
        t = z / Ht; q = r * (1 - .72 * t ** 1.5); s0 = .62 + .3 * t
        pts += [at(t), at(min(1, t + .014 / Ht)), at(min(1, t + .03 / Ht))]; rad += [q * .97, q * 1.28, q]; sh += [s0 * .8, 1.0, s0]; nodes.append(t); z += .17 + .11 * math.sin(min(1, k / 9) * 1.57) + U(-.01, .01); k += 1
    pts.append(at(1)); rad.append(.002); sh.append(.9); tube(c0, pts, rad, sh, 6, 1); tube(c1, [at(t) for t in (0, .35, .7, 1)], [r * 1.15, r, r * .7, .002], (.75, .75, .85, .9), 3, 1)
    for j, t in enumerate(nodes):
        if t < .26: continue
        for m in range(3 if t < .9 else 4):
            an = j * 2.7 + m * 2.1 + U(-.4, .4); o = Vector((math.cos(an), math.sin(an), 0)); L = (.52 - .20 * t) * U(.85, 1.2); d = (o + UP * U(.0, .7)).normalized(); p = at(t); sh_ = .40 + .5 * t + U(-.08, .1)
            card(l0, p, d, L, L * U(.8, 1.0), (o * .6 + UP * .75).normalized(), sh_, up=UP + Vector((U(-.7, .7), U(-.7, .7), 0)), bend=.28, seg=2)
            if (j + m) % 4 == 0: card(l1, p, d, L * 1.75, L * 1.7, (o * .6 + UP * .75).normalized(), sh_, up=UP + Vector((U(-.7, .7), U(-.7, .7), 0)), bend=.2)
for m, n in ((c0, 'culm0'), (c1, 'culm1'), (l0, 'bamboo0'), (l1, 'bamboo1')): m.make(n)


# ------------------------------------------------------------------ hydrangeas: stems, big paired leaves, flower heads by variety
def hyd_leaves(name, r, h, stems, pairs, L0, lod1):
    rnd.seed(name); lf = MB(); l1 = MB(); stm = MB(); tips = []
    for k in range(stems):
        q = math.sqrt((k + .5) / stems); a = k * 2.39996; v = Vector((math.cos(a), math.sin(a), 0)); top = Vector((v.x * r * q, v.y * r * q, h * (1 - .30 * q * q) * U(.94, 1.04))); b = v * (.05 + .10 * q); mid = b.lerp(top, .5) + v * r * q * .12
        P = [b, mid, top]; tube(stm, P, [.008, .006, .004], (.5, .9), 4); tips.append((top, v * q))
        for j in range(pairs):
            t = .30 + .66 * j / (pairs - 1); p = (b.lerp(mid, t * 2) if t < .5 else mid.lerp(top, t * 2 - 1)); ph = a + j * 1.5708
            for sd in (0, math.pi):
                o = Vector((math.cos(ph + sd), math.sin(ph + sd), 0)); L = L0 * U(.82, 1.15) * (1 - .25 * max(0, t - .75)); d = (o + UP * U(.05, .45)).normalized(); w = p + o * L * .5; dp = min(1, math.hypot(w.x, w.y) / r)
                sh = min(1, .22 + .42 * dp ** 1.6 * (.4 + .6 * t) + .36 * t ** 1.5 + U(-.05, .05)); card(lf, p, d, L, L * 1.02, (UP * .9 + o * .45 + v * q * .3).normalized(), sh, up=UP, bend=U(.18, .42), seg=2, shade0=sh * .7)
    blob(lf, Vector((0, 0, h * .40)), r * .66, h / r * .52, 1, .15, 3, (.06, .22), flat=0)
    blob(l1, Vector((0, 0, h * .42)), r * .74, h / r * .55, 1, .15, 3, (.12, .34), flat=0)
    for k in range(lod1):
        y = (k + .5) / lod1; a = k * 2.39996; rr = math.sqrt(1 - y * y); v = Vector((math.cos(a) * rr, math.sin(a) * rr, y)); p = Vector((v.x * r * .8, v.y * r * .8, v.z * h * .9)); o = Vector((math.cos(a), math.sin(a), .35 + y * .4)).normalized(); card(l1, p - o * L0 * .4, o, L0 * 1.75, L0 * 1.6, (UP * .7 + v * .6).normalized(), .36 + .55 * y, up=UP, bend=.3, shade0=.25)
    lf.make(name + '_leaf0'); l1.make(name + '_leaf1'); stm.make(name + '_stem0'); return tips


def dome(mb, c, R, n, r, flat=.84, sub=1):
    blob(mb, c, R * .9, flat, sub, 0, 1, (.32, .62)); g = 2.39996
    for k in range(n):
        y = 1 - 1.62 * (k + .5) / n; rr = math.sqrt(max(0, 1 - y * y)); v = Vector((math.cos(k * g) * rr, math.sin(k * g) * rr, y)); p = c + Vector((v.x * R, v.y * R, v.z * R * flat)) * U(.95, 1.04); nn = (v + Vector((U(-.3, .3), U(-.3, .3), U(-.2, .3)))).normalized()
        d = nn.cross(Vector((U(-1, 1), U(-1, 1), U(-1, 1)))).normalized(); s = r * U(.88, 1.12); card(mb, p - d * s, d, 2 * s, 2 * s, (v * .85 + UP * .2).normalized(), min(1, .62 + .38 * (y * .5 + .5) + U(-.07, .05)), up=nn)


def cross(mb, c, H, W, sh=.95):      # far flower head: two upright sprites and one lying flat
    for a in (0, 1.5708): d = Vector((math.cos(a), math.sin(a), 0)); card(mb, c - UP * H * .5, UP, H, W, (UP * .8 + d * .2).normalized(), sh, up=Vector((-d.y, d.x, 0)))
    card(mb, c - Vector((W * .42, 0, -H * .12)), Vector((1, 0, 0)), W * .84, W * .84, UP, 1, up=UP)


def flowers(name, tips, pick, make0, make1):
    rnd.seed(name); f0 = MB(); f1 = MB()
    for k, (t, v) in enumerate(tips):
        if k % pick[1] < pick[0]: make0(f0, t, v); make1(f1, t, v)
    f0.make(name + '0'); f1.make(name + '1')


tips = hyd_leaves('hyd', .52, .80, 17, 5, .165, 34)
flowers('anna', tips, (4, 5), lambda m, t, v: dome(m, t + UP * .07 + v * .05, U(.095, .125), 44, .030), lambda m, t, v: cross(m, t + UP * .06 + v * .05, .23, .24))
flowers('mop', tips, (3, 4), lambda m, t, v: dome(m, t + UP * .055 + v * .05, U(.075, .10), 30, .036, .88), lambda m, t, v: cross(m, t + UP * .05 + v * .05, .19, .20))
tips = hyd_leaves('pan', .60, 1.05, 16, 6, .135, 34)
def cone_(m, t, v):
    ax = (UP + v * .45 + Vector((U(-.15, .15), U(-.15, .15), 0))).normalized(); H = U(.21, .28); R = H * .36; _, s, b = basis(ax); n = 78; c0 = len(m.c)
    tube(m, [t, t + ax * H * .12, t + ax * H * .5, t + ax * H * .96], [R * .5, R * .86, R * .62, .006], (.5, .7), 8); m.c[c0:] = [(c[0], .995, 0.0) for c in m.c[c0:]]
    for k in range(n):
        y = (k + .5) / n; r = R * (1 - y) ** .66 * min(1, .55 + y * 5); o = s * math.cos(k * 2.4) + b * math.sin(k * 2.4); p = t + ax * (y * H) + o * r; nn = (o + ax * .45 + Vector((U(-.25, .25), U(-.25, .25), U(-.2, .2)))).normalized(); d = nn.cross(Vector((U(-1, 1), U(-1, 1), U(-1, 1)))).normalized(); q = .0245 * U(.85, 1.15); card(m, p - d * q, d, 2 * q, 2 * q, (o * .8 + UP * .35).normalized(), min(1, .66 + .3 * y + U(-.08, .06)), up=nn)
flowers('panc', tips, (4, 5), cone_, lambda m, t, v: cross(m, t + UP * .11 + v * .04, .29, .24))

# red-twig dogwood: fan of upright stems (coloured in winter) + leaves + flat flower clusters
rnd.seed('dog'); st = MB(); s1 = MB(); lf = MB(); l1 = MB(); fl = MB(); f1 = MB()
for k in range(24):
    a = k * 2.39996; q = math.sqrt((k + .5) / 24); v = Vector((math.cos(a), math.sin(a), 0)); top = v * .62 * q + UP * U(1.05, 1.5) * (1 - .2 * q); b = v * .10 * q; m = b.lerp(top, .5) + v * .07; P = [b, m, top]; tube(st, P, [.0085, .0065, .003], (.7, 1.0), 4)
    if k % 2 == 0: tube(s1, P, [.013, .010, .005], (.7, 1.0), 3)
    for j in range(2): e = m.lerp(top, .3 + .4 * j); tube(st, [e, e + (v * U(.3, .8) + Vector((U(-.6, .6), U(-.6, .6), 1))).normalized() * .30], [.004, .002], (.9, 1.0), 3)
    for j in range(6): t = .3 + .7 * j / 5; p = b.lerp(m, t * 2) if t < .5 else m.lerp(top, 2 * t - 1); o = (v * .7 + Vector((U(-1, 1), U(-1, 1), U(.1, .9)))).normalized(); card(lf, p - o * .05, o, .30, .28, (v * .6 + UP * .7).normalized(), min(1, .3 + .4 * t + .3 * q), shade0=.3)
    if k % 2 == 0:
        for j in range(2): t = .5 + .4 * j; p = b.lerp(top, t); o = (v + Vector((U(-1, 1), U(-1, 1), .6))).normalized(); card(l1, p - o * .1, o, .55, .52, (v * .6 + UP * .7).normalized(), .4 + .5 * t, shade0=.35)
    if k % 2: 
        for an in (0, 1.57): card(fl, top - UP * .03, UP, .15, .17, UP, 1, up=Vector((math.cos(an), math.sin(an), 0)))
        card(fl, top + Vector((-.07, 0, .06)), Vector((1, 0, 0)), .15, .15, UP, 1, up=UP); card(f1, top + Vector((-.09, 0, .05)), Vector((1, 0, .3)), .18, .18, UP, 1, up=UP)
for m, n in ((st, 'dog_stem0'), (s1, 'dog_stem1'), (lf, 'dog_leaf0'), (l1, 'dog_leaf1'), (fl, 'dog_flower0'), (f1, 'dog_flower1')): m.make(n)


def rose_heads(name, spots, R):
    rnd.seed(name); f0 = MB(); f1 = MB()
    for p, o in spots:
        o = (o + Vector((U(-.4, .4), U(-.4, .4), U(0, .5)))).normalized(); _, s, b = basis(o); q = R * U(.85, 1.15)
        for j, (k, z) in enumerate(((1.0, 0), (.62, .28))): d = (s * math.cos(j) + b * math.sin(j)); card(f0, p + o * q * z - d * q * k, d, 2 * q * k, 2 * q * k, (o * .7 + UP * .4).normalized(), 1 - .12 * j, up=o)
        card(f1, p - s * q * 1.15, s, 2.3 * q, 2.3 * q, (o * .7 + UP * .4).normalized(), 1, up=o)
    f0.make(name + '0'); f1.make(name + '1')


# shrub rose: lighter mound; climbing rose: a flat panel for the fence (1 m wide, 1.35 m high, along x)
rnd.seed('rs'); mound('rosebush', .46, .85, .55, ((95, .24), (26, .44)), twigs=8)
rose_heads('rosef', [(Vector((v.x * .46, v.y * .46, .12 + v.z * .78)), v) for v in [Vector((math.cos(k * 2.4) * math.sqrt(1 - y * y), math.sin(k * 2.4) * math.sqrt(1 - y * y), y)) for k, y in ((k, .25 + .75 * (k + .5) / 26) for k in range(26))]], .048)
for lod, (n, S) in enumerate(((105, .25), (28, .5))):
    rnd.seed('climb' + str(lod)); cr = MB()
    for k in range(5 if lod == 0 else 2): x = -.5 + (k + .5) / (5 if lod == 0 else 2); tube(cr, [Vector((x * .5, .03, 0)), Vector((x * .9, .05, .6)), Vector((x * 1.2 + U(-.2, .2), .03, 1.3))], [.010, .008, .004], (.5, .7), 4, kind=0)
    for k in range(n): p = Vector((U(-.52, .52), U(-.10, .16), .15 + 1.2 * U(0, 1) ** .75)); sd = 1 if p.y > .02 else -1; v = Vector((0, sd, 0)); d = Vector((U(-1, 1), sd * U(.2, .9), U(-.3, .9))).normalized(); card(cr, p - d * S * .45, d, S, S * .95, (v + UP * .4).normalized(), min(1, .4 + .5 * p.z / 1.35 + U(-.1, .1)), up=v + Vector((U(-.7, .7), U(-.7, .7), U(-.7, .7))), shade0=.3)
    cr.make('climb' + str(lod))
rnd.seed('cf'); rose_heads('climbf', [(Vector((U(-.5, .5), sd * .15, .3 + 1.02 * U(0, 1) ** .7)), Vector((0, sd, .2))) for sd in (1, 1, -1) for _ in range(15)], .052)


# ------------------------------------------------------------------ perennials, grasses, ground cover
def rosette(name, n, L, W, rise, r0, seg=2, lod=((1, 1.0), (.34, 1.7)), bend=.45):
    for i, (f, k) in enumerate(lod):
        rnd.seed(name); m = MB(); N = max(4, int(n * f))
        for j in range(N):
            a = j * 2.39996; q = (j + .5) / N; o = Vector((math.cos(a), math.sin(a), 0)); d = (o * (.35 + .75 * q) + UP * rise * (1.25 - .8 * q)).normalized(); l = L * U(.85, 1.12) * (k ** .5); card(m, o * r0 * q, d, l, W * l * (k if i else 1), (UP * .85 + o * .4).normalized(), .42 + .5 * (1 - q) + U(-.05, .08), up=UP, bend=bend * U(.6, 1.2), seg=seg if i == 0 else 1, shade0=.25)
        m.make(name + str(i))


rosette('hosta', 26, .30, .82, .85, .10)
rosette('ferny', 13, .36, .85, 1.0, .08, seg=2, bend=.22)
rosette('clump', 7, .36, 1.05, 2.4, .03, seg=1, bend=.12, lod=((1, 1.0), (.45, 1.25)))
rosette('fount', 11, 1.05, .72, 2.6, .06, seg=3, bend=.24, lod=((1, 1.0), (.45, 1.35)))
rnd.seed('turf'); m = MB()                                     # a 0.45 m patch of lawn: short fans of blades leaning every way
for k in range(15):
    q = math.sqrt((k + .5) / 15); a = k * 2.39996; o = Vector((math.cos(a) * q * .27, math.sin(a) * q * .27, -.008)); t = U(0, TAU); d = Vector((math.cos(t), math.sin(t), 0))
    card(m, o, UP + d * U(.05, .55) + Vector((U(-.2, .2), U(-.2, .2), 0)), U(.055, .085), U(.13, .19), UP, U(.86, 1), up=d, shade0=.6)
m.make('turf0')
for nm, spots, H, W in (('spikes', [(math.cos(k * 2.4) * .13 * math.sqrt(k + .4), math.sin(k * 2.4) * .13 * math.sqrt(k + .4)) for k in range(4)], .62, .42), ('plumes', [(math.cos(k * 2.4) * .075 * math.sqrt(k + .4), math.sin(k * 2.4) * .075 * math.sqrt(k + .4)) for k in range(8)], .62, .40), ('silver', [(math.cos(k * 2.4) * .06 * math.sqrt(k + .4), math.sin(k * 2.4) * .06 * math.sqrt(k + .4)) for k in range(5)], 1.55, .95)):
    for lod in (0, 1):
        rnd.seed(nm); m = MB()
        for x, y in spots[:len(spots) if lod == 0 else max(2, len(spots) // 2)]:
            for a in ((0, 1.57) if lod == 0 else (0,)): h = H * U(.85, 1.1); card(m, Vector((x, y, 0)), UP + Vector((x, y, 0)) * 1.3 + Vector((U(-.06, .06), U(-.06, .06), 0)), h, W * h / H, (UP + Vector((x, y, 0))).normalized(), 1, up=Vector((math.cos(a + x * 9), math.sin(a + x * 9), 0)), shade0=.5)
        m.make(nm + str(lod))
for lod, (n, S) in enumerate(((22, .13), (7, .24))):      # low flower carpet (moss phlox, chrysanthemum)
    rnd.seed('dots'); m = MB()
    for k in range(n): q = math.sqrt((k + .5) / n); a = k * 2.4; d = Vector((U(-1, 1), U(-1, 1), U(-.1, .5))).normalized(); card(m, Vector((math.cos(a) * q * .27, math.sin(a) * q * .27, .24 * (1 - .5 * q * q))) - d * S / 2, d, S, S, UP, 1, up=UP + Vector((U(-.3, .3), U(-.3, .3), 0)))
    m.make('dots' + str(lod))
mound('mat', .30, .22, .8, ((60, .13), (16, .24)))


# ------------------------------------------------------------------ props in true colours
def srgb(h): return tuple((int(h[i:i + 2], 16) / 255) for i in (1, 3, 5))
class Prop(MB):
    def box(s, c, size, col, rz=0.0, bev=.0):
        x, y, z = [v / 2 for v in size]; V, N, F = [], [], []; R = lambda p: Vector((p[0] * math.cos(rz) - p[1] * math.sin(rz), p[0] * math.sin(rz) + p[1] * math.cos(rz), p[2]))
        for ax in range(3):
            for sg in (-1, 1):
                n = [0, 0, 0]; n[ax] = sg; a, b = [k for k in range(3) if k != ax]; ext = (x, y, z); q = []
                for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1)): p = [0, 0, 0]; p[ax] = sg * ext[ax]; p[a] = i * ext[a]; p[b] = j * ext[b]; q.append(p)
                o = len(V); V += [Vector(c) + R(p) for p in q]; N += [R(n)] * 4; f = (o, o + 1, o + 2, o + 3); e1 = V[o + 1] - V[o]; e2 = V[o + 2] - V[o]; F.append(f if e1.cross(e2).dot(N[o]) > 0 else f[::-1])
        s.add(V, F, srgb(col), N)
    def rod(s, pts, r, col, sides=8): 
        o = len(s.c); tube(s, [Vector(p) for p in pts], [r] * len(pts), (1, 1), sides, cap=True); s.c[o:] = [srgb(col)] * (len(s.c) - o)
    def cyl(s, c, r, h, col, sides=14, r1=None):
        o = len(s.c); tube(s, [Vector(c), Vector(c) + UP * h], [r, r1 if r1 is not None else r], (1, 1), sides, cap=False); s.c[o:] = [srgb(col)] * (len(s.c) - o); V = [Vector(c) + UP * h + Vector((math.cos(TAU * k / sides), math.sin(TAU * k / sides), 0)) * (r1 if r1 is not None else r) for k in range(sides)]; s.add(V, [tuple(range(sides))], srgb(col), [UP] * sides)


WOOD, DARK, STEEL, WARM = '#8a6a4c', '#34373b', '#8f9498', '#ffe9bf'
p = Prop()                                                     # bench: dark steel frame, timber slats
for y in (-.17, -.06, .05, .16): p.box((0, y, .43), (1.6, .09, .04), WOOD)
for z in (.62, .74): p.box((0, .235, z), (1.6, .03, .09), WOOD)
for x in (-.62, .62): p.box((x, -.02, .20), (.05, .38, .41), DARK); p.box((x, .21, .58), (.05, .03, .42), DARK)
p.make('prop_bench')
p = Prop(); p.cyl((0, 0, 0), .11, .05, DARK); p.cyl((0, 0, .05), .045, 3.45, DARK, 10, .035); p.rod([(0, 0, 3.42), (.62, 0, 3.5)], .022, DARK); p.box((.60, 0, 3.50), (.52, .17, .05), DARK); p.box((.60, 0, 3.47), (.44, .13, .02), WARM); p.make('prop_lamp')
p = Prop(); p.cyl((0, 0, 0), .035, .52, DARK, 10); p.cyl((0, 0, .52), .05, .055, WARM, 12); p.cyl((0, 0, .575), .075, .022, DARK, 14); p.make('prop_glight')           # solar garden light
p = Prop()                                                     # pergola 4 x 3 m
for x in (-1.8, 1.8):
    for y in (-1.25, 1.25): p.box((x, y, 1.25), (.14, .14, 2.5), DARK)
for y in (-1.25, 1.25): p.box((0, y, 2.56), (4.3, .10, .20), DARK)
for k in range(15): p.box((-2.03 + k * .29, 0, 2.72), (.06, 3.1, .12), WOOD)
for y in (-.95, .95):
    for j in range(3): p.box((0, y + (j - 1) * .12, .44), (2.6, .10, .04), WOOD)
    for x in (-1, 1): p.box((x, y, .21), (.08, .32, .42), DARK)
p.make('prop_pergola')
p = Prop()                                                     # play tower with slide, climbing net and swing in muted tones
A, B, C = '#7f9aa8', '#d9b36c', '#c9785c'
for x in (-.8, .8):
    for y in (-.8, .8): p.cyl((x, y, 0), .055, 3.1, WOOD, 10)
p.box((0, 0, 1.35), (1.75, 1.75, .08), WOOD)
for y in (-.82, .82): p.box((0, y, 1.78), (1.6, .04, .62), A)
p.box((.0, 0, 3.05), (1.7, 1.7, .05), DARK)
for sg in (-1, 1): p.add([Vector((-1.15, sg * 1.15, 2.95)), Vector((1.15, sg * 1.15, 2.95)), Vector((1.15, 0, 3.75)), Vector((-1.15, 0, 3.75))], [(0, 1, 2, 3) if sg < 0 else (3, 2, 1, 0)], srgb(C), [Vector((0, sg * .57, .82))] * 4); p.add([Vector((-1.15, sg * 1.15, 2.93)), Vector((1.15, sg * 1.15, 2.93)), Vector((1.15, 0, 3.73)), Vector((-1.15, 0, 3.73))], [(3, 2, 1, 0) if sg < 0 else (0, 1, 2, 3)], srgb('#8a5946'), [Vector((0, -sg * .57, -.82))] * 4)
sl = [(.85, 1.36), (1.25, 1.28), (2.0, .85), (2.8, .42), (3.3, .28), (3.65, .27)]
for i in range(5):
    (x0, z0), (x1, z1) = sl[i], sl[i + 1]; n = Vector((z0 - z1, 0, x1 - x0)).normalized(); p.add([Vector((x0, -.27, z0)), Vector((x1, -.27, z1)), Vector((x1, .27, z1)), Vector((x0, .27, z0))], [(0, 1, 2, 3)], srgb(B), [n] * 4); p.add([Vector((x0, -.27, z0 - .03)), Vector((x1, -.27, z1 - .03)), Vector((x1, .27, z1 - .03)), Vector((x0, .27, z0 - .03))], [(3, 2, 1, 0)], srgb(B), [-n] * 4)
    for y in (-.28, .28): p.add([Vector((x0, y, z0 - .03)), Vector((x1, y, z1 - .03)), Vector((x1, y, z1 + .17)), Vector((x0, y, z0 + .17))], [(0, 1, 2, 3)], srgb(B), [Vector((0, 1 if y > 0 else -1, 0))] * 4); p.add([Vector((x0, y * .96, z0 - .03)), Vector((x1, y * .96, z1 - .03)), Vector((x1, y * .96, z1 + .17)), Vector((x0, y * .96, z0 + .17))], [(3, 2, 1, 0)], srgb(B), [Vector((0, -1 if y > 0 else 1, 0))] * 4)
for k in range(7): p.rod([(-.86 - .75 * (1 - k / 6), -.6 + 0, 1.35 * k / 6 + .03), (-.86 - .75 * (1 - k / 6), .6, 1.35 * k / 6 + .03)], .02, B, 6)
for y in (-.6, -.2, .2, .6): p.rod([(-1.62, y, 0), (-.86, y, 1.38)], .018, B, 6)
for x in (-3.6, -5.9):
    for y in (-.75, .75): p.rod([(x, y, 0), (x, 0, 2.25)], .045, WOOD, 8)
p.rod([(-3.5, 0, 2.25), (-6.0, 0, 2.25)], .045, WOOD, 8)
for x in (-4.3, -5.2):
    for y in (-.19, .19): p.rod([(x + y, 0, 2.22), (x + y, 0, .5)], .009, STEEL, 5)
    p.box((x, 0, .48), (.46, .18, .04), DARK)
p.make('prop_play')
for k in range(3):                                             # boulders for the natural-stone bank
    rnd.seed('rock%d' % k); p = Prop(); vs, fs = ico(3); V = []; C = []; o = Vector((k * 7.3, 2.1, 0)); cuts = [(Vector((U(-1, 1), U(-1, 1), U(-1, 1))).normalized(), U(.62, .85)) for _ in range(9)]
    for v in vs:
        q = v.copy()
        for n, dd in cuts:
            e = q.dot(n) - dd
            if e > 0: q -= n * e * .92
        q *= 1 + .10 * noise.noise(v * 2.2 + o) + .03 * noise.noise(v * 8 + o); V.append(Vector((q.x * .62, q.y * .5, q.z * .46))); g = .50 + .10 * noise.noise(v * 3 + o) + .07 * noise.noise(v * 11 + o) - .10 * max(0, -v.z); C.append((g * 1.02, g, g * .94))
    p.add(V, fs, C); p.make('prop_rock%d' % k)
p = Prop(); p.box((0, 0, .45), (.9, .36, .9), '#c9c9c4'); p.cyl((0, 0, .9), .02, .02, DARK, 6); p.make('prop_ac')
p = Prop(); p.cyl((0, 0, 0), .16, .55, STEEL, 12); p.cyl((0, 0, .55), .24, .16, STEEL, 12, .14); p.make('prop_vent')

json.dump(RES, open(OUT, 'w'), separators=(',', ':'))
print('total', sum(m['v'] for m in RES.values()), 'verts', os.path.getsize(OUT), 'bytes')
