import { MaterialPluginBase, ShaderLanguage } from "@babylonjs/core";
import type { BaseTexture, Material, MaterialDefines, SubMesh, UniformBuffer } from "@babylonjs/core";

export type UniformType = "float" | "vec2" | "vec3" | "vec4";
const SIZE: Record<UniformType, number> = { float: 1, vec2: 2, vec3: 3, vec4: 4 };

export interface GlslPluginSpec {
  /** Nombre único; también define el #define que protege el código (NAME). */
  name: string;
  /** Otros #define a activar (permiten variantes sin recompilar código distinto). */
  defines?: string[];
  uniforms?: Record<string, UniformType>;
  samplers?: string[];
  /** Puntos de inyección de PBR (CUSTOM_FRAGMENT_DEFINITIONS, CUSTOM_FRAGMENT_UPDATE_ALPHA...). */
  fragment: Record<string, string>;
}

/**
 * Plugin genérico de PBRMaterial: inyecta GLSL en el fragment shader y enlaza uniformes/texturas.
 * Sustituye los parches `onBeforeCompile` de three.js. El código es idéntico para todos los mundos
 * (las diferencias se pasan por uniformes o #define) para que la caché de shaders no se contamine.
 */
export class GlslPlugin extends MaterialPluginBase {
  readonly values = new Map<string, number[]>();
  readonly textures = new Map<string, BaseTexture | null>();
  /** Se invoca antes de enlazar, para refrescar valores dinámicos (tiempo, etc.). */
  onBind: (() => void) | null = null;

  constructor(material: Material, private readonly spec: GlslPluginSpec) {
    super(material, spec.name, 250, { [spec.name.toUpperCase()]: false }, false);
    for (const k of Object.keys(spec.uniforms ?? {})) this.values.set(k, new Array(SIZE[spec.uniforms![k]]).fill(0));
    for (const s of spec.samplers ?? []) this.textures.set(s, null);
    (material as unknown as { pluginManager: { _addPlugin(p: unknown): void } }).pluginManager._addPlugin(this);
    this._enable(true);
  }

  getClassName(): string { return "GlslPlugin"; }

  isCompatible(lang: ShaderLanguage): boolean { return lang === ShaderLanguage.GLSL; }

  set(name: string, ...v: number[]): void { this.values.set(name, v); }

  prepareDefines(defines: MaterialDefines): void {
    defines[this.spec.name.toUpperCase()] = true;
    for (const d of this.spec.defines ?? []) defines[d] = true;
  }

  isReadyForSubMesh(): boolean {
    for (const t of this.textures.values()) if (t && !t.isReady()) return false;
    return true;
  }

  getSamplers(samplers: string[]): void { samplers.push(...(this.spec.samplers ?? [])); }

  getUniforms(): { ubo?: { name: string; size: number; type: string }[]; fragment?: string } {
    const u = this.spec.uniforms ?? {};
    const names = Object.keys(u);
    const guard = this.spec.name.toUpperCase();
    return {
      ubo: names.map((n) => ({ name: n, size: SIZE[u[n]], type: u[n] })),
      fragment: `#ifdef ${guard}\n${names.map((n) => `uniform ${u[n]} ${n};`).join("\n")}\n#endif`
    };
  }

  getCustomCode(shaderType: string): { [point: string]: string } | null {
    if (shaderType !== "fragment") return null;
    const guard = this.spec.name.toUpperCase();
    const out: { [point: string]: string } = {};
    for (const [k, v] of Object.entries(this.spec.fragment)) out[k] = `#ifdef ${guard}\n${v}\n#endif\n`;
    return out;
  }

  hasTexture(t: BaseTexture): boolean { for (const x of this.textures.values()) if (x === t) return true; return false; }

  getActiveTextures(list: BaseTexture[]): void { for (const x of this.textures.values()) if (x) list.push(x); }

  bindForSubMesh(ubo: UniformBuffer, _scene: unknown, _engine: unknown, _subMesh: SubMesh): void {
    this.onBind?.();
    for (const [name, v] of this.values) {
      switch (v.length) {
        case 1: ubo.updateFloat(name, v[0]); break;
        case 2: ubo.updateFloat2(name, v[0], v[1]); break;
        case 3: ubo.updateFloat3(name, v[0], v[1], v[2]); break;
        default: ubo.updateFloat4(name, v[0], v[1], v[2], v[3] ?? 0);
      }
    }
    for (const [name, t] of this.textures) if (t) ubo.setTexture(name, t);
  }
}
