"""Genera texturas 2K realistas de la piel de cada dinosaurio (gratis, sin IA externa):
parte de las texturas 1K del GLB (color, normal, metal/rugosidad) y las mejora:
  - color: ampliado 2x, afilado, con escamas/arrugas finas que oscurecen las grietas y moteado suave de tono
  - normal: la original + relieve de escamas (voronoi) + arrugas
  - rugosidad: mate con variación (más brillo en lo liso y húmedo, más mate en grietas); metal = 0
Salida: public/models/tex2k/<modelo>_c.jpg, _n.jpg, _mr.jpg (el juego ya las carga solo: dinos/skin.ts)."""
import json, struct, io, sys
import numpy as np, cv2
from PIL import Image
from scipy.spatial import cKDTree

S = 2048
EST = {  # celdas por lado (tamaño de escama), fuerza del relieve, arrugas
    "atacamatitan": (150, 0.9, 0.7), "arackar": (150, 0.9, 0.7), "chilesaurus": (230, 0.8, 0.5),
    "gonkoken": (210, 0.8, 0.6), "stegouros": (170, 1.0, 0.5),
}

def leer_glb(ruta):
    f = open(ruta, "rb"); f.read(12)
    l, _ = struct.unpack("<II", f.read(8)); j = json.loads(f.read(l)); l2, _ = struct.unpack("<II", f.read(8)); b = f.read(l2)
    m = j["materials"][0]; pbr = m["pbrMetallicRoughness"]
    def img(texinfo):
        im = j["images"][j["textures"][texinfo["index"]]["source"]]; bv = j["bufferViews"][im["bufferView"]]
        d = b[bv.get("byteOffset", 0): bv.get("byteOffset", 0) + bv["byteLength"]]
        return np.array(Image.open(io.BytesIO(d)).convert("RGB"))
    return img(pbr["baseColorTexture"]), img(m["normalTexture"]), (img(pbr["metallicRoughnessTexture"]) if "metallicRoughnessTexture" in pbr else None)

def voronoi(n, seed):
    rng = np.random.default_rng(seed)
    g = np.arange(n); gx, gy = np.meshgrid(g, g)
    pts = np.stack([gx.ravel() + rng.uniform(0.1, 0.9, n * n), gy.ravel() + rng.uniform(0.1, 0.9, n * n)], 1) * (S / n)
    ys, xs = np.mgrid[0:S, 0:S]
    d, _ = cKDTree(pts).query(np.stack([xs.ravel(), ys.ravel()], 1).astype(np.float32), k=2, workers=2)
    f1, f2 = d[:, 0].reshape(S, S), d[:, 1].reshape(S, S)
    return np.clip((f2 - f1) / (S / n * 0.55), 0, 1)

def ruido(esc, seed, oct=5):
    rng = np.random.default_rng(seed); r = np.zeros((S, S), np.float32); a = 1.0
    for o in range(oct):
        n = max(2, int(esc * 2 ** o)); r += a * cv2.resize(rng.random((n, n)).astype(np.float32), (S, S), interpolation=cv2.INTER_CUBIC); a *= 0.5
    r -= r.min(); return r / r.max()

def procesar(nombre, ruta, estilo):
    celdas, fuerza, arrugas = estilo
    c, n, mr = leer_glb(ruta)
    c = cv2.resize(c, (S, S), interpolation=cv2.INTER_LANCZOS4).astype(np.float32) / 255
    media0 = c.reshape(-1, 3).mean(0)
    n = cv2.resize(n, (S, S), interpolation=cv2.INTER_LINEAR).astype(np.float32) / 255
    h = voronoi(celdas, 11) ** 0.8
    h2 = voronoi(celdas * 2, 12) ** 0.8
    w = ruido(40, 5) * 0.6 + ruido(160, 6) * 0.4                       # arrugas / piel
    alto = np.clip(0.65 * h + 0.2 * h2 + arrugas * 0.25 * w, 0, 1).astype(np.float32)
    # color: afilado + grietas más oscuras + moteado
    blur = cv2.GaussianBlur(c, (0, 0), 2.0); c = np.clip(c + (c - blur) * 0.9, 0, 1)
    mot = ruido(6, 9)[..., None]
    f = (0.72 + 0.4 * alto)[..., None] * (0.93 + 0.14 * mot)
    lum = c.mean(2, keepdims=True)
    c = np.clip(c * f + (c - lum) * 0.05, 0, 1)
    c = np.clip(c * (media0 / np.maximum(c.reshape(-1, 3).mean(0), 1e-4)), 0, 1)   # conserva el color medio original
    # normal: original + relieve de escamas
    gx = cv2.Sobel(alto, cv2.CV_32F, 1, 0, ksize=3); gy = cv2.Sobel(alto, cv2.CV_32F, 0, 1, ksize=3)
    nx = (n[..., 0] - 0.5) * 2 - gx * fuerza * 1.6; ny = (n[..., 1] - 0.5) * 2 + gy * fuerza * 1.6; nz = (n[..., 2] - 0.5) * 2
    L = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    nn = np.stack([nx / L, ny / L, nz / L], -1) * 0.5 + 0.5
    # rugosidad (G) y metal (B=0)
    rug = np.clip(0.78 - 0.22 * alto + (ruido(30, 7) - 0.5) * 0.18, 0.35, 0.95)
    mr_o = np.stack([np.ones_like(rug), rug, np.zeros_like(rug)], -1)
    sal = "public/models/tex2k/"
    for suf, arr in (("_c", c), ("_n", nn), ("_mr", mr_o)):
        Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8)).save(f"{sal}{nombre}{suf}.jpg", quality=90)
    print("ok", nombre)

if __name__ == "__main__":
    import os
    os.makedirs("public/models/tex2k", exist_ok=True)
    for esp, est in EST.items():
        for pref in ("", "lo_"):
            procesar(pref + esp, f"public/models/{pref}{esp}.glb", est)
