"""Oclusión ambiental horneada en el color de vértice de los prototipos (árboles, arbustos, helechos y rocas).

Cada prototipo se hornea una sola vez y todas sus instancias lo comparten, así que el costo en Actions es pequeño.
No agrega texturas ni atributos: multiplica el atributo "Color" que ya existe, por lo que el GLB casi no cambia de tamaño
y en el juego no cuesta nada de GPU (el color de vértice ya se leía).
"""
import math
import random

import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree

MUESTRAS = 14


def _direcciones(n, seed=3):
    """Direcciones en hemisferio (+Z) con peso coseno, fijas para que el resultado sea reproducible."""
    rng = random.Random(seed)
    out = []
    for i in range(n):
        u1, u2 = (i + rng.random()) / n, rng.random()
        r = math.sqrt(u1)
        a = 2 * math.pi * u2
        out.append(Vector((r * math.cos(a), r * math.sin(a), math.sqrt(max(0.0, 1 - u1)))))
    return out


def _base(n):
    ref = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))
    t = n.cross(ref).normalized()
    return t, n.cross(t)


def hornear_ao(me, fuerza=0.5, hojas_dos_lados=True, muestras=MUESTRAS):
    """Multiplica el color de vértice por 1 - fuerza * (fracción de rayos tapados). Devuelve el AO medio (0..1)."""
    if "Color" not in me.color_attributes:
        return None
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.normal_update()
    arbol = BVHTree.FromBMesh(bm)
    if not bm.verts:
        bm.free()
        return None
    dmin = Vector(map(min, zip(*[v.co for v in bm.verts])))
    dmax = Vector(map(max, zip(*[v.co for v in bm.verts])))
    diag = (dmax - dmin).length
    alcance = max(0.25, diag * 0.30)
    dirs = _direcciones(muestras)
    ao = {}
    for v in bm.verts:
        n = v.normal.normalized() if v.normal.length > 1e-6 else Vector((0, 0, 1))
        # hojas = tarjetas de un solo plano: la "cara" no importa, se muestrea la esfera completa
        hoja = hojas_dos_lados and any(f.material_index == 1 for f in v.link_faces)
        t, b = _base(n)
        tapados = 0
        for d in dirs:
            w = t * d.x + b * d.y + n * d.z
            if hoja and (tapados + 1) % 2 == 0:
                w = -w
            if arbol.ray_cast(v.co + n * 0.01 + w * 0.005, w, alcance)[0] is not None:
                tapados += 1
        ao[v.index] = 1.0 - tapados / len(dirs)
    # suavizado: promedio con los vecinos para que no se vea el ruido del muestreo
    suave = {}
    for v in bm.verts:
        vec = [ao[e.other_vert(v).index] for e in v.link_edges]
        suave[v.index] = 0.5 * ao[v.index] + 0.5 * (sum(vec) / len(vec) if vec else ao[v.index])
    ca = me.color_attributes["Color"]
    # el atributo del prototipo es por esquina (CORNER)
    for lp in me.loops:
        f = 1.0 - fuerza * (1.0 - suave[lp.vertex_index])
        c = ca.data[lp.index].color
        ca.data[lp.index].color = (c[0] * f, c[1] * f, c[2] * f, c[3])
    bm.free()
    return sum(suave.values()) / len(suave)
