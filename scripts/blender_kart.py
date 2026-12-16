"""Kart 3D de calidad generado con Blender headless (estilo gavacircuit: cages + bises).

  blender -b -P scripts/blender_kart.py

Exporta assets/models/kart.glb y un preview PNG en /tmp/opencode/kart_preview.png.
Convención: el kart mira hacia -Y (Blender) → al exportar con yup mira +Z (Three.js).
Nodos para animación en runtime: Body, SteerFL, SteerFR, WheelFL/FR/RL/RR, Head, Flame.
Materiales teñibles por instancia: 'Paint' (color del piloto) y 'Accent'.
"""
import bpy
import math
import os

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


PAINT = mat('Paint', (1, 1, 1), 0.25, 0.35)          # se tiñe por kart en runtime
ACCENT = mat('Accent', (0.16, 0.19, 0.26), 0.3, 0.4) # se tiñe por kart
DARK = mat('Dark', (0.10, 0.11, 0.14), 0.5, 0.5)
CHROME = mat('Chrome', (0.75, 0.78, 0.82), 0.15, 0.95)
TIRE = mat('Tire', (0.07, 0.07, 0.08), 0.9, 0.0)
SKIN = mat('Skin', (0.93, 0.72, 0.55), 0.8)
VISOR = mat('Visor', (0.05, 0.08, 0.12), 0.1, 0.6)
FLAME = mat('Flame', (1.0, 0.55, 0.15), 0.5, 0.0, emit=3.0)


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

# ---------- chasis ----------
box('kt_floor', (1.4, 2.9, 0.08), (0, 0.1, 0.30), DARK, 0.02)
ch = box('kt_chassis', (1.25, 2.3, 0.34), (0, 0.15, 0.52), PAINT, 0.06)
parent(ch, body)
nose = box('kt_nose', (0.8, 1.1, 0.26), (0, -1.25, 0.48), PAINT, 0.08)
parent(nose, body)
# parachoques delantero (une morro y morro bajo)
parent(box('kt_bumper', (1.5, 0.1, 0.14), (0, -1.72, 0.40), DARK, 0.02), body)
for sx in (-1, 1):
    parent(box(f'kt_pod{sx}', (0.32, 1.4, 0.32), (sx * 0.74, 0.05, 0.48), PAINT, 0.07), body)
eng = box('kt_engine', (0.7, 0.55, 0.5), (0, 1.0, 0.82), DARK, 0.04)
parent(eng, body)
for sx in (-1, 1):
    parent(cyl(f'kt_pipe{sx}', 0.09, 0.45, (sx * 0.25, 1.28, 0.80), CHROME,
               rot=(math.pi / 2, 0, 0), verts=14), body)
parent(box('kt_seat', (0.8, 0.5, 0.18), (0, 0.55, 0.85), DARK, 0.05), body)
parent(box('kt_seatback', (0.7, 0.12, 0.62), (0, 0.84, 1.05), DARK, 0.04,
           rot=(math.radians(-10), 0, 0)), body)
# columna + volante
parent(cyl('kt_column', 0.05, 0.55, (0, 0.02, 0.95), DARK,
           rot=(math.radians(-64), 0, 0), verts=10), body)
bpy.ops.mesh.primitive_torus_add(major_radius=0.24, minor_radius=0.045,
                                 major_segments=20, minor_segments=10,
                                 location=(0, -0.14, 1.13),
                                 rotation=(math.radians(-64), 0, 0))
parent(finish(bpy.context.object, 'kt_wheel', DARK, True), body)
# alerón trasero
parent(box('kt_spoiler', (1.5, 0.4, 0.1), (0, 1.35, 1.45), ACCENT, 0.03), body)
for sx in (-1, 1):
    parent(box(f'kt_spolsup{sx}', (0.08, 0.12, 0.5), (sx * 0.55, 1.3, 1.2), DARK, 0.02), body)
parent(box('kt_taillight', (0.45, 0.06, 0.09), (0, 1.32, 0.62), FLAME, 0.01), body)

# ---------- piloto ----------
parent(sph('kt_torso', 0.3, (0, 0.42, 1.18), ACCENT, scale=(1, 1, 1.25)), body)
for sx in (-1, 1):
    parent(cyl(f'kt_arm{sx}', 0.065, 0.5, (sx * 0.24, 0.18, 1.22), ACCENT,
               rot=(math.radians(77), 0, sx * math.radians(-14)), verts=10), body)
head_e = empty('Head', (0, 0.42, 1.62))
parent(head_e, body)
parent(sph('kt_head', 0.24, (0, 0, 0), SKIN), head_e)
parent(sph('kt_helmet', 0.27, (0, 0.01, 0.04), PAINT, scale=(1, 1.05, 0.9)), head_e)
parent(box('kt_visor', (0.34, 0.12, 0.11), (0, -0.21, 0.04), VISOR, 0.02), head_e)

# ---------- ruedas ----------
def make_wheel(name, loc, steerable):
    parts = []
    bpy.ops.mesh.primitive_torus_add(major_radius=0.26, minor_radius=0.105,
                                     major_segments=24, minor_segments=12,
                                     location=(0, 0, 0), rotation=(0, math.pi / 2, 0))
    parts.append(finish(bpy.context.object, 't', TIRE, True))
    parts.append(cyl('r', 0.165, 0.30, (0, 0, 0), CHROME, rot=(0, math.pi / 2, 0), verts=16))
    parts.append(cyl('h', 0.06, 0.34, (0, 0, 0), CHROME, rot=(0, math.pi / 2, 0), verts=10))
    for k in range(5):
        a = k * math.tau / 5
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0))
        s = bpy.context.object
        s.scale = (0.05, 0.05, 0.30)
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


make_wheel('WheelFL', (-0.84, -0.95, 0.36), True)
make_wheel('WheelFR', (0.84, -0.95, 0.36), True)
make_wheel('WheelRL', (-0.84, 0.85, 0.36), False)
make_wheel('WheelRR', (0.84, 0.85, 0.36), False)

# ---------- flame ----------
bpy.ops.mesh.primitive_cone_add(vertices=14, radius1=0.22, depth=0.9,
                                location=(0, 1.7, 0.6),
                                rotation=(math.radians(-90), 0, 0))
fl = finish(bpy.context.object, 'Flame', FLAME, True)
parent(fl, body)

# ---------- preview ----------
scene = bpy.context.scene
cam_data = bpy.data.cameras.new('cam')
cam = bpy.data.objects.new('cam', cam_data)
scene.collection.objects.link(cam)
cam.location = (4.4, -4.4, 2.3)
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