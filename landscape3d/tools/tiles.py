"""Blender (Cycles): seamless ground tiles, built from real pieces scattered on a wrapping square
grass (blades), mulch (bark chips), paver (granite pavers), gravel (stones) -> <out>/tile_*.png    (walls.py makes the wall tiles)
usage: blender -b --python tiles.py -- outdir [names]"""
import bpy, math, random, sys, os
from mathutils import Vector, noise
argv = sys.argv[sys.argv.index('--') + 1:]; OUT = argv[0]; ONLY = argv[1].split(',') if len(argv) > 1 else None; os.makedirs(OUT, exist_ok=True)
rnd = random.Random(4); U = rnd.uniform


def setup(px, energy=2.6, world=.55, elev=48):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 4
    sc.view_settings.view_transform = 'Standard'; sc.render.resolution_x = sc.render.resolution_y = px; w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[1].default_value = world; w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
    l = bpy.data.lights.new('s', 'SUN'); l.energy = energy; l.angle = .3; o = bpy.data.objects.new('s', l); o.rotation_euler = (math.radians(90 - elev), 0, math.radians(35)); sc.collection.objects.link(o)
    c = bpy.data.cameras.new('c'); c.type = 'ORTHO'; c.ortho_scale = 1.0; o = bpy.data.objects.new('c', c); o.location = (.5, .5, 3); sc.collection.objects.link(o); sc.camera = o
    m = bpy.data.materials.new('m'); m.use_nodes = True; n = m.node_tree.nodes; a = n.new('ShaderNodeAttribute'); a.attribute_name = 'Col'; b = n['Principled BSDF']; m.node_tree.links.new(a.outputs[0], b.inputs['Base Color']); b.inputs['Roughness'].default_value = .75; return sc, m


def emit(sc, m, V, F, C):
    me = bpy.data.meshes.new('t'); me.from_pydata(V, [], F); a = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', [x for c in C for x in (*c, 1.0)]); me.materials.append(m); o = bpy.data.objects.new('t', me); sc.collection.objects.link(o); return me


def scatter(sc, m, make, n, R, base):
    """make(i) -> verts (around 0,0), faces, colours, x, y; copies pieces that cross the border"""
    V, F, C = [], [], []
    for i in range(n):
        v, f, c, x, y = make(i)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                X, Y = x + dx, y + dy
                if X < -R or X > 1 + R or Y < -R or Y > 1 + R: continue
                o = len(V); V += [(a + X, b + Y, z) for a, b, z in v]; F += [tuple(k + o for k in q) for q in f]; C += c
    emit(sc, m, V, F, C); emit(sc, m, [(-1, -1, 0), (2, -1, 0), (2, 2, 0), (-1, 2, 0)], [(0, 1, 2, 3)], [base] * 4)


def grass(i):
    a = U(0, 6.28); L = U(.035, .075); w = U(.0016, .0028); b = U(.5, 1.0); g = U(.6, 1.05); c = (.20 * g + (.10 if U(0, 1) < .10 else 0), .34 * g, .09 * g); d = (math.cos(a), math.sin(a)); s = (-d[1] * w, d[0] * w); v = []
    for k in range(5): t = k / 4; h = .02 + .035 * math.sin(t * 2.2) * b; q = 1 - t ** 2.2; v += [(d[0] * L * t + s[0] * q, d[1] * L * t + s[1] * q, h), (d[0] * L * t - s[0] * q, d[1] * L * t - s[1] * q, h)]
    return v, [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(4)], [tuple(x * (.45 + .55 * (j // 2) / 4) for x in c) for j in range(10)], U(0, 1), U(0, 1)


def chip(i):
    a = U(0, 6.28); L = U(.018, .06) * .5; w = L * U(.22, .5); h = U(.003, .008); z = U(.0, .03); tx, ty = U(-.35, .35), U(-.35, .35); g = U(.55, 1.25); c = (.20 * g, .125 * g, .08 * g) if U(0, 1) < .8 else (.30 * g, .20 * g, .13 * g); v = []
    for zz in (-1, 1):
        for x, y in ((-1, -.7), (-.2, -1), (1, -.6), (.9, .7), (.1, 1), (-.9, .6)): x *= L * U(.85, 1.1); y *= w * U(.8, 1.15); v.append((x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a), z + zz * h + x * tx + y * ty))
    return v, [(6, 7, 8, 9, 10, 11), *[(k, (k + 1) % 6, 6 + (k + 1) % 6, 6 + k) for k in range(6)]], [tuple(x * U(.88, 1.12) for x in c) for _ in v], U(0, 1), U(0, 1)


def stone(i):
    r = U(.012, .032); n = 10; g = U(.45, .95); c = (g * U(.95, 1.05), g * .97, g * U(.86, .98)); sx, sy, sz, a = r * U(.75, 1.1), r * U(.6, .95), r * U(.45, .7), U(0, 6.28); z = U(-.004, .016); v = [(0, 0, z + sz)]; f = []
    for k, (q, h) in enumerate(((.45, .88), (.82, .55), (1, .05))):
        for j in range(n): an = 6.2832 * j / n; e = 1 + .12 * noise.noise(Vector((i, j * .7, k))); x, y = math.cos(an) * q * sx * e, math.sin(an) * q * sy * e; v.append((x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a), z + sz * h))
    f += [(0, 1 + j, 1 + (j + 1) % n) for j in range(n)] + [(1 + k * n + j, 1 + (k + 1) * n + j, 1 + (k + 1) * n + (j + 1) % n, 1 + k * n + (j + 1) % n) for k in range(2) for j in range(n)]
    return v, f, [c] * len(v), U(0, 1), U(0, 1)


def paver(sc, m):     # tile = 2.4 m: running bond of 0.6 x 0.3 m stones, subdivided for grain
    V, F, C = [], [], []; W, H, j = .25, .125, .0035
    for r in range(8):
        for q in range(4):
            x0 = q * W + (r % 2) * W / 2; y0 = r * H; g = U(.44, .60); warm = U(-.012, .02); h = U(-.0006, .0006); N, M = 36, 18; tl = (U(-.001, .001), U(-.001, .001))
            for dx in (0, -1):
                if dx and x0 + W <= 1: continue
                o = len(V)
                for b in range(M + 1):
                    for a in range(N + 1):
                        u, v = a / N, b / M; e = min(u * W, (1 - u) * W, v * H, (1 - v) * H); z = .006 + h + tl[0] * u + tl[1] * v - .0045 * max(0, 1 - e / .004) ** 2; V.append((x0 + dx + j / 2 + u * (W - j), y0 + j / 2 + v * (H - j), z)); n1 = U(-.07, .07) + .05 * noise.noise(Vector((x0 * 9 + u * 6, y0 * 9 + v * 3, 1))); C.append((g + n1 + warm, g + n1, g + n1 - warm))
                w = N + 1; F += [(o + b * w + a, o + b * w + a + 1, o + (b + 1) * w + a + 1, o + (b + 1) * w + a) for b in range(M) for a in range(N)]
    emit(sc, m, V, F, C); emit(sc, m, [(-1, -1, 0), (2, -1, 0), (2, 2, 0), (-1, 2, 0)], [(0, 1, 2, 3)], [(.16, .155, .145)] * 4)


for name, px in (('grass', 512), ('mulch', 512), ('gravel', 512), ('paver', 1024)):
    if ONLY and name not in ONLY: continue
    rnd.seed(name); sc, m = setup(px, *((2.6, .55, 48) if name != 'paver' else (2.4, .5, 40)))
    if name == 'grass': scatter(sc, m, grass, 9000, .09, (.05, .07, .025))
    elif name == 'mulch': scatter(sc, m, chip, 5200, .06, (.05, .032, .022))
    elif name == 'gravel': scatter(sc, m, stone, 2300, .05, (.12, .115, .105))
    else: paver(sc, m)
    sc.render.image_settings.file_format = 'PNG'; sc.render.filepath = os.path.join(OUT, 'tile_%s.png' % name); bpy.ops.render.render(write_still=True); print('tile', name)
