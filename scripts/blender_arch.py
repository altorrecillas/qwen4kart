"""Arco de meta de calidad (GLB) para Karts de barrio — Blender headless.

Uso: blender -b -P scripts/blender_arch.py
Exporta: assets/models/arch.glb

Medidas en metros, coincidan con el fallback procedural de track.js:
- pilares en x = ±9.6 (HALF + 1.6), altura ~7.5
- viga curva de x=-9.6 a x=9.6, cima ~10.2
- 5 cajas de luces en x = (i-2)*2.1, y=-0.72 (delante, cara del jugador), z=6.3
- export_yup: glTF y = z blender, glTF z = -y blender
"""
import bpy
import math
import os

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'models')
OUT = os.path.abspath(OUT)
os.makedirs(OUT, exist_ok=True)


def clear_scene():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()


def mat(name, color, rough=0.6, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1.0)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    return m


def smooth(obj):
    for p in obj.data.polygons:
        p.use_smooth = True


clear_scene()

white = mat('PilarBlanco', (0.87, 0.90, 0.94), rough=0.45)
navy = mat('VigaAzul', (0.05, 0.08, 0.14), rough=0.5)
amber = mat('AcentoAmbar', (0.96, 0.62, 0.05), rough=0.35, metal=0.35)
dark = mat('BaseOscura', (0.10, 0.11, 0.14), rough=0.8)
lampgrey = mat('CajaLuz', (0.13, 0.14, 0.17), rough=0.6)

PX = 9.6  # pilares

# ---- Pilares cónicos con base y remate ----
for sx in (-PX, PX):
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=1.55, depth=0.55, location=(sx, 0, 0.275))
    base = bpy.context.object
    base.data.materials.append(dark)
    bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=1.15, radius2=0.82, depth=7.0, location=(sx, 0, 0.55 + 3.5))
    pil = bpy.context.object
    pil.data.materials.append(white)
    smooth(pil)
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=1.0, depth=0.35, location=(sx, 0, 7.7))
    cap = bpy.context.object
    cap.data.materials.append(amber)

# ---- Viga curva (arco) con perfil redondeado ----
curve = bpy.data.curves.new('VigaArco', 'CURVE')
curve.dimensions = '3D'
curve.fill_mode = 'FULL'
curve.bevel_depth = 0.62
curve.bevel_resolution = 6
curve.resolution_u = 24
sp = curve.splines.new('BEZIER')
sp.bezier_points.add(2)
pts = [(-PX, 0, 7.05), (0, 0, 10.35), (PX, 0, 7.05)]
handles = [
    ((-PX, 0, 8.9), (-5.0, 0, 7.05)),
    ((-4.8, 0, 10.35), (4.8, 0, 10.35)),
    ((PX, 0, 8.9), (5.0, 0, 7.05)),
]
for i, bp in enumerate(sp.bezier_points):
    bp.co = pts[i]
    bp.handle_left = handles[i][0]
    bp.handle_right = handles[i][1]
    bp.handle_left_type = bp.handle_right_type = 'FREE'
viga = bpy.data.objects.new('VigaArco', curve)
bpy.context.collection.objects.link(viga)
viga.data.materials.append(navy)

# ---- Filete ámbar bajo la viga (arco secundario) ----
curve2 = bpy.data.curves.new('FileteAmbar', 'CURVE')
curve2.dimensions = '3D'
curve2.fill_mode = 'FULL'
curve2.bevel_depth = 0.16
curve2.bevel_resolution = 4
curve2.resolution_u = 24
sp2 = curve2.splines.new('BEZIER')
sp2.bezier_points.add(2)
pts2 = [(-PX, 0, 6.35), (0, 0, 9.45), (PX, 0, 6.35)]
handles2 = [
    ((-PX, 0, 8.1), (-5.0, 0, 6.35)),
    ((-4.8, 0, 9.45), (4.8, 0, 9.45)),
    ((PX, 0, 8.1), (5.0, 0, 6.35)),
]
for i, bp in enumerate(sp2.bezier_points):
    bp.co = pts2[i]
    bp.handle_left = handles2[i][0]
    bp.handle_right = handles2[i][1]
    bp.handle_left_type = bp.handle_right_type = 'FREE'
filete = bpy.data.objects.new('FileteAmbar', curve2)
bpy.context.collection.objects.link(filete)
filete.data.materials.append(amber)

# ---- Cajas de las 5 luces de salida (aroles; las esferas las pone el juego) ----
for i in range(5):
    x = (i - 2) * 2.1
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.55, minor_radius=0.14,
        location=(x, -0.72, 6.3), rotation=(math.pi / 2, 0, 0),
        major_segments=20, minor_segments=8,
    )
    tor = bpy.context.object
    tor.name = f'LampHouse{i}'
    tor.data.materials.append(lampgrey)
    smooth(tor)

# Curvas a malla (el exportador glTF solo exporta mallas)
bpy.ops.object.select_all(action='DESELECT')
for name in ('VigaArco', 'FileteAmbar'):
    obj = bpy.data.objects[name]
    obj.select_set(True)
bpy.context.view_layer.objects.active = bpy.data.objects['VigaArco']
bpy.ops.object.convert(target='MESH')

bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, 'arch.glb'),
    export_format='GLB',
    export_yup=True,
    use_selection=True,
)
print('arch.glb exportado')