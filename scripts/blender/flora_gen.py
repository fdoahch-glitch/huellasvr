"""Generadores de vegetación y rocas para los mundos (Blender, geometría real).

Todos los modelos se construyen con altura ~1 en unidades de Blender (Z arriba), igual que los GLB que usa el juego
(~1 m de alto, escalados por instancia), para que las escalas de las instancias del juego sirvan sin cambios.
Cada generador devuelve un Mesh con UV y color de vértice (COLOR_0) para variar el tono.
"""
import math
import random

import bpy
import bmesh
from mathutils import Vector, noise

# ---------------------------------------------------------------- calidad (alta = PC, media, baja = celular)

CALIDADES = {
    #          anillos lados spray hojas pisos frondas pares tallos hojarb subdiv_roca subdiv_cerro
    "alta": dict(anillos=26, lados=10, spray=7, hojas=1.0, esc=1.0, pisos=1.0, frondas=15, pares=17, tallos=15, hojarb=13, sr=3, sc=5),
    "media": dict(anillos=16, lados=7, spray=4, hojas=0.55, esc=1.35, pisos=0.8, frondas=11, pares=11, tallos=10, hojarb=8, sr=3, sc=4),
    "baja": dict(anillos=9, lados=5, spray=3, hojas=0.28, esc=2.0, pisos=0.6, frondas=8, pares=7, tallos=6, hojarb=5, sr=2, sc=3),
}
Q = dict(CALIDADES["alta"])


def set_calidad(nombre):
    Q.clear()
    Q.update(CALIDADES[nombre])


# ---------------------------------------------------------------- utilidades


def _frames(pts):
    """Marcos (tangente, normal, binormal) por transporte paralelo a lo largo de la polilínea."""
    tans = []
    for i, p in enumerate(pts):
        a = pts[max(i - 1, 0)]
        b = pts[min(i + 1, len(pts) - 1)]
        t = (b - a).normalized()
        tans.append(t)
    ref = Vector((1, 0, 0)) if abs(tans[0].x) < 0.9 else Vector((0, 1, 0))
    n = tans[0].cross(ref).normalized()
    out = []
    for t in tans:
        n = (n - t * n.dot(t)).normalized()
        out.append((t, n, t.cross(n).normalized()))
    return out


def tubo(bm, pts, radios, lados, color, v_rep=1.0, uv=None, tapa=True):
    """Tubo ahusado. Devuelve la lista de anillos de vértices."""
    fr = _frames(pts)
    anillos = []
    for p, (t, n, b), r in zip(pts, fr, radios):
        ring = []
        for k in range(lados):
            a = 2 * math.pi * k / lados
            ring.append(bm.verts.new(p + (n * math.cos(a) + b * math.sin(a)) * r))
        anillos.append(ring)
    lc = bm.loops.layers.color.active or bm.loops.layers.color.new("Color")
    luv = bm.loops.layers.uv.active or bm.loops.layers.uv.new("UVMap")
    L = len(pts)
    for i in range(L - 1):
        for k in range(lados):
            k2 = (k + 1) % lados
            try:
                f = bm.faces.new((anillos[i][k], anillos[i][k2], anillos[i + 1][k2], anillos[i + 1][k]))
            except ValueError:
                continue
            f.smooth = True
            f.material_index = 0
            for lp, (uu, vv) in zip(f.loops, ((k, i), (k + 1, i), (k + 1, i + 1), (k, i + 1))):
                lp[luv].uv = (uu / lados, vv / (L - 1) * v_rep)
                lp[lc] = color
    if tapa:
        try:
            bm.faces.new(anillos[-1])
        except ValueError:
            pass
    return anillos


def hoja(bm, base, dir_, lado, largo, ancho, color, curva=0.25, luv=None, lc=None):
    """Hoja/aguja: rombo alargado de 2 triángulos x2 con ligera curva; `lado` define el ancho."""
    tip = base + dir_ * largo + Vector((0, 0, -curva * largo))
    mid = base + dir_ * (largo * 0.45) + Vector((0, 0, curva * largo * 0.25))
    a = mid + lado * ancho
    b = mid - lado * ancho
    v = [bm.verts.new(x) for x in (base, a, tip, b)]
    f = bm.faces.new(v)
    for ff in (f,):
        ff.material_index = 1
        for lp, uv in zip(ff.loops, ((0.5, 0), (1, 0.4), (0.5, 1), (0, 0.4))):
            if luv:
                lp[luv].uv = uv
            if lc:
                lp[lc] = color
    return f


def _a_mesh(bm, nombre):
    bm.normal_update()
    me = bpy.data.meshes.new(nombre)
    bm.to_mesh(me)
    bm.free()
    return me


def _capas(bm):
    lc = bm.loops.layers.color.new("Color")
    luv = bm.loops.layers.uv.new("UVMap")
    return luv, lc


def _tono(rng, base, var):
    k = 1 + rng.uniform(-var, var)
    return (min(base[0] * k, 1), min(base[1] * k, 1), min(base[2] * k, 1), 1.0)


# ---------------------------------------------------------------- árbol tipo araucaria (adulto y joven)

CORTEZA = (0.62, 0.52, 0.38)
AGUJA = (0.17, 0.27, 0.05)
PUNTA = (0.36, 0.45, 0.10)   # brote nuevo, más claro


def araucaria(seed=1, joven=False):
    """Tronco recto y delgado con pisos de ramas (verticilos) en la parte alta; las ramas suben en la punta y llevan
    penachos de hojas rígidas. Adulto: copa en sombrilla. Joven: copa cónica completa desde abajo."""
    rng = random.Random(seed)
    bm = bmesh.new()
    luv, lc = _capas(bm)
    # tronco
    n = Q['anillos']
    pts, rad = [], []
    for i in range(n):
        t = i / (n - 1)
        x = (noise.noise(Vector((t * 2.1, seed, 0))) * 0.012)
        y = (noise.noise(Vector((t * 2.1, 0, seed))) * 0.012)
        pts.append(Vector((x, y, t * 0.985)))
        flare = 0.012 * max(0, 1 - t * 10) ** 2
        rad.append((0.016 if not joven else 0.022) * (1 - t) ** 0.8 + 0.0025 + flare)
    tubo(bm, pts, rad, Q['lados'], _tono(rng, (*CORTEZA, 1), 0.12), v_rep=7)
    # pisos de ramas
    t0, t1 = (0.16, 0.96) if joven else (0.50, 0.985)
    pisos = max(3, int((9 if joven else 13) * Q['pisos']))
    for w in range(pisos):
        t = t0 + (t1 - t0) * w / (pisos - 1)
        base_z = t * 0.985
        # largo: adulto = sombrilla (más largas abajo y a media copa), joven = cono
        if joven:
            largo = 0.26 * (1 - (t - t0) / (t1 - t0)) ** 0.9 + 0.035
        else:
            largo = 0.20 * (1 - ((t - t0) / (t1 - t0)) ** 1.6) + 0.045
        nramas = rng.randint(6, 8)
        off = rng.uniform(0, 2 * math.pi)
        for k in range(nramas):
            az = off + 2 * math.pi * k / nramas + rng.uniform(-0.2, 0.2)
            d = Vector((math.cos(az), math.sin(az), 0))
            L = largo * rng.uniform(0.8, 1.15)
            ang0 = math.radians(rng.uniform(-12, 8) if not joven else rng.uniform(15, 40))
            segs = 7 if Q['anillos'] > 10 else 4
            rp, rr = [], []
            p = Vector((0, 0, base_z))
            p += d * 0.004
            for s in range(segs):
                u = s / (segs - 1)
                # sube al final (cola de rama curvada hacia arriba, típica de araucaria)
                ang = ang0 + math.radians(-6 * u + 70 * u ** 3)
                rp.append(p.copy())
                rr.append(0.0045 * (1 - u) + 0.0012)
                p = p + (d * math.cos(ang) + Vector((0, 0, math.sin(ang)))) * (L / (segs - 1))
            tubo(bm, rp, rr, 5 if Q['lados'] > 5 else 3, _tono(rng, (0.42, 0.36, 0.25, 1), 0.1), tapa=False)
            # penachos de hojas en el 75% externo
            hojas = max(4, int((30 if not joven else 22) * Q['hojas']))
            for j in range(hojas):
                u = 0.22 + 0.78 * j / (hojas - 1)
                idx = min(int(u * (segs - 1)), segs - 2)
                f = u * (segs - 1) - idx
                pos = rp[idx].lerp(rp[idx + 1], f)
                tg = (rp[idx + 1] - rp[idx]).normalized()
                for q in range(Q['spray']):
                    ang = 2 * math.pi * q / Q['spray'] + j * 0.7
                    perp = tg.cross(Vector((0, 0, 1))).normalized()
                    up = perp.cross(tg).normalized()
                    dd = (tg * 0.55 + (perp * math.cos(ang) + up * math.sin(ang)) * 0.8).normalized()
                    lado = dd.cross(tg).normalized() if dd.cross(tg).length > 1e-4 else perp
                    hoja(bm, pos, dd, lado, rng.uniform(0.026, 0.042) * (1.15 if not joven else 1.0) * Q['esc'], 0.0048 * Q['esc'],
                         _tono(rng, tuple(a + (b - a) * u * 0.9 for a, b in zip(AGUJA, PUNTA)) + (1,), 0.35), curva=0.1, luv=luv, lc=lc)
    # copa: penacho terminal
    top = Vector((pts[-1].x, pts[-1].y, 0.975))
    for q in range(9):
        a = 2 * math.pi * q / 9
        dd = Vector((math.cos(a) * 0.45, math.sin(a) * 0.45, 1)).normalized()
        lado = dd.cross(Vector((0, 0, 1))).normalized()
        hoja(bm, top, dd, lado, 0.04, 0.005, _tono(rng, (*AGUJA, 1), 0.2), curva=0.05, luv=luv, lc=lc)
    return _a_mesh(bm, "araucaria_joven" if joven else "araucaria_adulta")


# ---------------------------------------------------------------- helecho arborescente / cícada

VERDE_FRONDA = (0.10, 0.22, 0.04)


def helecho(seed=1, frondas=None):
    frondas = frondas or Q['frondas']
    """Roseta de frondas arqueadas (raquis curvo con pares de folíolos que decrecen hacia la punta), sobre tronco corto."""
    rng = random.Random(seed)
    bm = bmesh.new()
    luv, lc = _capas(bm)
    pts = [Vector((0, 0, 0.0)), Vector((0.005, 0, 0.08)), Vector((0, 0.004, 0.16))]
    tubo(bm, pts, [0.03, 0.022, 0.018], 8, _tono(rng, (0.30, 0.22, 0.12, 1), 0.1), v_rep=2)
    for f in range(frondas):
        az = 2 * math.pi * f / frondas + rng.uniform(-0.15, 0.15)
        d = Vector((math.cos(az), math.sin(az), 0))
        perp = Vector((-d.y, d.x, 0))
        largo = rng.uniform(0.62, 0.82)
        elev0 = math.radians(rng.uniform(35, 70))
        segs = 12
        p = Vector((0, 0, 0.15))
        rp = []
        ang = elev0
        for s in range(segs):
            rp.append(p.copy())
            ang -= math.radians(rng.uniform(7, 10))      # arqueo hacia abajo
            p = p + (d * math.cos(ang) + Vector((0, 0, math.sin(ang)))) * (largo / segs)
        tubo(bm, rp, [0.006 * (1 - i / segs) + 0.0015 for i in range(segs)], 4, _tono(rng, (0.2, 0.28, 0.09, 1), 0.1), tapa=False)
        pares = Q['pares']
        for j in range(pares):
            u = 0.10 + 0.9 * j / (pares - 1)
            idx = min(int(u * (segs - 1)), segs - 2)
            fr = u * (segs - 1) - idx
            pos = rp[idx].lerp(rp[idx + 1], fr)
            tg = (rp[idx + 1] - rp[idx]).normalized()
            lado_v = tg.cross(perp).normalized()
            for sgn in (-1, 1):
                dd = (perp * sgn * 0.85 + tg * 0.5 - Vector((0, 0, 0.18))).normalized()
                lf = 0.17 * (1 - u * 0.78) * rng.uniform(0.9, 1.1) * Q['esc'] ** 0.8
                hoja(bm, pos, dd, tg, lf, 0.016 * (1 - u * 0.5) * Q['esc'], _tono(rng, (*VERDE_FRONDA, 1), 0.35), curva=0.22, luv=luv, lc=lc)
        # punta
        hoja(bm, rp[-1], tg, perp, 0.05, 0.01, _tono(rng, (*VERDE_FRONDA, 1), 0.2), curva=0.2, luv=luv, lc=lc)
    return _a_mesh(bm, "helecho")


# ---------------------------------------------------------------- arbusto seco

def arbusto(seed=1):
    """Mata baja y seca: tallos que se abren desde la base con hojillas pequeñas; tono mostaza/oliva seco."""
    rng = random.Random(seed)
    bm = bmesh.new()
    luv, lc = _capas(bm)
    base_c = (0.50, 0.40, 0.18)
    for s in range(Q['tallos']):
        az = 2 * math.pi * s / Q['tallos'] + rng.uniform(-0.2, 0.2)
        d = Vector((math.cos(az), math.sin(az), 0))
        altura = rng.uniform(0.6, 1.0)
        elev = math.radians(rng.uniform(40, 80))
        segs = 6
        p = Vector((0, 0, 0))
        rp = []
        ang = elev
        for i in range(segs):
            rp.append(p.copy())
            ang -= math.radians(rng.uniform(4, 12))
            p = p + (d * math.cos(ang) + Vector((0, 0, math.sin(ang)))) * (altura / segs)
        tubo(bm, rp, [0.012 * (1 - i / segs) + 0.002 for i in range(segs)], 4, _tono(rng, (0.30, 0.22, 0.12, 1), 0.1), tapa=False)
        for j in range(Q['hojarb']):
            u = 0.2 + 0.8 * j / max(Q['hojarb'] - 1, 1)
            idx = min(int(u * (segs - 1)), segs - 2)
            fr = u * (segs - 1) - idx
            pos = rp[idx].lerp(rp[idx + 1], fr)
            tg = (rp[idx + 1] - rp[idx]).normalized()
            for q in range(3):
                a = 2 * math.pi * q / 3 + j
                perp = tg.cross(Vector((0, 0, 1))).normalized()
                dd = (tg * 0.4 + perp * math.cos(a) + Vector((0, 0, math.sin(a) * 0.5))).normalized()
                hoja(bm, pos, dd, tg, rng.uniform(0.07, 0.11) * Q['esc'] ** 0.8, 0.011 * Q['esc'], _tono(rng, (*base_c, 1), 0.3), curva=0.2, luv=luv, lc=lc)
    return _a_mesh(bm, "arbusto")


def nothofagus(seed=1):
    """Árbol de hoja ancha (ñirre/lenga), de ~1 unidad de alto: tronco corto y torcido, ramas que se abren y racimos de hojas redondeadas."""
    rng = random.Random(seed)
    bm = bmesh.new()
    luv, lc = _capas(bm)
    pts = []
    p = Vector((0, 0, 0))
    for i in range(7):
        pts.append(p.copy())
        p = p + Vector((rng.uniform(-0.012, 0.012), rng.uniform(-0.012, 0.012), 0.06))
    tubo(bm, pts, [0.030 * (1 - i / 7) + 0.014 for i in range(7)], max(5, Q['lados']), (0.42, 0.34, 0.26, 1), v_rep=3)
    verde = (0.20, 0.36, 0.07)
    nram = 5 + (1 if Q['hojas'] > 0.5 else 0)
    for b in range(nram):
        az = 2 * math.pi * b / nram + rng.uniform(-0.3, 0.3)
        d = Vector((math.cos(az), math.sin(az), 0))
        ini = pts[3 + b % 4]
        elev = math.radians(rng.uniform(25, 55))
        for sub in range(3):
            a2 = az + rng.uniform(-0.6, 0.6) * (sub > 0)
            d2 = Vector((math.cos(a2), math.sin(a2), 0))
            largo = rng.uniform(0.25, 0.38) * (1 if sub == 0 else 0.7)
            segs = 6
            q = ini.copy() if sub == 0 else rp[2].copy()
            rp = []
            ang = elev + (0 if sub == 0 else math.radians(rng.uniform(-10, 15)))
            for i in range(segs):
                rp.append(q.copy())
                ang -= math.radians(rng.uniform(2, 10))
                q = q + (d2 * math.cos(ang) + Vector((0, 0, math.sin(ang)))) * (largo / segs)
            tubo(bm, rp, [0.012 * (1 - i / segs) * (1 if sub == 0 else 0.6) + 0.002 for i in range(segs)], 4, (0.36, 0.28, 0.2, 1), tapa=False)
            ncl = int(16 * Q['hojas']) + 3
            for j in range(ncl):
                u = 0.25 + 0.75 * j / max(ncl - 1, 1)
                idx = min(int(u * (segs - 1)), segs - 2)
                fr = u * (segs - 1) - idx
                pos = rp[idx].lerp(rp[idx + 1], fr)
                tg = (rp[idx + 1] - rp[idx]).normalized()
                for k in range(7):
                    dd = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1) * 0.7)).normalized()
                    off = Vector((rng.gauss(0, 0.02), rng.gauss(0, 0.02), rng.gauss(0, 0.015)))
                    hoja(bm, pos + off, dd, tg, rng.uniform(0.04, 0.06) * Q['esc'] ** 0.7, rng.uniform(0.035, 0.05) * Q['esc'] ** 0.7,
                         _tono(rng, (*verde, 1), 0.25), curva=0.15, luv=luv, lc=lc)
    return _a_mesh(bm, "nothofagus")


# ---------------------------------------------------------------- rocas

ROCA_BASE = (0.55, 0.28, 0.17)    # rockColor #b8704c en lineal aproximado (Tolar)


def set_roca_base(c):
    global ROCA_BASE
    ROCA_BASE = tuple(c)


def _cortes(rng, n, radio):
    """Planos de corte aleatorios (normal, distancia): recortan la forma como fracturas de roca."""
    out = []
    for _ in range(n):
        v = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1) * 0.8)).normalized()
        out.append((v, radio * rng.uniform(0.78, 0.95)))
    return out


def _uv_caja(lp, face_normal, p, escala=1.6):
    """UV por proyección de caja (según el eje dominante de la cara): sin estirar los costados, para que el normal map de la roca se vea bien."""
    ax, ay, az = abs(face_normal.x), abs(face_normal.y), abs(face_normal.z)
    if az >= ax and az >= ay:
        return (p.x * escala, p.y * escala)
    if ax >= ay:
        return (p.y * escala, p.z * escala)
    return (p.x * escala, p.z * escala)


def roca(seed=1, subdiv=None, aplanada=0.75, rugosidad=0.24, estratos=True):
    """Roca redondeada: icosfera con pocos cortes suaves, relieve de baja frecuencia y alisado, con normales suaves.
    El detalle fino (grietas, grano) lo pone el normal map en el juego, no los polígonos."""
    rng = random.Random(seed)
    bm = bmesh.new()
    subdiv = subdiv if subdiv is not None else Q["sr"]
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=0.5)
    luv, lc = _capas(bm)
    off = Vector((rng.uniform(0, 50), rng.uniform(0, 50), rng.uniform(0, 50)))
    sx, sy = rng.uniform(0.85, 1.3), rng.uniform(0.85, 1.3)
    cortes = _cortes(rng, rng.randint(3, 5), 0.5)
    for v in bm.verts:
        p = v.co.copy()
        for nrm, d in cortes:
            dist = p.dot(nrm)
            if dist > d:
                p -= nrm * (dist - d) * 0.6      # corte parcial: aplana sin dejar aristas vivas
        n1 = noise.noise(p * 2.2 + off)
        n2 = noise.noise(p * 5.0 + off) * 0.18
        d_ = 1 + (n1 * 0.5 + n2) * rugosidad
        v.co = Vector((p.x * sx * d_, p.y * sy * d_, p.z * aplanada * d_))
    # alisado: redondea los pliegues que dejaron los cortes y el ruido
    for _ in range(2):
        bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    mz = min(v.co.z for v in bm.verts)
    for v in bm.verts:
        v.co.z = max(v.co.z, mz * 0.55) - mz * 0.55
    bm.normal_update()
    zmax = max(v.co.z for v in bm.verts) or 1
    for f in bm.faces:
        f.smooth = True
        for lp in f.loops:
            z = lp.vert.co.z / zmax
            banda = 0.9 + 0.1 * math.sin(z * 14 + noise.noise(lp.vert.co * 3) * 2) if estratos else 1
            alt = 0.78 + 0.34 * z
            k = banda * alt * (1 + rng.uniform(-0.03, 0.03))
            pc = lp.vert.co
            # variación de tono suave, manchas de líquen en lo que mira arriba y polvo en la base
            zona = 0.92 + 0.16 * noise.noise(pc * 1.7 + off * 0.5)
            col = [ROCA_BASE[0] * k * zona, ROCA_BASE[1] * k * zona, ROCA_BASE[2] * k * zona]
            if lp.vert.normal.z > 0.35 and noise.noise(pc * 3.2 + off * 2) > 0.12:
                m = min(0.6, (noise.noise(pc * 3.2 + off * 2) - 0.12) * 2.0)
                liq = (0.20 * k, 0.24 * k, 0.07 * k)
                col = [col[i] * (1 - m) + liq[i] * m for i in range(3)]
            if z < 0.14:
                m = (0.14 - z) / 0.14 * 0.4
                col = [col[i] * (1 - m) + (0.30, 0.20, 0.13)[i] * m for i in range(3)]
            lp[lc] = (col[0], col[1], col[2], 1)
            lp[luv].uv = _uv_caja(lp, lp.vert.normal, lp.vert.co)
    h = max(v.co.z for v in bm.verts)
    for v in bm.verts:
        v.co *= 1.0 / h
    return _a_mesh(bm, "roca")


# ---------------------------------------------------------------- cerro / farallón (formaciones grandes)

def cerro(seed=1):
    """Afloramiento escalonado de arenisca: lados casi verticales con terrazas y vetas horizontales. Altura normalizada a 1."""
    rng = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=Q['sc'], radius=0.5)
    luv, lc = _capas(bm)
    off = Vector((rng.uniform(0, 50), rng.uniform(0, 50), rng.uniform(0, 50)))
    for v in bm.verts:
        p = v.co.copy()
        z = (p.z + 0.5)            # 0..1
        zq = round(z * 6) / 6      # terrazas
        zt = z * 0.45 + zq * 0.55
        r = Vector((p.x, p.y, 0)).length
        # lados más verticales: ensancha la parte media, redondea la cima
        ancho = 1.0 + 0.12 * math.sin(min(z, 1) * math.pi) ** 0.7
        n1 = noise.noise(Vector((p.x * 3.2, p.y * 3.2, z * 4)) + off) * 0.22
        n2 = noise.noise(Vector((p.x * 9, p.y * 9, z * 12)) + off) * 0.07
        v.co = Vector((p.x * ancho * (1 + n1 + n2), p.y * ancho * (1 + n1 + n2), zt * 1.0))
    cortes = _cortes(rng, 9, 0.5)
    for v in bm.verts:
        p = v.co
        for nrm, d in cortes:
            nh = Vector((nrm.x, nrm.y, nrm.z * 0.15)).normalized()
            dist = p.dot(nh)
            if dist > d * 0.95:
                p -= nh * (dist - d * 0.95)
    zmin = min(v.co.z for v in bm.verts)
    for v in bm.verts:
        v.co.z = max(v.co.z - zmin, 0)
    h = max(v.co.z for v in bm.verts)
    for v in bm.verts:
        v.co.z /= h
    for f in bm.faces:
        f.smooth = False
        for lp in f.loops:
            z = lp.vert.co.z
            banda = 0.82 + 0.18 * math.sin(z * 38 + noise.noise(lp.vert.co * 2.5) * 4)
            k = banda * (0.7 + 0.4 * z)
            lp[lc] = (ROCA_BASE[0] * k * 1.05, ROCA_BASE[1] * k * 0.95, ROCA_BASE[2] * k * 0.9, 1)
            lp[luv].uv = (lp.vert.co.x * 3, lp.vert.co.y * 3)
    return _a_mesh(bm, "cerro")
