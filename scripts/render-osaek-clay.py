# /// script
# requires-python = ">=3.11,<3.12"
# dependencies = ["bpy==5.0.1"]
# ///
"""Bake the interactive market's ground layer with Blender Cycles.

From the repository root, use Node 22, uv and cwebp:
    uv run --no-project scripts/render-osaek-clay.py
    uv run --no-project scripts/render-osaek-clay.py --preview /tmp/osaek.png

No Blender, Python or asset-generation step runs in the app or on Vercel.
"""
import argparse
import json
import math
from pathlib import Path
import subprocess
import tempfile

import bpy

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--preview", type=Path)
parser.add_argument("--density", type=int, help="pixels per guide unit")
parser.add_argument("--core", action="store_true", help="preview only the high-resolution centre")
parser.add_argument("--samples", type=int)
args = parser.parse_args()
density = args.density or (2 if args.preview else 7)
layout = json.loads(Path("src/lib/map/osaek-layout.json").read_text())
out = Path("src/app/market/osaek/clay")
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = args.samples or (6 if args.preview else 32)
scene.cycles.max_bounces = 4
scene.cycles.diffuse_bounces = 3
scene.cycles.glossy_bounces = 1
scene.cycles.use_denoising = True
scene.cycles.adaptive_threshold = .035
scene.cycles.seed = 152
scene.render.threads_mode = "FIXED"
scene.render.threads = 6
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGB"
scene.render.image_settings.compression = 15
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.view_settings.exposure = .42

with tempfile.TemporaryDirectory() as tmp:
    meshfile = Path(tmp) / "district.ply"
    subprocess.run(["node", "--experimental-strip-types", "scripts/build-osaek-model.mjs", meshfile], check=True)
    bpy.ops.wm.ply_import(filepath=str(meshfile), import_colors="SRGB")

model = bpy.context.object
mat = bpy.data.materials.new("Plasticine")
tree = mat.node_tree
shader = tree.nodes.get("Principled BSDF")
shader.inputs["Roughness"].default_value = .68
shader.inputs["Specular IOR Level"].default_value = .27
pigment = tree.nodes.new("ShaderNodeVertexColor")
pigment.layer_name = model.data.color_attributes[0].name
tree.links.new(pigment.outputs["Color"], shader.inputs["Base Color"])
# Fine grain in world space. Keep the scale consistent across all the models.
coords = tree.nodes.new("ShaderNodeTexCoord")
grain = tree.nodes.new("ShaderNodeTexNoise")
grain.inputs["Scale"].default_value = 2.6
grain.inputs["Detail"].default_value = 2
bump = tree.nodes.new("ShaderNodeBump")
bump.inputs["Strength"].default_value = .19
bump.inputs["Distance"].default_value = .11
tree.links.new(coords.outputs["Object"], grain.inputs["Vector"])
tree.links.new(grain.outputs["Fac"], bump.inputs["Height"])
tree.links.new(bump.outputs["Normal"], shader.inputs["Normal"])
model.data.materials.append(mat)


def place(data, location):
    obj = bpy.data.objects.new(data.name, data)
    scene.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = (-obj.location).to_track_quat("-Z", "Y").to_euler()
    return obj


# North stays up. Orthographic foreshortening cancels the depth scale in JS.
angle = math.radians(layout["elevation"])
scene.camera = place(bpy.data.cameras.new("Guide"), (0, -700 * math.cos(angle), 700 * math.sin(angle)))
scene.camera.data.type = "ORTHO"
scene.camera.data.clip_end = 2000
scene.world = bpy.data.worlds.new("Skylight")
scene.world.color = (.74, .79, .91)
for name, direction, energy, color, width in [
    ("Sun", (-42, -28, 62), 3.55, (1, .88, .72), 19),
    ("Rim", (36, 42, 24), .87, (1, .93, .8), 38),
]:
    light = bpy.data.lights.new(name, type="SUN")
    light.energy = energy
    light.color = color
    light.angle = math.radians(width)
    place(light, direction)


def render(frame, scale, core):
    width, height = layout["detail" if core else "guide"]
    scene.camera.data.ortho_scale = max(width, height)
    scene.render.resolution_x = width * scale
    scene.render.resolution_y = height * scale
    scene.render.filepath = str(frame.resolve())
    bpy.ops.render.render(write_still=True)


if args.preview:
    render(args.preview, density, args.core)
else:
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        frame = Path(tmp) / "guide.png"
        for core, scale, quality, file in [(False, 2, 86, "guide.webp"), (True, density, 88, "detail.webp")]:
            render(frame, scale, core)
            subprocess.run(["cwebp", "-quiet", "-m", "6", "-q", str(quality),
                            str(frame), "-o", out / file], check=True)
