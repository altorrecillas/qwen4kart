"""Kart 3D v3 "cartoon chunky" (Blender headless) — rediseño con referencias.

  blender -b -P scripts/blender_kart.py

Exporta assets/models/kart.glb y preview en /tmp/opencode/kart_preview.png.
Convención: el kart mira hacia -Y (Blender) → con yup mira +Z (Three.js).
Nodos runtime: Body, SteerFL, SteerFR, WheelFL/FR/RL/RR, Head, Flame.
Materiales teñibles por instancia: 'Paint' y 'Accent'.

Principios de diseño (investigación v1.124: kart arcade estilo Mario Kart /
CTR + ingeniería de kart real):
- SILUETA chunky y exagerada: carrocería moldeada (cowl morro, guardabarros,
  side pods) sobre chasis de tubos; rueda trasera mayor y más ancha que la
  delantera; paso corto; alerón trasero prominente con endplates.
- DETALLE legible a distancia: faros redondos cromados (alineados con las
  bombillas del runtime), doble escape cromado, panel trasero con pilotillo,
  volante con rayos, suspensión vista (tie rods + eje live-axle).
- PILOTO con carácter: mono Accent con hombreras y guantes, casco grande con
  mentonera, visor envolvente, alerón de casco y franja.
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
LAMP = mat('Lamp', (1.0, 0.93, 0.75), 0.3, 0.0, emit=2.2)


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

# ---------- chasis de tubos (esqueleto visible) ----------
parent(box('kt_floor', (1.3, 2.6, 0.06), (0, 0.1, 0.26), DARK, 0.02), body)
# bumper delantero (arco de tubo en 3 tramos)
parent(tube('kt_bumperL', (-0.66, -1.42, 0.3), (-0.36, -1.72, 0.3), 0.045, DARK), body)
parent(tube('kt_bumperR', (0.66, -1.42, 0.3), (0.36, -1.72, 0.3), 0.045, DARK), body)
parent(tube('kt_bumperF', (-0.36, -1.72, 0.3), (0.36, -1.72, 0.3), 0.045, DARK), body)
# tubos laterales y traseros
for sx in (-1, 1):
    parent(tube(f'kt_side{sx}', (sx * 0.66, -1.42, 0.3), (sx * 0.66, 1.0, 0.3), 0.035, DARK), body)
parent(tube('kt_rearxtube', (-0.66, 1.0, 0.3), (0.66, 1.0, 0.3), 0.035, DARK), body)
# eje trasero (live axle) cromado
parent(cyl('kt_axle', 0.036, 1.86, (0, 0.95, 0.445), CHROME, rot=(0, math.pi / 2, 0), verts=12), body)
for sx in (-1, 1):  # bloques de cojinete
    parent(box(f'kt_hubblk{sx}', (0.16, 0.2, 0.16), (sx * 0.52, 0.95, 0.445), DARK, 0.02), body)

# ---------- carrocería moldeada: morro + guardabarros ----------
# cowl morro (caja muy chaflanada: look de carrocería inyectada).
# Ancho 0.84 a propósito: las bombillas del runtime (±0.55) brillan junto al
# costado sin quedar tapadas por la carrocería.
parent(box('kt_cowl', (0.84, 1.05, 0.3), (0, -1.12, 0.5), PAINT, 0.13,
           rot=(math.radians(-5), 0, 0)), body)
# cresta central del morro
parent(box('kt_cowlridge', (0.3, 0.9, 0.16), (0, -1.1, 0.66), PAINT, 0.07,
           rot=(math.radians(-8), 0, 0)), body)
# guardabarros delanteros sobre las ruedas (tapa la corona de la rueda)
for sx in (-1, 1):
    parent(box(f'kt_fender{sx}', (0.4, 0.72, 0.3), (sx * 0.82, -0.95, 0.6), PAINT, 0.11), body)
# alerón delantero + endplates
parent(box('kt_fwing', (1.5, 0.38, 0.05), (0, -1.78, 0.28), ACCENT, 0.02), body)
for sx in (-1, 1):
    parent(box(f'kt_fendplate{sx}', (0.05, 0.44, 0.2), (sx * 0.76, -1.78, 0.34), PAINT, 0.015), body)

# ---------- faros redondos (alineados con bombillas del runtime) ----------
for sx in (-1, 1):
    parent(cyl(f'kt_lampbody{sx}', 0.11, 0.1, (sx * 0.5, -1.5, 0.56), CHROME,
               rot=(math.radians(84), 0, 0), verts=14), body)
    parent(cyl(f'kt_lamlens{sx}', 0.082, 0.03, (sx * 0.5, -1.56, 0.575), LAMP,
               rot=(math.radians(84), 0, 0), verts=14), body)

# ---------- side pods + depósito ----------
for sx in (-1, 1):
    parent(box(f'kt_pod{sx}', (0.32, 1.3, 0.32), (sx * 0.76, -0.05, 0.48), ACCENT, 0.09), body)
    parent(box(f'kt_podstripe{sx}', (0.34, 1.24, 0.07), (sx * 0.76, -0.05, 0.63), PAINT, 0.02), body)
parent(cyl('kt_fuel', 0.2, 0.34, (0, -0.52, 0.68), DARK, rot=(math.pi / 2, 0, 0), verts=16), body)
parent(cyl('kt_fuelcap', 0.07, 0.06, (0, -0.52, 0.89), CHROME, verts=10), body)

# ---------- asiento bucket ----------
parent(box('kt_seatbase', (0.74, 0.55, 0.12), (0, 0.42, 0.78), SEAT, 0.04), body)
for sx in (-1, 1):
    parent(box(f'kt_seatSide{sx}', (0.1, 0.5, 0.34), (sx * 0.38, 0.42, 0.92), SEAT, 0.04), body)
parent(box('kt_seatback', (0.68, 0.12, 0.62), (0, 0.74, 1.02), SEAT, 0.05,
           rot=(math.radians(-12), 0, 0)), body)

# ---------- dirección: columna + volante con rayos + dash ----------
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
parent(box('kt_dash', (0.52, 0.26, 0.14), (0, -0.4, 0.78), PAINT, 0.05,
           rot=(math.radians(-24), 0, 0)), body)
# tirantes de dirección a las ruedas delanteras
for sx in (-1, 1):
    parent(tube(f'kt_tie{sx}', (sx * 0.12, -0.3, 0.42), (sx * 0.66, -0.92, 0.36), 0.02, CHROME, verts=8), body)

# ---------- motor trasero: bloque, aletas, cobertura, doble escape, corona, cadena, freno ----------
parent(box('kt_engblock', (0.56, 0.46, 0.4), (0, 1.02, 0.72), DARK, 0.03), body)
for i in range(4):
    parent(box(f'kt_fin{i}', (0.6, 0.05, 0.34), (0, 1.02, 0.58 + i * 0.095), CHROME, 0.01), body)
parent(box('kt_engcover', (0.66, 0.5, 0.2), (0, 1.0, 0.94), PAINT, 0.08), body)
for sx in (-1, 1):  # doble escape cromado
    parent(tube(f'kt_exhaust{sx}', (sx * 0.26, 1.05, 0.66), (sx * 0.36, 1.5, 0.94), 0.05, CHROME), body)
    parent(cyl(f'kt_exittip{sx}', 0.062, 0.1, (sx * 0.37, 1.53, 0.96), DARK,
               rot=(math.radians(38), 0, sx * -0.2), verts=12), body)
parent(cyl('kt_sprocket', 0.17, 0.035, (0.3, 0.95, 0.445), DARK, rot=(0, math.pi / 2, 0), verts=24), body)
bpy.ops.mesh.primitive_torus_add(major_radius=0.17, minor_radius=0.018,
                                 major_segments=24, minor_segments=6,
                                 location=(0.3, 0.95, 0.445), rotation=(0, math.pi / 2, 0))
parent(finish(bpy.context.object, 'kt_chain', DARK, True), body)
parent(cyl('kt_bkdisk', 0.15, 0.03, (-0.3, 0.95, 0.445), CHROME, rot=(0, math.pi / 2, 0), verts=20), body)

# ---------- panel trasero + pilotillo + bumper ----------
# panel estrecho (0.9): los sprites de freno del runtime (±0.55) lucen a los
# lados sin quedar dentro de la geometría
parent(box('kt_rearpanel', (0.9, 0.12, 0.55), (0, 1.44, 0.6), DARK, 0.04), body)
parent(box('kt_taillight', (0.52, 0.07, 0.1), (0, 1.5, 0.74), FLAME, 0.015), body)
parent(tube('kt_rearbumper', (-0.62, 1.56, 0.34), (0.62, 1.56, 0.34), 0.04, DARK), body)

# ---------- alerón trasero prominente con endplates + pilotaje cisne ----------
parent(box('kt_spoiler', (1.7, 0.44, 0.08), (0, 1.32, 1.5), ACCENT, 0.03), body)
for sx in (-1, 1):
    parent(box(f'kt_spplate{sx}', (0.06, 0.5, 0.44), (sx * 0.86, 1.32, 1.44), PAINT, 0.02), body)
    parent(tube(f'kt_spolegend{sx}', (sx * 0.3, 1.08, 0.92), (sx * 0.3, 1.3, 1.46), 0.03, DARK), body)

# ---------- piloto ----------
parent(sph('kt_torso', 0.3, (0, 0.36, 1.16), ACCENT, scale=(1, 0.9, 1.2)), body)
parent(box('kt_chest', (0.2, 0.12, 0.3), (0, 0.1, 1.2), PAINT, 0.03), body)
for sx in (-1, 1):
    parent(sph(f'kt_shoulder{sx}', 0.11, (sx * 0.3, 0.3, 1.28), ACCENT), body)
    parent(tube(f'kt_arm{sx}', (sx * 0.3, 0.28, 1.26), (sx * 0.16, -0.12, 1.1), 0.065, ACCENT, verts=10), body)
    parent(sph(f'kt_glove{sx}', 0.075, (sx * 0.16, -0.14, 1.09), DARK), body)
head_e = empty('Head', (0, 0.4, 1.66))
parent(head_e, body)
parent(cyl('kt_neck', 0.09, 0.14, (0, 0.02, -0.2), SKIN, verts=10), head_e)
parent(sph('kt_head', 0.21, (0, 0, 0), SKIN), head_e)
# casco grande con mentonera, visor envolvente, alerón y franja
parent(sph('kt_helmet', 0.27, (0, 0.01, 0.05), PAINT, scale=(1, 1.06, 0.98)), head_e)
parent(box('kt_chingroup', (0.34, 0.16, 0.14), (0, -0.16, -0.12), PAINT, 0.05), head_e)
parent(sph('kt_visor', 0.235, (0, -0.08, 0.06), VISOR, scale=(0.95, 0.8, 0.5)), head_e)
parent(box('kt_crest', (0.3, 0.14, 0.05), (0, 0.26, -0.04), PAINT, 0.02), head_e)
# franja del casco: anillo de toroide que abraza la cúpula (una caja recta
# parecía un halo: el domo curva y la caja no)
bpy.ops.mesh.primitive_torus_add(major_radius=0.26, minor_radius=0.032,
                                 major_segments=24, minor_segments=8,
                                 location=(0, 0.01, 0.05), rotation=(0, math.pi / 2, 0))
parent(finish(bpy.context.object, 'kt_hstripe', ACCENT, True), head_e)

# ---------- ruedas (traseras mayores y más anchas: silueta chunky) ----------
def make_wheel(name, loc, steerable, rear):
    parts = []
    maj, mino = (0.315, 0.13) if rear else (0.27, 0.105)
    bpy.ops.mesh.primitive_torus_add(major_radius=maj, minor_radius=mino,
                                     major_segments=28, minor_segments=12,
                                     location=(0, 0, 0), rotation=(0, math.pi / 2, 0))
    t = finish(bpy.context.object, 't', TIRE, True)
    if rear:
        t.scale = (1.5, 1, 1)
        bpy.ops.object.transform_apply(scale=True)
    parts.append(t)
    rimr = 0.2 if rear else 0.17
    parts.append(cyl('r', rimr, 0.24 if rear else 0.19, (0, 0, 0), CHROME, rot=(0, math.pi / 2, 0), verts=16))
    parts.append(cyl('h', 0.06, 0.3 if rear else 0.24, (0, 0, 0), DARK, rot=(0, math.pi / 2, 0), verts=10))
    # tapacubos Accent en la cara exterior (espejado en la rueda izquierda)
    sgn = -1 if name.endswith('L') else 1
    parts.append(cyl('hc', 0.09, 0.03, (sgn * (0.13 if rear else 0.1), 0, 0), ACCENT, rot=(0, math.pi / 2, 0), verts=12))
    for k in range(5):
        a = k * math.tau / 5
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0))
        s = bpy.context.object
        s.scale = (0.05, 0.05, rimr * 1.7)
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


make_wheel('WheelFL', (-0.82, -0.95, 0.375), True, False)
make_wheel('WheelFR', (0.82, -0.95, 0.375), True, False)
make_wheel('WheelRL', (-0.9, 0.95, 0.445), False, True)
make_wheel('WheelRR', (0.9, 0.95, 0.445), False, True)

# ---------- flame ----------
bpy.ops.mesh.primitive_cone_add(vertices=14, radius1=0.2, depth=0.85,
                                location=(0, 1.72, 0.75),
                                rotation=(math.radians(-90), 0, 0))
fl = finish(bpy.context.object, 'Flame', FLAME, True)
fl.location = (0, 1.8, 0.8)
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