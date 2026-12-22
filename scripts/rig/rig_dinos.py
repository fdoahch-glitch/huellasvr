"""Blender reconstruye el esqueleto de cuello, cabeza, mandíbula y cola de cada dinosaurio (bpy, sin interfaz).

Qué hace con cada GLB original (blender/dinos_origen/*.glb) y qué deja en blender/dinos_rig/*.glb:
- Quita los huesos del eje del cuerpo que estaban mal puestos (en Atacamatitan el hueso "Head" movía la cola y el cuello
  colgaba de la cadera) y crea cadenas nuevas siguiendo la línea central REAL de la malla:
  cuello (varias articulaciones), cabeza, mandíbula y cola (6 a 9 huesos). Piernas, rodillas, tobillos y dedos se conservan.
- Reparte los pesos de la piel: lo que era del eje viejo pasa a la cadena nueva según la posición a lo largo de la línea
  central (interpolación suave entre huesos vecinos), con zona de mezcla en la base del cuello y de la cola.
  Máximo 4 influencias por vértice (límite de glTF) y suma 1.
- Arackar: la cola venía torcida (curva hacia arriba); se endereza deformando la malla con los huesos nuevos y fijando esa pose.
- Anima las cadenas nuevas con movimiento procedural en Idle, Walk, Run y Neck_Look (olas del cuello y la cola que se
  propagan hueso a hueso, mandíbula que se abre). El resto de las animaciones del original (piernas, cuerpo) no se toca.
Uso: python scripts/rig/rig_dinos.py [origen=blender/dinos_origen] [destino=blender/dinos_rig]
Siempre parte de los originales, así se puede repetir sin acumular cambios. Después corre scripts/skins/hornear_pieles_glb.py."""
import sys, os, re, math
import numpy as np
import bpy
from mathutils import Vector, Matrix, Quaternion

ORIGEN = sys.argv[1] if len(sys.argv) > 2 else "blender/dinos_origen"
DESTINO = sys.argv[2] if len(sys.argv) > 2 else "blender/dinos_rig"

PLANTILLA_EXT = r"(Thigh|Calf|Foot|Toe|Upperarm|Forearm|Hand|Pinky|Ring|Mid\d|Index|Thumb|Twist|ShareBone)"

# eje: 0 = X, 1 = Y (largo del animal); s = +1 si la cabeza está hacia +eje, -1 si hacia -eje.
# q = s * coordenada: crece hacia la cabeza.
# cuello/cola: q0..q1 = zona de mezcla por coordenada (None = solo por los pesos de los huesos quitados);
# quitar = huesos viejos que se eliminan; n = huesos de la cadena (sin contar cabeza); cab = fracción del largo que es cabeza.
ESPECIES = {
    "atacamatitan": dict(eje=0, s=-1, plantilla=True,
        cuello=dict(q0=0.20, q1=0.32, quitar=[], padre="Pelvis", n=6, cab=0.11),
        cola=dict(q0=-0.10, q1=-0.25, quitar=["Head", "FacialBone", "L_Eye", "R_Eye", "NeckTwist01", "NeckTwist02"], padre="Spine02", n=8),
        mand=dict(caida=0.25, bisagra=0.45, boca=-0.15)),
    "chilesaurus": dict(eje=0, s=1, plantilla=True,
        cuello=dict(q0=0.17, q1=0.29, quitar=["Head", "FacialBone", "L_Eye", "R_Eye", "NeckTwist01", "NeckTwist02"], padre="Spine02", n=4, cab=0.24),
        cola=dict(q0=-0.04, q1=-0.18, quitar=[], padre="Pelvis", n=9),
        mand=dict(caida=0.25, bisagra=0.35, boca=-0.15)),
    "gonkoken": dict(eje=0, s=1, plantilla=True,
        cuello=dict(q0=0.20, q1=0.31, quitar=["Head", "FacialBone", "L_Eye", "R_Eye", "NeckTwist01", "NeckTwist02"], padre="Spine02", n=4, cab=0.26),
        cola=dict(q0=-0.08, q1=-0.24, quitar=[], padre="Pelvis", n=8),
        mand=dict(caida=0.25, bisagra=0.35, boca=-0.15)),
    "stegouros": dict(eje=0, s=1, plantilla=False, limb=r"Limb|^bone_18$|^bone_22$",
        cuello=dict(q0=None, q1=None, quitar=["tripo::Spine_2", "tripo::Head_0"], padre="tripo::Spine_1", n=3, cab=0.42),
        cola=dict(q0=None, q1=None, quitar=["bone_13", "bone_14", "tripo::Tail_0", "tripo::Tail_1", "tripo::Tail_2"], padre="tripo::Root", n=7),
        mand=dict(caida=0.25, bisagra=0.35, boca=-0.1)),
    "arackar": dict(eje=1, s=-1, plantilla=False, limb=r"^Bone_0(24|23|22|21|20|29|28|27|26|25|14|13|12|11|10|19|18|17|16|15)$",
        cuello=dict(q0=None, q1=None, quitar=[f"Bone_0{i}" for i in (35, 34, 33, 32, 31, 30)], padre="Bone_002", n=7, cab=0.16),
        cola=dict(q0=None, q1=None, quitar=[f"Bone_00{i}" for i in (9, 8, 7, 6, 5)], padre="Bone_001", n=14),
        mand=dict(caida=0.2, bisagra=0.4, boca=-0.1), enderezar=True),
}

def sm(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

# ---------------------------------------------------------------- utilidades de Blender
def fcurves(act):
    try:
        return list(act.fcurves)
    except Exception:
        return [f for l in act.layers for s in l.strips for cb in s.channelbags for f in cb.fcurves]

def quitar_fcurve(act, fc):
    try:
        act.fcurves.remove(fc); return
    except Exception:
        pass
    for l in act.layers:
        for s in l.strips:
            for cb in s.channelbags:
                if fc in list(cb.fcurves): cb.fcurves.remove(fc); return

def cargar(ruta):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=ruta)
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    mesh = max((o for o in bpy.data.objects if o.type == "MESH"), key=lambda o: len(o.data.vertices))
    return arm, mesh

def leer_pesos(mesh, nombres):
    ix = {n: i for i, n in enumerate(nombres)}
    vg = {g.index: g.name for g in mesh.vertex_groups}
    W = np.zeros((len(mesh.data.vertices), len(nombres)), np.float64)
    for v in mesh.data.vertices:
        for g in v.groups:
            n = vg.get(g.group)
            if n in ix: W[v.index, ix[n]] += g.weight
    return W

def escribir_pesos(mesh, nombres, W):
    mesh.vertex_groups.clear()
    grupos = [mesh.vertex_groups.new(name=n) for n in nombres]
    for i in range(W.shape[0]):
        for j in np.nonzero(W[i] > 1e-5)[0]:
            grupos[j].add([i], float(W[i, j]), "REPLACE")

def coords_mundo(mesh):
    M = np.array(mesh.matrix_world)
    P = np.array([v.co[:] for v in mesh.data.vertices])
    return P @ M[:3, :3].T + M[:3, 3]

# ---------------------------------------------------------------- línea central
def remuestrear(pts, k):
    pts = np.asarray(pts, float)
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1); arc = np.r_[0, np.cumsum(seg)]
    s = np.linspace(0, arc[-1], k + 1)
    return np.stack([np.interp(s, arc, pts[:, c]) for c in range(3)], 1)

def linea_central(P, q, mask, q_ini, q_fin, eje, nb=18):
    """Centroide de los vértices en rebanadas a lo largo del eje, de q_ini a q_fin (q crece hacia la cabeza)."""
    pasos = np.linspace(q_ini, q_fin, nb + 1); pts = []
    for a, b in zip(pasos[:-1], pasos[1:]):
        m = mask & (q >= min(a, b)) & (q <= max(a, b))
        if m.sum() < 8: continue
        c = P[m].mean(0); c[eje] = (a + b) / 2 * (1 if q_fin > q_ini else 1)
        pts.append(c)
    return np.array(pts)

def proyectar(P, linea, t0=None, ventana=None):
    """Para cada punto: parámetro de arco (longitud) de su proyección sobre la polilínea.
    Si se da t0 (estimación por los pesos viejos) se prefieren los tramos cercanos a t0: evita confundir
    tramos que se doblan sobre sí mismos (el gancho de la cola de Arackar), salvo que queden mucho más lejos."""
    a, b = linea[:-1], linea[1:]; d = b - a; L = np.linalg.norm(d, axis=1)
    arc0 = np.r_[0, np.cumsum(L)][:-1]
    n = len(P); mejor = [np.full(n, np.inf), np.zeros(n)]; mejor_v = [np.full(n, np.inf), np.zeros(n)]
    for k in range(len(a)):
        u = np.clip(((P - a[k]) @ d[k]) / (L[k] ** 2 + 1e-12), 0, 1)
        dd = np.linalg.norm(P - (a[k] + u[:, None] * d[k]), axis=1); ta = arc0[k] + u * L[k]
        m = dd < mejor[0]; mejor[0][m] = dd[m]; mejor[1][m] = ta[m]
        if t0 is not None:
            ok = ~((arc0[k] + L[k] < t0 - ventana) | (arc0[k] > t0 + ventana)) | (t0 < -1e8)
            m = ok & (dd < mejor_v[0]); mejor_v[0][m] = dd[m]; mejor_v[1][m] = ta[m]
    if t0 is None: return mejor[1], mejor[0]
    usar = mejor_v[0] <= 1.5 * mejor[0] + 0.02
    return np.where(usar, mejor_v[1], mejor[1]), np.where(usar, mejor_v[0], mejor[0])

def estimar_t(P, W, ix, nombres, arm):
    """Parámetro de arco de cada vértice según los pesos de los huesos viejos de una cadena (None si no tiene peso ahí)."""
    arc0 = 0; num = np.zeros(len(P)); den = np.zeros(len(P))
    for n in nombres:
        b = arm.data.bones[n]; h = np.array(arm.matrix_world @ b.head_local); t = np.array(arm.matrix_world @ b.tail_local)
        d = t - h; Lb = np.linalg.norm(d)
        u = np.clip(((P - h) @ d) / (Lb ** 2 + 1e-12), 0, 1) if n != nombres[-1] else np.maximum(((P - h) @ d) / (Lb ** 2 + 1e-12), 0)
        w = W[:, ix[n]]; num += w * (arc0 + u * Lb); den += w; arc0 += Lb
    t0 = np.where(den > 1e-6, num / np.maximum(den, 1e-6), -1e9)
    return t0

def punto_en(linea, s):
    seg = np.linalg.norm(np.diff(linea, axis=0), axis=1); arc = np.r_[0, np.cumsum(seg)]
    return np.array([np.interp(s, arc, linea[:, c]) for c in range(3)])

# ---------------------------------------------------------------- movimiento procedural
def base_hueso(bone, eje_mundo, ang):
    """Cuaternión local (pose) que gira el hueso `ang` rad alrededor de un eje del espacio del armature."""
    R = bone.matrix_local.to_3x3()
    giro = Matrix.Rotation(ang, 3, Vector(eje_mundo))
    return (R.inverted() @ giro @ R).to_quaternion()

def clave(arm, act, nombre, frame, ejes_ang):
    """Inserta una clave de rotación de `nombre`; ejes_ang = [(eje, ángulo), ...] se componen en el espacio del armature."""
    pb = arm.pose.bones[nombre]; b = arm.data.bones[nombre]
    R = b.matrix_local.to_3x3(); G = Matrix.Identity(3)
    for ej, an in ejes_ang: G = Matrix.Rotation(an, 3, Vector(ej)) @ G
    pb.rotation_mode = "QUATERNION"
    pb.rotation_quaternion = (R.inverted() @ G @ R).to_quaternion()
    pb.keyframe_insert("rotation_quaternion", frame=frame)

def tipo_accion(nombre):
    n = nombre.lower()
    if "look" in n: return "look"
    if "run" in n: return "run"
    if "walk" in n: return "walk"
    return "idle"

# amplitudes TOTALES del cuello (grados, repartidos entre sus huesos) y de la cola; ciclos por clip
MOV = {
    "idle": dict(c_pitch=8, c_yaw=6, c_ciclos=1, c_pit_ciclos=1, k_yaw=14, k_pitch=4, k_ciclos=1, mand=6),
    "walk": dict(c_pitch=13, c_yaw=8, c_ciclos=1, c_pit_ciclos=2, k_yaw=30, k_pitch=6, k_ciclos=1, mand=3),
    "run":  dict(c_pitch=18, c_yaw=7, c_ciclos=1, c_pit_ciclos=2, k_yaw=38, k_pitch=10, k_ciclos=1, mand=5),
    "look": dict(c_pitch=10, c_yaw=70, c_ciclos=1, c_pit_ciclos=1, k_yaw=16, k_pitch=4, k_ciclos=1, mand=16),
}

def animar(arm, cuello, cola, mand, F):
    U = Vector((0, 0, 1)); Fv = Vector(F)
    PITCH = Fv.cross(U).normalized()      # giro positivo = la punta sube
    for act in list(bpy.data.actions):
        tp = tipo_accion(act.name); m = MOV[tp]
        arm.animation_data_create(); arm.animation_data.action = act
        try:
            if act.slots: arm.animation_data.action_slot = act.slots[0]
        except Exception: pass
        f0, f1 = act.frame_range; N = 36
        nc, nk = len(cuello), len(cola)
        for k in range(N + 1):
            u = k / N; f = f0 + (f1 - f0) * u; w = 2 * math.pi * u
            for i, nb in enumerate(cuello):
                fr = i / max(nc - 1, 1); rel = 0.55 + 0.45 * fr; lag = 0.55 * i
                pit = math.radians(m["c_pitch"] / nc * rel) * math.sin(w * m["c_pit_ciclos"] - lag)
                yaw = math.radians(m["c_yaw"] / nc * rel) * math.sin(w * m["c_ciclos"] - lag + (0 if tp == "look" else 1.2))
                if tp == "look": pit = math.radians(m["c_pitch"] / nc) * math.sin(w - lag + 1.6) * rel
                clave(arm, act, nb, f, [(PITCH, pit), (U, yaw)])
            for i, nb in enumerate(cola):
                fr = (i + 1) / nk; rel = 0.25 + 0.75 * fr; lag = 0.6 * i
                yaw = math.radians(m["k_yaw"] / nk * rel * 1.6) * math.sin(w * m["k_ciclos"] - lag + math.pi)
                pit = math.radians(m["k_pitch"] / nk * rel) * math.sin(2 * w - lag)
                clave(arm, act, nb, f, [(PITCH, pit), (U, yaw)])
            if mand:
                ab = (1 - math.cos(w)) / 2 if tp != "walk" else (1 - math.cos(2 * w)) / 2
                clave(arm, act, mand, f, [(PITCH, -math.radians(m["mand"]) * ab)])
        nuevos = set(cuello) | set(cola) | ({mand} if mand else set())
        for fc in fcurves(act):
            if any(f'"{n}"' in fc.data_path for n in nuevos):
                for kp in fc.keyframe_points: kp.interpolation = "LINEAR"
    arm.animation_data.action = None

# ---------------------------------------------------------------- reconstrucción de una especie
def reconstruir(arm, mesh, nombre, cfg):
    P = coords_mundo(mesh); eje, s = cfg["eje"], cfg["s"]
    q = s * P[:, eje]
    hueso_antes = [b.name for b in arm.data.bones]
    W = leer_pesos(mesh, hueso_antes)
    ix = {n: i for i, n in enumerate(hueso_antes)}
    quitar_c = [n for n in cfg["cuello"]["quitar"] if n in ix]; quitar_k = [n for n in cfg["cola"]["quitar"] if n in ix]
    quitar = set(quitar_c) | set(quitar_k)
    # huesos de extremidades (se dejan tal cual)
    if cfg["plantilla"]:
        limb = {n for n in hueso_antes if re.search(PLANTILLA_EXT, n)}
    else:
        limb = {n for n in hueso_antes if re.search(cfg["limb"], n)}
    nucleo = [n for n in hueso_antes if n not in quitar and n not in limb]
    Rc = W[:, [ix[n] for n in quitar_c]].sum(1) if quitar_c else np.zeros(len(P))
    Rk = W[:, [ix[n] for n in quitar_k]].sum(1) if quitar_k else np.zeros(len(P))
    Wn = W[:, [ix[n] for n in nucleo]].sum(1)
    cq = cfg["cuello"]; kq = cfg["cola"]
    cc = sm(q, cq["q0"], cq["q1"]) if cq["q0"] is not None else np.zeros(len(P))
    ck = sm(-q, -kq["q0"], -kq["q1"]) if kq["q0"] is not None else np.zeros(len(P))
    # peso que pasa a cada cadena
    peso_c = Rc + cc * Wn; peso_k = Rk + ck * Wn
    # el núcleo conserva lo que no se mueve
    esc = np.clip(1 - cc - ck, 0, 1)
    # --- líneas centrales
    masc = (W[:, [ix[n] for n in limb]].sum(1) < 0.4) if limb else np.ones(len(P), bool)
    def bones_pts(names):
        pts = [arm.data.bones[n].head_local[:] for n in names] + [arm.data.bones[names[-1]].tail_local[:]]
        return np.array([arm.matrix_world @ Vector(p) for p in pts])
    qmax, qmin = q.max(), q.min()
    if cq["q0"] is not None:
        lc = linea_central(P, q, masc & (cc + Rc > 0.05), cq["q0"] - 0.04, qmax, eje)
        lc[:, eje] = s * lc[:, eje] if False else lc[:, eje]
        # coordenada real a lo largo del eje (la rebanada usa q): convertir q -> coordenada
        lc[:, eje] = s * np.array([(a + b) / 2 for a, b in zip(np.linspace(cq["q0"] - 0.04, qmax, 19)[:-1], np.linspace(cq["q0"] - 0.04, qmax, 19)[1:])])[:len(lc)]
        extremo = P[np.argmax(q)].copy(); lc = np.vstack([lc, [extremo[0] if eje == 0 else lc[-1][0], extremo[1] if eje == 1 else lc[-1][1], lc[-1][2]]])
        lc[-1][eje] = s * qmax
    else:
        base = [n for n in quitar_c]
        lc = bones_pts(base)
        # prolonga la punta hasta el extremo del hocico
        d = lc[-1] - lc[-2]; d /= np.linalg.norm(d)
        t_end = (s * qmax - s * lc[-1][eje]) / (s * d[eje] + 1e-9) if abs(d[eje]) > 0.2 else 0.0
        if t_end > 0: lc = np.vstack([lc, lc[-1] + d * t_end])
    if kq["q0"] is not None:
        a0, a1 = kq["q0"] + 0.04, qmin
        pasos = np.linspace(a0, a1, 19); pts = []
        for a, b in zip(pasos[:-1], pasos[1:]):
            m = masc & (q <= max(a, b)) & (q >= min(a, b)) & (cc + Rc < 0.5)
            if m.sum() < 8: continue
            c = P[m].mean(0); c[eje] = s * (a + b) / 2; pts.append(c)
        lk = np.array(pts); ext = P[np.argmin(q)].copy(); lk = np.vstack([lk, [ext[0] if eje == 0 else lk[-1][0], ext[1] if eje == 1 else lk[-1][1], lk[-1][2]]]); lk[-1][eje] = s * qmin
    else:
        lk = bones_pts(quitar_k)
        # la punta de la malla puede pasar del último hueso (Arackar: gancho): se prolonga con el centro de esos vértices
        for _ in range(3):
            tt, dd = proyectar(P, lk)
            Ltot = np.linalg.norm(np.diff(lk, axis=0), axis=1).sum()
            m = (Rk > 0.3) & (tt > Ltot - 1e-6) & (np.linalg.norm(P - lk[-1], axis=1) > 0.04)
            if m.sum() < 20: break
            Q = P[m]; o = np.argsort(np.linalg.norm(Q - lk[-1], axis=1))
            trozos = np.array_split(Q[o], 4)
            lk = np.vstack([lk] + [t.mean(0) for t in trozos if len(t)])
        d = lk[-1] - lk[-2]; d /= np.linalg.norm(d)
    # suavizar un poco la altura
    def suav(L):
        L = L.copy()
        for _ in range(3):
            L[1:-1] = (L[:-2] + 2 * L[1:-1] + L[2:]) / 4
        return L
    if os.environ.get('RIGDBG'): print('LK', np.round(lk,2).tolist())
    lc, lk = suav(lc), suav(lk)
    # cuello va de la base a la cabeza; la cola de la base a la punta
    if (lc[-1][eje] - lc[0][eje]) * s < 0: lc = lc[::-1]
    if (lk[-1][eje] - lk[0][eje]) * s > 0: lk = lk[::-1]
    # --- huesos nuevos (modo edición)
    t0_k = estimar_t(P, W, ix, quitar_k, arm) if quitar_k and kq['q0'] is None else None
    bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode="EDIT")
    eb = arm.data.edit_bones
    for n in quitar: eb.remove(eb[n])
    mw_inv = arm.matrix_world.inverted()
    def crear(nom, h, t, padre, conectar=False):
        b = eb.new(nom); b.head = mw_inv @ Vector(h); b.tail = mw_inv @ Vector(t); b.roll = 0; b.use_deform = True
        if padre: b.parent = eb[padre]; b.use_connect = conectar
        return b
    nc, nk = cq["n"], kq["n"]
    Lc = np.linalg.norm(np.diff(lc, axis=0), axis=1).sum(); Lk = np.linalg.norm(np.diff(lk, axis=0), axis=1).sum()
    # cuello: nc huesos iguales + cabeza
    s_cab = Lc * (1 - cq["cab"]); pc = remuestrear(lc, 400); arc = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pc, axis=0), axis=1))]
    marcas = list(np.linspace(0, s_cab, nc + 1)) + [Lc]
    pts_c = [np.array([np.interp(m, arc, pc[:, k]) for k in range(3)]) for m in marcas]
    nom_c = [f"Cuello_{i + 1:02d}" for i in range(nc)] + ["Cabeza"]
    prev = cq["padre"]
    for i in range(nc + 1):
        crear(nom_c[i], pts_c[i], pts_c[i + 1], prev, conectar=False if i == 0 else True); prev = nom_c[i]
    # mandíbula: bajo la línea central de la cabeza
    tc, _ = proyectar(P, lc)
    cab_m = (tc > s_cab) & (cc + Rc > 0.1)
    th = float(np.clip(np.ptp(P[cab_m][:, 2]) / 2 if cab_m.any() else 0.1, 0.01, 0.3))
    mc = cfg["mand"]; Lh = Lc - s_cab
    bis = punto_en(lc, s_cab + mc["bisagra"] * Lh) - np.array([0, 0, mc["caida"] * th])
    pun = punto_en(lc, Lc) - np.array([0, 0, mc["caida"] * th])
    crear("Mandibula", bis, pun, "Cabeza")
    # cola
    pk = remuestrear(lk, nk); nom_k = [f"Cola_{i + 1:02d}" for i in range(nk)]
    prev = kq["padre"]
    for i in range(nk):
        crear(nom_k[i], pk[i], pk[i + 1], prev, conectar=False if i == 0 else True); prev = nom_k[i]
    bpy.ops.object.mode_set(mode="OBJECT")
    # --- pesos de las cadenas
    def dist_cadena(linea, nb_huesos, pts):
        arc_b = np.r_[0, np.cumsum([np.linalg.norm(pts[i + 1] - pts[i]) for i in range(len(pts) - 1)])]
        cent = (arc_b[:-1] + arc_b[1:]) / 2
        t, _ = proyectar(P, linea)
        out = np.zeros((len(P), len(cent)))
        for i, c in enumerate(cent):
            pass
        for v in range(len(P)): pass
        return t, cent
    nuevos = nom_c + ["Mandibula"] + nom_k
    cols = [n for n in hueso_antes if n not in quitar] + nuevos
    Wf = np.zeros((len(P), len(cols))); ixc = {n: i for i, n in enumerate(cols)}
    for n in hueso_antes:
        if n in quitar: continue
        f = esc if n in nucleo else 1.0
        Wf[:, ixc[n]] = W[:, ix[n]] * f
    def hat(t, cent):
        out = np.zeros((len(t), len(cent)))
        for v in range(len(cent)):
            pass
        # interpolación lineal entre centros vecinos
        idx = np.clip(np.searchsorted(cent, t) - 1, -1, len(cent) - 1)
        for k, tv in enumerate(t):
            i = idx[k]
            if i < 0: out[k, 0] = 1
            elif i >= len(cent) - 1: out[k, -1] = 1
            else:
                f = (tv - cent[i]) / (cent[i + 1] - cent[i]); f = f * f * (3 - 2 * f)
                out[k, i] = 1 - f; out[k, i + 1] = f
        return out
    if kq["q0"] is None:
        tk, _ = proyectar(P, lk, t0_k, 0.3 * Lk)
    else:
        tk, _ = proyectar(P, lk)
    arc_c = np.r_[0, np.cumsum([np.linalg.norm(pts_c[i + 1] - pts_c[i]) for i in range(nc)])]
    cent_c = list((arc_c[:-1] + arc_c[1:]) / 2) + [(s_cab + Lc) / 2]
    Hc = hat(tc, np.array(cent_c))
    sel = peso_c > 1e-6
    for j, n in enumerate(nom_c): Wf[sel, ixc[n]] += peso_c[sel] * Hc[sel, j]
    # mandíbula: parte de lo que pesa la cabeza, debajo de la línea de la boca y delante de la bisagra
    pb = (tc - (s_cab + mc["bisagra"] * Lh)) / (Lh * (1 - mc["bisagra"]) + 1e-9)
    ej_c = np.array([punto_en(lc, x) for x in np.clip(tc, 0, Lc)])
    dz = (ej_c[:, 2] - P[:, 2]) / th
    J = sm(pb, -0.15, 0.25) * sm(dz, mc["boca"] - 0.15, mc["boca"] + 0.3)
    cab = Wf[:, ixc["Cabeza"]].copy(); Wf[:, ixc["Mandibula"]] = cab * J; Wf[:, ixc["Cabeza"]] = cab * (1 - J)
    arc_k = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pk, axis=0), axis=1))]; cent_k = (arc_k[:-1] + arc_k[1:]) / 2
    Hk = hat(tk, cent_k); sel = peso_k > 1e-6
    for j, n in enumerate(nom_k): Wf[sel, ixc[n]] += peso_k[sel] * Hk[sel, j]
    # recorta a 4 influencias y normaliza
    top = np.argsort(-Wf, axis=1)[:, 4:]
    np.put_along_axis(Wf, top, 0, axis=1)
    sw = Wf.sum(1, keepdims=True); Wf = Wf / np.maximum(sw, 1e-9)
    mesh.vertex_groups.clear()
    escribir_pesos(mesh, cols, Wf)
    # animaciones: quitar canales de los huesos eliminados
    for act in bpy.data.actions:
        for fc in fcurves(act):
            if any(f'"{n}"' in fc.data_path for n in quitar): quitar_fcurve(act, fc)
    info = dict(cuello=nom_c, cola=nom_k, mand="Mandibula", lc=lc, lk=lk, P=P)
    return info

def enderezar_cola(arm, mesh, cola, F):
    """Deforma la malla con los huesos de la cola alineados en línea recta (ligera caída) y fija esa pose como reposo."""
    arm.animation_data_create(); arm.animation_data.action = None
    for pb in arm.pose.bones: pb.rotation_mode = "QUATERNION"; pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
    bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode="POSE")
    atras = -Vector(F).normalized()
    for i, nom in enumerate(cola):
        bpy.context.view_layer.update()
        pb = arm.pose.bones[nom]
        h = arm.matrix_world @ pb.head; t = arm.matrix_world @ pb.tail
        cur = (t - h).normalized()
        rec = Vector((atras.x, atras.y, -0.02 - 0.05 * i / len(cola))).normalized()
        b = min(1.0, (i + 1) / 4.0); b = b * b * (3 - 2 * b)    # la base conserva su dirección y se va enderezando
        obj = (cur * (1 - b) + rec * b).normalized()
        R = cur.rotation_difference(obj).to_matrix().to_4x4()
        T = Matrix.Translation(h)
        pb.matrix = arm.matrix_world.inverted() @ (T @ R @ T.inverted() @ (arm.matrix_world @ pb.matrix))
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get(); me = mesh.evaluated_get(deps).to_mesh()
    co = np.array([v.co[:] for v in me.vertices]).reshape(-1)
    mesh.evaluated_get(deps).to_mesh_clear()
    mesh.data.vertices.foreach_set("co", co); mesh.data.update()
    bpy.ops.pose.select_all(action="SELECT"); bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode="OBJECT")

def procesar(nombre, ruta_in, ruta_out):
    cfg = ESPECIES[nombre.replace("lo_", "")]
    arm, mesh = cargar(ruta_in)
    info = reconstruir(arm, mesh, nombre, cfg)
    s, eje = cfg["s"], cfg["eje"]; F = [0, 0, 0]; F[eje] = s
    if cfg.get("enderezar"): enderezar_cola(arm, mesh, info["cola"], F)
    animar(arm, info["cuello"], info["cola"], info["mand"], F)
    # exportar solo lo que se usa
    bpy.ops.export_scene.gltf(filepath=ruta_out, export_format="GLB", export_yup=True,
                              export_force_sampling=False, export_optimize_animation_size=True)
    return len(arm.data.bones)

if __name__ == "__main__":
    os.makedirs(DESTINO, exist_ok=True)
    solo = sys.argv[3:] if len(sys.argv) > 3 else None
    for esp in ESPECIES:
        for pref in ("", "lo_"):
            n = pref + esp
            if solo and n not in solo: continue
            o = os.path.join(ORIGEN, n + ".glb")
            if os.path.exists(o):
                print("rig", n, procesar(n, o, os.path.join(DESTINO, n + ".glb")), "huesos")
