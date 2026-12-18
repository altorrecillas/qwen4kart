# Genera con Blender los avatares de pilotos (PNG 256 transparentes) y los
# iconos PWA (512, maskable-512 y 192) con el nombre del juego.
# Uso: blender -b -P tools/build_art.py
import bpy
import math
import os
from mathutils import Vector

ROOT = '/media/alejandro/WDBLACK4T/opencode/Karts'
AV = os.path.join(ROOT, 'assets', 'avatars')
ICO = os.path.join(ROOT, 'icons')
os.makedirs(AV, exist_ok=True)
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'

# ---------- utilidades de escena ----------
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def mat(name, col, rough=0.5, metal=0.0, emit=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*col, 1.0)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*col, 1.0)
        b.inputs['Emission Strength'].default_value = emit
    return m

def add(o, m):
    o.data.materials.append(m)
    return o

def smooth(o):
    for p in o.data.polygons:
        p.use_smooth = True

def sphere(loc, r, m, scale=(1, 1, 1), seg=28):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, segments=seg, ring_count=seg // 2)
    o = bpy.context.active_object
    o.scale = scale
    smooth(o)
    return add(o, m)

def cube(loc, size, m, rot=(0, 0, 0), scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_cube_add(size=size, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.scale = scale
    return add(o, m)

def cyl(loc, r, depth, m, rot=(0, 0, 0), verts=24):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=depth, location=loc, rotation=rot, vertices=verts)
    o = bpy.context.active_object
    smooth(o)
    return add(o, m)

def torus(loc, R, r, m, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(location=loc, rotation=rot, major_radius=R, minor_radius=r)
    o = bpy.context.active_object
    smooth(o)
    return add(o, m)

def cone(loc, r, depth, m, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cone_add(radius1=r, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    smooth(o)
    return add(o, m)

def cam_lookat(loc, target, ortho=None):
    cd = bpy.data.cameras.new('cam')
    if ortho:
        cd.type = 'ORTHO'
        cd.ortho_scale = ortho
    cam = bpy.data.objects.new('cam', cd)
    bpy.context.collection.objects.link(cam)
    cam.location = loc
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.camera = cam
    return cam

def lights(strength=1.0):
    s = bpy.data.lights.new('sun', 'SUN')
    s.energy = 3.4 * strength
    so = bpy.data.objects.new('sun', s)
    bpy.context.collection.objects.link(so)
    so.rotation_euler = (math.radians(50), math.radians(-16), math.radians(-30))
    a = bpy.data.lights.new('fill', 'AREA')
    a.energy = 160 * strength
    a.size = 4
    ao = bpy.data.objects.new('fill', a)
    bpy.context.collection.objects.link(ao)
    ao.location = (0.4, -4.5, 2.4)
    ao.rotation_euler = (math.radians(72), 0, math.radians(4))

def render(path, res):
    sc = bpy.context.scene
    try:
        sc.render.engine = 'BLENDER_EEVEE_NEXT'
    except TypeError:
        sc.render.engine = 'BLENDER_EEVEE'
    if hasattr(sc, 'eevee') and hasattr(sc.eevee, 'taa_render_samples'):
        sc.eevee.taa_render_samples = 24
    sc.render.resolution_x = res
    sc.render.resolution_y = res
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)

# ---------- busto de piloto ----------
DRIVERS = [
    dict(name='camilo', body=(0.067, 0.267, 0.93), accent=(0.0, 0.13, 0.60), skin=(0.87, 0.65, 0.50), feat='goggles'),
    dict(name='rafa',   body=(1.00, 0.47, 0.00), accent=(0.80, 0.27, 0.00), skin=(0.75, 0.55, 0.40), feat='cap'),
    dict(name='alba',   body=(1.00, 0.27, 0.67), accent=(0.80, 0.07, 0.47), skin=(0.90, 0.70, 0.58), feat='pigtails'),
    dict(name='ivan',   body=(0.48, 0.32, 0.19), accent=(0.29, 0.18, 0.06), skin=(0.60, 0.42, 0.30), feat='lplate'),
    dict(name='olsi',   body=(0.13, 0.77, 0.37), accent=(0.08, 0.50, 0.24), skin=(0.82, 0.62, 0.48), feat='headphones'),
    dict(name='noemi',  body=(0.92, 0.70, 0.03), accent=(0.65, 0.38, 0.03), skin=(0.93, 0.75, 0.60), feat='mohawk'),
    dict(name='aleix',  body=(0.55, 0.36, 0.96), accent=(0.43, 0.16, 0.85), skin=(0.70, 0.50, 0.36), feat='ears'),
    dict(name='lidia',  body=(0.02, 0.71, 0.83), accent=(0.05, 0.45, 0.56), skin=(0.85, 0.63, 0.50), feat='visor'),
]
HAIR = (0.16, 0.10, 0.07)

def helmet_face(m):
    """Casco con ventanilla de cara recortada por booleano."""
    h = sphere((0, 0.03, 1.34), 0.50, m, scale=(1.06, 1.02, 0.94))
    cut = cube((0, -0.55, 1.02), 1.0, None)
    mod = h.modifiers.new('cut', 'BOOLEAN')
    mod.operation = 'DIFFERENCE'
    mod.object = cut
    bpy.context.view_layer.objects.active = h
    bpy.ops.object.modifier_apply(modifier='cut')
    bpy.data.objects.remove(cut)
    smooth(h)
    return h

def build_bust(d):
    suit = mat('suit', d['accent'], rough=0.55)
    skin = mat('skin', d['skin'], rough=0.6)
    body = mat('body', d['body'], rough=0.25, metal=0.25)
    dark = mat('dark', (0.05, 0.05, 0.07), rough=0.4)
    hair = mat('hair', HAIR, rough=0.7)
    gold = mat('gold', (1.0, 0.78, 0.2), rough=0.3, metal=0.7)

    # torso + cuello + cabeza
    sphere((0, 0, 0.42), 0.5, suit, scale=(1.28, 0.78, 0.74))
    cyl((0, 0, 0.86), 0.16, 0.22, skin)
    sphere((0, 0, 1.14), 0.42, skin)
    sphere((-0.15, -0.36, 1.12), 0.055, dark)
    sphere((0.15, -0.36, 1.12), 0.055, dark)

    feat = d['feat']
    has_helmet = feat not in ('cap', 'mohawk')
    if has_helmet:
        helmet_face(body)

    if feat == 'goggles':
        torus((0, 0.03, 1.34), 0.52, 0.045, dark, rot=(math.radians(78), 0, 0))
        lens = mat('lens', (1.0, 0.72, 0.15), rough=0.15, emit=0.9)
        cyl((-0.18, -0.46, 1.36), 0.11, 0.05, lens, rot=(math.radians(90), 0, 0))
        cyl((0.18, -0.46, 1.36), 0.11, 0.05, lens, rot=(math.radians(90), 0, 0))
    elif feat == 'cap':
        sphere((0, 0.06, 1.22), 0.44, hair, scale=(1.0, 0.96, 0.9))
        sphere((0, 0.0, 1.42), 0.47, body, scale=(1.02, 1.0, 0.62))
        cyl((0, -0.42, 1.36), 0.34, 0.05, body, rot=(math.radians(-12), 0, 0), verts=28).scale = (1, 0.72, 1)
    elif feat == 'pigtails':
        sphere((-0.46, 0.10, 1.22), 0.16, hair)
        sphere((0.46, 0.10, 1.22), 0.16, hair)
        sphere((-0.40, 0.06, 1.34), 0.06, body)
        sphere((0.40, 0.06, 1.34), 0.06, body)
    elif feat == 'lplate':
        cube((0.52, 0.02, 1.34), 0.3, mat('plate', (0.05, 0.55, 0.15), rough=0.4), scale=(0.1, 1, 1))
        cube((0.55, 0.02, 1.38), 0.16, mat('white', (0.95, 0.95, 0.95)), scale=(0.06, 0.28, 1))
        cube((0.55, -0.04, 1.32), 0.13, bpy.data.materials['white'], scale=(0.06, 1, 0.26))
    elif feat == 'headphones':
        torus((0, 0.03, 1.28), 0.56, 0.04, dark, rot=(math.radians(90), 0, 0))
        cyl((-0.55, 0.03, 1.16), 0.13, 0.09, body, rot=(0, math.radians(90), 0))
        cyl((0.55, 0.03, 1.16), 0.13, 0.09, body, rot=(0, math.radians(90), 0))
    elif feat == 'mohawk':
        sphere((0, 0.06, 1.20), 0.44, hair, scale=(1.0, 0.96, 0.92))
        for i in range(4):
            cone((0, -0.22 + i * 0.16, 1.62), 0.075, 0.3, body, rot=(math.radians(-6 + i * 4), 0, 0))
    elif feat == 'ears':
        cone((-0.26, 0.0, 1.78), 0.13, 0.28, body, rot=(0, math.radians(-14), 0))
        cone((0.26, 0.0, 1.78), 0.13, 0.28, body, rot=(0, math.radians(14), 0))
        cone((-0.26, 0.0, 1.79), 0.06, 0.2, dark, rot=(0, math.radians(-14), 0))
        cone((0.26, 0.0, 1.79), 0.06, 0.2, dark, rot=(0, math.radians(14), 0))
    elif feat == 'visor':
        band = mat('band', d['body'], rough=0.15, emit=1.6)
        cube((0, -0.40, 1.16), 0.62, band, scale=(1, 0.5, 0.3))

    cam_lookat((0, -4.4, 1.16), (0, 0, 1.08))
    lights()
    render(os.path.join(AV, d['name'] + '.png'), 256)

# ---------- iconos PWA ----------
def build_icon(ortho):
    clear_scene()
    navy = mat('navy', (0.035, 0.05, 0.12), rough=0.35, metal=0.15)
    gold = mat('gold', (1.0, 0.76, 0.16), rough=0.28, metal=0.65)
    white = mat('white', (0.93, 0.93, 0.96), rough=0.4)
    dark = mat('dark', (0.07, 0.08, 0.11), rough=0.4)

    # disco insignia (eje hacia la cámara -Y)
    cyl((0, 0.18, 0), 2.3, 0.35, navy, rot=(math.radians(90), 0, 0), verts=96)
    # franja de cuadros
    for i in range(8):
        x = -1.4 + i * 0.4
        cube((x, 0, 1.62), 0.36, white if i % 2 == 0 else dark, scale=(1, 0.35, 1))
    # texto extruido mirando a la cámara
    for body, size, z, m in (('KARTS', 1.06, 0.42, gold), ('DE BARRIO', 0.46, -0.78, white)):
        c = bpy.data.curves.new('t', 'FONT')
        c.body = body
        c.font = bpy.data.fonts.load(FONT)
        c.size = size
        c.extrude = 0.09
        c.bevel_depth = 0.012
        c.bevel_resolution = 2
        c.align_x = 'CENTER'
        c.align_y = 'CENTER'
        o = bpy.data.objects.new('t', c)
        bpy.context.collection.objects.link(o)
        o.location = (0, 0, z)
        o.rotation_euler = (math.radians(90), 0, 0)
        c.materials.append(m)

    cd = bpy.data.cameras.new('cam')
    cd.type = 'ORTHO'
    cd.ortho_scale = ortho
    cam = bpy.data.objects.new('cam', cd)
    bpy.context.collection.objects.link(cam)
    cam.location = (0, -6, 0.2)
    cam.rotation_euler = (math.radians(90), 0, 0)
    bpy.context.scene.camera = cam
    lights(1.15)

for i in range(0):
    pass

render.__defaults__  # no-op para mantener el orden de definición
# avatares
for d in DRIVERS:
    clear_scene()
    build_bust(d)
# iconos
build_icon(5.4)
render(os.path.join(ICO, 'icon-512.png'), 512)
render(os.path.join(ICO, 'icon-192.png'), 192)
build_icon(7.2)   # maskable: contenido al 66% (zona segura)
render(os.path.join(ICO, 'maskable-512.png'), 512)
print('ART OK')