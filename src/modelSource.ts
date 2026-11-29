/**
 * Formato de los modelos 3D. Normal: .glb. Para publicar una versión de prueba en un sitio que no sirve .glb
 * (como las páginas de Claude) se compila con VITE_MODEL_FORMAT=gltf-json y los modelos se convierten
 * a glTF en texto (scripts/glb-a-gltf-json.mjs): el mismo modelo, con sus texturas dentro.
 */
const asJson = import.meta.env.VITE_MODEL_FORMAT === "gltf-json";
export const modelFile = (file: string): string => (asJson ? file.replace(/\.glb$/, ".gltf.json") : file);
export const modelPlugin: string | undefined = asJson ? ".gltf" : undefined;
