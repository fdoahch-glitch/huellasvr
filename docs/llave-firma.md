# Llave de firma del APK

La app solo se puede actualizar encima de la anterior si el APK nuevo está firmado con **la misma llave**. Si la llave se pierde, hay que desinstalar la app y volver a instalarla.

Hoy la llave vive en la caché de GitHub Actions (`huellas-ks-v1`), que se borra sola si pasan 7 días sin usarla. Para protegerla:

1. **Mantenerla viva (automático).** El flujo "Llave de firma" corre cada lunes y toca la caché. Si la llave ya no existe, ese flujo falla y GitHub te avisa por correo. Solo funciona cuando el flujo está en la rama `main`.
2. **Respaldo cifrado (una sola vez, a mano).**
   - En GitHub: Settings > Secrets and variables > Actions > New repository secret. Nombre `RESPALDO_CLAVE`, valor: una frase larga que inventes y guardes en tu gestor de contraseñas.
   - Actions > "Llave de firma" > Run workflow > marca "Crear respaldo cifrado".
   - Descarga el archivo `respaldo-llave-cifrado` (zip con `huellasvr.keystore.cifrado`) y guárdalo en dos lugares (por ejemplo, tu Drive y un disco). El repositorio es público: **no lo subas al repositorio**.
3. **Llave como secreto (recomendado, evita depender de la caché).**
   - Descifra el respaldo: `openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in huellasvr.keystore.cifrado -out huellasvr.keystore`
   - Convierte a base64 (`base64 -w0 huellasvr.keystore`) y guárdalo como secreto `HUELLAS_KS_B64`.
   - Si algún día cambias la contraseña de la llave, guárdala como secreto `HUELLAS_KS_PASS` (hoy es `huellasvr-ci`).
   - Con `HUELLAS_KS_B64` presente, el APK siempre se firma con esa llave aunque la caché se borre.

Nada de esto lo puede hacer Claude por ti: los secretos del repositorio solo los puedes crear tú.
