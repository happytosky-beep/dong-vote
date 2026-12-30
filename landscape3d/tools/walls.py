"""seamless wall tiles (numpy height fields lit from above) + all tiles -> ../t_*.webp
rock (natural stone bank, 3 m), gunite (sprayed dark retaining wall, 2.4 m), granite (1.2 x 0.6 m facade panels, 2.4 m), bark (0.8 m)
usage: python3 walls.py <dir with tile_*.png> <page folder>"""
import sys, os, numpy as np
from PIL import Image
from scipy import ndimage as ndi
src, out = sys.argv[1], sys.argv[2]; rng = np.random.default_rng(2)


def fbm(n, f0, oct=5, g=.5):       # periodic value noise
    a = np.zeros((n, n), np.float32); amp = 1; f = f0
    for _ in range(oct):
        if f > n: break
        k = rng.random((f, f)).astype(np.float32); c = np.arange(n) * f / n; a += amp * (ndi.map_coordinates(k, np.meshgrid(c, c, indexing='ij'), order=3 if f > 3 else 1, mode='grid-wrap') - .5); amp *= g; f *= 2
    return a / np.abs(a).max()


def shade(h, scale, sun=(-.45, -.75, .62), ao=9, amb=.55):
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * scale; gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * scale; nz = 1 / np.sqrt(gx * gx + gy * gy + 1); s = np.array(sun) / np.linalg.norm(sun)
    d = np.clip((-gx * s[0] - gy * s[1] + s[2]) * nz, 0, None); occ = np.clip((ndi.gaussian_filter(h, ao, mode='wrap') - h) * 2.4, 0, .75); return (amb + (1.35 - amb) * d) * (1 - occ)


def rock(n=1024, cells=95):
    P = rng.random((1, 2)); 
    while len(P) < cells:            # spread points
        c = rng.random((40, 2)); d = np.abs(c[:, None] - P[None]); d = np.minimum(d, 1 - d); P = np.vstack([P, c[np.hypot(d[..., 0] * .8, d[..., 1] * 1.25).min(1).argmax()]])
    y, x = np.mgrid[0:n, 0:n] / n; wx = fbm(n, 5) * .016; wy = fbm(n, 5) * .016; D = np.empty((cells, n, n), np.float32)
    for i, (a, b) in enumerate(P): dx = np.abs((x + wx) % 1 - a); dy = np.abs((y + wy) % 1 - b); dx = np.minimum(dx, 1 - dx); dy = np.minimum(dy, 1 - dy); D[i] = np.hypot(dx * .8, dy * 1.25)
    o = np.argsort(D, 0)[:2]; f1 = np.take_along_axis(D, o[:1], 0)[0]; f2 = np.take_along_axis(D, o[1:2], 0)[0]; e = f2 - f1; idx = o[0]
    tl = rng.uniform(-1, 1, (cells, 2)); cx = ((x + wx - P[idx, 0] + .5) % 1 - .5); cy = ((y + wy - P[idx, 1] + .5) % 1 - .5); dome = np.clip(e / .03, 0, 1) ** .55
    h = dome * (.55 + rng.uniform(-.12, .12, cells)[idx]) + dome * (tl[idx, 0] * cx + tl[idx, 1] * cy) * 2.2 + dome * (fbm(n, 12, 6, .6) * .10); g = rng.uniform(.40, .66, cells)[idx]; w = rng.uniform(-.03, .07, cells)[idx]
    l = shade(h, 34, ao=10) * (.35 + .65 * np.clip(e / .012, 0, 1)); t = g * (1 + .22 * fbm(n, 24, 5, .7)); return np.stack([t * (1 + w), t, t * (1 - w)], -1) * l[..., None]


def gunite(n=512):
    h = fbm(n, 20, 5, .8) * .5 + np.abs(fbm(n, 60, 3, .6)) * .5; l = shade(h, 2.6, ao=4, amb=.7); s = .5 * (1 + .12 * fbm(n, 3, 3) + .05 * fbm(n, 90, 2)); return np.stack([s, s, s * 1.01], -1) * l[..., None]


def granite(n=1024):               # travertine-like beige panels with open joints
    px = n / 2.4; y, x = np.mgrid[0:n, 0:n]; out_ = np.zeros((n, n, 3), np.float32); base = fbm(n, 128, 3, .8); vein = ndi.gaussian_filter(rng.random((n, n)), (1.2, 26), mode='wrap'); vein = (vein - vein.mean()) / vein.std(); pits = ndi.gaussian_filter(rng.random((n, n)), (1.0, 3.2), mode='wrap'); pits = np.clip((pits - pits.mean()) / pits.std() - 1.9, 0, 2)
    r = (y / (.6 * px)).astype(int) % 4; xx = (x + (r % 2) * .6 * px) % n; q = (xx / (1.2 * px)).astype(int) % 2; pid = r * 2 + q; speck = ndi.gaussian_filter(rng.random((n, n)), .8, mode='wrap'); speck = (speck - speck.mean()) / speck.std(); blot = ndi.gaussian_filter(rng.random((n, n)), (5, 14), mode='wrap'); blot = (blot - blot.mean()) / blot.std(); tone = rng.uniform(.95, 1.04, 8)[pid]; t = .74 * tone * (1 + .012 * vein + .020 * blot + .040 * speck + .02 * base - .05 * pits - .10 * (speck < -2.2))
    ex = np.minimum(xx % (1.2 * px), 1.2 * px - xx % (1.2 * px)); ey = np.minimum(y % (.6 * px), .6 * px - y % (.6 * px)); e = np.minimum(ex, ey); j = np.clip((e - 1.2) / 1.6, 0, 1); t = t * (.42 + .58 * j); up = np.clip(1 - np.abs((y % (.6 * px)) - 4) / 2.5, 0, 1) * .10; t = t * (1 + up); return np.stack([t * 1.02, t, t * .955], -1)


def bark(n=512):
    y, x = np.mgrid[0:n, 0:n] / n; w = fbm(n, 6, 4) * .05; v = np.abs(np.sin((x + w) * math_pi * 11 + fbm(n, 8, 3) * 2.6)); h = v ** .7 * .5 + ndi.gaussian_filter(rng.random((n, n)), (12, 1.2), mode='wrap') * 1.2 + fbm(n, 30, 4) * .10; return np.repeat((shade(h, 7, sun=(-.8, -.25, .55), ao=5) * (.5 + .05 * fbm(n, 7)))[..., None], 3, -1)


math_pi = np.pi
def save(name, a, target=.5, q=68, gray=False, sat=1.0):
    """normalise to a mean of `target` (linear multiplier: page colour x tile / target), store display-referred"""
    m = a.mean((0, 1)); a = a / (m if gray is False else a.mean()) * target; lum = a.mean(-1, keepdims=True); a = lum + (a - lum) * sat; im = Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)); f = os.path.join(out, 't_%s.webp' % name); im.save(f, quality=q, method=6); print(name, im.size, os.path.getsize(f), 'std', round(float(lum.std()), 3))


lin = lambda f: (np.asarray(Image.open(os.path.join(src, f)).convert('RGB')).astype(np.float32) / 255) ** 1.0
only = sys.argv[3].split(',') if len(sys.argv) > 3 else None
JOB = {'grass': lambda: save('grass', lin('tile_grass.png'), .42), 'mulch': lambda: save('mulch', lin('tile_mulch.png'), .36), 'gravel': lambda: save('gravel', lin('tile_gravel.png'), .46), 'paver': lambda: save('paver', lin('tile_paver.png'), .5, 62),
       'rock': lambda: save('rock', rock(), .45, 62), 'gunite': lambda: save('gunite', gunite(), .5, 60), 'granite': lambda: save('granite', granite(), .62, 62), 'bark': lambda: save('bark', bark(), .5, 60)}
for k, f in JOB.items():
    if not only or k in only: f()
