#!/bin/sh
# Full rebuild of the 3D walkthrough data.
# site.json (geometry read from the L-101 CAD drawing) -> terrain + ground texture -> ../scene.json, ../ground.webp, ../block.png
# Blender plant models -> plants.glb -> ../plants.json
# Needs: python3 with numpy, scipy, shapely, pillow; Blender 4.x (set BLENDER_PY_SITE to a folder with numpy for Blender's Python if its glTF export fails)
set -e
cd "$(dirname "$0")"
python3 terrain.py
python3 prep.py
blender -b --python assets.py -- "$PWD/plants.glb" > /dev/null 2>&1
python3 glb2json.py plants.glb ../plants.json
