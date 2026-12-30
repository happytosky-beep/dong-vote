"""Blender (Cycles): leaf, twig and flower sprites for the walkthrough -> <out>/<cell>.png
Every sprite is modelled leaf by leaf in neutral white, lit softly, and rendered with a transparent film.
pack.py turns them into one luminance atlas + one alpha atlas; three.js tints them per plant and per day.
Sprite frame: x -0.5..0.5, y 0 (attachment point) .. 1 (tip), z towards the camera.
usage: blender -b --python atlas.py -- outdir [cell,cell...]"""
import bpy, math, random, sys, os
from mathutils import Vector, Matrix, noise

argv = sys.argv[sys.argv.index('--') + 1:]
OUT = argv[0]; ONLY = argv[1].split(',') if len(argv) > 1 else None
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 56; sc.cycles.use_denoising = False
sc.cycles.max_bounces = 5; sc.cycles.transparent_max_bounces = 8
sc.render.film_transparent = True; sc.view_settings.view_transform = 'Standard'
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.46
sl = bpy.data.lights.new('s', 'SUN'); sl.energy = 2.5; sl.angle = 0.35
so = bpy.data.objects.new('s', sl); so.rotation_euler = (math.radians(-38), math.radians(-24), 0); sc.collection.objects.link(so)
cd = bpy.data.cameras.new('c'); cd.type = 'ORTHO'; cam = bpy.data.objects.new('c', cd); sc.collection.objects.link(cam); sc.camera = cam
cam.location = (0, 0.5, 5); cd.ortho_scale = 1.0


def mat(name, v, trans=0.35, rough=0.5):
    m = bpy.data.materials.new(name); m.use_nodes = True; n = m.node_tree.nodes; l = m.node_tree.links; n.clear()
    o = n.new('ShaderNodeOutputMaterial'); d = n.new('ShaderNodeBsdfPrincipled'); t = n.new('ShaderNodeBsdfTranslucent'); mx = n.new('ShaderNodeMixShader')
    at = n.new('ShaderNodeAttribute'); at.attribute_name = 'Col'; mu = n.new('ShaderNodeVectorMath'); mu.operation = 'SCALE'; mu.inputs['Scale'].default_value = v
    l.new(at.outputs['Color'], mu.inputs[0]); l.new(mu.outputs[0], d.inputs['Base Color']); l.new(mu.outputs[0], t.inputs['Color'])
    d.inputs['Roughness'].default_value = rough; mx.inputs[0].default_value = trans
    l.new(d.outputs[0], mx.inputs[1]); l.new(t.outputs[0], mx.inputs[2]); l.new(mx.outputs[0], o.inputs[0]); return m


LEAFM = mat('leaf', 0.8, 0.3, 0.45); PETAL = mat('petal', 0.95, 0.35, 0.7); STEM = mat('stem', 0.45, 0.0, 0.7); FRUIT = mat('fruit', 0.8, 0.0, 0.22)
rnd = random.Random(1); U = rnd.uniform
Zax = Vector((0, 0, 1))


class MB:
    def __init__(s, m): s.v, s.f, s.c, s.m = [], [], [], m
    def add(s, v, f, c):
        o = len(s.v); s.v += v; s.f += [tuple(i + o for i in q) for q in f]; s.c += c if isinstance(c, list) else [c] * len(v)
    def obj(s):
        if not s.v: return None
        me = bpy.data.meshes.new('m'); me.from_pydata([tuple(v) for v in s.v], [], s.f); me.update()
        a = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', [x for c in s.c for x in (c, c, c, 1.0)])
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); me.materials.append(s.m)
        o = bpy.data.objects.new('m', me); sc.collection.objects.link(o); return o


def frame(d, up=Zax):
    d = d.normalized(); s = d.cross(up)
    if s.length < 1e-4: s = d.cross(Vector((1, 0, 0)))
    s.normalize(); return d, s, s.cross(d).normalized()


# width profiles along the leaf, t 0..1
PROF = {
    'ovate': lambda t: (math.sin(math.pi * t ** 0.72) ** 0.95) * (1 - 0.25 * t),
    'ellip': lambda t: math.sin(math.pi * t) ** 0.75,
    'heart': lambda t: min(1, (t / 0.12) ** 0.5) * (1 - t) ** 0.62 * 1.12,
    'lance': lambda t: math.sin(math.pi * t ** 0.55) ** 0.9 * (1 - t * 0.35),
    'strap': lambda t: min(1, t * 14) * (1 - t ** 5) ** 0.6,
    'petal': lambda t: min(1, .25 + t * 1.25) * max(0.0, 1 - max(0.0, (t - .55) / .45) ** 2.6) ** .5,
    'obov': lambda t: math.sin(math.pi * t ** 1.35) ** 0.8,
}


def leaf(mb, p, d, L, W, prof='ovate', up=None, fold=0.25, curl=0.25, twist=0.0, serr=0.0, n=9, tone=1.0, vein=0.12, rows=2):
    """one leaf as a folded, curled grid; veins and midrib drawn through vertex colour"""
    up = up or (Zax + Vector((U(-.35, .35), U(-.35, .35), 0)))
    d, s, nn = frame(d, up)
    if twist: s = (s * math.cos(twist) + nn * math.sin(twist)); nn = s.cross(d).normalized()
    f = PROF[prof]; V, F, C = [], [], []; K = 2 * rows + 1
    ph = U(0, 6)
    for i in range(n + 1):
        t = i / n; wd_ = max(0.0, f(min(0.999, max(0.001, t)))) * W
        if serr: wd_ *= 1 + serr * (1 if i % 2 else -1)
        c = p + d * (L * t) - nn * (curl * L * t * t) + s * (0.04 * L * math.sin(t * 3 + ph))
        for j in range(K):
            q = (j - rows) / rows
            V.append(c + s * (q * wd_) + nn * (fold * abs(q) * wd_ * (1 - 0.3 * t)))
            rib = 1.12 if j == rows else (1 - vein * (0.5 + 0.5 * math.cos(i * math.pi)) * (1 - abs(q)))
            C.append(tone * rib * (0.93 + 0.07 * abs(q)))
    for i in range(n):
        for j in range(K - 1):
            a = i * K + j; F.append((a, a + 1, a + K + 1, a + K))
    mb.add(V, F, C)


def tube(mb, pts, r0, r1, sides=6, tone=1.0):
    V, F = [], []; n = len(pts)
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]); _, s, b = frame(t); r = r0 + (r1 - r0) * i / max(1, n - 1)
        V += [p + (s * math.cos(6.2832 * k / sides) + b * math.sin(6.2832 * k / sides)) * r for k in range(sides)]
    for i in range(n - 1):
        for k in range(sides):
            a = i * sides + k; b_ = i * sides + (k + 1) % sides; F.append((a, b_, b_ + sides, a + sides))
    mb.add(V, F, tone)


def curve(p, d, L, bend=0.2, n=8, droop=0.0):
    out = [p.copy()]; q = p.copy(); d = d.normalized(); k = Vector((U(-1, 1), U(-1, 1), U(-.4, .4))) * bend
    for i in range(n):
        d = (d + k / n + Vector((0, -droop / n, 0))).normalized(); q = q + d * (L / n); out.append(q.copy())
    return out


def ball(mb, c, r, tone=1.0, squash=1.0, seg=10):
    V, F = [], []
    for i in range(seg // 2 + 1):
        th = math.pi * i / (seg // 2)
        for k in range(seg):
            a = 6.2832 * k / seg; V.append(c + Vector((math.sin(th) * math.cos(a) * r, math.cos(th) * r * squash, math.sin(th) * math.sin(a) * r)))
    for i in range(seg // 2):
        for k in range(seg):
            a = i * seg + k; b = i * seg + (k + 1) % seg; F.append((a, b, b + seg, a + seg))
    mb.add(V, F, tone)


def petal_flower(mb, c, nrm, r, n=5, cup=0.25, notch=0.0, wd=0.62, tone=1.0, center=None, prof='obov', spin=None):
    nrm, s, b = frame(nrm, Vector((0.1, 1, 0.2))); a0 = U(0, 6.28) if spin is None else spin
    for k in range(n):
        a = a0 + 6.2832 * k / n; d = s * math.cos(a) + b * math.sin(a) + nrm * cup
        leaf(mb, c, d, r * U(.92, 1.06), r * wd * U(.92, 1.08) * 0.5 * (5 / n) ** 0.7 * 1.25, prof, up=nrm, fold=0.1, curl=-0.10 + U(0, .25), n=6, tone=tone * U(.95, 1.03), vein=0.04)
    if center: ball(center, c + nrm * r * 0.08, r * 0.14, 0.8)


def sprig(lm, st, prof, L, W, n, spread=0.95, stemL=0.86, sub=5, subL=0.42, serr=0.0, jitter=0.3, droop=0.0, curl=0.25, depth=0.14, pair=False, fold=0.25):
    """leafy branchlet filling the frame"""
    main = curve(Vector((0, 0.0, 0)), Vector((U(-.1, .1), 1, 0)), stemL, 0.25, 10, droop); tube(st, main, 0.010, 0.004)
    axes = [(main, 0.22)]
    for k in range(sub):
        t = 0.10 + 0.72 * k / max(1, sub - 1); i = min(len(main) - 2, int(t * (len(main) - 1))); sd = -1 if k % 2 else 1
        d = Vector((sd * U(.75, 1.05), U(.45, .8), U(-.25, .35))); a = curve(main[i], d, subL * (1.1 - 0.55 * t) * U(.85, 1.15), 0.3, 7, droop); tube(st, a, 0.006, 0.0025); axes.append((a, 0.15))
    per = max(2, int(n / len(axes)))
    for a, t0 in axes:
        m = per + (4 if a is main else 0)
        for k in range(m):
            t = t0 + (1 - t0) * (k + 0.5) / m; x = t * (len(a) - 1); i = min(len(a) - 2, int(x)); p = a[i].lerp(a[i + 1], x - i); ax = (a[i + 1] - a[i]).normalized()
            for sd in ((-1, 1) if pair else ((-1 if k % 2 else 1),)):
                sidev = Vector((-ax.y, ax.x, 0)) * sd * -1
                d = ax * U(.35, .8) + sidev * U(.6, 1.1) * spread + Vector((0, -droop * 0.8, U(-.35, .45)))
                q = p + Vector((0, 0, U(-depth, depth))); g = U(.82, 1.08) * (0.8 + 0.2 * (q.z / depth * .5 + .5))
                leaf(lm, q, d, L * U(.75, 1.15), W * U(.8, 1.15) * 0.5, prof, serr=serr, curl=curl * U(.4, 1.6), tone=g, twist=U(-jitter, jitter) * 1.5, fold=fold)
        d = (a[-1] - a[-2]); leaf(lm, a[-1], d, L * U(.8, 1.05), W * 0.45, prof, serr=serr, curl=curl, tone=1.0, fold=fold)


def palmate(mb, p, d, R, lobes=5, tone=1.0, cut=0.62):
    up = Zax + Vector((U(-.5, .5), U(-.5, .5), 0)); d, s, nn = frame(d, up)
    for k in range(lobes):
        a = (k - (lobes - 1) / 2) * math.radians(118 / (lobes - 1) * 2 * .82); l = R * (1 - 0.13 * abs(k - (lobes - 1) / 2) ** 1.4) * U(.92, 1.05)
        dd = d * math.cos(a) + s * math.sin(a) - nn * U(0.02, .16)
        leaf(mb, p, dd, l, l * 0.17, 'lance' if cut > .5 else 'ellip', up=nn, fold=0.2, curl=0.12, n=7, tone=tone * U(.94, 1.05), vein=.1)


# ------------------------------------------------------------------ cells
def c_broad(l, p, s, f): sprig(l, s, 'ovate', 0.18, 0.118, 58, sub=6, serr=0.05, depth=0.2)
def c_small(l, p, s, f): sprig(l, s, 'ellip', 0.115, 0.078, 118, sub=8, subL=0.46, curl=0.12, stemL=0.88, depth=0.2)
def c_glossy(l, p, s, f): sprig(l, s, 'obov', 0.235, 0.135, 30, sub=5, subL=0.36, curl=0.18, spread=0.85, stemL=0.8)          # laurel hedge, shrubs
def c_droop(l, p, s, f): sprig(l, s, 'lance', 0.165, 0.09, 72, sub=7, subL=0.46, droop=0.4, serr=0.05, depth=0.2)                        # zelkova, birch


def c_maple(l, p, s, f):
    main = curve(Vector((0, 0, 0)), Vector((0.05, 1, 0)), 0.8, 0.2, 9); tube(s, main, 0.009, 0.004); ax = [main]
    for k in range(6):
        i = 1 + k; sd = -1 if k % 2 else 1; a = curve(main[i], Vector((sd, U(.4, .75), U(-.2, .3))), U(.26, .38), 0.3, 6); tube(s, a, 0.005, 0.0025); ax.append(a)
    for a in ax:
        for k in range(9 if a is main else 7):
            t = 0.25 + 0.75 * k / (8 if a is main else 6); i = min(len(a) - 2, int(t * (len(a) - 1))); d = (a[i + 1] - a[i]).normalized(); sd = -1 if k % 2 else 1
            dd = d * .5 + Vector((-d.y, d.x, 0)) * sd * U(.4, 1) + Vector((0, 0, U(-.3, .3))); q = a[i + 1] + dd.normalized() * 0.03 + Vector((0, 0, U(-.12, .14)))
            palmate(l, q, dd, U(.135, .185), 5 if U(0, 1) < .5 else 7, U(.82, 1.05))


def c_ginkgo(l, p, s, f):
    main = curve(Vector((0, 0, 0)), Vector((0.03, 1, 0)), 0.86, 0.15, 10); tube(s, main, 0.012, 0.006)
    for k in range(46):
        t = U(.06, 1); i = min(9, int(t * 10)); a = U(0, 6.28); d = Vector((math.cos(a), math.sin(a) * .8 + .25, U(-.3, .4))).normalized(); q = main[i] + d * U(.05, .26) + Vector((0, 0, U(-.1, .12)))
        d2, sv, nn = frame(d, Zax + Vector((U(-.5, .5), U(-.5, .5), 0))); R = U(.085, .12); V = [q]; C = [.8]; g = U(.82, 1.08); n = 12
        for r in (0.55, 1.0):
            for j in range(n + 1):
                b = math.radians(-62 + 124 * j / n); rr = R * r * (1 - (0.22 if r == 1 and j == n // 2 else 0) + U(-.03, .03)); V.append(q + (d2 * math.cos(b) + sv * math.sin(b)) * rr + nn * 0.012 * math.sin(j * 1.9)); C.append(g * (0.97 if j % 2 else 1.04))
        F = [(0, 1 + j, 2 + j) for j in range(n)] + [(1 + j, n + 2 + j, n + 3 + j, 2 + j) for j in range(n)]; l.add(V, F, C); tube(s, [main[i], q], 0.002, 0.002, 4)


def c_conif(l, p, s, f):
    main = curve(Vector((0, 0, 0)), Vector((0, 1, 0)), 0.94, 0.08, 14); tube(s, main, 0.012, 0.004)
    def needles(a, L, n, tone):
        for k in range(n):
            t = (k + .5) / n; x = t * (len(a) - 1); i = min(len(a) - 2, int(x)); q = a[i].lerp(a[i + 1], x - i); ax = (a[i + 1] - a[i]).normalized(); sd = -1 if k % 2 else 1
            d = ax * .75 + Vector((-ax.y, ax.x, 0)) * sd * U(.5, 1) + Vector((0, 0, U(-.2, .8))); leaf(l, q, d, L * U(.8, 1.1), 0.0062, 'strap', n=2, fold=0, curl=.12, tone=tone * U(.8, 1.1), vein=0, rows=1)
    needles(main, 0.06, 150, 1.0)
    for k in range(18):
        t = 0.05 + 0.88 * k / 17; i = min(13, int(t * 14)); sd = -1 if k % 2 else 1; L = (0.47 * (1 - t) ** .75 + 0.05) * U(.88, 1.08)
        a = curve(main[i], Vector((sd, .62 + .3 * t, U(-.2, .25))), L, 0.15, 8); tube(s, a, 0.005, 0.0025); needles(a, 0.05, int(46 + 190 * L), U(.8, 1.02))
        if L > .22:
            for j in range(5):
                m = 2 + j; b = curve(a[m], Vector((sd * .5, 1.0 if j % 2 else -.25, U(-.1, .2))), L * .34, 0.1, 5); tube(s, b, 0.003, 0.002); needles(b, 0.042, 26, U(.78, 1.0))


def c_pine(l, p, s, f):
    main = curve(Vector((0, 0, 0)), Vector((0, 1, 0)), 0.5, 0.15, 6); tube(s, main, 0.014, 0.008)
    tips = [(main[-1], Vector((0, 1, 0)))]
    for k in range(7):
        i = 2 + k % 5; sd = -1 if k % 2 else 1; a = curve(main[i], Vector((sd, U(.45, 1.0), U(-.3, .3))), U(.16, .3), 0.2, 5); tube(s, a, 0.008, 0.005); tips.append((a[-1], a[-1] - a[-2]))
    for c, d in tips:
        d = d.normalized()
        for k in range(120):
            v = Vector((U(-1, 1), U(-1, 1), U(-1, 1))).normalized(); dd = (d * U(.25, 1.1) + v * .95).normalized(); q = c - d * U(0, .09); leaf(l, q, dd, U(.13, .2), .0042, 'strap', n=3, fold=0, curl=.06, tone=U(.72, 1.1), vein=0, rows=1)


def c_bamboo(l, p, s, f):
    main = curve(Vector((0, 0, 0)), Vector((U(-.1, .1), 1, 0)), 0.72, 0.3, 9, 0.25); tube(s, main, 0.007, 0.003); ax = [main]
    for k in range(7):
        i = 1 + k % 7; sd = -1 if k % 2 else 1; a = curve(main[i], Vector((sd * U(.7, 1), U(.35, .8), U(-.3, .3))), U(.2, .34), .3, 5, .3); tube(s, a, 0.004, 0.002); ax.append(a)
    for a in ax:
        for k in range(8 if a is main else 6):
            t = U(.35, 1); i = min(len(a) - 2, int(t * (len(a) - 1))); d = (a[i + 1] - a[i]).normalized(); sd = -1 if k % 2 else 1
            dd = d * U(.5, 1.0) + Vector((-d.y, d.x, 0)) * sd * U(.25, .8) + Vector((0, -U(.1, .75), U(-.3, .4))); leaf(l, a[i + 1] + Vector((0, 0, U(-.1, .1))), dd, U(.19, .3), U(.012, .0175), 'lance', n=8, curl=U(.05, .35), fold=.3, tone=U(.75, 1.08), vein=.05)


def c_twig(l, p, s, f):
    def rec(q, d, L, r, k):
        a = curve(q, d, L, .35, 6); tube(s, a, r, r * .45, 5, U(.85, 1.1))
        if k == 0: return
        for j in range(6 if k > 1 else 4):
            i = min(1 + j + (1 if k == 1 else 0), 6); sd = -1 if (j + k) % 2 else 1; ax = (a[-1] - a[0]).normalized()
            rec(a[i], ax * U(.7, 1.1) + Vector((-ax.y, ax.x, 0)) * sd * U(.45, .85) + Vector((0, 0, U(-.3, .3))), L * U(.55, .74), r * .56, k - 1)
    rec(Vector((0, 0, 0)), Vector((0.02, 1, 0)), .6, .0125, 3)


def c_blossom(l, p, s, f):
    main = curve(Vector((0, 0, 0)), Vector((0, 1, 0)), .8, .25, 9); tube(s, main, .009, .004); pts = []
    for k in range(8):
        sd = -1 if k % 2 else 1; a = curve(main[1 + k], Vector((sd, U(.35, .9), 0)), U(.3, .46), .3, 7); tube(s, a, .005, .003); pts += a[2:]
    for q in pts + main[3:]:
        for j in range(4):
            n = Vector((U(-.8, .8), U(-.6, .9), U(.35, 1))); petal_flower(p, q + Vector((U(-.05, .05), U(-.05, .05), U(-.03, .12))), n, U(.045, .06), 5, .3, tone=U(.88, 1.04), center=f)


def c_berry(l, p, s, f):
    main = curve(Vector((0, 0, 0)), Vector((0, 1, 0)), .78, .25, 9); tube(s, main, .008, .004)
    for k in range(8):
        sd = -1 if k % 2 else 1; a = curve(main[1 + k], Vector((sd, U(.3, .8), 0)), U(.18, .34), .3, 5, .3); tube(s, a, .005, .003)
        for j in range(5):
            q = a[min(5, 2 + j % 4)] + Vector((U(-.06, .06), -U(.02, .09), U(-.03, .08))); ball(f, q, U(.026, .036), U(.85, 1.05)); tube(s, [a[min(5, 2 + j % 4)], q], .0018, .0018, 4)


def head(p, c, R, n, flat=.86, r=.052, npet=4, wd=.98, hue=1.0):
    """hydrangea mophead seen from the side: florets facing outwards on a dome"""
    g = math.pi * (3 - math.sqrt(5))
    for k in range(n):
        y = 1 - 2 * (k + .5) / n
        if y < -.72: continue
        rr = math.sqrt(1 - y * y); a = k * g; v = Vector((math.cos(a) * rr, y, math.sin(a) * rr))
        if v.z < -.45: continue
        q = c + Vector((v.x * R, v.y * R * flat, v.z * R)) * U(.955, 1.03); petal_flower(p, q, v + Vector((U(-.25, .25), U(-.1, .35), U(-.1, .25))), r * U(.88, 1.12), npet, .12, wd=wd, tone=U(.86, 1.05) * hue * (.82 + .18 * (y * .5 + .5)), prof='ellip')


def c_mophead(l, p, s, f):
    ball(p, Vector((0, .5, 0)), .40, .55, .86, 20); head(p, Vector((0, .5, 0)), .43, 330, .88, .062)
def c_anna(l, p, s, f):       # Annabelle: larger dome, many small florets
    ball(p, Vector((0, .5, 0)), .41, .58, .82, 20); head(p, Vector((0, .5, 0)), .445, 620, .84, .044)


def c_panicle(l, p, s, f):    # Limelight: cone panicle
    for k in range(560):
        t = (k + .5) / 560; y = .05 + .9 * t; R = .30 * (1 - t) ** .62 * min(1, (t + .1) * 7); a = k * 2.39996; v = Vector((math.cos(a), .35, math.sin(a)))
        if v.z < -.5: continue
        petal_flower(p, Vector((math.cos(a) * R, y, math.sin(a) * R)), v, U(.04, .052), 4, .12, wd=.98, tone=U(.84, 1.05), prof='ellip')
    V = [Vector((math.cos(6.2832 * k / 14) * .25 * (1 - i / 6) ** .62, .10 + .80 * i / 6, math.sin(6.2832 * k / 14) * .25 * (1 - i / 6) ** .62)) for i in range(7) for k in range(14)]
    p.add(V, [(i * 14 + k, i * 14 + (k + 1) % 14, (i + 1) * 14 + (k + 1) % 14, (i + 1) * 14 + k) for i in range(6) for k in range(14)], .5)


def c_rose(l, p, s, f):       # repeat-blooming shrub rose, face-on
    for ring, (n, r, cup) in enumerate([(7, .46, .25), (7, .40, .5), (6, .32, .8), (5, .24, 1.3), (4, .15, 2.2)]):
        for k in range(n):
            a = 6.2832 * k / n + ring * .55 + U(-.1, .1); d = Vector((math.cos(a), math.sin(a), cup * .55)); leaf(p, Vector((0, .5, ring * .035)), d, r * U(.92, 1.05), r * .56, 'petal', up=Zax, fold=-.16, curl=.2 - ring * .11, n=14, rows=3, tone=U(.9, 1.03) * (1 - ring * .045), vein=.02)


def c_floret(l, p, s, f): petal_flower(p, Vector((0, .5, 0)), Zax, .47, 4, .08, wd=.78, prof='petal', spin=.785, center=f)


def c_hydleaf(l, p, s, f):    # three big serrate leaves per card
    leaf(l, Vector((0, .02, 0)), Vector((0, 1, .05)), .93, .30, 'ovate', serr=.035, n=26, rows=5, curl=.12, fold=.18, vein=.2)
def c_hosta(l, p, s, f): leaf(l, Vector((0, .02, 0)), Vector((0, 1, .05)), .94, .33, 'heart', n=22, rows=8, curl=.1, fold=.12, vein=.0)


def c_plume(l, p, s, f):      # astilbe plume
    main = curve(Vector((0, 0, 0)), Vector((0, 1, 0)), .95, .1, 12); tube(s, main, .008, .003)
    for k in range(46):
        t = .28 + .7 * k / 46; i = min(11, int(t * 12)); L = .26 * (1 - t) ** .7 + .025; a = U(0, 6.28); b = curve(main[i], Vector((math.cos(a), .75, math.sin(a) * .7)), L, .2, 5, .15)
        for q in b[1:]:
            for j in range(5): ball(p, q + Vector((U(-.016, .016), U(-.016, .016), U(-.016, .016))), U(.007, .012), U(.8, 1.1), seg=6)


def c_spike(l, p, s, f):      # sage, liriope, hosta scapes: five thin flower spikes
    for k in range(5):
        x = (k - 2) * .16; a = curve(Vector((x * .35, 0, 0)), Vector((x * 1.1, 1, 0)), U(.78, .97), .15, 12); tube(s, a, .007, .003)
        for i in range(5, 13):
            for j in range(9):
                an = U(0, 6.28); r = .034 * (1 - (i - 5) / 11); q = a[min(12, i)].lerp(a[max(0, i - 1)], U(0, 1)); petal_flower(p, q + Vector((math.cos(an) * r, 0, math.sin(an) * r)), Vector((math.cos(an), .3, math.sin(an) + .3)), U(.018, .027), 3, .6, tone=U(.82, 1.08))


def c_silver(l, p, s, f):     # miscanthus plume
    for k in range(4):
        x = (k - 1.5) * .2; a = curve(Vector((x * .2, 0, 0)), Vector((x, 1, 0)), U(.8, .96), .2, 12, .12); tube(s, a, .006, .003)
        for j in range(13):
            d = Vector((U(-.45, .45), U(.5, 1), U(-.4, .4))); b = curve(a[8 + j % 4], d, U(.12, .24), .3, 6, .5); tube(p, b, .006, .002, 4, U(.8, 1.05))
            for q in b[1:]:
                for _ in range(4): leaf(p, q, Vector((U(-1, 1), U(-.6, .8), U(-1, 1))), .022, .0014, 'strap', n=1, rows=1, fold=0, tone=1, vein=0)


def c_turf(l, p, s, f):       # mown lawn edge-on
    for k in range(230):
        x = U(-.5, .5); h = U(.45, .97) * (1 - .35 * abs(x) ** 2); leaf(l, Vector((x, -.01, U(-.12, .12))), Vector((U(-.28, .28), 1, U(-.2, .2))), h, U(.006, .011), 'strap', n=7, rows=1, curl=U(-.1, .35), fold=.1, twist=U(-1, 1), tone=U(.7, 1.1) * .95, vein=0)


def c_clump(l, p, s, f):      # liriope / sedge: arching straps
    for k in range(95):
        a = U(-1, 1); leaf(l, Vector((a * .1, 0, U(-.08, .08))), Vector((a * .9, 1, U(-.3, .4))), U(.6, .98), U(.009, .014), 'strap', up=Vector((-a * .6, .5, .7)), n=14, rows=1, curl=U(.25, .6) * min(1, abs(a) + .3), fold=.15, tone=U(.72, 1.08), vein=0)


def c_fern(l, p, s, f):       # astilbe / hellebore cut foliage
    for k in range(3):
        a = curve(Vector((0, 0, 0)), Vector(((k - 1) * .62, 1, 0)), .78 - abs(k - 1) * .06, .15, 9); tube(s, a, .008, .003)
        for i in range(3, 10):
            for sd in (-1, 1):
                ax = (a[i] - a[i - 1]).normalized(); d = ax * .6 + Vector((-ax.y, ax.x, 0)) * sd + Vector((0, 0, U(-.2, .2))); leaf(l, a[i], d, .22 * (1.15 - i / 11), .04, 'ovate', serr=.12, n=12, tone=U(.85, 1.05))
        leaf(l, a[-1], a[-1] - a[-2], .15, .045, 'ovate', serr=.12, n=12)


CELLS = {'broad': 512, 'small': 512, 'glossy': 512, 'droop': 512, 'maple': 512, 'ginkgo': 512, 'conif': 512, 'pine': 512, 'bamboo': 512, 'twig': 512, 'blossom': 512, 'berry': 256,
         'turf': 512, 'clump': 512, 'anna': 256, 'mophead': 256, 'panicle': 256, 'rose': 256, 'floret': 256, 'hydleaf': 256, 'hosta': 256, 'plume': 256, 'spike': 256, 'silver': 256, 'fern': 256}
for name, px in CELLS.items():
    if ONLY and name not in ONLY: continue
    rnd.seed(name)
    ms = [MB(LEAFM), MB(PETAL), MB(STEM), MB(FRUIT)]; globals()['c_' + name](*ms); obs = [o for o in (m.obj() for m in ms) if o]
    sc.render.resolution_x = sc.render.resolution_y = px; sc.render.filepath = os.path.join(OUT, name + '.png'); bpy.ops.render.render(write_still=True)
    for o in obs: bpy.data.objects.remove(o, do_unlink=True)
    print('cell', name, sum(len(m.v) for m in ms))
