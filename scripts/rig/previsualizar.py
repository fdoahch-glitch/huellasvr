"""Renderiza poses de un GLB de dinosaurio con Blender (Workbench, con textura) para comparar antes/después.
Uso: python previsualizar.py archivo.glb salida.png [accion:fraccion ...]   (ej. Walk:0.25 Neck_Look:0.5)
Cada pose sale en vista lateral y 3/4; todo en un solo PNG."""
import sys, math, os
import bpy
from mathutils import Vector

def preparar(glb):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=glb)
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sh = sc.display.shading
    sh.light = "STUDIO"; sh.color_type = "TEXTURE"; sh.show_shadows = False; sh.show_cavity = False
    sc.render.film_transparent = False
    w = bpy.data.worlds.new("w"); w.color = (0.72, 0.76, 0.82); sc.world = w
    sc.display.shading.background_type = "WORLD"
    arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    for o in bpy.data.objects:
        if o.type == "MESH" and len(o.data.vertices) < 100:
            o.hide_render = True; o.hide_viewport = True
    return arm

def bbox(objs):
    pts = []
    deps = bpy.context.evaluated_depsgraph_get()
    for o in objs:
        oe = o.evaluated_get(deps); me = oe.to_mesh()
        pts += [oe.matrix_world @ v.co for v in me.vertices]; oe.to_mesh_clear()
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx

def pose(arm, accion, frac):
    if arm is None or accion is None: return
    act = bpy.data.actions.get(accion)
    if act is None: return
    if arm.animation_data is None: arm.animation_data_create()
    arm.animation_data.action = act
    try:
        if act.slots: arm.animation_data.action_slot = act.slots[0]
    except Exception: pass
    f0, f1 = act.frame_range
    bpy.context.scene.frame_set(int(round(f0 + (f1 - f0) * frac)))
    bpy.context.view_layer.update()

def render(png, centro, tam, direccion, res=(720, 540)):
    sc = bpy.context.scene
    cam = bpy.data.objects.get("cam") or bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    if cam.name not in sc.collection.objects: sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.type = "ORTHO"; cam.data.ortho_scale = tam
    d = Vector(direccion).normalized()
    cam.location = centro + d * 20
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.filepath = png
    bpy.ops.render.render(write_still=True)

if __name__ == "__main__":
    a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    glb, salida, poses = a[0], a[1], a[2:] or ["Idle:0"]
    arm = preparar(glb)
    meshes = [o for o in bpy.data.objects if o.type == "MESH" and not o.hide_render]
    # lado largo del animal para elegir la vista lateral
    pose(arm, "Idle", 0)
    mn, mx = bbox(meshes); ext = mx - mn
    largo_x = ext.x > ext.y
    lat = Vector((0, -1, 0)) if largo_x else Vector((1, 0, 0))
    tres = (Vector((1, -1, 0.5)) if largo_x else Vector((1, 1, 0.5)))
    from PIL import Image
    tiles = []
    for i, p in enumerate(poses):
        nom, fr = (p.split(":") + ["0"])[:2]
        pose(arm, nom, float(fr))
        mn, mx = bbox(meshes); c = (mn + mx) / 2; tam = max(ext.x, ext.y) * 1.08
        for k, dr in enumerate((lat, tres, Vector((0.001, 0.001, 1)))):
            fn = f"/tmp/_pv_{os.getpid()}_{i}_{k}.png"; render(fn, c, tam, dr); tiles.append(Image.open(fn).convert("RGB"))
    w, h = tiles[0].size
    img = Image.new("RGB", (w * 3, h * len(poses)))
    for i, t in enumerate(tiles): img.paste(t, ((i % 3) * w, (i // 3) * h))
    img.save(salida); print("ok", salida)
