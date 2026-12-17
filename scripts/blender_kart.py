"""Kart 3D v2 de calidad (Blender headless) — inspirado en karts de competición reales.

  blender -b -P scripts/blender_kart.py

Exporta assets/models/kart.glb y preview en /tmp/opencode/kart_preview.png.
Convención: el kart mira hacia -Y (Blender) → con yup mira +Z (Three.js).
Nodos runtime: Body, SteerFL, SteerFR, WheelFL/FR/RL/RR, Head, Flame.
Materiales teñibles por instancia: 'Paint' y 'Accent'.

Detalles de calidad (referencias: CAD de kart eléctrico, ingeniería de karts):
- chasis de tubos (bumper delantero, tubos laterales, eje trasero live-axle)
- morro con alerón delantero y endplates (Nassau panel), side pods Accent
- depósito de freno delante del asiento, motor con aletas, escape, corona +
  cadena y disco de freno trasero
- asiento bucket con laterales, columna + volante con rayos
- piloto con casco y visor; ruedas traseras más anchas que las delanteras
"""
import bpy
import math
import os
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(os.path.join(HERE, '..', 'assets', 'models', 'kart.glb'))
PREVIEW = '/tmp/opencode/kart_preview.png'

bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name, color, rough=0.5, metal=0.0, emit=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1.0)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*color, 1.0)
        b.inputs['Emission Strength'].default_value = emit
    return m


PAINT = mat('Paint', (1, 1, 1), 0.22, 0.4)            # se tiñe por kart en runtime
ACCENT = mat('Accent', (0.16, 0.19, 0.26), 0.3, 0.45)  # se tiñe por kart
DARK = mat('Dark', (0.09, 0.10, 0.13), 0.55, 0.5)
CHROME = mat('Chrome', (0.76, 0.79, 0.83), 0.14, 0.95)
TIRE = mat('Tire', (0.06, 0.06, 0.07), 0.92, 0.0)
SKIN = mat('Skin', (0.93, 0.72, 0.55), 0.8)
VISOR = mat('Visor', (0.04, 0.07, 0.11), 0.08, 0.7)
FLAME = mat('Flame', (1.0, 0.55, 0.15), 0.5, 0.0, emit=3.0)
SEAT = mat('Seat', (0.12, 0.13, 0.16), 0.85, 0.0)


def finish(obj, name, m, smooth=False):
    obj.name = name
    obj.data.materials.append(m)
    if smooth:
        try:
            bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
        except Exception:
            bpy.ops.object.shade_smooth()
    return obj


def box(name, size, loc, m, bevel=0.0, rot=(0, 0, 0), smooth=False):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel:
        bv = o.modifiers.new('bev', 'BEVEL')
        bv.width = bevel
        bv.segments = 2
        bv.limit_method = 'ANGLE'
    return finish(o, name, m, smooth)


def cyl(name, r, depth, loc, m, rot=(0, 0, 0), verts=20, smooth=True):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth,
                                        location=loc, rotation=rot)
    return finish(bpy.context.object, name, m, smooth)


def tube(name, p1, p2, r, m, verts=12):
    """Tubo entre dos puntos (cualquier orientación)."""
    a, b = Vector(p1), Vector(p2)
    d = b - a
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=d.length,
                                        location=(a + b) / 2)
    o = bpy.context.object
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = d.to_track_quat('Z', 'Y')
    return finish(o, name, m, True)


def sph(name, r, loc, m, scale=(1, 1, 1), subdiv=2, smooth=True):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdiv, radius=r, location=loc)
    o = bpy.context.object
    o.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    return finish(o, name, m, smooth)


def empty(name, loc):
    bpy.ops.object.empty_add(location=loc)
    o = bpy.context.object
    o.name = name
    return o


def parent(child, p):
    child.parent = p


# ---------- root ----------
root = empty('Kart', (0, 0, 0))
body = empty('Body', (0, 0, 0))
parent(body, root)

# ---------- chasis de tubos ----------
parent(box('kt_floor', (1.3, 2.6, 0.06), (0, 0.1, 0.26), DARK, 0.02), body)
# bumper delantero (arco de tubo en 3 tramos)
parent(tube('kt_bumperL', (-0.62, -1.35, 0.32), (-0.34, -1.62, 0.32), 0.04, DARK), body)
parent(tube('kt_bumperR', (0.62, -1.35, 0.32), (0.34, -1.62, 0.32), 0.04, DARK), body)
parent(tube('kt_bumperF', (-0.34, -1.62, 0.32), (0.34, -1.62, 0.32), 0.04, DARK), body)
# tubos laterales y traseros
for sx in (-1, 1):
    parent(tube(f'kt_side{sx}', (sx * 0.62, -1.35, 0.32), (sx * 0.62, 0.95, 0.32), 0.032, DARK), body)
parent(tube('kt_rearxtube', (-0.62, 0.95, 0.32), (0.62, 0.95, 0.32), 0.032, DARK), body)
# eje trasero (live axle) cromado
parent(cyl('kt_axle', 0.034, 1.78, (0, 0.92, 0.36), CHROME, rot=(0, math.pi / 2, 0), verts=12), body)
for sx in (-1, 1):  # bloques de cojinete
    parent(box(f'kt_hubblk{sx}', (0.16, 0.2, 0.16), (sx * 0.5, 0.92, 0.36), DARK, 0.02), body)

# ---------- morro + alerón delantero ----------
parent(box('kt_nose', (0.72, 0.95, 0.24), (0, -1.05, 0.44), PAINT, 0.09), body)
parent(box('kt_fwing', (1.34, 0.36, 0.05), (0, -1.74, 0.3), ACCENT, 0.02), body)
for sx in (-1, 1):
    parent(box(f'kt_fend{sx}', (0.05, 0.42, 0.2), (sx * 0.68, -1.74, 0.36), PAINT, 0.015), body)

# ---------- side pods + depósito ----------
for sx in (-1, 1):
    parent(box(f'kt_pod{sx}', (0.3, 1.25, 0.3), (sx * 0.74, -0.05, 0.46), ACCENT, 0.08), body)
parent(cyl('kt_fuel', 0.2, 0.34, (0, -0.52, 0.66), DARK, rot=(math.pi / 2, 0, 0), verts=16), body)
parent(cyl('kt_fuelcap', 0.07, 0.06, (0, -0.52, 0.87), CHROME, verts=10), body)

# ---------- asiento bucket ----------
parent(box('kt_seatbase', (0.74, 0.55, 0.12), (0, 0.42, 0.78), SEAT, 0.04), body)
for sx in (-1, 1):
    parent(box(f'kt_seatSide{sx}', (0.1, 0.5, 0.34), (sx * 0.38, 0.42, 0.92), SEAT, 0.04), body)
parent(box('kt_seatback', (0.68, 0.12, 0.62), (0, 0.74, 1.02), SEAT, 0.05,
           rot=(math.radians(-12), 0, 0)), body)

# ---------- dirección: columna + volante con rayos ----------
parent(tube('kt_column', (0, -0.28, 0.5), (0, -0.16, 1.06), 0.034, DARK), body)
bpy.ops.mesh.primitive_torus_add(major_radius=0.2, minor_radius=0.035,
                                 major_segments=22, minor_segments=10,
                                 location=(0, -0.15, 1.08),
                                 rotation=(math.radians(-62), 0, 0))
parent(finish(bpy.context.object, 'kt_swheel', DARK, True), body)
th = math.radians(-62)  # plano del volante (rotado sobre X)
for k in range(3):
    a = k * math.tau / 3 + math.pi / 2
    ca, sa = math.cos(a), math.sin(a)
    parent(tube(f'kt_spoke{k}', (0, -0.15, 1.08),
                (0.17 * ca, -0.15 - 0.17 * sa * math.sin(th), 1.08 + 0.17 * sa * math.cos(th)),
                0.016, CHROME, verts=8), body)
parent(cyl('kt_horn', 0.045, 0.05, (0, -0.15, 1.09), ACCENT, rot=(math.radians(-62), 0, 0), verts=10), body)
# tirantes de dirección a las ruedas delanteras
for sx in (-1, 1):
    parent(tube(f'kt_tie{sx}', (sx * 0.12, -0.3, 0.42), (sx * 0.62, -0.92, 0.34), 0.02, CHROME, verts=8), body)

# ---------- motor trasero: bloque, aletas, escape, corona, cadena, freno ----------
parent(box('kt_engblock', (0.56, 0.46, 0.4), (0, 1.02, 0.72), DARK, 0.03), body)
for i in range(4):
    parent(box(f'kt_fin{i}', (0.6, 0.05, 0.34), (0, 1.02, 0.58 + i * 0.095), CHROME, 0.01), body)
parent(tube('kt_exhaust', (0.26, 1.05, 0.68), (0.34, 1.5, 0.98), 0.05, CHROME), body)
parent(cyl('kt_sprocket', 0.17, 0.035, (0.3, 0.92, 0.36), DARK, rot=(0, math.pi / 2, 0), verts=24), body)
bpy.ops.mesh.primitive_torus_add(major_radius=0.17, minor_radius=0.018,
                                 major_segments=24, minor_segments=6,
                                 location=(0.3, 0.92, 0.36), rotation=(0, math.pi / 2, 0))
parent(finish(bpy.context.object, 'kt_chain', DARK, True), body)
parent(cyl('kt_bkdisk', 0.15, 0.03, (-0.3, 0.92, 0.36), CHROME, rot=(0, math.pi / 2, 0), verts=20), body)

# ---------- alerón trasero + pilotaje ----------
parent(box('kt_spoiler', (1.42, 0.38, 0.07), (0, 1.3, 1.42), ACCENT, 0.025), body)
for sx in (-1, 1):
    parent(box(f'kt_spplate{sx}', (0.05, 0.44, 0.36), (sx * 0.72, 1.3, 1.36), PAINT, 0.015), body)
    parent(tube(f'kt_spolegend{sx}', (sx * 0.7, 1.05, 0.85), (sx * 0.7, 1.28, 1.38), 0.03, DARK), body)
parent(box('kt_taillight', (0.42, 0.06, 0.09), (0, 1.28, 0.6), FLAME, 0.01), body)

# ---------- piloto ----------
parent(sph('kt_torso', 0.29, (0, 0.38, 1.14), ACCENT, scale=(1, 1, 1.25)), body)
for sx in (-1, 1):
    parent(tube(f'kt_arm{sx}', (sx * 0.24, 0.3, 1.22), (sx * 0.14, -0.1, 1.08), 0.06, ACCENT, verts=10), body)
head_e = empty('Head', (0, 0.42, 1.62))
parent(head_e, body)
parent(sph('kt_head', 0.22, (0, 0, 0), SKIN), head_e)
parent(sph('kt_helmet', 0.26, (0, 0.01, 0.04), PAINT, scale=(1, 1.05, 0.92)), head_e)
parent(box('kt_visor', (0.32, 0.11, 0.1), (0, -0.2, 0.04), VISOR, 0.02), head_e)
parent(box('kt_hstripe', (0.06, 0.5, 0.05), (0, 0.02, 0.24), ACCENT, 0.01), head_e)

# ---------- ruedas (traseras más anchas y mayores) ----------
def make_wheel(name, loc, steerable, rear):
    parts = []
    maj, mino = (0.26, 0.115) if rear else (0.235, 0.09)
    bpy.ops.mesh.primitive_torus_add(major_radius=maj, minor_radius=mino,
                                     major_segments=26, minor_segments=12,
                                     location=(0, 0, 0), rotation=(0, math.pi / 2, 0))
    t = finish(bpy.context.object, 't', TIRE, True)
    if rear:
        t.scale = (1.35, 1, 1)
        bpy.ops.object.transform_apply(scale=True)
    parts.append(t)
    rimr = 0.185 if rear else 0.15
    parts.append(cyl('r', rimr, 0.16 if rear else 0.13, (0, 0, 0), CHROME, rot=(0, math.pi / 2, 0), verts=16))
    parts.append(cyl('h', 0.055, 0.24 if rear else 0.2, (0, 0, 0), DARK, rot=(0, math.pi / 2, 0), verts=10))
    for k in range(5):
        a = k * math.tau / 5
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0))
        s = bpy.context.object
        s.scale = (0.045, 0.045, rimr * 1.7)
        bpy.ops.object.transform_apply(scale=True)
        s.rotation_euler = (a, 0, 0)
        parts.append(finish(s, 's', CHROME))
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    w = bpy.context.object
    w.name = name
    if steerable:
        e = empty('Steer' + name[-2:], loc)
        parent(e, root)
        parent(w, e)
    else:
        w.location = loc
        parent(w, root)
    return w


make_wheel('WheelFL', (-0.8, -0.92, 0.325), True, False)
make_wheel('WheelFR', (0.8, -0.92, 0.325), True, False)
make_wheel('WheelRL', (-0.86, 0.92, 0.375), False, True)
make_wheel('WheelRR', (0.86, 0.92, 0.375), False, True)

# ---------- flame ----------
bpy.ops.mesh.primitive_cone_add(vertices=14, radius1=0.2, depth=0.85,
                                location=(0, 1.62, 0.55),
                                rotation=(math.radians(-90), 0, 0))
fl = finish(bpy.context.object, 'Flame', FLAME, True)
parent(fl, body)

# ---------- preview ----------
scene = bpy.context.scene
cam_data = bpy.data.cameras.new('cam')
cam = bpy.data.objects.new('cam', cam_data)
scene.collection.objects.link(cam)
cam.location = (4.2, -4.2, 2.1)
tgt = bpy.data.objects.new('tgt', None)
tgt.location = (0, -0.1, 0.7)
scene.collection.objects.link(tgt)
con = cam.constraints.new('TRACK_TO')
con.target = tgt
scene.camera = cam
sun_d = bpy.data.lights.new('sun', 'SUN')
sun_d.energy = 3.5
sun = bpy.data.objects.new('sun', sun_d)
sun.rotation_euler = (math.radians(50), math.radians(-20), math.radians(30))
scene.collection.objects.link(sun)
w = bpy.data.worlds.new('w')
w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (0.35, 0.4, 0.5, 1)
scene.world = w
try:
    scene.render.engine = 'BLENDER_EEVEE_NEXT'
except Exception:
    scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x = 900
scene.render.resolution_y = 600
scene.render.filepath = PREVIEW
scene.render.image_settings.file_format = 'PNG'
bpy.ops.render.render(write_still=True)

# ---------- export ----------
bpy.ops.object.select_all(action='DESELECT')
for o in scene.objects:
    if o.name.startswith('kt_') or o.name in ('Kart', 'Body', 'Head', 'Flame') \
            or o.name.startswith(('Wheel', 'Steer')):
        o.select_set(True)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', use_selection=True, export_yup=True,
    export_apply=True, export_normals=True, export_materials='EXPORT',
    export_animations=False, export_skins=False, export_cameras=False, export_lights=False)
print('OK kart.glb:', os.path.getsize(OUT), 'bytes; preview:', PREVIEW)