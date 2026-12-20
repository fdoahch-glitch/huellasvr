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


# Parámetros del mundo activo (los rellena world1_escena.py según --mundo). Por defecto: Tolar.
M = {"dir": "world1", "color": "img/atacamatitan_c.jpg", "sky": "img/atacamatitan_sky.jpg", "bark": "public/img/atacamatitan_bark.jpg",
     "detalle": ("img/ps_forest_d.jpg", "img/ps_forest_n.jpg", (0.1537, 0.1077, 0.0613), 3.0, 1.9),
     "tinte": (1.15, 0.95, 0.8), "sol": ((25, 34, -10), (1.0, 0.95, 0.84), 1.15), "nombre": "tolar"}


def cargar_alturas():
    d = json.loads((RAIZ / "blender" / M["dir"] / "terrain_heights.json").read_text())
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


def _tex(nt, ruta, escala, no_color=False):
    """Textura repetida cada `escala` metros sobre el terreno de 300 m."""
    coord = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    k = 300.0 / escala
    mp.inputs["Scale"].default_value = (k, k, 1)
    nt.links.new(coord.outputs["UV"], mp.inputs["Vector"])
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = bpy.data.images.load(str(RAIZ / ruta))
    t.extension = "REPEAT"
    if no_color:
        t.image.colorspace_settings.name = "Non-Color"
    nt.links.new(mp.outputs["Vector"], t.inputs["Vector"])
    return t


def material_terreno(obj):
    """Color base = mapa del juego. Detalle = ps_forest (como el juego), a 3 m y 1,9 m para romper la repetición,
    dividido por su media y limitado (modula, no reemplaza el color). Normal del mismo detalle."""
    mat = bpy.data.materials.new("mat_terreno_tolar")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    base = nt.nodes.new("ShaderNodeTexImage")
    base.image = bpy.data.images.load(str(RAIZ / "public" / M["color"]))
    dd, dn, media, e1, e2 = M["detalle"]
    d1 = _tex(nt, "public/" + dd, e1)
    d2 = _tex(nt, "public/" + dd, e2)
    n1 = _tex(nt, "public/" + dn, e1, True)
    n2 = _tex(nt, "public/" + dn, e2, True)
    mezcla_d = nt.nodes.new("ShaderNodeMix")
    mezcla_d.data_type = "RGBA"
    mezcla_d.inputs["Factor"].default_value = 0.5
    nt.links.new(d1.outputs["Color"], mezcla_d.inputs["A"])
    nt.links.new(d2.outputs["Color"], mezcla_d.inputs["B"])
    div = nt.nodes.new("ShaderNodeVectorMath")
    div.operation = "DIVIDE"
    div.inputs[1].default_value = media
    nt.links.new(mezcla_d.outputs["Result"], div.inputs[0])
    lim = nt.nodes.new("ShaderNodeVectorMath")
    lim.operation = "MINIMUM"
    lim.inputs[1].default_value = (1.55, 1.55, 1.55)
    nt.links.new(div.outputs["Vector"], lim.inputs[0])
    lim2 = nt.nodes.new("ShaderNodeVectorMath")
    lim2.operation = "MAXIMUM"
    lim2.inputs[1].default_value = (0.55, 0.55, 0.55)
    nt.links.new(lim.outputs["Vector"], lim2.inputs[0])
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 0.8
    nt.links.new(base.outputs["Color"], mul.inputs["A"])
    nt.links.new(lim2.outputs["Vector"], mul.inputs["B"])
    foto = M.get("foto")
    if foto:
        # Modo "photo" del juego (shader del terreno de la versión web): el suelo cercano toma el color de la TEXTURA DE DETALLE
        # (grava/hojarasca), con la luminancia del mapa de color, desaturado (photoSat), teñido (photoTint) y con brillo (photoBright).
        # Antes solo se multiplicaba el mapa de color por el detalle y el suelo salía lavado/verdoso frente a la versión web.
        def vm(op, a_, b_=None):
            n_ = nt.nodes.new("ShaderNodeVectorMath")
            n_.operation = op
            nt.links.new(a_, n_.inputs[0])
            if b_ is not None:
                nt.links.new(b_, n_.inputs[1])
            return n_
        ph_raw = nt.nodes.new("ShaderNodeMix")
        ph_raw.data_type = "RGBA"
        ph_raw.inputs["Factor"].default_value = 0.5
        nt.links.new(d1.outputs["Color"], ph_raw.inputs["A"])
        nt.links.new(d2.outputs["Color"], ph_raw.inputs["B"])
        bri_n = vm("SCALE", ph_raw.outputs["Result"])
        bri_n.inputs[3].default_value = foto["bright"]
        lb = nt.nodes.new("ShaderNodeRGBToBW")
        nt.links.new(base.outputs["Color"], lb.inputs["Color"])
        div_l = nt.nodes.new("ShaderNodeMath")
        div_l.operation = "DIVIDE"
        div_l.inputs[1].default_value = max(foto["lum"], 0.02)
        nt.links.new(lb.outputs["Val"], div_l.inputs[0])
        k_hi = nt.nodes.new("ShaderNodeMath")
        k_hi.operation = "MINIMUM"
        k_hi.inputs[1].default_value = 1.3
        nt.links.new(div_l.outputs["Value"], k_hi.inputs[0])
        k_lo = nt.nodes.new("ShaderNodeMath")
        k_lo.operation = "MAXIMUM"
        k_lo.inputs[1].default_value = 0.7
        nt.links.new(k_hi.outputs["Value"], k_lo.inputs[0])
        ph_l = nt.nodes.new("ShaderNodeVectorMath")
        ph_l.operation = "SCALE"
        nt.links.new(bri_n.outputs["Vector"], ph_l.inputs[0])
        nt.links.new(k_lo.outputs["Value"], ph_l.inputs[3])
        hs = nt.nodes.new("ShaderNodeHueSaturation")
        hs.inputs["Saturation"].default_value = foto["sat"]
        nt.links.new(ph_l.outputs["Vector"], hs.inputs["Color"])
        tin = nt.nodes.new("ShaderNodeMix")
        tin.data_type = "RGBA"
        tin.blend_type = "MULTIPLY"
        tin.inputs["Factor"].default_value = 1.0
        tin.inputs["B"].default_value = (*foto["tint"], 1)
        nt.links.new(hs.outputs["Color"], tin.inputs["A"])
        # solo en lo que mira hacia arriba (en las laderas se queda el color del mapa)
        geo = nt.nodes.new("ShaderNodeNewGeometry")
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        nt.links.new(geo.outputs["Normal"], sep.inputs["Vector"])
        arriba = nt.nodes.new("ShaderNodeMapRange")
        arriba.inputs["From Min"].default_value = 0.55
        arriba.inputs["From Max"].default_value = 0.92
        arriba.inputs["To Max"].default_value = 0.92
        arriba.clamp = True
        # valor absoluto: la malla del terreno puede tener las caras al revés (espejo de ejes Babylon -> Blender)
        absz = nt.nodes.new("ShaderNodeMath")
        absz.operation = "ABSOLUTE"
        nt.links.new(sep.outputs["Z"], absz.inputs[0])
        nt.links.new(absz.outputs["Value"], arriba.inputs["Value"])
        fin = nt.nodes.new("ShaderNodeMix")
        fin.data_type = "RGBA"
        nt.links.new(arriba.outputs["Result"], fin.inputs["Factor"])
        nt.links.new(base.outputs["Color"], fin.inputs["A"])
        nt.links.new(tin.outputs["Result"], fin.inputs["B"])
        tinte_out = fin
    else:
        # Tinte "photo" aproximado como multiplicación (sin datos del modo photo)
        tinte_out = nt.nodes.new("ShaderNodeMix")
        tinte_out.data_type = "RGBA"
        tinte_out.blend_type = "MULTIPLY"
        tinte_out.inputs["Factor"].default_value = 1.0
        tinte_out.inputs["B"].default_value = (*M["tinte"], 1)
        nt.links.new(mul.outputs["Result"], tinte_out.inputs["A"])
    bri = nt.nodes.new("ShaderNodeBrightContrast")
    bri.inputs["Bright"].default_value = 0.0
    nt.links.new(tinte_out.outputs["Result"], bri.inputs["Color"])
    nt.links.new(bri.outputs["Color"], bsdf.inputs["Base Color"])
    mezcla_n = nt.nodes.new("ShaderNodeMix")
    mezcla_n.data_type = "RGBA"
    mezcla_n.inputs["Factor"].default_value = 0.5
    nt.links.new(n1.outputs["Color"], mezcla_n.inputs["A"])
    nt.links.new(n2.outputs["Color"], mezcla_n.inputs["B"])
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nm.inputs["Strength"].default_value = 0.8
    nt.links.new(mezcla_n.outputs["Result"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.95
    obj.data.materials.append(mat)


def luz_y_cielo():
    # Sol de Tolar: pos "25 34 -10" (Babylon) -> dirección hacia el origen
    (sx, sy, sz), color, inten = M["sol"]
    sol = bpy.data.lights.new("sol_tolar", "SUN")
    sol.energy = 3.5 * inten
    sol.color = color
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
    """Misma cámara que el juego al entrar: ojos a 1,4 m en el origen, mirando hacia -Z (Babylon), fov vertical 80°."""
    cam = bpy.data.cameras.new("cam_prueba")
    cam.sensor_fit = "VERTICAL"
    cam.angle_y = math.radians(80)
    c = bpy.data.objects.new("cam_prueba", cam)
    bpy.context.collection.objects.link(c)
    c.location = (0, 0, h[(n // 2) * n + n // 2] + 1.4)
    c.rotation_euler = (math.radians(90), 0, 0)   # mira hacia +Y de Blender = -Z de Babylon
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
        sc.view_settings.view_transform = "Standard"
        sc.render.resolution_x, sc.render.resolution_y = 960, 540
        sc.render.filepath = str(SALIDA / "world1_terreno_prueba.png")
        bpy.ops.render.render(write_still=True)
        print("[world1] render listo")


if __name__ == "__main__":
    main()
