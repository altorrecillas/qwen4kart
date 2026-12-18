"""Grada F1 de calidad (GLB) para Karts de barrio — Blender headless.

  blender -b -P scripts/blender_stand.py

Exporta assets/models/stand.glb + preview /tmp/opencode/stand_preview.png.

Diseño (referencias: gradas COTA/Spa/Monza):
- banquinas de hormigón pretilado (8 filas, rise 0.55, depth 1.05, ancho 26)
- barandilla delantera y trasera
- roof curvo en voladizo (arco suave) sobre 4 pilares de acero traseros +
  tirantes diagonales; fascia frontal con franja ámbar (publicidad)
- fachada trasera de listones
Convención de ejes (export_yup): el frente de la grada mira a -Y blender
(= +Z glTF/three, hacia la pista); las filas suben hacia -Y blender.
El juego colocará filas en z = fila*1.05 y asientos en y = 0.55*(fila+1).
"""
import bpy
import bmesh
import math
import os
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(os.path.join(HERE, '..', 'assets', 'models', 'stand.glb'))
PREVIEW = '/tmp/opencode/stand_preview.png'

bpy.ops.wm.read_factory_settings(use_empty=True)

ROWS = 8
RISE = 0.55
DEPTH = 1.05
WIDTH = 26.0


def mat(name, color, rough=0.6, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1.0)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    return m


CONC = mat('Conc', (0.60, 0.62, 0.66), 0.9)
STEEL = mat('Steel', (0.15, 0.17, 0.21), 0.45, 0.7)
ROOF = mat('Roof', (0.90, 0.91, 0.93), 0.5)
FASCIA = mat('Fascia', (0.05, 0.08, 0.14), 0.5)
AMBER = mat('Amber', (0.95, 0.62, 0.06), 0.4, 0.3)
RAIL = mat('Rail', (0.45, 0.48, 0.53), 0.4, 0.6)


def finish(obj, name, m, smooth=False):
    obj.name = name
    obj.data.materials.append(m)
    if smooth:
        try:
            bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
        except Exception:
            bpy.ops.object.shade_smooth()
    return obj


def box(name, size, loc, m, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    return finish(o, name, m)


def tube(name, p1, p2, r, m, verts=10):
    a, b = Vector(p1), Vector(p2)
    d = b - a
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=d.length,
                                        location=(a + b) / 2)
    o = bpy.context.object
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = d.to_track_quat('Z', 'Y')
    return finish(o, name, m, True)


root = bpy.data.objects.new('Stand', None)
bpy.context.collection.objects.link(root)


def parent(o):
    o.parent = root


# ---- banquinas (filas de hormigón, suben hacia -Y) ----
for r in range(ROWS):
    h = RISE * (r + 1)
    parent(box(f'st_row{r}', (WIDTH, DEPTH, h),
               (0, -(r * DEPTH + DEPTH / 2), h / 2), CONC))

TOP = RISE * ROWS            # 4.4
BACK = -(ROWS * DEPTH)       # -8.4

# ---- barandillas (delantera y trasera) ----
for zz in (0.55, 1.05):
    parent(box('st_railF', (WIDTH, 0.07, 0.07), (0, 0.08, zz), RAIL))
for i in range(14):
    x = -WIDTH / 2 + 0.6 + i * (WIDTH - 1.2) / 13
    parent(box(f'st_postF{i}', (0.06, 0.06, 1.05), (x, 0.08, 0.52), RAIL))
for zz in (TOP + 0.5, TOP + 1.0):
    parent(box('st_railB', (WIDTH, 0.07, 0.07), (0, BACK - DEPTH + 0.1, zz), RAIL))

# ---- pilares traseros de acero + tirantes al roof ----
ROOF_Z = TOP + 2.6           # 7.0 borde; arco +0.5 en el centro
for x in (-9.5, 9.5):
    parent(box(f'st_col{x}', (0.55, 0.55, ROOF_Z + 0.4), (x, BACK - 1.4, (ROOF_Z + 0.4) / 2), STEEL))
    parent(tube(f'st_tieF{x}', (x, BACK - 1.4, ROOF_Z - 0.6), (x, 0.8, ROOF_Z - 0.35), 0.13, STEEL))
    parent(tube(f'st_tieM{x}', (x, BACK - 1.4, ROOF_Z - 2.2), (x, -4.5, ROOF_Z + 0.15), 0.11, STEEL))

# ---- roof curvo (arco suave) con solidify ----
mesh = bpy.data.meshes.new('roof')
obj = bpy.data.objects.new('st_roof', mesh)
bpy.context.collection.objects.link(obj)
bm = bmesh.new()
N = 14
y0, y1 = 1.6, BACK - 1.8     # alero delantero hasta detrás de pilares
xs = (-WIDTH / 2 - 0.8, WIDTH / 2 + 0.8)
arc = []
for i in range(N):
    t = i / (N - 1)
    y = y0 + (y1 - y0) * t
    z = ROOF_Z + 0.55 * math.sin(math.pi * t)  # arco
    arc.append((y, z))
v0 = [bm.verts.new((xs[0], y, z)) for y, z in arc]
v1 = [bm.verts.new((xs[1], y, z)) for y, z in arc]
for i in range(N - 1):
    bm.faces.new((v0[i], v0[i + 1], v1[i + 1], v1[i]))
bm.to_mesh(mesh)
bm.free()
sol = obj.modifiers.new('sol', 'SOLIDIFY')
sol.thickness = 0.22
sol.offset = 0
bpy.context.view_layer.objects.active = obj
bpy.ops.object.modifier_apply(modifier='sol')
finish(obj, 'st_roof', ROOF)
parent(obj)

# ---- fascia frontal con franja ámbar ----
parent(box('st_fascia', (WIDTH + 1.6, 0.16, 0.75), (0, y0 + 0.1, ROOF_Z - 0.45), FASCIA))
parent(box('st_stripe', (WIDTH + 1.6, 0.17, 0.14), (0, y0 + 0.1, ROOF_Z - 0.88), AMBER))

# ---- fachada trasera de listones ----
for i in range(18):
    x = -WIDTH / 2 + 0.5 + i * (WIDTH - 1.0) / 17
    parent(box(f'st_slat{i}', (0.5, 0.1, 2.6), (x, BACK - 2.2, TOP + 0.6), STEEL))
parent(box('st_backwall', (WIDTH, 0.12, 1.2), (0, BACK - 2.3, 0.6), CONC))

# ---- preview ----
scene = bpy.context.scene
cam_d = bpy.data.cameras.new('cam')
cam = bpy.data.objects.new('cam', cam_d)
scene.collection.objects.link(cam)
cam.location = (30, -26, 14)
tgt = bpy.data.objects.new('tgt', None)
tgt.location = (0, -4, 3)
scene.collection.objects.link(tgt)
con = cam.constraints.new('TRACK_TO')
con.target = tgt
scene.camera = cam
sun_d = bpy.data.lights.new('sun', 'SUN')
sun_d.energy = 3.2
sun = bpy.data.objects.new('sun', sun_d)
sun.rotation_euler = (math.radians(55), 0, math.radians(-35))
scene.collection.objects.link(sun)
w = bpy.data.worlds.new('w')
w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (0.5, 0.65, 0.8, 1)
scene.world = w
try:
    scene.render.engine = 'BLENDER_EEVEE_NEXT'
except Exception:
    scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x = 900
scene.render.resolution_y = 560
scene.render.filepath = PREVIEW
scene.render.image_settings.file_format = 'PNG'
bpy.ops.render.render(write_still=True)

# ---- export ----
bpy.ops.object.select_all(action='DESELECT')
for o in scene.objects:
    if o.name.startswith('st_') or o.name == 'Stand':
        o.select_set(True)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', use_selection=True, export_yup=True,
    export_apply=True, export_normals=True, export_materials='EXPORT',
    export_animations=False, export_skins=False, export_cameras=False, export_lights=False)
print('OK stand.glb:', os.path.getsize(OUT), 'bytes; preview:', PREVIEW)