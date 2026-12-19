"""Escena mínima de prueba para el pipeline de Blender (Fase 1 del plan).

Uso (headless, desde la raíz del repositorio):
  blender --background --factory-startup --python scripts/blender/escena_minima.py -- \
      --salida build/blender/escena_minima.glb

No modifica assets del juego. Solo genera un GLB de prueba para validar
que Blender corre en modo background y que la exportación funciona.
"""
import argparse
import sys
from pathlib import Path

import bpy


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser(description="Exporta la escena mínima a GLB")
    p.add_argument("--salida", required=True, help="ruta del archivo .glb de salida")
    return p.parse_args(argv)


def limpiar_escena() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def construir_escena() -> None:
    # Suelo plano de 10 m
    bpy.ops.mesh.primitive_plane_add(size=10, location=(0, 0, 0))
    suelo = bpy.context.active_object
    suelo.name = "suelo_prueba"

    # Cubo de 1 m apoyado en el suelo
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.5))
    cubo = bpy.context.active_object
    cubo.name = "cubo_prueba"

    # Material PBR básico para comprobar que los materiales se exportan
    mat = bpy.data.materials.new(name="mat_prueba")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.8, 0.45, 0.25, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.7
    cubo.data.materials.append(mat)

    # Sol de prueba
    bpy.ops.object.light_add(type="SUN", location=(0, 0, 10))
    sol = bpy.context.active_object
    sol.name = "sol_prueba"
    sol.data.energy = 3.0


def exportar(ruta: Path) -> None:
    ruta.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(ruta),
        export_format="GLB",
        use_selection=False,
        export_apply=True,
    )


def main() -> None:
    args = parse_args()
    limpiar_escena()
    construir_escena()
    exportar(Path(args.salida))
    print(f"[escena_minima] exportado: {args.salida}")


if __name__ == "__main__":
    main()
