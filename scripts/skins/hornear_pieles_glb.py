"""Blender crea la piel de cada dinosaurio chileno según su hábitat y se hornea DENTRO de cada GLB.
- Blender (bpy): shader procedural (Voronoi = escamas/placas, Noise = arrugas y moteado, ColorRamp = paleta del hábitat),
  hornea (bake EMIT) color y altura en espacio UV a 1024x1024.
- Esa piel se combina con las texturas originales del modelo (color, normal, metal/rugosidad) y se reemplazan
  las 3 imágenes JPG dentro del GLB (misma geometría, esqueleto y animaciones: no se reexporta nada).
Resultado: el juego ya no necesita mapa de detalle ni texturas 2K aparte (menos GPU, menos descarga), y se ve igual en celular.
Uso: python scripts/skins/hornear_pieles_glb.py [origen=blender/dinos_origen] [destino=public/models]
Siempre parte de los GLB originales (sin piel) de `origen`, así se puede repetir sin aplicar la piel dos veces.
En CI:   (CI: .github/workflows/dino-skins.yml)"""
import sys, os, io, json, struct, shutil
import numpy as np
import bpy
from PIL import Image

ORIGEN = sys.argv[1] if len(sys.argv) > 2 else "blender/dinos_origen"
DESTINO = sys.argv[2] if len(sys.argv) > 2 else "public/models"
N = 1024

# especie -> (celdas de escama por lado, escala de arrugas, relieve, paleta del hábitat [oscuro, medio, claro], matiz, hábitat)
ESPECIES = {
    "atacamatitan": (70, 14, 1.0, [(0.20, 0.11, 0.07), (0.45, 0.28, 0.17), (0.72, 0.52, 0.34)], (1.06, 0.98, 0.88), "Tolar: areniscas rojizas continentales"),
    "arackar":      (75, 14, 1.0, [(0.13, 0.10, 0.07), (0.30, 0.23, 0.16), (0.50, 0.41, 0.30)], (1.00, 0.97, 0.92), "Hornitos: conglomerados y lagos volcánicos"),
    "gonkoken":     (105, 12, 0.8, [(0.07, 0.11, 0.05), (0.22, 0.30, 0.13), (0.44, 0.50, 0.28)], (0.94, 1.02, 0.90), "Dorotea: delta y costa"),
    "stegouros":    (120, 10, 1.1, [(0.10, 0.10, 0.06), (0.27, 0.26, 0.15), (0.48, 0.45, 0.28)], (0.95, 0.99, 0.92), "Dorotea: canal fluvial"),
    "chilesaurus":  (115, 12, 0.8, [(0.10, 0.12, 0.10), (0.30, 0.34, 0.28), (0.52, 0.56, 0.46)], (0.93, 1.00, 0.95), "Toqui: abanico volcánico y costa somera"),
}

# cuánto se reemplaza el color original por la paleta del hábitat (0 = conserva, 1 = solo paleta). El patrón de manchas/rayas se conserva por luminosidad.
RECOLOR = {"arackar": 0.92, "atacamatitan": 0.6, "gonkoken": 0.25, "stegouros": 0.25, "chilesaurus": 0.25}

def rampa(L, pal):
    """Mapea luminosidad 0..1 a la paleta [oscuro, medio, claro] del hábitat."""
    p = np.array(pal, np.float32); L = np.clip(L, 0, 1)[..., None]
    lo = p[0] + (p[1] - p[0]) * np.clip(L * 2, 0, 1)
    return lo + (p[2] - p[1]) * np.clip(L * 2 - 1, 0, 1)

def hornear(cfg, modo):
    cel, arr, rel, pal, _, _ = cfg
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 1
    bpy.ops.mesh.primitive_plane_add(size=2); pl = bpy.context.active_object
    img = bpy.data.images.new("b", N, N, float_buffer=True)
    m = bpy.data.materials.new("m"); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    nn = nt.nodes.new
    tc = nn("ShaderNodeTexCoord")
    vo = nn("ShaderNodeTexVoronoi"); vo.feature = "DISTANCE_TO_EDGE"; vo.inputs["Scale"].default_value = cel
    nt.links.new(tc.outputs["UV"], vo.inputs["Vector"])
    vo2 = nn("ShaderNodeTexVoronoi"); vo2.feature = "DISTANCE_TO_EDGE"; vo2.inputs["Scale"].default_value = cel * 2.3
    nt.links.new(tc.outputs["UV"], vo2.inputs["Vector"])
    no = nn("ShaderNodeTexNoise"); no.inputs["Scale"].default_value = arr; no.inputs["Detail"].default_value = 8; no.inputs["Roughness"].default_value = 0.6
    nt.links.new(tc.outputs["UV"], no.inputs["Vector"])
    no2 = nn("ShaderNodeTexNoise"); no2.inputs["Scale"].default_value = 5; no2.inputs["Detail"].default_value = 2
    nt.links.new(tc.outputs["UV"], no2.inputs["Vector"])
    r1 = nn("ShaderNodeMapRange"); r1.inputs["From Min"].default_value = 0.0; r1.inputs["From Max"].default_value = 0.09
    nt.links.new(vo.outputs["Distance"], r1.inputs["Value"])
    r2 = nn("ShaderNodeMapRange"); r2.inputs["From Min"].default_value = 0.0; r2.inputs["From Max"].default_value = 0.08
    nt.links.new(vo2.outputs["Distance"], r2.inputs["Value"])
    a1 = nn("ShaderNodeMath"); a1.operation = "MULTIPLY"; a1.inputs[1].default_value = 0.3; nt.links.new(r2.outputs[0], a1.inputs[0])
    a2 = nn("ShaderNodeMath"); a2.operation = "ADD"; nt.links.new(r1.outputs[0], a2.inputs[0]); nt.links.new(a1.outputs[0], a2.inputs[1])
    a3 = nn("ShaderNodeMath"); a3.operation = "MULTIPLY_ADD"; a3.inputs[1].default_value = 0.35
    nt.links.new(no.outputs["Fac"], a3.inputs[0]); nt.links.new(a2.outputs[0], a3.inputs[2])
    a4 = nn("ShaderNodeMath"); a4.operation = "DIVIDE"; a4.inputs[1].default_value = 1.9; nt.links.new(a3.outputs[0], a4.inputs[0])
    alt = a4.outputs[0]
    mix = nn("ShaderNodeMath"); mix.operation = "MULTIPLY_ADD"; mix.inputs[1].default_value = 0.45
    nt.links.new(no2.outputs["Fac"], mix.inputs[0]); nt.links.new(alt, mix.inputs[2])
    cr = nn("ShaderNodeValToRGB")
    cr.color_ramp.elements[0].position = 0.0; cr.color_ramp.elements[0].color = (*pal[0], 1)
    cr.color_ramp.elements[1].position = 1.0; cr.color_ramp.elements[1].color = (*pal[2], 1)
    cr.color_ramp.elements.new(0.5).color = (*pal[1], 1)
    nt.links.new(mix.outputs[0], cr.inputs["Fac"])
    em = nn("ShaderNodeEmission"); out = nn("ShaderNodeOutputMaterial")
    nt.links.new(cr.outputs["Color"] if modo == "color" else alt, em.inputs["Color"])
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    pl.data.materials.append(m)
    tn = nn("ShaderNodeTexImage"); tn.image = img; nt.nodes.active = tn
    sc.render.bake.margin = 0
    bpy.ops.object.bake(type="EMIT")
    return np.array(img.pixels[:], np.float32).reshape(N, N, 4)[:, :, :3]   # fila 0 = abajo (V=0), igual que glTF

def srgb(a): return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.power(np.maximum(a, 0), 1 / 2.4) - 0.055)

def piel(cfg):
    col = srgb(np.clip(hornear(cfg, "color"), 0, 1))
    alt = hornear(cfg, "altura")[..., 0]
    return col, alt

def leer_glb(ruta):
    d = open(ruta, "rb").read()
    lj, _ = struct.unpack_from("<II", d, 12); j = json.loads(d[20:20 + lj])
    o = 20 + lj; lb, _ = struct.unpack_from("<II", d, o); b = d[o + 8:o + 8 + lb]
    return j, b

def escribir_glb(ruta, j, b):
    js = json.dumps(j, separators=(",", ":")).encode(); js += b" " * (-len(js) % 4)
    b += b"\0" * (-len(b) % 4)
    with open(ruta, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(b)))
        f.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
        f.write(struct.pack("<II", len(b), 0x004E4942) + b)

def jpg(a, q):
    bio = io.BytesIO(); Image.fromarray(np.uint8(np.clip(a, 0, 1) * 255 + 0.5)).save(bio, "JPEG", quality=q, optimize=True, progressive=True); return bio.getvalue()

def procesar(ruta, esp, cfg, col_p, alt_p):
    j, b = leer_glb(ruta)
    m = j["materials"][0]; pbr = m["pbrMetallicRoughness"]
    idx = {k: j["textures"][t["index"]]["source"] for k, t in (("c", pbr["baseColorTexture"]), ("n", m["normalTexture"]), ("mr", pbr["metallicRoughnessTexture"]))}
    def cargar(i):
        bv = j["bufferViews"][j["images"][i]["bufferView"]]
        im = Image.open(io.BytesIO(b[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]])).convert("RGB")
        return np.asarray(im.resize((N, N), Image.LANCZOS), np.float32) / 255
    c, n, mr = cargar(idx["c"]), cargar(idx["n"]), cargar(idx["mr"])
    # ojo: las imágenes glTF tienen V hacia abajo; la piel se horneó con V=0 abajo, se voltea para alinear (es patrón uniforme, solo importa el relieve)
    P, H = col_p[::-1], alt_p[::-1]
    L = P.mean(2); Ln = (L - L.mean()) / (L.std() + 1e-6)
    hm = np.array(cfg[4], np.float32)
    # color: original con matiz de hábitat y moteado/grietas de la piel (conserva el brillo medio)
    f = (1 + 0.07 * Ln)[..., None]
    gr = (0.96 + 0.05 * np.clip(H / max(H.max(), 1e-6), 0, 1))[..., None]
    cs = RECOLOR[esp]
    Lc = c.mean(2); Lc = (Lc - np.percentile(Lc, 2)) / (np.percentile(Lc, 98) - np.percentile(Lc, 2) + 1e-6)
    base = srgb(rampa(0.05 + 0.8 * np.clip(Lc, 0, 1) ** 2.2, cfg[3]))                      # color del hábitat con el patrón original (por luminosidad)
    c = c * (1 - cs) + base * cs
    c2 = np.clip(c * hm * f * gr, 0, 1)
    c2 *= (c.reshape(-1, 3).mean(0) * hm) / np.maximum(c2.reshape(-1, 3).mean(0), 1e-4)
    # normal: la original + relieve de escamas (en el espacio tangente del UV)
    gy, gx = np.gradient(H); K = 28 * cfg[2]
    nx = (n[..., 0] - 0.5) * 2 - gx * K; ny = (n[..., 1] - 0.5) * 2 + gy * K; nz = (n[..., 2] - 0.5) * 2
    l = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    n2 = np.stack([nx / l, ny / l, nz / l], -1) * 0.5 + 0.5
    # rugosidad (G): mate en grietas, algo más lisa en el centro de las escamas
    mr2 = mr.copy(); mr2[..., 1] = np.clip(mr[..., 1] * (1.06 - 0.22 * (H / max(H.max(), 1e-6))), 0.3, 1.0)
    nuevas = {idx["c"]: jpg(c2, 88), idx["n"]: jpg(n2, 90), idx["mr"]: jpg(mr2, 85)}
    # reconstruir el BIN con las imágenes nuevas
    partes, off, bvs = [], 0, j["bufferViews"]
    reemplazo = {j["images"][i]["bufferView"]: d for i, d in nuevas.items()}
    for k, bv in enumerate(bvs):
        d = reemplazo.get(k, b[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]])
        bv["byteOffset"] = off; bv["byteLength"] = len(d); partes.append(d)
        pad = -len(d) % 4; partes.append(b"\0" * pad); off += len(d) + pad
    j["buffers"][0]["byteLength"] = off
    for i in nuevas: j["images"][i]["mimeType"] = "image/jpeg"
    escribir_glb(ruta, j, b"".join(partes))
    return os.path.getsize(ruta)

if __name__ == "__main__":
    for esp, cfg in ESPECIES.items():
        col, alt = piel(cfg)
        for pref in ("", "lo_"):
            o = os.path.join(ORIGEN, f"{pref}{esp}.glb"); r = os.path.join(DESTINO, f"{pref}{esp}.glb")
            if os.path.exists(o):
                shutil.copyfile(o, r)
                print("ok", r, procesar(r, esp, cfg, col, alt) // 1024, "KB -", cfg[5])
