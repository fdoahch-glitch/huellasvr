"""Rehace la anatomía de Atacamatitan, Arackar y Gonkoken sobre los GLB ya terminados (usa los módulos de geometría de Blender, sin interfaz).
Último paso de la cadena: rig_dinos.py -> hornear_pieles_glb.py -> este. Siempre se parte de blender/dinos_origen.

Los tres: la boca estaba soldada (la mandíbula arrastraba el hocico entero y nunca se abría). Se corta la malla por la línea de los labios, se
  construye el interior (paladar y piso de la boca) y se lleva la articulación de la mandíbula detrás de la comisura.
Atacamatitan: el original trae las patas delanteras hechas como traseras, con rótula esculpida y pintada. Se aplana, se cubre con piel de la misma
  pata, se da volumen al codo (atrás) y a la rodilla trasera (adelante), y se limpian los pesos de hombros y caderas (salían picos).
  En su esqueleto "Thigh/Calf/Foot" son las patas DELANTERAS y "Upperarm/Forearm/Hand" las TRASERAS (ver PATAS en src/game/dinos/andar.ts).
Arackar: la cola venía quebrada y con un agujero: se rehace el tramo final, entera y afinada. La mano izquierda era un puño cerrado: se reemplaza
  por la derecha en espejo.
Gonkoken: los huesos de la punta del pie estaban fuera de la malla y una pata trasera quedaba colgando: se ponen en la planta.
No agrega huesos, texturas ni materiales; el número de triángulos queda casi igual.
Uso: python scripts/rig/rehacer_dinos.py [carpeta=public/models] [especie ...]      (un GLB ya corregido se deja como está)"""
import sys, os, io, json, struct, re
import numpy as np
from PIL import Image, ImageDraw
import bpy  # noqa: F401  (necesario para mathutils)
from mathutils import Vector
from mathutils.bvhtree import BVHTree

CARPETA = sys.argv[1] if len(sys.argv) > 1 else "public/models"
MARCA = "anatomia"
DEL = r"^[LR]_(Thigh|Calf|Foot|Toe|Knee)"
TRA = r"^[LR]_(Clavicle|Upperarm|Forearm|Hand|Elbow|Index|Mid|Ring|Pinky|Thumb)"
DEDOS = r"^([LR])_(Index|Mid|Ring|Pinky|Thumb)\d$"
RADIO = 0.036          # zona de la rótula (unidades del modelo; el animal mide ~1)
COMP = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
ANCHO = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def sm(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def unir(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


class Glb:
    def __init__(self, ruta):
        b = open(ruta, "rb").read()
        n = struct.unpack("<I", b[12:16])[0]
        self.j = json.loads(b[20:20 + n])
        bin_ = b[20 + n + 8:]
        self.vistas = [bin_[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]] for v in self.j["bufferViews"]]

    def leer(self, i):
        a = self.j["accessors"][i]
        assert "byteStride" not in self.j["bufferViews"][a["bufferView"]], "vista intercalada"
        k = ANCHO[a["type"]]
        d = np.frombuffer(self.vistas[a["bufferView"]], COMP[a["componentType"]], a["count"] * k, a.get("byteOffset", 0))
        return d.reshape(-1, k).copy() if k > 1 else d.copy()

    def poner(self, i, d):
        """Reemplaza los datos del accesor (puede cambiar la cantidad). Cada accesor tiene su propia vista."""
        a = self.j["accessors"][i]
        assert sum(x.get("bufferView") == a["bufferView"] for x in self.j["accessors"]) == 1 and not a.get("byteOffset")
        self.vistas[a["bufferView"]] = d.astype(COMP[a["componentType"]]).tobytes()
        a["count"] = len(d)
        if "min" in a:
            d = d.reshape(len(d), -1).astype(COMP[a["componentType"]])
            a["min"], a["max"] = [x.item() for x in d.min(0)], [x.item() for x in d.max(0)]

    def guardar(self, ruta):
        out = b""
        for v, d in zip(self.j["bufferViews"], self.vistas):
            out += b"\0" * (-len(out) % 4)
            v["byteOffset"], v["byteLength"] = len(out), len(d)
            out += d
        out += b"\0" * (-len(out) % 4)
        self.j["buffers"][0]["byteLength"] = len(out)
        t = json.dumps(self.j, separators=(",", ":"), ensure_ascii=False).encode()
        t += b" " * (-len(t) % 4)
        with open(ruta, "wb") as f:
            f.write(struct.pack("<III", 0x46546C67, 2, 28 + len(t) + len(out)) + struct.pack("<II", len(t), 0x4E4F534A) + t
                    + struct.pack("<II", len(out), 0x004E4942) + out)


def difundir(V, E, fijo, vueltas):
    """Suaviza V (por vértice soldado) promediando con los vecinos; fijo = 1 no se mueve."""
    gr = np.bincount(E.ravel(), minlength=len(V))[:, None]
    for _ in range(vueltas):
        S = np.zeros_like(V)
        np.add.at(S, E[:, 0], V[E[:, 1]])
        np.add.at(S, E[:, 1], V[E[:, 0]])
        V = V * fijo + (S / np.maximum(gr, 1)) * (1 - fijo)
    return V


def normales(P, T):
    N = np.zeros_like(P)
    n = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    for k in range(3):
        np.add.at(N, T[:, k], n)
    return unir(N)


def marco(P, UV, T):
    """Tangente, bitangente y normal de cada triángulo (misma convención para la piel de origen y la de destino)."""
    a, b = P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]
    u, v = UV[T[:, 1]] - UV[T[:, 0]], UV[T[:, 2]] - UV[T[:, 0]]
    d = u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]
    d = np.where(np.abs(d) < 1e-14, 1e-14, d)[:, None]
    return np.stack([unir((a * v[:, 1:] - b * u[:, 1:]) / d), -unir((b * u[:, :1] - a * v[:, :1]) / d), unir(np.cross(a, b))], 1)


def muestrear(img, uv):
    h, w = img.shape[:2]
    x, y = uv[:, 0] * w - 0.5, uv[:, 1] * h - 0.5
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = (x - x0)[:, None], (y - y0)[:, None]
    g = lambda i, k: img[np.clip(k, 0, h - 1), np.clip(i, 0, w - 1)]
    return (g(x0, y0) * (1 - fx) + g(x0 + 1, y0) * fx) * (1 - fy) + (g(x0, y0 + 1) * (1 - fx) + g(x0 + 1, y0 + 1) * fx) * fy


def injertar(imgs, P, UV, T, centros):
    """Cambia la piel alrededor de cada centro por la que hay en `centro + salto`. imgs = [normal, color, rugosidad] en float."""
    N = imgs[0].shape[0]
    arbol = BVHTree.FromPolygons([tuple(p) for p in P], [tuple(map(int, t)) for t in T])
    F = marco(P, UV, T)
    salida = [im.copy() for im in imgs]
    puesto = np.zeros((N, N), bool)
    cubierto = np.zeros((N, N), bool)
    for t, tri in enumerate(T):
        cen = P[tri].mean(0)
        uv = UV[tri] * N - 0.5
        x0, y0 = np.floor(uv.min(0)).astype(int)
        x1, y1 = np.ceil(uv.max(0)).astype(int)
        cerca = [(c, s) for c, s in centros if np.linalg.norm(cen - c) < RADIO * 1.3]
        if not cerca:
            continue
        X, Y = np.meshgrid(np.arange(max(x0, 0), min(x1, N - 1) + 1), np.arange(max(y0, 0), min(y1, N - 1) + 1))
        X, Y = X.ravel(), Y.ravel()
        M = np.array([uv[1] - uv[0], uv[2] - uv[0]]).T
        if abs(np.linalg.det(M)) < 1e-9:
            continue
        bc = np.linalg.solve(M, np.array([X - uv[0, 0], Y - uv[0, 1]]))
        m = (bc[0] > -0.02) & (bc[1] > -0.02) & (bc.sum(0) < 1.02)
        X, Y, bc = X[m], Y[m], bc[:, m]
        if not len(X):
            continue
        cubierto[Y, X] = True
        p = P[tri[0]] + bc[0][:, None] * (P[tri[1]] - P[tri[0]]) + bc[1][:, None] * (P[tri[2]] - P[tri[0]])
        for c, salto in cerca:
            w = 1 - sm(np.linalg.norm(p - c, axis=1), RADIO * 0.72, RADIO)
            k = np.nonzero(w > 0)[0]
            for i in k:
                q, _, f, _ = arbol.find_nearest(Vector(p[i] + salto))
                A, B, C = P[T[f]]
                bq = np.linalg.lstsq(np.array([B - A, C - A]).T, np.array(q) - A, rcond=None)[0]
                uq = (UV[T[f, 0]] + bq[0] * (UV[T[f, 1]] - UV[T[f, 0]]) + bq[1] * (UV[T[f, 2]] - UV[T[f, 0]]))[None]
                y, x, ww = Y[i], X[i], w[i]
                for z in (1, 2):
                    salida[z][y, x] = imgs[z][y, x] * (1 - ww) + muestrear(imgs[z], uq)[0] * ww
                # el relieve se pasa por el espacio del modelo: cada trozo de la textura está girado distinto
                nq = (muestrear(imgs[0], uq)[0] / 127.5 - 1) @ F[f]
                nt = F[t] @ nq
                nt[2] = max(nt[2], 0.05)
                nt = unir((imgs[0][y, x] / 127.5 - 1) * (1 - ww) + unir(nt) * ww)
                salida[0][y, x] = (nt + 1) * 127.5
                puesto[y, x] = True
    # margen alrededor de cada trozo: sin él, al reducir la textura asoma el color viejo en las costuras
    for _ in range(3):
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            vec = np.roll(puesto, (dy, dx), (0, 1)) & ~puesto & ~cubierto
            for im in salida:
                im[vec] = np.roll(im, (dy, dx), (0, 1))[vec]
            puesto |= vec
    return salida


class Dino:
    """Malla + esqueleto de un GLB, en ejes de Blender (X, Y en el suelo; Z arriba)."""

    def __init__(self, ruta):
        self.g = g = Glb(ruta)
        self.j = j = g.j
        self.pr = j["meshes"][0]["primitives"][0]
        at = self.at = self.pr["attributes"]
        P, N, UV, J, W = (g.leer(at[k]).astype(np.float64) for k in ("POSITION", "NORMAL", "TEXCOORD_0", "JOINTS_0", "WEIGHTS_0"))
        self.P, self.N, self.UV = self.a_blender(P), self.a_blender(N), UV
        self.T = g.leer(self.pr["indices"]).reshape(-1, 3).astype(int)
        self.nodos = j["skins"][0]["joints"]
        self.nom = [j["nodes"][k]["name"] for k in self.nodos]
        self.ix = {n: i for i, n in enumerate(self.nom)}
        self.inv = g.leer(j["skins"][0]["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1).astype(np.float64)
        self.D = np.zeros((len(P), len(self.nom)))
        for k in range(4):
            np.add.at(self.D, (np.arange(len(P)), J[:, k].astype(int)), W[:, k])
        mat = j["materials"][self.pr.get("material", 0)]
        pbr = mat["pbrMetallicRoughness"]
        self.fuentes = [j["textures"][t["index"]]["source"] for t in (mat["normalTexture"], pbr["baseColorTexture"], pbr["metallicRoughnessTexture"])]
        self.orig = [Image.open(io.BytesIO(g.vistas[j["images"][s]["bufferView"]])) for s in self.fuentes]
        self.img = [np.asarray(im.convert("RGB"), np.float64).copy() for im in self.orig]
        self.tris0 = len(self.T)

    @staticmethod
    def a_blender(v):
        return np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1)

    def soldar(self):
        """(índice de un representante, grupo de cada vértice, triángulos y aristas entre grupos)"""
        _, rep, sol = np.unique(np.round(self.P, 5), axis=0, return_index=True, return_inverse=True)
        sol = sol.ravel()
        Ts = sol[self.T]
        E = np.unique(np.sort(np.concatenate([Ts[:, [0, 1]], Ts[:, [1, 2]], Ts[:, [2, 0]]]), axis=1), axis=0)
        return rep, sol, Ts, E[E[:, 0] != E[:, 1]]

    # ---- huesos
    def bind(self, n):
        return np.linalg.inv(self.inv[self.ix[n]])                       # ejes de glTF

    def cabeza(self, n):
        return self.a_blender(self.bind(n)[:3, 3][None])[0]

    def poner_bind(self, cambios):
        """Cambia la pose de reposo (matrices en ejes de glTF) y recalcula los nodos afectados y sus hijos directos."""
        padre = {c: i for i, x in enumerate(self.j["nodes"]) for c in x.get("children", [])}
        M = {n: self.bind(n) for n in self.nom}
        M.update(cambios)
        for n in self.nom:
            k = self.nodos[self.ix[n]]
            pn = self.j["nodes"][padre[k]].get("name")
            if (n not in cambios and pn not in cambios) or pn not in M:
                continue
            L = np.linalg.inv(M[pn]) @ M[n]
            nodo = self.j["nodes"][k]
            from mathutils import Matrix
            t, q, s = Matrix(L.tolist()).decompose()
            nodo["translation"], nodo["rotation"], nodo["scale"] = list(t), [q.x, q.y, q.z, q.w], list(s)
        for n, m in cambios.items():
            self.inv[self.ix[n]] = np.linalg.inv(m)

    def mover_hueso(self, n, punto):
        m = self.bind(n).copy()
        m[:3, 3] = [punto[0], punto[2], -punto[1]]
        self.poner_bind({n: m})
        self.quitar_pistas([n], ("translation",))                              # pistas de posición fija: volverían a la articulación vieja

    def quitar_pistas(self, nombres, tipos=("rotation", "translation", "scale")):
        ks = {self.nodos[self.ix[n]] for n in nombres}
        for a in self.j.get("animations", []):
            a["channels"] = [c for c in a["channels"] if c["target"].get("node") not in ks or c["target"]["path"] not in tipos]

    # ---- malla
    def agregar(self, P, N, UV, D):
        i = len(self.P)
        self.P, self.N, self.UV, self.D = np.vstack([self.P, P]), np.vstack([self.N, unir(N)]), np.vstack([self.UV, UV]), np.vstack([self.D, D])
        return np.arange(i, len(self.P))

    def cortar(self, d, valido=None):
        """Divide los triángulos por la superficie d = 0 (d: un valor por vértice, igual en los soldados). Solo corta aristas cuyo punto cumple
        `valido`. Devuelve {arista: vértice nuevo} de los puntos de corte y la lista de tramos (arista, arista)."""
        corte, tramos, nuevos, fuera = {}, [], [], []
        pend = []
        P, UV, N, D = self.P, self.UV, self.N, self.D
        base = len(P)
        def punto(a, b):
            k = (a, b) if a < b else (b, a)
            if k not in corte:
                t = d[k[0]] / (d[k[0]] - d[k[1]])
                p = P[k[0]] * (1 - t) + P[k[1]] * t
                if valido is not None and not valido(p):
                    corte[k] = None
                else:
                    corte[k] = base + len(pend)
                    pend.append([x[k[0]] * (1 - t) + x[k[1]] * t for x in (P, N, UV, D)])
            return corte[k]
        for ti in np.nonzero((d[self.T].max(1) > 0) & (d[self.T].min(1) < 0))[0]:
            t = self.T[ti]
            s = [i for i in range(3) if (d[t[i]] > 0) != (d[t[(i + 1) % 3]] > 0) and (d[t[i]] > 0) != (d[t[(i + 2) % 3]] > 0)][0]
            a, b, c = t[s], t[(s + 1) % 3], t[(s + 2) % 3]                  # a queda solo en su lado
            p, q = punto(a, b), punto(a, c)
            if p is None and q is None:
                continue
            fuera.append(ti)
            if p is not None and q is not None:
                nuevos += [[a, p, q], [p, b, c], [p, c, q]]
                tramos.append((p, q))
            elif p is not None:
                nuevos += [[a, p, c], [p, b, c]]
            else:
                nuevos += [[a, b, q], [q, b, c]]
        if pend:
            self.agregar(*[np.array(x) for x in zip(*pend)])
            self.T = np.vstack([np.delete(self.T, fuera, 0), np.array(nuevos)])
        return [v for v in corte.values() if v is not None], tramos

    def cadena(self, tramos):
        """Une los tramos de corte (por posición) en el camino más largo; devuelve los vértices en orden y si es cerrado."""
        cl = lambda v: tuple(np.round(self.P[v], 6))
        vec, rep = {}, {}
        for a, b in tramos:
            ka, kb = cl(a), cl(b)
            rep.setdefault(ka, a), rep.setdefault(kb, b)
            if ka != kb:
                vec.setdefault(ka, set()).add(kb), vec.setdefault(kb, set()).add(ka)
        mejor, visto = [], set()
        for ini in sorted(vec, key=lambda k: len(vec[k])):
            if ini in visto:
                continue
            cam, k = [ini], ini
            visto.add(ini)
            while True:
                sig = [x for x in vec[k] if x not in visto]
                if not sig:
                    break
                k = sig[0]
                visto.add(k)
                cam.append(k)
            if len(cam) > len(mejor):
                mejor = cam
        return [rep[k] for k in mejor], len(mejor) > 2 and mejor[0] in vec[mejor[-1]]

    def limpiar(self):
        uso = np.zeros(len(self.P), bool)
        uso[self.T.ravel()] = True
        m = np.cumsum(uso) - 1
        self.P, self.N, self.UV, self.D, self.T = self.P[uso], self.N[uso], self.UV[uso], self.D[uso], m[self.T]

    def hueco_textura(self, w, h, margen=3):
        """Rectángulo libre de w×h texeles en la textura (ningún triángulo lo usa). Devuelve su esquina."""
        n = self.img[0].shape[0]
        im = Image.new("L", (n, n), 0)
        d = ImageDraw.Draw(im)
        for t in self.UV[self.T] * n:
            d.polygon([tuple(p) for p in t], fill=255, outline=255)
        ocupado = (np.asarray(im) > 0) | self.reservado
        S = np.pad(np.cumsum(np.cumsum(ocupado, 0), 1), ((1, 0), (1, 0)))
        W, H = w + 2 * margen, h + 2 * margen
        libre = S[H:, W:] - S[:-H, W:] - S[H:, :-W] + S[:-H, :-W]
        y, x = np.unravel_index(np.argmin(libre), libre.shape)
        if libre[y, x] > 0:
            return None
        self.reservado[y:y + H, x:x + W] = True
        return x + margen, y + margen

    def guardar(self, ruta):
        g = self.g
        self.limpiar()
        # soldar pesos: mismo punto y mismo lado, mismos pesos; 4 influencias que suman 1
        D = self.D
        np.put_along_axis(D, np.argsort(-D, axis=1, kind="stable")[:, 4:], 0, axis=1)
        D /= np.maximum(D.sum(1, keepdims=True), 1e-9)
        orden = np.argsort(-D, axis=1, kind="stable")[:, :4]
        pesos = np.take_along_axis(D, orden, 1)
        orden[pesos <= 0] = 0
        v = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)
        for k, d in (("POSITION", v(self.P)), ("NORMAL", v(unir(self.N))), ("TEXCOORD_0", self.UV), ("JOINTS_0", orden), ("WEIGHTS_0", pesos)):
            g.poner(self.at[k], d)
        g.poner(self.pr["indices"], self.T.reshape(-1))
        g.poner(self.j["skins"][0]["inverseBindMatrices"], self.inv.transpose(0, 2, 1).reshape(-1, 16))
        for s, im, n in zip(self.fuentes, self.orig, self.img):
            b = io.BytesIO()
            Image.fromarray(np.clip(n + 0.5, 0, 255).astype(np.uint8)).save(b, "JPEG", qtables=im.quantization, subsampling=0 if im.layer[0][1] == 1 else 2, optimize=True)
            g.vistas[self.j["images"][s]["bufferView"]] = b.getvalue()
        self.j["asset"].setdefault("extras", {})[MARCA] = 1
        g.guardar(ruta)


# ---------------------------------------------------------------- boca (los tres)
def boca(d, cfg):
    """cfg: origen y dirección de la cabeza, `labio` = [(avance, altura), ...] desde la comisura hasta pasado el hocico, `bisagra` = (avance, altura)."""
    O, F = np.array(cfg["origen"]), unir(np.array([*cfg["frente"], 0.0]))
    L = np.cross([0, 0, 1.0], F)
    av = lambda p: (p - O) @ F
    xs, zs = np.array(cfg["labio"]).T
    sc, zc = xs[0], zs[0]
    sh, zh = cfg["bisagra"]
    largo = xs[-1] - sc
    linea = lambda s: np.where(s >= sc, np.interp(s, xs, zs), zc + (zh - zc) * (sc - s) / (sc - sh))
    s = av(d.P)
    dz = d.P[:, 2] - linea(s)
    cerca = (s > sh - 1.5 * (sc - sh)) & (np.abs((d.P - O) @ L) < cfg["ancho"]) & (np.abs(dz) < cfg["alto"])
    d.D[:, d.ix["Cabeza"]] += d.D[:, d.ix["Mandibula"]]
    d.D[:, d.ix["Mandibula"]] = 0
    dd = np.where(cerca, np.where(np.abs(dz) < largo * 0.004, np.where(dz < 0, -1, 1) * largo * 0.004, dz), np.sign(dz) + 2.0)
    puntos, tramos = d.cortar(dd, lambda p: av(p) > sc)
    # vértices del corte que son comisura: los que no tienen tramo a ambos lados
    cam, cerrado = d.cadena(tramos)
    assert len(cam) > 6 and not cerrado, f"línea de labios incompleta ({len(cam)})"
    pos = lambda v: tuple(np.round(d.P[v], 6))
    clave = {pos(v) for v in cam}
    com = {pos(cam[0]), pos(cam[-1])}
    # duplica el borde: los triángulos de abajo se quedan con la copia
    s = av(d.P)
    lado = np.append(dd, np.zeros(len(d.P) - len(dd)))
    abajo = {}
    for v in puntos:
        if pos(v) in clave and pos(v) not in com:
            abajo[v] = None
    ids = list(abajo)
    nuevos = d.agregar(d.P[ids], d.N[ids], d.UV[ids], d.D[ids])
    abajo = dict(zip(ids, nuevos))
    for t in range(len(d.T)):
        tri = d.T[t]
        if any(v in abajo for v in tri) and min(lado[v] if v < len(lado) else 0 for v in tri) < 0:
            d.T[t] = [abajo.get(v, v) for v in tri]
    inferior = np.zeros(len(d.P), bool)
    inferior[:len(lado)] = lado < 0
    inferior[nuevos] = True
    # pesos de la mandíbula
    s, dz = av(d.P), d.P[:, 2] - linea(av(d.P))
    w = cfg["mezcla"]
    k = sm(-dz, -w, w)
    del_ = sm(s, sc, sc + 0.3 * largo)
    J = np.where(s >= sc, np.where(inferior, k + (1 - k) * del_, k * (1 - del_)), k * sm(s, sh - w, sc))
    zona = (np.abs((d.P - O) @ L) < cfg["ancho"]) & (np.abs(dz) < cfg["alto"] * 1.5) & (s > sh - w)
    J = np.where(zona, J, 0)
    d.D *= (1 - J)[:, None]
    d.D[:, d.ix["Mandibula"]] += J
    # interior: un borde de labio y una bóveda hundida, arriba y abajo
    Pc = d.P[cam]
    if (Pc[0] - O) @ L < (Pc[-1] - O) @ L:
        cam, Pc = cam[::-1], Pc[::-1]                                       # de izquierda a derecha
    n = len(cam)
    arco = np.r_[0, np.cumsum(np.linalg.norm(np.diff(Pc, axis=0), axis=1))]
    u = arco / arco[-1]
    abre = sm(np.minimum(u, 1 - u), 0, 0.22)
    centro = O + F * (sc + 0.35 * (av(Pc).max() - sc)) + L * ((Pc - O) @ L).mean()
    hacia = centro - Pc
    hacia[:, 2] = 0
    dentro = Pc + hacia * 0.5
    dentro += F * np.maximum(0, sc - av(dentro))[:, None]
    x, y = d.hueco_textura(10, 10)
    d.img[0][y - 3:y + 13, x - 3:x + 13] = (128, 128, 255)
    d.img[1][y - 3:y + 13, x - 3:x + 13] = cfg.get("carne", (120, 52, 48))
    d.img[2][y - 3:y + 13, x - 3:x + 13] = (255, 150, 0)
    # mapa plano dentro del trozo de carne (con todos los puntos en un solo texel el relieve no tendría dirección y saldría negro)
    plano = lambda q: (np.array([x + 5.0, y + 5.0]) + np.clip(np.stack([(q - centro) @ F, (q - centro) @ L], 1) / largo, -1, 1) * 4) / d.img[0].shape[0]
    for sgn, hueso in ((1, "Cabeza"), (-1, "Mandibula")):
        fondo = dentro + np.array([0, 0, sgn * cfg["hondo"]]) * abre[:, None]
        if sgn > 0:
            peso = np.zeros((n, len(d.nom)))
            peso[:, d.ix["Cabeza"]] = 1
        else:
            peso = np.array([d.D[abajo.get(v, v)] for v in cam])
        # la normal mira hacia la abertura: el relieve plano queda parejo y la boca, oscura
        nor = np.tile([0, 0, -float(sgn)], (n, 1))
        a = d.agregar(Pc, nor, plano(Pc), np.array([d.D[abajo.get(v, v) if sgn < 0 else v] for v in cam]))
        b = d.agregar(fondo, nor, plano(fondo), peso)
        tri = []
        for i in range(n - 1):
            tri += [[a[i], a[i + 1], b[i + 1]], [a[i], b[i + 1], b[i]]]
        i, k2 = 0, n - 1
        while k2 - i > 1:                                                     # cierra la bóveda uniendo izquierda y derecha
            tri.append([b[i], b[i + 1], b[k2]])
            if k2 - i > 2:
                tri.append([b[i + 1], b[k2 - 1], b[k2]])
            i, k2 = i + 1, k2 - 1
        tri = np.array(tri)
        q = d.P[tri]                                                          # el paladar mira hacia abajo y el piso hacia arriba
        mal = np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0])[:, 2] * sgn > 0
        tri[mal] = tri[mal][:, [0, 2, 1]]
        d.T = np.vstack([d.T, tri])
    d.mover_hueso("Mandibula", O + F * sh + [0, 0, zh - O[2]])
    return n


# ---------------------------------------------------------------- Atacamatitan
def atacamatitan(d):
    rep, sol, Ts, E = d.soldar()
    P = d.P[rep].copy()
    D = d.D[rep].copy()
    es = lambda r: np.array([bool(re.search(r, n)) for n in d.nom])
    delan, tras = es(DEL), es(TRA)
    hueso = {n: d.cabeza(n) for n in d.nom}
    Ns = normales(P, Ts)
    arbol = BVHTree.FromPolygons([tuple(p) for p in P], [tuple(map(int, t)) for t in Ts])
    centros, Q = [], P.copy()
    for l in "LR":
        rod, pie = hueso[f"{l}_Calf"], hueso[f"{l}_Foot"]
        lado = np.sign(rod[1])
        ini = rod + np.array([-0.014, lado * 0.15, 0.002])                    # la rótula está en la cara de afuera: se busca desde fuera
        c = np.array(arbol.ray_cast(Vector(ini), Vector((0, -lado, 0)))[0])
        centros.append((c, unir(pie - rod) * 0.052))
        libre = (1 - sm(np.linalg.norm(P - c, axis=1), RADIO * 0.7, RADIO)) * (D[:, delan].sum(1) > 0.3)
        Q = difundir(Q, E, 1 - libre[:, None], 60)
    def bulto(centro, direc, alto, ancho, empuje, grupo):
        q = P - centro
        f = np.exp(-((q[:, 2] / alto) ** 2)) * np.exp(-((q[:, 1] / ancho) ** 2)) * np.clip(Ns @ direc, 0, 1) * sm(D[:, grupo].sum(1), 0.3, 0.8)
        return (f * (np.linalg.norm(q, axis=1) < 0.09))[:, None] * direc * empuje
    atras, frente = np.array([1.0, 0, 0]), np.array([-1.0, 0, 0])
    for l in "LR":
        Q += bulto(hueso[f"{l}_Calf"] + [0, 0, 0.012], atras, 0.020, 0.035, 0.011, delan)           # codo
        Q += bulto(hueso[f"{l}_Forearm"] + [0, 0, 0.006], frente, 0.022, 0.032, 0.011, tras)        # rodilla trasera
    d.img = injertar(d.img, d.P, d.UV, d.T, centros)
    d.N = unir(d.N + (normales(Q, Ts) - Ns)[sol])
    d.P = Q[sol] + (d.P - P[sol])
    for n, i in d.ix.items():                                                 # los dedos siguen al pie como un bloque
        m = re.match(DEDOS, n)
        if m:
            D[:, d.ix[m[1] + "_Hand"]] += D[:, i]
            D[:, i] = 0
    for grupo, a, base in ((delan, "Thigh", "Hip"), (tras, "Upperarm", "Spine02")):   # el lomo no sigue a las patas
        tope = max(hueso["L_" + a][2], hueso["R_" + a][2])
        codo = (hueso["L_" + a.replace("Thigh", "Calf").replace("Upperarm", "Forearm")], hueso["R_" + a.replace("Thigh", "Calf").replace("Upperarm", "Forearm")])
        fuera = sm(P[:, 2], tope - 0.005, tope + 0.035)
        for l, c in zip("LR", codo):                                          # ni los flancos ni la panza: solo lo que está cerca del eje de la pata
            h = hueso[f"{l}_{a}"]
            f = np.clip((P[:, 2] - c[2]) / (h[2] - c[2]), 0, 1)[:, None]
            dx = np.abs(P[:, 0] - (c + (h - c) * f)[:, 0])
            lado = (np.sign(P[:, 1]) == np.sign(h[1])) & (P[:, 2] > c[2] - 0.01)
            lejos = np.maximum(sm(dx, 0.034, 0.060), 1 - sm(np.abs(P[:, 1]), 0.012, 0.030)) * sm(P[:, 2], c[2] - 0.01, c[2] + 0.015)
            fuera = np.where(lado, np.maximum(fuera, lejos), fuera)
        quita = D[:, grupo] * fuera[:, None]
        D[:, grupo] -= quita
        D[:, d.ix[base]] += quita.sum(1)
    pies = ["L_Hand", "R_Hand", "L_Foot", "R_Foot"]                           # cada pie sigue solo a su hueso (algunos puntos seguían a otra pata)
    cual = np.argmin(np.stack([np.linalg.norm((P - hueso[n])[:, :2], axis=1) for n in pies], 1), axis=1)
    for k, n in enumerate(pies):
        m = (cual == k) & (np.linalg.norm((P - hueso[n])[:, :2], axis=1) < 0.07)
        baja = sm(hueso[n][2] + 0.012 - P[:, 2], 0, 0.012) * m
        propio = D[:, [d.ix[b] for b in d.nom if b.startswith(n[0]) and re.search("Calf|Foot|Toe" if "Foot" in n else "Forearm|Hand", b)]].sum(1)
        D *= (1 - baja)[:, None]
        D[:, d.ix[n]] += baja
        D[m & (propio < 0.3) & (P[:, 2] < hueso[n][2])] = np.eye(len(d.nom))[d.ix[n]]
    alto = hueso["L_Calf"][2]
    zona = sm(P[:, 2], alto - 0.01, alto + 0.03) * sm(P[:, 0], -0.30, -0.25) * (1 - sm(P[:, 0], 0.06, 0.12))
    d.D = difundir(D, E, 1 - zona[:, None], 8)[sol]


# ---------------------------------------------------------------- Arackar
def coser(d, A, B):
    """Triángulos entre dos anillos cerrados de vértices (distinta cantidad), por ángulo recorrido."""
    PA, PB = d.P[A], d.P[B]
    ca, cb = PA.mean(0), PB.mean(0)
    k = int(np.argmin(np.linalg.norm((PB - cb) - (PA[0] - ca), axis=1)))
    B = np.roll(B, -k)
    PB = d.P[B]
    area = lambda Q: np.cross(Q, np.roll(Q, -1, 0)).sum(0)
    if area(PA - ca) @ area(PB - cb) < 0:
        B = np.r_[B[0], B[1:][::-1]]
        PB = d.P[B]
    f = lambda Q: np.r_[0, np.cumsum(np.linalg.norm(np.diff(np.vstack([Q, Q[:1]]), axis=0), axis=1))]
    fa, fb = f(PA), f(PB)
    fa, fb = fa / fa[-1], fb / fb[-1]
    i = k = 0
    tri = []
    while i < len(A) or k < len(B):
        a, b = A[i % len(A)], B[k % len(B)]
        if k >= len(B) or (i < len(A) and fa[i + 1] <= fb[k + 1]):
            tri.append([a, A[(i + 1) % len(A)], b])
            i += 1
        else:
            tri.append([a, B[(k + 1) % len(B)], b])
            k += 1
    return np.array(tri)


def orientar(d, tri, eje0, eje1):
    """Deja las caras mirando hacia afuera del eje eje0-eje1."""
    q = d.P[tri]
    c = q.mean(1)
    u = unir(eje1 - eje0)
    r = c - (eje0 + ((c - eje0) @ u)[:, None] * u)
    mal = (np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]) * r).sum(1) < 0
    tri[mal] = tri[mal][:, [0, 2, 1]]
    return tri


def cola_arackar(d, Y0=1.33, punta=(0.0, 2.36, 0.80)):
    q = d.P[:, 1] - Y0
    q = np.where(np.abs(q) < 2e-3, 2e-3, q)
    _, tramos = d.cortar(q)
    anillo, cerrado = d.cadena(tramos)
    assert cerrado, "la cola no cortó en un anillo"
    P0, UV0, T0 = d.P.copy(), d.UV.copy(), None
    sobra = d.P[d.T].mean(1)[:, 1] > Y0
    viejos = int(sobra.sum())
    d.T = d.T[~sobra]
    T0 = d.T.copy()
    R = d.P[anillo]
    c0 = (R.min(0) + R.max(0)) / 2
    ang = np.arctan2(R[:, 2] - c0[2], R[:, 0] - c0[0])
    M = 16 if len(d.T) > 12000 else 8
    K = 12 if len(d.T) > 12000 else 6
    Lc = punta[1] - Y0
    # radio del anillo según el ángulo, para empalmar sin escalón
    o = np.argsort(ang)
    rr = np.linalg.norm(R[:, [0, 2]] - c0[[0, 2]], axis=1)
    radio = lambda a: np.interp(a, np.r_[ang[o] - 2 * np.pi, ang[o], ang[o] + 2 * np.pi], np.tile(rr[o], 3))
    th = np.linspace(-np.pi, np.pi, M + 1)
    medio = rr.mean()
    def superficie(t, a):
        """Punto de la cola nueva: t = 0 en el corte, 1 en la punta."""
        t, a = np.broadcast_arrays(t, a)
        red = 1 - t
        k = sm(t, 0, 0.25)
        r = (radio(a) * (1 - k) + medio * k) * (red * 0.86 + 0.14 * np.sqrt(np.clip(1 - t ** 8, 0, 1))) * np.where(t >= 1, 0, 1)
        x = c0[0] + (punta[0] - c0[0]) * t + r * np.cos(a)
        z = c0[2] + (punta[2] - c0[2]) * t - 0.05 * np.sin(np.pi * t) + r * np.sin(a)
        return np.stack([x, Y0 + Lc * t, z], -1)
    ts = np.arange(K + 1) / K
    tt, aa = np.meshgrid(ts, th, indexing="ij")
    Pn = superficie(tt, aa).reshape(-1, 3)
    # sitio en la textura: el trozo que dejó la cola vieja
    for an, al in ((220, 110), (180, 90), (150, 80), (120, 64), (96, 48), (64, 40), (48, 32), (32, 24)):
        for w, h, gira in ((an, al, False), (al, an, True)):
            e = d.hueco_textura(w, h)
            if e:
                break
        if e:
            break
    x0, y0 = e
    n = d.img[0].shape[0]
    # el trozo cubre un tercio del largo y media vuelta, y se repite en espejo (como las franjas del cuerpo): 6 veces más detalle y sin costura
    f_a = lambda a: np.abs((np.asarray(a) + np.pi / 2 + np.pi) % (2 * np.pi) - np.pi) / np.pi
    f_t, f_a_ = 1 - np.abs((tt.reshape(-1) * 3) % 2 - 1), f_a(aa.reshape(-1))
    U, V = (f_a_, f_t) if gira else (f_t, f_a_)
    uv = np.stack([(x0 + 0.5 + U * (w - 1)) / n, (y0 + 0.5 + V * (h - 1)) / n], 1)
    # pesos: entre los centros de los huesos de la cola, por su posición a lo largo
    cola = [b for b in d.nom if b.startswith("Cola_")]
    cola.sort()
    cen = np.array([d.cabeza(b)[1] for b in cola]) + 0.045
    Dn = np.zeros((len(Pn), len(d.nom)))
    for i, b in enumerate(cola):
        col = np.zeros(len(cola))
        col[i] = 1
        Dn[:, d.ix[b]] = np.interp(Pn[:, 1], cen, col)
    # el primer anillo hereda los pesos del corte para que no se abra al moverse
    cerca = np.argmin(np.linalg.norm(Pn[:M + 1, None] - R[None], axis=2), axis=1)
    Dn[:M + 1] = d.D[np.array(anillo)[cerca]]
    eje1 = np.array([punta[0], punta[1], punta[2]])
    nid = d.agregar(Pn, np.ones_like(Pn), uv, Dn).reshape(K + 1, M + 1)
    tri = []
    for i in range(K):
        for k in range(M):
            a, b, c, e2 = nid[i, k], nid[i, k + 1], nid[i + 1, k], nid[i + 1, k + 1]
            tri += [[a, b, c]] if i == K - 1 else [[a, b, c], [b, e2, c]]
    tri = orientar(d, np.array(tri), c0, eje1)
    union = orientar(d, coser(d, np.array(anillo), nid[0, :M]), c0, eje1)
    # el empalme lleva copias de los vértices del corte con la textura de la cola nueva
    mapa = {}
    for k, v in enumerate(anillo):
        fa = float(f_a(ang[k]))
        ux, vx = (fa, 0.0) if gira else (0.0, fa)
        mapa[v] = d.agregar(d.P[[v]], d.N[[v]], np.array([[(x0 + 0.5 + ux * (w - 1)) / n, (y0 + 0.5 + vx * (h - 1)) / n]]), d.D[[v]])[0]
    union = np.array([[mapa.get(v, v) for v in t] for t in union])
    d.T = np.vstack([d.T, tri, union])
    Nn = normales(d.P, np.vstack([tri, union]))
    # normales continuas en la costura y en el corte
    Nn[nid[:, 0]] = Nn[nid[:, M]] = unir(Nn[nid[:, 0]] + Nn[nid[:, M]])
    ids = np.unique(np.r_[nid.ravel()])
    d.N[ids] = Nn[ids]
    d.N[nid[K]] = unir(eje1 - c0)
    # piel: la misma del tramo sano, en espejo hacia adelante
    arbol = BVHTree.FromPolygons([tuple(p) for p in P0], [tuple(map(int, t)) for t in T0])
    Fd = marco(P0, UV0, T0)
    viejas = [im.copy() for im in d.img]
    yy, xx = np.mgrid[-3:h + 3, -3:w + 3]
    gu, gv = np.clip(xx / (w - 1), 0, 1), np.clip(yy / (h - 1), 0, 1)
    gt, ga = (gv, gu) if gira else (gu, gv)
    gt, ga = gt / 3, ga * np.pi - np.pi / 2
    S = superficie(gt, ga)
    e = 1e-3
    dt = (superficie(np.clip(gt + e, 0, 0.98), ga) - superficie(np.clip(gt - e, 0, 0.97), ga))
    da = superficie(np.minimum(gt, 0.97), ga + e) - superficie(np.minimum(gt, 0.97), ga - e)
    Tx, Ty = (da, dt) if gira else (dt, da)
    for i in range(gt.shape[0]):
        for k in range(gt.shape[1]):
            t, a = gt[i, k], ga[i, k]
            yv = Y0 - Lc * 0.62 * t
            fuera = np.array([np.cos(a), 0, np.sin(a)])
            hit = arbol.ray_cast(Vector(np.array([c0[0], yv, c0[2] + 0.1 * t]) + fuera * 1.5), Vector(-fuera))
            if hit[0] is None:
                hit = arbol.find_nearest(Vector((c0[0], yv, c0[2])))
            f = hit[2]
            A, B, C = P0[T0[f]]
            bq = np.linalg.lstsq(np.array([B - A, C - A]).T, np.array(hit[0]) - A, rcond=None)[0]
            uq = (UV0[T0[f, 0]] + bq[0] * (UV0[T0[f, 1]] - UV0[T0[f, 0]]) + bq[1] * (UV0[T0[f, 2]] - UV0[T0[f, 0]]))[None]
            X, Y = x0 + k - 3, y0 + i - 3
            for z in (1, 2):
                d.img[z][Y, X] = muestrear(viejas[z], uq)[0]
            nq = (muestrear(viejas[0], uq)[0] / 127.5 - 1) @ Fd[f]
            nq[1] = -nq[1]                                                     # espejo a lo largo
            nn = unir(np.array([np.cos(a), 0.1, np.sin(a)]))
            m3 = np.stack([unir(Tx[i, k]), -unir(Ty[i, k]), nn])
            nt = m3 @ nq
            nt[2] = max(nt[2], 0.2)
            d.img[0][Y, X] = (unir(nt) + 1) * 127.5
    return viejos, len(tri) + len(union), (w, h)


def mano_arackar(d):
    """La mano izquierda (puño cerrado) pasa a ser la derecha en espejo, continuando el antebrazo izquierdo."""
    izq, der = ["Bone_022", "Bone_021", "Bone_020"], ["Bone_027", "Bone_026", "Bone_025"]
    H = {n: d.cabeza(n) for n in d.nom}
    m = np.array([-1.0, 1, 1])
    a0, a1 = H["Bone_028"] * m, H["Bone_027"] * m                             # antebrazo derecho reflejado
    b0, b1 = H["Bone_023"], H["Bone_022"]
    R = np.array(Vector(a1 - a0).rotation_difference(Vector(b1 - b0)).to_matrix())
    lleva = lambda p: (p * m - a1) @ R.T + b1
    def anillo(pivote, direc, cadena_):
        q = (d.P - pivote) @ unir(direc)
        grupo = d.D[:, [d.ix[n] for n in cadena_]].sum(1)
        usa = (grupo > 0.25) & (np.abs(d.P[:, 0] - pivote[0]) < 0.2)
        q = np.where(np.abs(q) < 1e-3, 1e-3, q)
        lejos = ~usa
        q = np.where(lejos, np.where(q > 0, -1.0, q), q)                       # fuera de la pata, siempre "arriba"
        _, tr = d.cortar(q)
        an, ce = d.cadena(tr)
        assert ce, "el antebrazo no cortó en un anillo"
        q = np.append(q, np.zeros(len(d.P) - len(q)))
        return an, q[d.T].max(1) > 0
    an_d, mano_d = anillo(a1 * m, (H["Bone_027"] - H["Bone_028"]), ["Bone_028"] + der)
    Td = d.T[mano_d]
    an_i, mano_i = anillo(b1, b1 - b0, ["Bone_023"] + izq)
    viejos = int(mano_i.sum())
    d.T = d.T[~mano_i]
    vs = np.unique(Td)
    Dn = d.D[vs].copy()
    for a, b in zip(["Bone_028", "Bone_029"] + der, ["Bone_023", "Bone_024"] + izq):
        Dn[:, d.ix[b]] += Dn[:, d.ix[a]]
        Dn[:, d.ix[a]] = 0
    nid = d.agregar(lleva(d.P[vs]), (d.N[vs] * m) @ R.T, d.UV[vs], Dn)
    mp = dict(zip(vs, nid))
    d.T = np.vstack([d.T, np.array([[mp[v] for v in t] for t in Td])[:, [0, 2, 1]]])
    # empalme: el borde de la mano nueva se ajusta al del brazo y se funde en 8 cm
    u = unir(b1 - b0)
    B = np.array([mp[v] for v in an_d])
    A = np.array(an_i)
    cA, cB = d.P[A].mean(0), d.P[B].mean(0)
    e1 = unir(np.cross(u, [1.0, 0, 0]))
    e2 = np.cross(u, e1)
    def perfil(ids, c):
        q = d.P[ids] - c
        an = np.arctan2(q @ e2, q @ e1)
        r = np.linalg.norm(q - (q @ u)[:, None] * u, axis=1)
        o = np.argsort(an)
        return lambda x: np.interp(x, np.r_[an[o] - 2 * np.pi, an[o], an[o] + 2 * np.pi], np.tile(r[o], 3))
    fA, fB = perfil(A, cA), perfil(B, cB)
    q = d.P[nid] - cB
    s = q @ u
    k = 1 - sm(s, 0, 0.10)
    rad = q - s[:, None] * u
    an = np.arctan2(rad @ e2, rad @ e1)
    esc = 1 + k * (fA(an) / np.maximum(fB(an), 1e-4) - 1)
    d.P[nid] = cB + (cA - cB) * k[:, None] + s[:, None] * u + rad * esc[:, None] + u * 0.004
    wA = d.D[A].mean(0)
    kb = 1 - sm(s, 0, 0.05)
    d.D[nid] = d.D[nid] * (1 - kb[:, None]) + wA * kb[:, None]
    un = orientar(d, coser(d, A, B), b0, b1)
    d.T = np.vstack([d.T, un])
    # huesos de la mano: los de la derecha, llevados con la malla (se conserva su orientación relativa)
    G = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)                     # Blender -> glTF
    camb = {}
    for a, b in zip(der, izq):
        M = d.bind(b).copy()
        M[:3, 3] = G @ lleva(H[a])
        camb[b] = M
    d.poner_bind(camb)
    d.quitar_pistas(izq)
    return viejos, len(Td) + len(un)


def arackar(d):
    print("   mano (triángulos antes, después):", mano_arackar(d))
    print("   cola (triángulos antes, después), piel:", cola_arackar(d))


# ---------------------------------------------------------------- Gonkoken
def gonkoken(d):
    for l in "LR":
        pie = d.cabeza(f"{l}_Foot")
        g = d.D[:, [d.ix[f"{l}_Foot"], d.ix[f"{l}_ToeBase"]]].sum(1) > 0.5
        Q = d.P[g]
        dedo = Q[Q[:, 0] > np.quantile(Q[:, 0], 0.55)]
        d.mover_hueso(f"{l}_ToeBase", np.array([np.quantile(Q[:, 0], 0.8), pie[1], dedo[:, 2].min() + 0.002]))


ESPECIES = {
    "atacamatitan": (atacamatitan, dict(origen=(-0.455, 0, 0.42), frente=(-1, 0), ancho=0.05, alto=0.03, mezcla=0.005, hondo=0.0035, bisagra=(-0.010, 0.4215),
        labio=[(0.0075, 0.4233), (0.015, 0.4190), (0.022, 0.4158), (0.0275, 0.4145), (0.036, 0.4142)])),
    "arackar": (arackar, dict(origen=(0.14, -1.84, 1.43), frente=(0.43, -0.9), ancho=0.16, alto=0.11, mezcla=0.02, hondo=0.014, bisagra=(-0.07, 1.425),
        labio=[(0.0, 1.419), (0.03, 1.4015), (0.05, 1.392), (0.09, 1.3785), (0.115, 1.380), (0.15, 1.380)])),
    "gonkoken": (gonkoken, dict(origen=(0.43, -0.05, 0.32), frente=(0.989, -0.146), ancho=0.05, alto=0.03, mezcla=0.006, hondo=0.0035, bisagra=(-0.006, 0.290),
        labio=[(0.0242, 0.2862), (0.030, 0.2822), (0.037, 0.2830), (0.044, 0.2838), (0.049, 0.2833), (0.0525, 0.2828), (0.062, 0.2828)])),
}


def corregir(ruta, especie):
    d = Dino(ruta)
    if d.j["asset"].get("extras", {}).get(MARCA):
        return "ya estaba corregido"
    d.reservado = np.zeros(d.img[0].shape[:2], bool)
    forma, cfg = ESPECIES[especie]
    forma(d)
    n = boca(d, cfg)
    d.guardar(ruta)
    return f"triángulos {d.tris0} -> {len(d.T)}, vértices {len(d.P)}, borde de la boca {n} puntos, {os.path.getsize(ruta)} bytes"


if __name__ == "__main__":
    for e in sys.argv[2:] or ESPECIES:
        for pre in ("", "lo_"):
            r = os.path.join(CARPETA, f"{pre}{e}.glb")
            print(f"{pre}{e}:", corregir(r, e), flush=True)
