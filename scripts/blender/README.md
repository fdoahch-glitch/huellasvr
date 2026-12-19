# Pipeline de Blender (offline)

Blender produce geometría, materiales, texturas horneadas y exportaciones GLB para los mundos. Corre en GitHub Actions en modo background, no en el equipo del usuario. Ver `docs/06-plan-reconstruccion-visual-blender.md`.

## Estado

- Paso 1 (en curso): scripts reproducibles y escena mínima de prueba (`escena_minima.py`).
- Pendiente: flujo de GitHub Actions con versión de Blender fijada, validación de la exportación y publicación de artefactos.

## Versión

La versión de Blender queda fijada en el flujo de trabajo. Versión objetivo: 4.2 LTS. Hay que verificarla contra la distribución oficial antes de usarla en el flujo.

## Ejecutar en local (opcional)

```bash
blender --background --factory-startup --python scripts/blender/escena_minima.py -- --salida build/blender/escena_minima.glb
```

Los archivos generados van a `build/` y no se versionan.
