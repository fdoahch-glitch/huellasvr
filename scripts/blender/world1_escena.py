"""Mundo 1 (Tolar) completo en Blender: terreno + cielo + cauces + vegetación + rocas, fiel al juego.

Posiciones, escalas y cantidades salen de blender/world1/flora_instancias.json (extraídas del juego en ejecución);
las formas (árboles, helechos, arbustos, rocas) se modelan en flora_gen.py con más detalle que los GLB originales.

Uso: python scripts/blender/world1_escena.py [--render] [--samples N]
"""
import argparse
import json
import math
import re
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).parent))
import ao  # noqa: E402
import flora_gen as fg  # noqa: E402
import world1_terreno as wt  # noqa: E402

RAIZ = wt.RAIZ
SALIDA = wt.SALIDA


# ---------------------------------------------------------------- materiales

def mat_veg(nombre, textura=None, rugosidad=0.85, escala_tex=1.0):
    m = bpy.data.materials.new(nombre)
    m.use_nodes = True
    nt = m.node_tree
    bs = nt.nodes["Principled BSDF"]
    bs.inputs["Roughness"].default_value = rugosidad
    col = nt.nodes.new("ShaderNodeVertexColor")
    col.layer_name = "Color"
    if textura:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(str(RAIZ / textura))
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        nt.links.new(col.outputs["Color"], mix.inputs["A"])
        nt.links.new(t.outputs["Color"], mix.inputs["B"])
        nt.links.new(mix.outputs["Result"], bs.inputs["Base Color"])
    else:
        nt.links.new(col.outputs["Color"], bs.inputs["Base Color"])
    return m


def mat_roca():
    m = mat_veg("roca_roja", None, 0.95)
    nt = m.node_tree
    ruido = nt.nodes.new("ShaderNodeTexNoise")
    ruido.inputs["Scale"].default_value = 18
    ruido.inputs["Detail"].default_value = 8
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.35
    nt.links.new(ruido.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], nt.nodes["Principled BSDF"].inputs["Normal"])
    return m


# ---------------------------------------------------------------- prototipos

def montanas():
    """Malla de montañas del juego (misma silueta y colores de vértice), subdividida y con relieve fino extra."""
    d = json.loads((RAIZ / "blender" / wt.M["dir"] / "montanas.json").read_text())
    pos, idx, col = d["pos"], d["idx"], d["col"]
    verts = [(pos[i], -pos[i + 2], pos[i + 1]) for i in range(0, len(pos), 3)]
    caras = [(idx[i], idx[i + 2], idx[i + 1]) for i in range(0, len(idx), 3)]
    me = bpy.data.meshes.new("montanas")
    me.from_pydata(verts, [], caras)
    for p in me.polygons:
        p.use_smooth = True
    if col:
        ca = me.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
        for i in range(len(verts)):
            ca.data[i].color = (col[i * 4], col[i * 4 + 1], col[i * 4 + 2], 1) if len(col) >= len(verts) * 4 else (0.55, 0.3, 0.2, 1)
    m = bpy.data.materials.new("montanas")
    m.use_nodes = True
    nt = m.node_tree
    bs = nt.nodes["Principled BSDF"]
    cv = nt.nodes.new("ShaderNodeVertexColor")
    cv.layer_name = "Color"
    nt.links.new(cv.outputs["Color"], bs.inputs["Base Color"])
    bs.inputs["Roughness"].default_value = 0.95
    ruido = nt.nodes.new("ShaderNodeTexNoise")
    ruido.inputs["Scale"].default_value = 0.35
    ruido.inputs["Detail"].default_value = 12
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.6
    bump.inputs["Distance"].default_value = 3
    nt.links.new(ruido.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bs.inputs["Normal"])
    me.materials.append(m)
    o = bpy.data.objects.new("montanas", me)
    bpy.context.collection.objects.link(o)
    # más detalle real: subdivide una vez, desplaza con ruido por vértice (mayor en cumbres) y añade estratos al color
    import bmesh
    from mathutils import noise
    bm = bmesh.new()
    bm.from_mesh(me)
    if CAL['nombre'] == 'alta':
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=1, use_grid_fill=True)
    cl = bm.loops.layers.color.get("Color") or bm.loops.layers.color.active
    vcol = bm.verts.layers.float_color.get("Color") if hasattr(bm.verts.layers, "float_color") else None
    bm.normal_update()
    zmax = max(v.co.z for v in bm.verts) or 1
    for v in bm.verts:
        u = max(0.0, min(1.0, v.co.z / zmax))
        a = noise.noise(v.co * 0.09) * 5.0 + noise.noise(v.co * 0.35) * 1.6 + noise.noise(v.co * 1.2) * 0.4
        v.co += v.normal * a * (0.15 + 0.85 * u)
    bm.to_mesh(me)
    bm.free()
    ca = me.color_attributes.get("Color")
    if ca:
        # estratos: bandas horizontales claras/oscuras sobre el color original
        for lp in me.loops:
            pass
        for i, v in enumerate(me.vertices):
            if ca.domain == "POINT":
                z = v.co.z
                k = 0.88 + 0.12 * math.sin(z * 0.9 + noise.noise(v.co * 0.15) * 4)
                c = ca.data[i].color
                ca.data[i].color = (c[0] * k, c[1] * k, c[2] * k, 1)
    for p in me.polygons:
        p.use_smooth = True
    return o


def rellenar(h, n, size, cfg, datos_n, rng_seed=7):
    """Añade plantas hasta las cantidades de config (forestN) cuando el juego, por calidad, coloca menos.
    Se agrupan alrededor de lo existente y se evitan cauces y barras."""
    import random
    rng = random.Random(rng_seed)
    fn = cfg["forestN"]
    meta = {"araucaria_adulta": fn["adult"], "araucaria_joven": fn["young"], "helecho": fn["fern"], "arbusto": fn["shrub"], "nothofagus": fn.get("noth", 0)}
    # menos relleno de árboles en media/baja (el relleno de arbustos y helechos ya baja con DENSIDAD)
    f = {"alta": 1.0, "media": 0.7, "baja": 0.5}[CAL["nombre"]]
    extra = {g: max(0, round(meta[g] * (f if g.startswith(("araucaria", "nothofagus")) else 1)) - datos_n.get(g, 0)) for g in meta}
    rios = cfg["rivers"]
    barras = cfg["bars"]

    def libre(x, z):
        for r in rios:
            for (a, b), (c, d) in zip(r["pts"][:-1], r["pts"][1:]):
                if math.hypot(x - (a + c) / 2, z - (b + d) / 2) < r["w"] * 0.5 + 4:
                    return False
        for b in barras:
            if abs(x - b["x"]) < b["rx"] + 2 and abs(z - b["z"]) < b["rz"] + 2:
                return False
        return abs(x) < 130 and abs(z) < 130
    return extra, libre, rng


def crear_prototipos():
    cor = mat_veg("corteza", wt.M["bark"], 0.9)
    hoj = mat_veg("hojas", None, 0.6)
    nt = hoj.node_tree
    tr = nt.nodes.new("ShaderNodeBsdfTranslucent")
    mixs = nt.nodes.new("ShaderNodeMixShader")
    mixs.inputs["Fac"].default_value = 0.35
    out = nt.nodes["Material Output"]
    col_src = [l.from_socket for l in nt.links if l.to_socket.name == "Base Color"][0]
    nt.links.new(col_src, tr.inputs["Color"])
    nt.links.new(nt.nodes["Principled BSDF"].outputs["BSDF"], mixs.inputs[1])
    nt.links.new(tr.outputs["BSDF"], mixs.inputs[2])
    nt.links.new(mixs.outputs["Shader"], out.inputs["Surface"])
    roc = mat_roca()
    P = {}

    def reg(nombre, mesh, mats):
        for m in mats:
            mesh.materials.append(m)
        P[nombre] = mesh

    P["araucaria_adulta"] = [fg.araucaria(s, False) for s in (11, 12, 13)]
    P["araucaria_joven"] = [fg.araucaria(s, True) for s in (21, 22, 23)]
    P["helecho"] = [fg.helecho(s) for s in (31, 32, 33)]
    P["arbusto"] = [fg.arbusto(s) for s in (41, 42, 43, 44)]
    for k in ("araucaria_adulta", "araucaria_joven", "helecho", "arbusto"):
        for me in P[k]:
            me.materials.append(cor)
            me.materials.append(hoj)
    P["nothofagus"] = [fg.nothofagus(s) for s in (91, 92, 93)]
    for me in P["nothofagus"]:
        me.materials.append(cor)
        me.materials.append(hoj)
    P["roca"] = [fg.roca(s) for s in range(51, 57)]
    P["roca_peq"] = [fg.roca(s, subdiv=max(1, fg.Q["sr"] - 2)) for s in range(101, 105)]
    P["roca_alta"] = [fg.roca(s, aplanada=1.0, rugosidad=0.26) for s in range(61, 64)]
    P["cerro"] = [fg.cerro(s) for s in (81, 82)]
    P["guijarro"] = [fg.roca(s, subdiv=max(1, fg.Q["sr"] - 2), rugosidad=0.16, estratos=False) for s in range(71, 75)]
    for k in ("roca", "roca_peq", "roca_alta", "guijarro", "cerro"):
        for me in P[k]:
            me.materials.append(roc)
    if AO["activo"]:
        # Oclusión ambiental horneada en el color de vértice (sin texturas nuevas ni GPU extra): copas, arbustos y rocas
        fuerza = {"roca": 0.55, "roca_peq": 0.5, "roca_alta": 0.55, "guijarro": 0.4, "cerro": 0.4}
        for k, lista in P.items():
            for me in lista:
                m = ao.hornear_ao(me, fuerza=fuerza.get(k, 0.5), muestras=AO["muestras"])
                print(f"[ao] {k}/{me.name}: AO medio {m if m is None else round(m, 3)}")
    return P


# ---------------------------------------------------------------- instancias

def clasificar(clave):
    k = clave.split("#")[0]
    if re.search(r"lod_.*glb_1_0_0$", k) or re.search(r"env\d+_\d+_\d+l$", k):
        return None   # segundas mallas de LOD: mismas posiciones, no se duplican
    if k.startswith("noth_c"):
        return None   # la copa va sobre el mismo punto que su tronco (noth_t)
    if k.startswith("noth_t"):
        return "nothofagus"
    if k.startswith("shrub"):
        return "arbusto"
    if "araucaria_a" in k:
        return "araucaria_adulta"
    if "araucaria_j" in k:
        return "araucaria_joven"
    if "fern" in k:
        return "helecho"
    m = re.match(r"(?:inst:)?env(\d+)_", k)
    if m:
        # Índices de 'assets' de la config del juego (iguales en los 5 mundos): 0 araucaria_adulta, 1 araucaria_joven,
        # 2 fern_tripo, 3 fern_small, 4 pebble (excluida), 5 rock_07, 6 dead_tree_trunk_02, 7 rock_09, 8 fern_02, 9 rock_07 chica.
        # Antes 0 y 1 (araucarias) se dibujaban como 'cerro' (rocas gigantes de 20 m) y los helechos como guijarros/rocas.
        e = int(m.group(1))
        if e == 0:
            return "araucaria_adulta"
        if e == 1:
            return "araucaria_joven"
        if e in (2, 3, 8):
            return "helecho"
        if e == 7:
            return "guijarro"
        if e in (5, 9):
            return "roca_alta" if e == 5 else "roca"
        return None   # 4 (pebble) y 6 (tronco): no se modelan
    return None


# Tamaño nativo (ancho máx., alto) en metros de los GLB de roca del juego, por índice de env (ver clasificar)
ROCA_NATIVA = {5: (0.32, 0.144), 9: (0.32, 0.144), 7: (0.145, 0.033)}
# Ancho medio de las mallas de roca de flora_gen.roca (alto = 1)
ANCHO_MALLA = {"roca": 2.1, "roca_peq": 2.1, "roca_alta": 1.6, "guijarro": 2.1}

DENSIDAD = {"alta": 1.0, "media": 0.7, "baja": 0.4}
CAL = {"nombre": "alta"}
AO = {"activo": True, "muestras": 14}


def colocar(P, datos):
    col = bpy.data.collections.new("flora_tolar")
    bpy.context.scene.collection.children.link(col)
    n = {}
    vistos = set()
    for clave, v in datos.items():
        grupo = clasificar(clave)
        if not grupo:
            continue
        for i, (x, y, z, sx, sy, sz, ry) in enumerate(v["inst"]):
            if sx < 0.05 or sy < 0.05:
                continue
            if grupo in ("arbusto", "guijarro", "helecho") and ((int(abs(x * 7 + z * 13)) % 100) / 100.0) >= DENSIDAD[CAL["nombre"]]:
                continue
            llave = (grupo, round(x, 1), round(z, 1))
            if llave in vistos:
                continue
            vistos.add(llave)
            if grupo == "roca" and sx < 1.6:
                grupo_p = "roca_peq"   # rocas chicas: menos polígonos (hay cientos y suman millones)
            else:
                grupo_p = grupo
            variantes = P[grupo_p]
            me = variantes[(i * 7 + int(abs(x * 13 + z * 7))) % len(variantes)]
            o = bpy.data.objects.new(f"{grupo}_{n.get(grupo, 0)}", me)
            o.location = (x, -z, y)
            o.rotation_euler = (0, 0, -ry + (i * 2.399))
            esc = (sx, sx, sy)
            me_env = re.match(r"(?:inst:)?env(\d+)_", clave.split("#")[0])
            if me_env and int(me_env.group(1)) in ROCA_NATIVA:
                # sx/sy son relativos al GLB original (rock_07 mide 0.32 m, rock_09 0.15 m): se pasan a metros reales y
                # luego al tamaño de la malla de Blender. Antes se usaban tal cual y salían rocas de 2 a 5 m (gigantes).
                base, alto_nat = ROCA_NATIVA[int(me_env.group(1))]
                ancho_m = min(sx * base, 2.2)
                alto_m = min(max(sy * alto_nat, 0.35 * ancho_m), 1.6)   # nunca planas como lajas: más redondeadas
                esc = (ancho_m / ANCHO_MALLA[grupo_p], ancho_m / ANCHO_MALLA[grupo_p], alto_m)
            o.scale = esc
            col.objects.link(o)
            n[grupo] = n.get(grupo, 0) + 1
    return n


def colocar_extra(P, h, n, size, cfg, cuentas):
    extra, libre, rng = rellenar(h, n, size, cfg, cuentas)
    col = bpy.data.collections.get("flora_tolar")
    base = {"araucaria_adulta": (17, 26), "araucaria_joven": (7, 12), "helecho": (1.3, 2.6), "arbusto": (0.5, 1.1), "nothofagus": (7, 12)}
    centros = {g: [] for g in extra}
    for o in col.objects:
        for g in extra:
            if o.name.startswith(g + "_"):
                centros[g].append((o.location.x, -o.location.y))
    sembrados = {}
    for g, cant in extra.items():
        k = 0
        intentos = 0
        while k < cant and intentos < cant * 40:
            intentos += 1
            if centros[g] and rng.random() < 0.65:
                cx, cz = rng.choice(centros[g])
                x, z = cx + rng.gauss(0, 14), cz + rng.gauss(0, 14)
            else:
                x, z = rng.uniform(-125, 125), rng.uniform(-125, 125)
            if not libre(x, z):
                continue
            # evita pendientes fuertes
            if abs(ground_y(h, n, size, x + 1.5, z) - ground_y(h, n, size, x - 1.5, z)) > 1.4:
                continue
            s_ = rng.uniform(*base[g])
            if g in ("arbusto", "helecho") and rng.random() >= DENSIDAD[CAL["nombre"]]:
                k += 1
                continue
            me = P[g][rng.randrange(len(P[g]))]
            o = bpy.data.objects.new(f"{g}_x{k}", me)
            o.location = (x, -z, ground_y(h, n, size, x, z))
            o.rotation_euler = (rng.uniform(-0.03, 0.03), rng.uniform(-0.03, 0.03), rng.uniform(0, 6.283))
            o.scale = (s_, s_, s_ * rng.uniform(0.9, 1.15))
            col.objects.link(o)
            k += 1
        sembrados[g] = k
    return sembrados


# ---------------------------------------------------------------- agua, bancos y cielo

def ground_y(h, n, size, x, zb):
    """Altura del terreno en (x, z de Babylon) por interpolación bilineal de la rejilla."""
    u = (x + size / 2) / size * (n - 1)
    v = (zb + size / 2) / size * (n - 1)
    i = max(0, min(n - 2, int(u)))
    j = max(0, min(n - 2, int(v)))
    fu, fv = u - i, v - j
    a = h[j * n + i] * (1 - fu) + h[j * n + i + 1] * fu
    b = h[(j + 1) * n + i] * (1 - fu) + h[(j + 1) * n + i + 1] * fu
    return a * (1 - fv) + b * fv


def cauces(h, n, size, cfg):
    mat = bpy.data.materials.new("agua_tolar")
    mat.use_nodes = True
    b = mat.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.31, 0.29, 0.25, 1)    # waterPal.center #706c62 (lineal aprox.)
    b.inputs["Roughness"].default_value = 0.08
    b.inputs["Alpha"].default_value = 0.82
    mat.blend_method = "BLEND" if hasattr(mat, "blend_method") else None
    for r_i, r in enumerate(cfg["rivers"]):
        pts = r["pts"]
        w = r["w"] * 0.5
        me = bpy.data.meshes.new(f"cauce_{r_i}")
        verts, caras = [], []
        for i, (x, z) in enumerate(pts):
            a = pts[max(i - 1, 0)]
            c = pts[min(i + 1, len(pts) - 1)]
            tx, tz = c[0] - a[0], c[1] - a[1]
            L = math.hypot(tx, tz) or 1
            nx, nz = -tz / L, tx / L
            for s in (-1, 1):
                px, pz = x + nx * w * s, z + nz * w * s
                verts.append((px, -pz, ground_y(h, n, size, px, pz) + 0.03))
        for i in range(len(pts) - 1):
            caras.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
        me.from_pydata(verts, [], caras)
        me.materials.append(mat)
        o = bpy.data.objects.new(f"cauce_{r_i}", me)
        bpy.context.collection.objects.link(o)
        for p in me.polygons:
            p.use_smooth = True


def barras(h, n, size, cfg):
    mat = bpy.data.materials.new("barra_arena")
    mat.use_nodes = True
    mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.48, 0.34, 0.22, 1)   # barColor #b89a7c
    mat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.95
    for i, b in enumerate(cfg["bars"]):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=10, radius=1,
                                             location=(b["x"], -b["z"], ground_y(h, n, size, b["x"], b["z"]) + 0.01))
        o = bpy.context.active_object
        o.name = f"barra_{i}"
        o.scale = (b["rx"], b["rz"], 0.08)
        o.rotation_euler = (0, 0, -b["rot"])
        o.data.materials.append(mat)


def cielo(rot_deg=23):
    w = bpy.data.worlds.new("cielo_tolar")
    w.use_nodes = True
    nt = w.node_tree
    bg = nt.nodes["Background"]
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(str(RAIZ / "public" / wt.M["sky"]))
    coord = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Rotation"].default_value = (0, 0, math.radians(rot_deg + 90))
    nt.links.new(coord.outputs["Generated"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], env.inputs["Vector"])
    nt.links.new(env.outputs["Color"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = 1.0
    bpy.context.scene.world = w


# ---------------------------------------------------------------- horneado del terreno (para el GLB)

def _hornear(obj, tipo, nombre, res, ruta, no_color=False, muestras=4, **kw):
    mat = obj.data.materials[0]
    nt = mat.node_tree
    img = bpy.data.images.new(nombre, res, res)
    if no_color:
        img.colorspace_settings.name = "Non-Color"
    nodo = nt.nodes.new("ShaderNodeTexImage")
    nodo.image = img
    nt.nodes.active = nodo
    for o in bpy.context.scene.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = muestras
    bpy.ops.object.bake(type=tipo, margin=8, **kw)
    nt.nodes.remove(nodo)
    img.filepath_raw = str(ruta)
    img.file_format = "JPEG"
    img.save()
    return ruta


def hornear_terreno(obj, res):
    """Hornea color (con detalle y tinte) y normales del terreno a texturas; devuelve un material simple exportable a glTF."""
    albedo = _hornear(obj, "DIFFUSE", "terreno_albedo", res, SALIDA / f"terreno_albedo_{res}.jpg", pass_filter={"COLOR"})
    # oclusión ambiental con toda la escena (rocas y árboles dejan sombra de contacto en el suelo): se multiplica al color
    ao = _hornear(obj, "AO", "terreno_ao", res, SALIDA / f"terreno_ao_{res}.jpg", muestras=24)
    import cv2, numpy as np
    a = cv2.imread(str(albedo)).astype(np.float32)
    o = cv2.imread(str(ao)).astype(np.float32) / 255
    o = 0.45 + 0.55 * np.clip(o, 0, 1)
    cv2.imwrite(str(albedo), np.clip(a * o, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 92])
    normal = _hornear(obj, "NORMAL", "terreno_normal", res, SALIDA / f"terreno_normal_{res}.jpg", no_color=True)
    m = bpy.data.materials.new("terreno_tolar_export")
    m.use_nodes = True
    nt = m.node_tree
    bs = nt.nodes["Principled BSDF"]
    bs.inputs["Roughness"].default_value = 0.95
    t1 = nt.nodes.new("ShaderNodeTexImage")
    t1.image = bpy.data.images.load(str(albedo))
    nt.links.new(t1.outputs["Color"], bs.inputs["Base Color"])
    t2 = nt.nodes.new("ShaderNodeTexImage")
    t2.image = bpy.data.images.load(str(normal))
    t2.image.colorspace_settings.name = "Non-Color"
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(t2.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], bs.inputs["Normal"])
    return m


# ---------------------------------------------------------------- cámaras y render

def camara(nombre, loc, mira, fov_v=80):
    c = bpy.data.cameras.new(nombre)
    c.sensor_fit = "VERTICAL"
    c.angle_y = math.radians(fov_v)
    o = bpy.data.objects.new(nombre, c)
    bpy.context.collection.objects.link(o)
    o.location = loc
    d = Vector(mira) - Vector(loc)
    o.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    return o


def render(cam, ruta, muestras):
    sc = bpy.context.scene
    sc.camera = cam
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = muestras
    sc.cycles.use_denoising = True
    sc.view_settings.view_transform = "Standard"
    sc.render.resolution_x, sc.render.resolution_y = 960, 540
    sc.render.filepath = str(ruta)
    bpy.ops.render.render(write_still=True)


NOMBRES = {"atacamatitan": ("world1", "tolar"), "arackar": ("arackar", "arackar"), "patagonia": ("patagonia", "patagonia"),
           "stegouros": ("stegouros", "stegouros"), "aysen": ("aysen", "aysen")}


# Color de la roca por mundo (lineal). El juego usa el mismo rockColor (#b8704c) en todos; aquí se ajusta al paisaje de cada uno.
ROCAS = {"atacamatitan": (0.55, 0.28, 0.17), "arackar": (0.50, 0.34, 0.22), "patagonia": (0.38, 0.35, 0.30),
         "stegouros": (0.45, 0.33, 0.23), "aysen": (0.38, 0.38, 0.36)}


def configurar_mundo(mundo, cfg):
    """Rellena wt.M con los datos del mundo (color, cielo, detalle, tinte y sol) tomados de la config del juego."""
    d, nombre = NOMBRES[mundo]
    t = cfg["terrain"]
    det = t["detail"]["sand"]
    pt = t.get("photoTint") or [1, 1, 1]
    sol = cfg["sun"]
    pos = tuple(float(v) for v in sol["pos"].split())
    h = sol["color"].lstrip("#")
    col = tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    pref = {"patagonia": "gonkoken"}.get(mundo, mundo)
    fg.set_roca_base(ROCAS.get(mundo, ROCAS["atacamatitan"]))
    wt.M.update(dir=d, nombre=nombre, bark=f"public/img/{pref}_bark.jpg", color=t["color"], sky=cfg["panorama"] if "panorama" in cfg and cfg["panorama"] else f"img/{mundo}_sky.jpg",
                detalle=(det["d"], det["n"], tuple(det["mean"]), det["size"], det["size"] * 0.63),
                tinte=tuple(1 + (v - 1) * 0.3 for v in pt), sol=(pos, col, sol["intensity"]),
                foto=({"lum": t.get("photoLum") or 0.12, "sat": 1.0 if t.get("photoSat") is None else t["photoSat"],
                       "bright": t.get("photoBright") or 1.0, "tint": tuple(pt)} if t.get("photo") else None))
    print("[mundo]", mundo, wt.M)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--render", action="store_true")
    ap.add_argument("--sin-horneado", action="store_true")
    ap.add_argument("--sin-ao", action="store_true", help="no hornea la oclusión ambiental en el color de vértice (para comparar)")
    ap.add_argument("--samples", type=int, default=48)
    ap.add_argument("--subdiv", type=int, default=1)
    ap.add_argument("--mundo", default="atacamatitan")
    ap.add_argument("--calidad", default="alta", choices=["alta", "media", "baja", "movil"])
    a = ap.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:])
    # "movil" = geometría de la calidad alta con texturas horneadas de 2048 (la memoria de video de un celular no aguanta 4096)
    sufijo = a.calidad
    res_tex = 2048 if sufijo in ("movil", "media", "baja") else 4096
    if a.calidad == "movil":
        a.calidad = "alta"
    CAL["nombre"] = a.calidad
    AO["activo"] = not a.sin_ao
    fg.set_calidad(a.calidad)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    cfg = json.loads((RAIZ / "src/data/worlds.generated.json").read_text())["PUB"][a.mundo]
    configurar_mundo(a.mundo, cfg)
    n, size, h = wt.cargar_alturas()
    if a.calidad == "baja":   # rejilla a la mitad (75x75) para celulares
        m = (n - 1) // 2 + 1
        h = [h[(2 * j) * n + 2 * i] for j in range(m) for i in range(m)]
        n = m
    obj = wt.construir_terreno(n, size, h, a.subdiv if a.calidad == "alta" else 0)
    wt.material_terreno(obj)
    # sol
    wt.luz_y_cielo()
    cielo()
    cauces(h, n, size, cfg)
    barras(h, n, size, cfg)
    datos = json.loads((RAIZ / "blender" / wt.M["dir"] / "flora_instancias.json").read_text())
    P = crear_prototipos()
    cuentas = colocar(P, datos)
    sembrados = colocar_extra(P, h, n, size, cfg, cuentas)
    print("[world1] relleno hasta config forestN:", sembrados)
    montanas()
    print("[world1] instancias:", cuentas, "| triángulos prototipo medio:",
          {k: sum(len(m.polygons) for m in v) // len(v) for k, v in P.items()})
    cam_juego = camara("cam_juego", (0, 0, h[(n // 2) * n + n // 2] + 1.4), (0, 100, h[(n // 2) * n + n // 2] + 1.4))
    cam_ancha = camara("cam_ancha", (0, -120, 55), (0, 0, 8), 60)
    cam_arbol = camara("cam_arbol", (-60, -95, 3), (-45, -108, 12), 60)
    SALIDA.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(SALIDA / f"{wt.M['nombre']}_escena_{sufijo}.blend"))
    mat_orig = obj.data.materials[0]
    if not a.sin_horneado:
        obj.data.materials[0] = hornear_terreno(obj, res_tex)
    bpy.ops.export_scene.gltf(filepath=str(SALIDA / f"{wt.M['nombre']}_escena_{sufijo}.glb"), export_format="GLB", export_apply=True,
                              export_cameras=False, export_lights=False, export_yup=True)
    obj.data.materials[0] = mat_orig
    tris = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
    print("[world1] objetos:", len(bpy.data.objects), "| polígonos totales (con instancias):", tris)
    if a.render:
        render(cam_juego, SALIDA / f"{wt.M['nombre']}_{a.calidad}_cam_juego.png", a.samples)
        render(cam_ancha, SALIDA / f"{wt.M['nombre']}_{a.calidad}_cam_ancha.png", a.samples)
        render(cam_arbol, SALIDA / f"{wt.M['nombre']}_{a.calidad}_cam_arbol.png", a.samples)


if __name__ == "__main__":
    main()
