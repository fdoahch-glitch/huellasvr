# Audio de Huellas VR: origen y licencias

Todo el audio es de dominio público (CC0): se puede usar en proyectos comerciales sin atribución.
Se recortó, se filtró, se convirtió a mono y se comprimió a MP3 (ver `scripts/audio/build.py`).

| Archivo | Origen | Licencia |
|---|---|---|
| viento_a, viento_b | "AustralWaves CC0 Ambience Pack" (yorgen), pista 08 Autumn Forest Morasko, viento entre las hojas, https://opengameart.org/content/cc0-nature-rain-water-ambiences-11-long-field-recordings-%C2%B7-52-min | CC0 |
| lluvia | mismo pack, pista 01 Rainy Morning Wyoming | CC0 |
| rio | mismo pack, pista 02 River High Flow | CC0 |
| pisadas | mismo pack, pistas 10 y 11 (pasos en arena y en bosque), golpes sueltos | CC0 |
| rugidos | "80 CC0 creature SFX" y "80 CC0 creature SFX 2" (rubberduck), https://opengameart.org/content/80-cc0-creature-sfx ; "CC0 Deep Monster Roar", https://opengameart.org/content/cc0-deep-monster-roar | CC0 |
| respira_a | "breathing tired" (mikeask), https://opengameart.org/content/breathing-tired, filtrada y en bucle; se baja de tono para animales grandes | CC0 |
| respira_b | "Horror Breathing" (primbal), https://opengameart.org/content/horror-breathing, filtrada y en bucle | CC0 |
| tierra | "Different steps on wood, stone, leaves, gravel and mud" (TinyWorlds), https://opengameart.org/content/different-steps-on-wood-stone-leaves-gravel-and-mud : mud02, leaves01, leaves02, gravel, stone01 | CC0 |
| voz/*.mp3 (narración) | Voz sintetizada con Piper, modelo es_MX-ald-medium (https://huggingface.co/rhasspy/piper-voices): conjunto de datos de voz con licencia Unlicense y modelo base rdh en CC0. Textos propios del proyecto | Dominio público |
| chapoteo | "6 short water splashes" (ezw), https://opengameart.org/content/6-short-water-splashes | CC0 |

Los rugidos son de criaturas de fantasía: no existen grabaciones de dinosaurios. Se usan graves y se bajan de tono según el tamaño del animal.

Todo se mezcla en el juego con grabaciones: ningún sonido de ambiente, pisada o rugido se genera por código; la única voz sintetizada es la narración. Script de respiración, tierra y chapoteo: `scripts/audio/build_espacial.py`.
