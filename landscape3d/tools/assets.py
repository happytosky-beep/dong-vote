"""Blender: plant archetypes for the three.js walkthrough -> plants.glb
Every mesh is built at a nominal size (crown radius 1 m for trees) and coloured per
instance in three.js. Vertex colour: R = shade (ambient occlusion), G = random per leaf
(used as the flower mask), B = 1. Foliage gets spherical custom normals so crowns shade
softly instead of like loose cards."""
import os, sys
if os.environ.get('BLENDER_PY_SITE'): sys.path.insert(0, os.environ['BLENDER_PY_SITE'])   # numpy for Blender's Python, needed by the glTF exporter
import bpy, bmesh, math, random
from mathutils import Vector, noise

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else '/tmp/plants.glb'
rnd = random.Random(7); U = rnd.uniform
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
UP = Vector((0, 0, 1))


class MB:
    def __init__(s): s.v = []; s.f = []; s.c = []; s.n = []

    def add(s, verts, faces, cols, norms=None):
        o = len(s.v); s.v.extend(verts)
        s.f.extend([tuple(i + o for i in fc) for fc in faces])
        s.c.extend(cols if isinstance(cols, list) else [cols] * len(verts))
        s.n.extend(norms if norms else [None] * len(verts))

    def make(s, name):
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(v) for v in s.v], [], s.f); me.update()
        ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        ca.data.foreach_set('color', [x for c in s.c for x in (c[0], c[1], c[2], 1.0)])
        me.color_attributes.active_color = ca
        if any(n is not None for n in s.n):
            me.use_auto_smooth = True
            me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
            nn = []
            for v, n in zip(me.vertices, s.n): nn.append(tuple(n) if n is not None else tuple(v.normal))
            me.normals_split_custom_set_from_vertices(nn)
        else:
            me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob)
        print(name, len(s.v), 'verts', len(s.f), 'faces')
        return ob


def tube(mb, pts, radii, shade=(0.8, 0.8), sides=5):
    rings = []
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        ref = Vector((1, 0, 0)) if abs(t.x) < 0.9 else Vector((0, 1, 0))
        a = t.cross(ref).normalized(); b = t.cross(a)
        rings.append([p + (a * math.cos(2 * math.pi * k / sides) + b * math.sin(2 * math.pi * k / sides)) * radii[i] for k in range(sides)])
    verts = [v for r in rings for v in r]; faces = []
    for i in range(len(rings) - 1):
        for k in range(sides):
            a0 = i * sides + k; a1 = i * sides + (k + 1) % sides
            faces.append((a0, a1, a1 + sides, a0 + sides))
    cols = [(shade[0] + (shade[1] - shade[0]) * (i / max(1, len(rings) - 1)), 0.5, 1) for i in range(len(rings)) for _ in range(sides)]
    mb.add(verts, faces, cols)


_ico = {}


def ico(sub):
    if sub not in _ico:
        bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0)
        _ico[sub] = ([v.co.copy() for v in bm.verts], [tuple(v.index for v in f.verts) for f in bm.faces]); bm.free()
    return _ico[sub]


def blob(mb, c, r, sz=1.0, sub=2, amp=0.25, freq=2.5, seed=0.0, shade=(0.35, 0.6), g=0.99, flat_bottom=None):
    vs, fs = ico(sub); out = []; cols = []
    for v in vs:
        k = 1.0 + amp * noise.noise(v * freq + Vector((seed, seed * 1.7, seed * 0.3)))
        p = c + Vector((v.x * r * k, v.y * r * k, v.z * r * sz * k))
        if flat_bottom is not None: p.z = max(p.z, flat_bottom)
        out.append(p); cols.append((shade[0] + (shade[1] - shade[0]) * (v.z * 0.5 + 0.5), g, 1))
    mb.add(out, fs, cols)


def leaf(mb, p, d, L, w, ctr, col_r, g, nblend=0.75):
    """diamond leaf card (2 tris); normal = blend of crown-outward and up."""
    d = d.normalized(); s = d.cross(UP)
    if s.length < 1e-4: s = Vector((1, 0, 0))
    s.normalize(); n = s.cross(d).normalized()
    a = p; b = p + d * (L * 0.45) + s * w; t = p + d * L - n * (0.2 * L); e = p + d * (L * 0.45) - s * w
    out = (p - ctr); out = out.normalized() if out.length > 1e-4 else UP
    nn = (out * nblend + UP * (1 - nblend) * 0.8).normalized()
    mb.add([a, b, t, e], [(0, 1, 2), (0, 2, 3)], [(col_r, g, 1)] * 4, [nn] * 4)


def shell_leaves(mb, ctr, rx, rz, n, L, w, rng_g=True, depth=(0.72, 1.0), droop=0.2, bottom=-0.55, ell_ctr=None):
    """scatter leaf cards in an ellipsoid shell; shade by height and depth (AO)."""
    ec = ell_ctr or ctr; k = 0
    while k < n:
        v = Vector((U(-1, 1), U(-1, 1), U(-1, 1)))
        if v.length > 1 or v.length < 0.05: continue
        if v.z < bottom: continue
        rr = U(*depth); v = v.normalized() * rr
        p = ec + Vector((v.x * rx, v.y * rx, v.z * rz))
        d = Vector((v.x, v.y, 0)).normalized() + Vector((U(-.7, .7), U(-.7, .7), U(-droop, 0.6)))
        ao = 0.42 + 0.45 * (v.z * 0.5 + 0.5) + 0.25 * (rr - depth[0]) / max(1e-3, depth[1] - depth[0])
        leaf(mb, p, d, L * U(0.8, 1.2), w * U(0.8, 1.2), ctr, min(1.0, ao), U(0, 1) if rng_g else 0.99)
        k += 1


def branch_set(mb, base, tips, r0, r1, sides=4, twigs=0, twig_len=0.35, shade=(0.55, 0.85)):
    for tp in tips:
        mid = base.lerp(tp, 0.5) + Vector((U(-.1, .1), U(-.1, .1), U(0, .15)))
        tube(mb, [base, mid, tp], [r0, (r0 + r1) / 2, r1], shade, sides)
        for j in range(twigs):
            q = base.lerp(tp, U(0.45, 1.0)); dd = (tp - base).normalized() + Vector((U(-1, 1), U(-1, 1), U(-0.2, 1)))
            e = q + dd.normalized() * twig_len * U(0.6, 1.2)
            tube(mb, [q, q.lerp(e, 0.5) + Vector((0, 0, 0.03)), e], [r1 * 0.6, r1 * 0.4, r1 * 0.2], shade, 3)
            # second-order twigs: fine winter silhouette once the leaves drop
            for k in range(2):
                q2 = q.lerp(e, U(0.4, 0.95)); d2 = (e - q).normalized() + Vector((U(-1.2, 1.2), U(-1.2, 1.2), U(-0.1, 1.1)))
                e2 = q2 + d2.normalized() * twig_len * U(0.35, 0.6)
                tube(mb, [q2, e2], [r1 * 0.3, r1 * 0.12], shade, 3)


# ------------------------------------------------------------- deciduous archetypes
def deciduous(name, trunk_h, crown_c, rx, rz, nleaf, forks=1, nbr=7, multistem=False, leafL=0.17):
    tr = MB(); cr = MB(); top = Vector((0, 0, trunk_h))
    stems = []
    if multistem:
        for k in range(4):
            a = k * math.pi / 2 + U(-.3, .3); bse = Vector((math.cos(a) * 0.06, math.sin(a) * 0.06, 0))
            t = Vector((math.cos(a) * 0.35 * rx, math.sin(a) * 0.35 * rx, crown_c.z - 0.1 * rz))
            tube(tr, [bse, bse.lerp(t, 0.5) + Vector((0, 0, 0.05)), t], [0.045, 0.035, 0.022], (0.5, 0.8), 5)
            stems.append(t)
    else:
        tube(tr, [Vector((0, 0, 0)), Vector((U(-.03, .03), U(-.03, .03), trunk_h * 0.5)), top], [0.085, 0.07, 0.06], (0.45, 0.8), 6)
        stems = [top]
    for s0 in stems:
        tips = []
        for k in range(nbr if not multistem else 3):
            a = U(0, 2 * math.pi); h = U(0.0, 0.85)
            tips.append(crown_c + Vector((math.cos(a) * rx * U(0.45, 0.85), math.sin(a) * rx * U(0.45, 0.85), (h - 0.2) * rz)))
        tips.append(crown_c + Vector((U(-.1, .1), U(-.1, .1), rz * 0.8)))
        branch_set(tr, s0, tips, 0.045, 0.014, 4, twigs=5, twig_len=0.3 * rx)
    # crown: core blobs + leaf shell
    for k in range(5):
        a = U(0, 2 * math.pi); o = Vector((math.cos(a) * rx * 0.35, math.sin(a) * rx * 0.35, U(-0.15, 0.25) * rz))
        blob(cr, crown_c + o, 0.55 * rx, rz / rx, 2, 0.3, 2.0, U(0, 99), (0.30, 0.55), 0.995)
    shell_leaves(cr, crown_c, rx, rz, nleaf, leafL, leafL * 0.5)
    tr.make('trunk_' + name); cr.make('crown_' + name)


# round: crown base ~1.0, centre 2.0  (total ~3.0 for r=1)
deciduous('round', 1.0, Vector((0, 0, 1.9)), 1.0, 0.85, 650, leafL=0.2)
deciduous('vase', 1.2, Vector((0, 0, 2.0)), 1.0, 0.62, 700, nbr=8, leafL=0.18)
deciduous('oval', 1.1, Vector((0, 0, 2.6)), 0.85, 1.35, 700, leafL=0.19)
deciduous('multi', 0.5, Vector((0, 0, 1.6)), 1.0, 0.8, 620, multistem=True, leafL=0.2)


# ------------------------------------------------------------- conifers
def cone(name, H, R, tiers, nleaf, yew=False):
    tr = MB(); cr = MB()
    tube(tr, [Vector((0, 0, 0)), Vector((0, 0, H * 0.5)), Vector((0, 0, H))], [0.09, 0.06, 0.02], (0.45, 0.75), 6)
    for i in range(tiers):
        t = i / tiers; z = H * (0.12 + 0.82 * t); r = R * (1 - t) ** (0.85 if not yew else 0.7) + 0.08
        blob(cr, Vector((0, 0, z + 0.1)), r * 0.85, 0.45 if not yew else 0.7, 2, 0.35, 3.0, U(0, 99), (0.25 + 0.2 * t, 0.45 + 0.2 * t), 0.995)
        for k in range(nleaf // tiers):
            a = U(0, 2 * math.pi); rr = r * U(0.55, 1.05)
            p = Vector((math.cos(a) * rr, math.sin(a) * rr, z + U(-0.15, 0.25) * (H / tiers)))
            d = Vector((math.cos(a), math.sin(a), U(-0.5, 0.2)))
            ao = 0.4 + 0.5 * t + 0.2 * (rr / max(r, 1e-3) - 0.55)
            leaf(cr, p, d, U(0.18, 0.26), 0.05, Vector((0, 0, z)), min(1.0, ao), 0.99, 0.65)
    tr.make('trunk_' + name); cr.make('crown_' + name)


cone('cone', 3.2, 1.0, 9, 760)
cone('yew', 2.4, 1.0, 6, 600, yew=True)

# pine: leaning, slightly curved trunk + flat cloud pads
tr = MB(); cr = MB()
pts = [Vector((0, 0, 0)), Vector((0.12, 0.05, 1.2)), Vector((0.05, 0.12, 2.4)), Vector((0.2, 0.1, 3.4)), Vector((0.15, 0.05, 4.0))]
tube(tr, pts, [0.11, 0.09, 0.075, 0.05, 0.03], (0.5, 0.85), 7)
pads = [(2.3, 0.9, 0.0), (2.8, 0.85, 2.1), (3.2, 0.75, 4.2), (3.6, 0.6, 1.0), (3.95, 0.5, 3.3), (2.6, 0.7, 5.3)]
for z, rr, a in pads:
    base = pts[1].lerp(pts[3], (z - 1.2) / 2.2)
    c = Vector((math.cos(a) * rr * 0.8, math.sin(a) * rr * 0.8, z))
    tube(tr, [base, base.lerp(c, 0.6) + Vector((0, 0, -0.08)), c], [0.04, 0.03, 0.015], (0.5, 0.8), 4)
    blob(cr, c, rr * 0.75, 0.35, 2, 0.3, 3.0, U(0, 99), (0.3, 0.55), 0.995)
    for k in range(120):
        v = Vector((U(-1, 1), U(-1, 1), U(-0.3, 1)))
        if v.length > 1: continue
        p = c + Vector((v.x * rr, v.y * rr, v.z * rr * 0.4))
        leaf(cr, p, Vector((v.x, v.y, U(0, 0.8))), U(0.16, 0.22), 0.035, c - Vector((0, 0, 0.2)), 0.45 + 0.45 * (v.z * 0.5 + 0.5), 0.99, 0.6)
tr.make('trunk_pine'); cr.make('crown_pine')

# ------------------------------------------------------------- shrubs and strip plants
# generic shrub mass unit: r = 1, height ~0.9
cr = MB()
blob(cr, Vector((0, 0, 0.3)), 0.85, 0.65, 2, 0.25, 2.5, 3.0, (0.3, 0.55), 0.995, flat_bottom=0.0)
shell_leaves(cr, Vector((0, 0, 0.25)), 1.0, 0.7, 230, 0.24, 0.12, bottom=-0.3, ell_ctr=Vector((0, 0, 0.3)))
cr.make('shrub')

# boxwood ball r ~0.33
cr = MB()
blob(cr, Vector((0, 0, 0.3)), 0.33, 0.9, 3, 0.07, 7.0, 1.0, (0.35, 0.75), 0.995)
cr.make('boxwood')

# bamboo clump (오죽) ~1 m wide, 4 m tall: culms + leaves
cu = MB(); bl = MB()
for i in range(9):
    a = U(0, 2 * math.pi); rr = U(0, 0.45)
    b = Vector((math.cos(a) * rr, math.sin(a) * rr, 0)); Ht = U(3.4, 4.4)
    lean = Vector((U(-0.08, 0.08), U(-0.08, 0.08), 1)).normalized()
    n = 6; p = [b + lean * (Ht * k / n) + Vector((U(-1, 1), U(-1, 1), 0)) * 0.03 * (k / n) ** 2 * Ht for k in range(n + 1)]
    tube(cu, p, [0.022 * (1 - 0.6 * k / n) for k in range(n + 1)], (0.6, 0.9), 5)
    for k in range(int(n * 0.4), n + 1):
        for j in range(6):
            ang = U(0, 2 * math.pi); q = p[k] + Vector((math.cos(ang), math.sin(ang), U(-0.2, 0.4))) * U(0.08, 0.45)
            dd = Vector((math.cos(ang + U(-1, 1)), math.sin(ang + U(-1, 1)), U(-0.6, 0.1)))
            leaf(bl, q, dd, U(0.16, 0.24), 0.022, p[k], 0.55 + 0.4 * k / n, 0.99, 0.5)
cu.make('bamboo_culm'); bl.make('bamboo_leaf')

# hydrangea bush (r ~0.55, h ~1.05) leaves + flower heads (separate, tinted per variety)
hl = MB(); hf = MB()
blob(hl, Vector((0, 0, 0.35)), 0.42, 0.75, 2, 0.25, 3.0, 5.0, (0.3, 0.5), 0.995, flat_bottom=0.0)
shell_leaves(hl, Vector((0, 0, 0.4)), 0.55, 0.5, 300, 0.13, 0.065, bottom=-0.6, ell_ctr=Vector((0, 0, 0.45)))
for k in range(16):
    a = U(0, 2 * math.pi); rr = U(0.05, 0.45)
    c = Vector((math.cos(a) * rr, math.sin(a) * rr, 0.75 + 0.25 * (1 - rr / 0.5) + U(-0.05, 0.05)))
    blob(hf, c, U(0.075, 0.1), 0.75, 2, 0.15, 9.0, U(0, 99), (0.75, 1.0), 0.995)
hl.make('hyd_leaf'); hf.make('hyd_flower')

# perennial mound (hosta/astilbe/sage) r ~0.3 + flower spikes
pl = MB(); pf = MB()
shell_leaves(pl, Vector((0, 0, 0.05)), 0.3, 0.3, 90, 0.14, 0.06, depth=(0.3, 1.0), bottom=0.0)
for k in range(13):
    a = U(0, 2 * math.pi); b = Vector((math.cos(a) * U(0, .17), math.sin(a) * U(0, .17), 0.18)); t = b + Vector((math.cos(a) * 0.05, math.sin(a) * 0.05, U(0.28, 0.5)))
    tube(pf, [b, b.lerp(t, 0.35), b.lerp(t, 0.7), t], [0.008, 0.017, 0.013, 0.003], (0.75, 1.0), 4)
pl.make('peren_leaf'); pf.make('peren_flower')

# ornamental grass (억새) fountain, 1.2 m
gr = MB()
for k in range(60):
    a = U(0, 2 * math.pi); d = Vector((math.cos(a) * U(0.2, 0.6), math.sin(a) * U(0.2, 0.6), 1)).normalized()
    p0 = Vector((math.cos(a) * 0.05, math.sin(a) * 0.05, 0)); L = U(0.8, 1.25)
    m = p0 + d * L * 0.6; e = p0 + d * L + Vector((math.cos(a), math.sin(a), -0.6)) * 0.25
    s = Vector((-math.sin(a), math.cos(a), 0)) * 0.012
    gr.add([p0 - s, p0 + s, m + s, m - s, e], [(0, 1, 2, 3), (3, 2, 4)], [(0.5, U(0, 1), 1), (0.5, 0.5, 1), (0.8, 0.5, 1), (0.8, 0.5, 1), (1.0, 0.99, 1)],
           [Vector((math.cos(a), math.sin(a), 0.6)).normalized()] * 5)
gr.make('grass')

# low groundcover / lawn tuft: ~0.6 m across, 0.25 m tall, 9 blades (G random per blade)
gt = MB()
for k in range(9):
    a = U(0, 2 * math.pi); r0 = U(0, 0.22); p0 = Vector((math.cos(a) * r0, math.sin(a) * r0, 0))
    d = Vector((math.cos(a) * U(0.3, 0.9), math.sin(a) * U(0.3, 0.9), 1)).normalized(); L = U(0.16, 0.3)
    e = p0 + d * L; s = Vector((-math.sin(a), math.cos(a), 0)) * U(0.03, 0.05); g = U(0, 1)
    gt.add([p0 - s, p0 + s, e], [(0, 1, 2)], [(0.45, g, 1), (0.45, g, 1), (1.0, g, 1)], [Vector((d.x * 0.5, d.y * 0.5, 1)).normalized()] * 3)
gt.make('tuft')

bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_colors=True, export_normals=True,
                          export_materials='NONE', export_texcoords=False, export_yup=True)
print('exported', OUT)
