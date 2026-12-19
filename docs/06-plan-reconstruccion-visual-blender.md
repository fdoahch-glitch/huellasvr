# Plan maestro: reconstrucción visual de los cinco mundos con Blender

**Estado inicial:** plan publicado; ejecución no iniciada.  
**Objetivo:** reconstruir fielmente los cinco mundos existentes con mayor calidad visual offline en Blender, exportarlos a GLB y mantener Babylon.js + WebGL2 como motor del juego. No se diseñarán mundos nuevos.

## 1. Principios no negociables

- La referencia es el juego actual: composición, silueta, escala, recorrido, caminos, espacios transitables y puntos de interés deben conservarse.
- Mantener las especies y sus mundos: Tolar—Atacamatitan; Hornitos—Arackar; Patagonia/Dorotea superior—Gonkoken; bosque magallánico/Dorotea inferior—Stegouros; Aysén/Toqui—Chilesaurus.
- No alterar dinosaurios GLB originales, esqueletos, animaciones, controles, colisiones, navegación, Cardboard, interfaz ni lógica de juego.
- No introducir Three.js ni WebGPU. Babylon.js + WebGL2 sigue siendo el runtime.
- No borrar el escenario actual hasta que su reemplazo esté validado.
- Trabajar en rama de prueba. No integrar a producción sin aprobación explícita.

## 2. Reparto de responsabilidades

### Blender: producción offline en GitHub
Blender se ejecutará en modo background/headless desde GitHub Actions, con versión fijada y scripts Python versionados. No se necesita instalar Blender en el PC del usuario.

Blender producirá geometría estática detallada, terrenos, rocas, árboles, helechos, musgos y otros elementos ambientales; UV y materiales PBR; texturas; mapas horneados de iluminación, sombras y oclusión ambiental cuando sean adecuados; LOD; y exportaciones GLB/glTF.

### Babylon.js: ejecución en tiempo real
Babylon.js seguirá gestionando cámara, controles, Cardboard, dinosaurios animados, interacciones, colisiones y renderizado. Cargará los escenarios GLB ya preparados. Las sombras dinámicas se reservarán para dinosaurios y objetos móviles cuando sean necesarias.

**Rendimiento:** hornear iluminación y sombras puede reducir cálculos por cuadro, pero no elimina el coste de dibujar geometría y texturas. Se medirán triángulos, draw calls, tamaño de assets, memoria de texturas y tiempos de cuadro. Se usarán instancias, LOD, compresión y culling solo cuando las mediciones lo justifiquen.

## 3. Paso a paso

### Fase 0 — Auditoría y línea base (sin cambios de arte)
1. Auditar el código real de cada mundo, generadores, assets, materiales, luces, sombras, escalas y colisiones.
2. Separar qué es geometría procedural, qué son assets existentes y qué depende de animación/interacción.
3. Ejecutar los cinco mundos y la portada; guardar capturas desde ángulos reproducibles.
4. Registrar dimensiones, recorrido, posiciones de elementos principales, peso de assets y métricas disponibles de rendimiento.
5. Crear una ficha por mundo con los elementos que no pueden cambiar.

**Entrega:** inventario técnico y seis referencias visuales (portada + cinco mundos). No modelar antes de completar esta fase.

### Fase 1 — Pipeline Blender en GitHub
1. Crear scripts Python reproducibles y escenas fuente Blender.
2. Añadir un workflow separado/manual que descargue una versión fijada de Blender desde su distribución oficial en el runner.
3. Ejecutar Blender en modo background; registrar versión, logs, duración y errores.
4. Validar primero una escena mínima y su exportación GLB; todavía no sustituir escenarios.
5. Publicar .blend, GLB, renders y logs como artefactos de Actions. Mantener los archivos fuente versionados; evaluar Git LFS para archivos grandes.

**Entrega:** pipeline repetible en GitHub Actions, escena de prueba, GLB cargado en Babylon.js y evidencia descargable.

### Fase 2 — Mundo piloto
1. Elegir el piloto después de la auditoría, por representatividad y complejidad.
2. Reconstruir su composición y silueta según las referencias, sin cambiar el diseño.
3. Modelar relieve, rocas y vegetación; preparar UV, materiales PBR y texturas.
4. Hornear iluminación indirecta, oclusión y sombras estáticas donde sean estables; conservar sombras dinámicas selectivas para elementos móviles.
5. Exportar GLB e integrarlo en una rama de prueba, manteniendo disponible el escenario anterior como fallback.
6. Comparar capturas lado a lado y comprobar escala, recorrido, landmarks, dinosaurio, colisiones y Cardboard.
7. Medir rendimiento en navegador y Android físico.

**Puerta de aprobación:** no comenzar los otros cuatro mundos hasta que el usuario apruebe el piloto y este pase las pruebas funcionales y de rendimiento.

### Fase 3 — Cuatro mundos restantes
1. Repetir el pipeline según la ficha individual de cada mundo.
2. Mantener su geografía, vegetación, materiales y paleta propias.
3. Validar cada GLB y mundo por separado.
4. No mezclar cambios artísticos con cambios de gameplay.
5. Actualizar la tabla de tareas y adjuntar evidencia al cerrar cada unidad.

### Fase 4 — Optimización
- Eliminar geometría invisible o duplicada; usar instancing para repetidos.
- Crear LOD y culling por distancia/frustum.
- Ajustar y comprimir texturas según dispositivo y distancia.
- Revisar UV, normales, tangentes, transparencia y materiales.
- Reducir materiales distintos y draw calls sin degradar la imagen aprobada.
- Medir memoria, carga y frame-time en móviles.

### Fase 5 — Integración y validación
1. Integrar los cinco ambientes aprobados en la rama de prueba.
2. Confirmar que dinosaurios, animaciones, colisiones, controles y Cardboard siguen funcionando.
3. Ejecutar typecheck, pruebas de configuración, build y E2E de los seis escenarios.
4. Validar píxeles/capturas reales: no basta con comprobar que el canvas existe o que hay meshes.
5. Generar APK de prueba en GitHub Actions.
6. Probar en teléfono Android físico: carga, fluidez, temperatura, memoria, Cardboard y transiciones.
7. Comparar con la línea base y solicitar aprobación antes de producción.

## 4. Ejecución y evidencias en GitHub

- Todo el proceso debe poder ejecutarse desde GitHub Actions; el usuario no necesita Blender local.
- Scripts, escenas fuente, workflow y documentación quedan versionados.
- Cada ejecución registra commit, versión Blender, mundo procesado, logs y archivos generados.
- Renders, comparativas, GLB e informes se publican como artefactos de Actions.
- Una ejecución verde demuestra que el job terminó, no que la fidelidad visual o el rendimiento en teléfono estén aprobados.
- Si una tarea falla, permanece en curso o bloqueada hasta corregirla y volver a verificarla.

## 5. Tabla maestra de tareas

La tabla se actualiza en este mismo documento cada vez que una tarea verificable se termina. El cambio de estado debe acompañarse de evidencia y commit. No marcar como completada una tarea solo porque se escribió código.

Estados: **Pendiente**, **En curso**, **Bloqueada**, **Completada**.

| ID | Tarea | Estado | Evidencia requerida |
|---|---|---|---|
| B01 | Auditar generadores, assets y configuración de los cinco mundos | Completada | [Auditoría B01](07-auditoria-b01-mundos-blender.md): runtime, cinco configuraciones PUB, assets, subsistemas y riesgos documentados |
| B02 | Capturar línea base visual y de rendimiento | En curso | Pruebas E2E ampliadas para generar PNG y JSON por mundo; pendiente validar Actions y artefactos |
| B03 | Crear fichas de reconstrucción fiel por mundo | Pendiente | Composición, escala, recorrido, landmarks y referencias |
| B04 | Crear estructura de escenas Blender y scripts Python | Pendiente | Scripts y escenas reproducibles versionados |
| B05 | Crear workflow Blender headless en GitHub Actions | Pendiente | Job ejecutado, versión fijada y logs |
| B06 | Validar exportación Blender → GLB → Babylon.js | Pendiente | GLB cargado y render de evidencia |
| B07 | Reconstruir el mundo piloto | Pendiente | .blend, GLB, comparativa y pruebas funcionales |
| B08 | Obtener aprobación del piloto | Pendiente | Aprobación explícita del usuario |
| B09 | Reconstruir Tolar — Atacamatitan | Pendiente | GLB integrado y pruebas aprobadas |
| B10 | Reconstruir Hornitos — Arackar | Pendiente | GLB integrado y pruebas aprobadas |
| B11 | Reconstruir Patagonia — Gonkoken | Pendiente | GLB integrado y pruebas aprobadas |
| B12 | Reconstruir bosque magallánico — Stegouros | Pendiente | GLB integrado y pruebas aprobadas |
| B13 | Reconstruir Aysén / Toqui — Chilesaurus | Pendiente | GLB integrado y pruebas aprobadas |
| B14 | Optimizar geometría, LOD, instancias y texturas | Pendiente | Comparativa de peso, draw calls, memoria y frame-time |
| B15 | Integrar cinco ambientes en rama de prueba | Pendiente | Seis escenarios cargan y gameplay preservado |
| B16 | Ejecutar pruebas visuales automatizadas y E2E | Pendiente | CI verde, capturas inspeccionables y validación de píxeles |
| B17 | Generar APK y probar Android físico/Cardboard | Pendiente | Evidencia del dispositivo real |
| B18 | Revisión final y aprobación de producción | Pendiente | Informe comparativo y autorización explícita |

## 6. Registro de actualizaciones

| Fecha | Tarea | Actualización | Evidencia / commit |
|---|---|---|---|
| 2026-12-19 | Plan | Documento inicial publicado; B01–B18 permanecen pendientes | Commit de publicación |
| 2026-12-19 | B01 | Auditoría estática completada; identificada arquitectura activa, assets reutilizables, generación procedural y riesgos de integración. B02 pendiente. | [Auditoría](07-auditoria-b01-mundos-blender.md); commit 792b0ec |
| 2026-12-19 | B02 | En curso: pruebas E2E ahora guardan capturas PNG y métricas JSON de geometría, mallas activas, FPS observado, cámara, assets y configuración de cada mundo. | Commit 1d200f4; ejecución Actions en curso |

## 7. Regla de cierre de cada tarea

Al cerrar cada tarea:
1. Actualizar el estado en la tabla.
2. Añadir fecha, resultado y commit al registro.
3. Adjuntar enlace a logs, capturas, GLB, comparativas o informe de Actions.
4. Declarar limitaciones pendientes.
5. No avanzar una fase que dependa de aprobación todavía no recibida.

## 8. Criterio de éxito

Los cinco mundos mantienen sus diseños y gameplay originales, muestran una mejora visual demostrable, cargan en Babylon.js/WebGL2 y cumplen objetivos de rendimiento medidos en automatización y Android físico. CI verde es necesario, pero no suficiente.
