"""Genera assets GLB estilizados low-poly con Blender headless.

Uso: blender -b -P scripts/blender_assets.py
Exporta: assets/models/{tree,rock,person}.glb
"""
import bpy
import os
import random

random.seed(7)

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'models')
OUT = os.path.abspath(OUT)
os.makedirs(OUT, exist_ok=True)


def clear_scene():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()


def mat(name, color, rough=0.9):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*color, 1.0)
    bsdf.inputs['Roughness'].default_value = rough
    return m


def export(path):
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        export_yup=True,
        use_selection=True,
    )


def make_tree():
    """Pino de 3 pisos con dos tonos de hoja y tronco cónico."""
    clear_scene()
    trunk_mat = mat('Trunk', (0.36, 0.24, 0.13))
    leaf_a = mat('LeafA', (0.10, 0.38, 0.16))
    leaf_b = mat('LeafB', (0.15, 0.48, 0.21))

    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.45, depth=2.3, location=(0, 1.15, 0))
    trunk = bpy.context.object
    trunk.data.materials.append(trunk_mat)

    for i, (z, r, h, m) in enumerate([
        (2.9, 2.5, 2.9, leaf_a),
        (4.8, 1.9, 2.5, leaf_b),
        (6.5, 1.25, 2.1, leaf_a),
    ]):
        bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=r, radius2=0.06, depth=h, location=(0, z, 0))
        cone = bpy.context.object
        cone.rotation_euler = (random.uniform(-0.05, 0.05), random.uniform(-0.05, 0.05), random.random() * 3.14)
        cone.data.materials.append(m)

    export(os.path.join(OUT, 'tree.glb'))


def make_rock():
    """Roca con vértices desplazados (relieve irregular)."""
    clear_scene()
    rock_mat = mat('Rock', (0.52, 0.55, 0.60), rough=1.0)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1.2, location=(0, 0.75, 0))
    rock = bpy.context.object
    for v in rock.data.vertices:
        v.co += v.co.normalized() * (random.random() - 0.5) * 0.34
    rock.scale = (1.05, 0.62, 0.85)
    rock.rotation_euler = (0.15, 0.3, 0.8)
    rock.data.materials.append(rock_mat)
    export(os.path.join(OUT, 'rock.glb'))


def make_person():
    """Espectador estilizado: cuerpo (se tiñe por instancia), cabeza y piernas."""
    clear_scene()
    shirt = mat('Shirt', (1.0, 1.0, 1.0))
    skin = mat('Skin', (0.93, 0.72, 0.55), rough=0.8)
    legs = mat('Legs', (0.22, 0.24, 0.32))

    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.30, depth=0.85, location=(0, 0.92, 0))
    body = bpy.context.object
    body.name = 'Body'
    body.data.materials.append(shirt)

    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.24, location=(0, 1.58, 0))
    head = bpy.context.object
    head.name = 'Head'
    head.data.materials.append(skin)

    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.24, depth=0.5, location=(0, 0.25, 0))
    legm = bpy.context.object
    legm.name = 'Legs'
    legm.data.materials.append(legs)

    export(os.path.join(OUT, 'person.glb'))


make_tree()
make_rock()
make_person()
print('GLB exportados a', OUT)