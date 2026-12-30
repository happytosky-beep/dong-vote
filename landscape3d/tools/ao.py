"""Blender (Cycles): soft sky shadow on the ground (ambient occlusion next to buildings and walls) -> ao.png
Seen straight down, lit only by an even sky. ground.py multiplies it into the ground colours.
usage: BLENDER_PY_SITE=<folder with numpy> blender -b --python ao.py -- ao.png"""
import os, sys
if os.environ.get('BLENDER_PY_SITE'): sys.path.insert(0, os.environ['BLENDER_PY_SITE'])
import bpy, json, math, numpy as np
from mathutils.geometry import tessellate_polygon
from mathutils import Vector
OUT = sys.argv[sys.argv.index('--') + 1]; D = os.path.dirname(os.path.abspath(__file__)) + '/'
S = json.load(open(D + 'site2.json')); H = np.load(D + 'height.npy'); G = S['grid']
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 2
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); sc.view_settings.view_transform = 'Raw'
m = bpy.data.materials.new('m'); m.use_nodes = True; m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.5, .5, .5, 1); m.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 1; m.node_tree.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value = 0
def add(V, F): me = bpy.data.meshes.new('o'); me.from_pydata(V, [], F); me.materials.append(m); sc.collection.objects.link(bpy.data.objects.new('o', me))
# site x,z (z south) -> Blender x,-z
n, k = G['h'], G['w']; add([(G['x0'] + j, -(G['z0'] + i), float(H[i, j])) for i in range(n) for j in range(k)], [(i * k + j, (i + 1) * k + j, (i + 1) * k + j + 1, i * k + j + 1) for i in range(n - 1) for j in range(k - 1)])
def block(P, y0, y1):
    N = len(P); V = [(x, -z, y) for y in (y0, y1) for x, z in P]; add(V, [(i, (i + 1) % N, N + (i + 1) % N, N + i) for i in range(N)] + [tuple(N + q for q in t) for t in tessellate_polygon([[Vector((x, -z, 0)) for x, z in P]])])
def ring(P): return P[:-1] if P[0] == P[-1] else P
for b in S['buildings']: block(ring(b['p']), b['base'] - 3, b['base'] + (4 if b['a'] < 150 else 13))
for p in S['neighbors']: P = ring(p); y = min(float(H[min(n - 1, max(0, int(z - G['z0']))), min(k - 1, max(0, int(x - G['x0'])))]) for x, z in P); block(P, y - 3, y + 15.6)
for key in ('wall_main', 'wall_west'):
    W = S[key]; add([(q[0], -q[1], y) for q in W for y in (q[2] - 1, q[3])], [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(W) - 1)])
c = bpy.data.cameras.new('c'); c.type = 'ORTHO'; c.ortho_scale = 409.6; c.clip_end = 500; o = bpy.data.objects.new('c', c); o.location = (G['x0'] + 204.8, -(G['z0'] + 102.4), 200); sc.collection.objects.link(o); sc.camera = o
sc.render.resolution_x, sc.render.resolution_y = 2048, 1024; sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'BW'; sc.render.image_settings.color_depth = '16'; sc.render.filepath = OUT; bpy.ops.render.render(write_still=True)
