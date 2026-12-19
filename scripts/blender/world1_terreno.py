"""Mundo 1 (Tolar): terreno reconstruido en Blender a partir de las alturas reales del juego.

Entrada : blender/world1/terrain_heights.json (rejilla muestreada de ctx.terrain.groundY)
          public/img/atacamatitan_c.jpg (mapa de color del terreno)
Salida  : build/blender/world1_terreno.glb, build/blender/world1_terreno.blend, render de prueba

Uso: python scripts/blender/world1_terreno.py [--render] [--subdiv N]
(requiere el módulo `bpy`; en Actions se instala con pip)
"""
import argparse
import json
import math
from pathlib import Path

import bpy
import bmesh

RAIZ = Path(__file__).resolve().parents[2]
SALIDA = RAIZ / "build" / "blender"


def cargar_alturas():
    d = json.loads((RAIZ / "blender/world1/terrain_heights.json").read_text())
    return d["N"], d["size"], d["heights"]


def construir_terreno(n, size, h, subdiv):
    mesh = bpy.data.meshes.new("terreno_tolar")
    obj = bpy.data.objects.new("terreno_tolar", mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    verts = []
    for j in range(n):
        fila = []
        for i in range(n):
            x = -size / 2 + i * size / (n - 1)
            z = -size / 2 + j * size / (n - 1)
            # Babylon: Y arriba, Z hacia adelante. Blender: Z arriba. Mapeo X->X, Z->-Y, Y->Z
            fila.append(bm.verts.new((x, -z, h[j * n + i])))
        verts.append(fila)
    bm.verts.ensure_lookup_table()
    uv = bm.loops.layers.uv.new("UVMap")
    for j in range(n - 1):
        for i in range(n - 1):
            f = bm.faces.new((verts[j][i], verts[j][i + 1], verts[j + 1][i + 1], verts[j + 1][i]))
            for loop, (a, b) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                loop[uv].uv = (a / (n - 1), 1 - b / (n - 1))
            f.smooth = True
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    if subdiv > 0:
        m = obj.modifiers.new("subdiv", "SUBSURF")
        m.levels = subdiv
        m.render_levels = subdiv
        m.subdivision_type = "CATMULL_CLARK"
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier="subdiv")
    return obj


def material_terreno(obj):
    mat = bpy.data.materials.new("mat_terreno_tolar")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(str(RAIZ / "public/img/atacamatitan_c.jpg"))
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.95
    obj.data.materials.append(mat)


def luz_y_cielo():
    # Sol de Tolar: pos "25 34 -10" (Babylon) -> dirección hacia el origen
    sx, sy, sz = 25, 34, -10
    sol = bpy.data.lights.new("sol_tolar", "SUN")
    sol.energy = 4.0
    sol.color = (1.0, 0.95, 0.84)
    sol.angle = math.radians(0.6)
    o = bpy.data.objects.new("sol_tolar", sol)
    bpy.context.collection.objects.link(o)
    o.location = (sx, -sz, sy)
    d = o.location.copy()
    o.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    w = bpy.data.worlds.new("cielo_tolar")
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.62, 0.74, 0.95, 1)
    bg.inputs["Strength"].default_value = 0.8
    bpy.context.scene.world = w


def camara_prueba(h, n, size):
    # Altura de ojo 1,6 m en el origen, mirando hacia +X
    i = j = n // 2
    y0 = h[j * n + i] + 1.6
    cam = bpy.data.cameras.new("cam_prueba")
    cam.lens = 24
    c = bpy.data.objects.new("cam_prueba", cam)
    bpy.context.collection.objects.link(c)
    c.location = (0, 0, y0)
    c.rotation_euler = (math.radians(88), 0, math.radians(-90))
    bpy.context.scene.camera = c


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--render", action="store_true")
    ap.add_argument("--subdiv", type=int, default=0)
    a = ap.parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    n, size, h = cargar_alturas()
    obj = construir_terreno(n, size, h, a.subdiv)
    material_terreno(obj)
    luz_y_cielo()
    camara_prueba(h, n, size)
    SALIDA.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(SALIDA / "world1_terreno.blend"))
    bpy.ops.export_scene.gltf(filepath=str(SALIDA / "world1_terreno.glb"), export_format="GLB", export_apply=True)
    print("[world1] vértices:", len(obj.data.vertices), "caras:", len(obj.data.polygons))
    if a.render:
        sc = bpy.context.scene
        sc.render.engine = "CYCLES"
        sc.cycles.device = "CPU"
        sc.cycles.samples = 48
        sc.cycles.use_denoising = True
        sc.render.resolution_x, sc.render.resolution_y = 960, 540
        sc.render.filepath = str(SALIDA / "world1_terreno_prueba.png")
        bpy.ops.render.render(write_still=True)
        print("[world1] render listo")


if __name__ == "__main__":
    main()
