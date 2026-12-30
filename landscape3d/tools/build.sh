#!/bin/sh
# Rebuild of the 3D walkthrough data.
#   tools/build.sh             ground, planting data and plant models
#   tools/build.sh --textures  also renders the leaf/flower sprites and the surface tiles again (Cycles, several minutes)
# site.json (geometry read from the L-101 CAD drawing) -> terrain -> sky shadow (Blender) -> ../ground.webp, ../mask.webp -> ../scene.json, ../block.png
# Blender plant and furniture models -> ../plants.json
# Needs: python3 with numpy, scipy, shapely, pillow; Blender 4.x (set BLENDER_PY_SITE to a folder with numpy if Blender's Python has none)
set -e
cd "$(dirname "$0")"
bl() { blender -b --python-exit-code 1 --python "$@" > work/blender.log 2>&1 || { tail -20 work/blender.log; exit 1; }; }
mkdir -p work
if [ "$1" = "--textures" ]; then
  bl atlas.py -- "$PWD/work/atlas"
  python3 pack.py work/atlas ..
  bl tiles.py -- "$PWD/work/tiles"
  python3 walls.py work/tiles ..
fi
python3 terrain.py
bl ao.py -- "$PWD/ao.png"
python3 ground.py
python3 prep.py
bl assets.py -- "$PWD/../plants.json"
