import type { GameContext } from "../context";
import { getState, isVisorActive } from "./state";
import { adapt } from "./stereo";
import { atmosState } from "../atmosphere/state";
import { perfState } from "../shell/perfReport";
import { cuadrosEfectivos, fpsMaximo, pantalla, ritmo, ritmoAplica } from "../shell/ajustes";
import { nitidezLite } from "./nitidez";
import { detalle, fijarDetalle } from "./detalle";

/** perf: resolución con tope y, en calidad media/baja, quita dinosaurios de a poco si va lento. */
export async function setupPerf(ctx: GameContext): Promise<void> {
  const st = getState(ctx);
  const minKeep = 10;
  const dbg = new URLSearchParams(location.search).get("debug");
  let acc = 0, n = 0, pt = 0, elapsed = 0, ultReal = 0, jitter = "";
  const intervalos: number[] = [];

  st.fixPR();
  const onResize = (): void => { window.setTimeout(() => st.fixPR(), 80); window.setTimeout(() => st.fixPR(), 600); };
  window.addEventListener("resize", onResize);

  let box: HTMLDivElement | null = null;
  if (dbg) {
    box = document.createElement("div");
    box.style.cssText = "position:fixed;left:6px;bottom:6px;z-index:99;background:#000a;color:#fff;font:12px monospace;padding:4px 6px;border-radius:6px";
    document.body.appendChild(box);
  }

  // Gobernador de resolución dinámica: mide los cuadros reales en ventanas de 1 s y ajusta los píxeles para sostener 60 fps.
  // Baja rápido (en cuanto hay cuadros tardíos) y sube despacio (solo con holgura sostenida), sin volver a un nivel que ya falló.
  // Si bajar píxeles no mejora nada, el límite es la CPU (JavaScript/llamadas de dibujo): no sigue bajando y lo anota.
  // Último recurso en calidad alta: quita el multimuestreo (MSAA) del filtro final.
  const S = atmosState(ctx);
  const gob = perfState.gobierno;
  gob.cap = adapt.cap; gob.detalle = detalle.factor; gob.ritmo = ritmoAplica() ? "90" : "";
  const objetivo = (): number => {
    const f = fpsMaximo();
    if (!isVisorActive() && ritmoAplica()) return pantalla.hz / cuadrosEfectivos(f);   // 90 Hz: 90 (cad 1) o 45 (cad 2)
    return f > 0 && !isVisorActive() ? Math.min(f, 60) : 60;
  };
  let ventana = 0, nCuadros = 0, tardios = 0, picos = 0, tEspera = 0;
  let buenas = 0, ultimaBajada = -99, fpsAntes = 0, inutiles = 0, bloqueoHasta = 0, subidaDesde = -99, capAntesSubida = adapt.cap, detSubida = -99;
  let sondeoT = 0;
  let tPrev = performance.now();
  ctx.onFrame((dt0, t) => {
    const ahora = performance.now(), dt = (ahora - tPrev) / 1000;   // tiempo real entre cuadros (el dt del motor se corta en 0,1 s)
    tPrev = ahora;
    tEspera += dt0;
    if (tEspera < 4 || perfState.sinTope) { ventana = 0; nCuadros = 0; tardios = 0; picos = 0; return; }   // espera a que termine la carga y se estabilice
    if (dt > 0.5) picos++;
    ventana += dt; nCuadros++;
    const obj = objetivo(), ms = 1000 / obj;
    if (dt * 1000 > ms * 1.25) tardios++;
    if (ventana < 1) return;
    const fps = nCuadros / ventana, frac = tardios / nCuadros;
    const saltar = picos > 0;   // una pausa (cambio de pestaña, carga) no cuenta
    ventana = 0; nCuadros = 0; tardios = 0; picos = 0;
    if (saltar) return;
    gob.fps = fps;
    if (fps < obj * 0.92 || frac > 0.15) {
      buenas = 0;
      if (!isVisorActive() && ritmoAplica() && ritmo.cad === 1 && fpsMaximo() !== 0) {
        // 90 Hz que no se sostiene: pasa a 45 fps parejos antes de gastar píxeles. Si venía de una prueba de 90, espera más para probar otra vez.
        if (sondeoT > 0 && t - sondeoT < 12) ritmo.fallos = Math.min(5, ritmo.fallos + 1);
        sondeoT = 0;
        ritmo.cad = 2; ritmo.pruebaDesde = t + 60 * 2 ** ritmo.fallos; ultimaBajada = t; gob.ritmo = "45 parejos";
        return;
      }
      if (t - subidaDesde < 8 && adapt.cap > capAntesSubida) {      // la subida reciente falló: vuelve y no la reintenta por 45 s
        adapt.cap = capAntesSubida; bloqueoHasta = t + 45; st.fixPR(); gob.cap = adapt.cap; return;
      }
      if (t - ultimaBajada < 1.8) return;                             // deja asentar el último cambio antes de medir de nuevo
      if (detalle.idx > 0) {                                           // primero se quita detalle lejano: es gratis de revertir y no realoca la pantalla
        if (t - detSubida < 12) detalle.techo = detalle.idx - 1;       // ese escalón recién subido no se sostuvo: no se vuelve a intentar
        fijarDetalle(detalle.idx - 1); gob.detalle = detalle.factor; ultimaBajada = t; fpsAntes = fps; return;
      }
      if (ultimaBajada > 0 && fps < fpsAntes * 1.05) inutiles++; else inutiles = 0;
      fpsAntes = fps;
      if (inutiles >= 2) { gob.limite = "cpu"; return; }               // bajar píxeles ya no mejora: el cuello es CPU
      if (adapt.cap > adapt.min * 1.02) {
        const k = Math.max(0.62, Math.min(0.9, (fps / obj) * 1.04));
        adapt.cap = Math.max(adapt.min, Math.round(adapt.cap * k));
        ultimaBajada = t; st.fixPR(); gob.cap = adapt.cap;
      } else if (!gob.lite && ((ctx.quality.name === "alta" && S.postLite) || (st.stereo && nitidezLite(true)))) {
        S.postLite?.(true); nitidezLite(true); gob.lite = true; ultimaBajada = t;
      } else gob.limite = gob.limite ?? "gpu";
    } else if (fps >= obj * 0.97 && frac < 0.04) {
      inutiles = 0;
      if (ritmo.cad === 2 && ritmoAplica() && t > ritmo.pruebaDesde && adapt.cap >= adapt.max && detalle.idx >= detalle.techo && ++buenas >= 6) {
        // Con todo al máximo y holgura sostenida, prueba 90 fps otra vez (si falla, vuelve a 45 y espera el doble)
        ritmo.cad = 1; sondeoT = t; buenas = 0; gob.ritmo = "90 (prueba)";
      } else if (++buenas >= 4) {   // 4 s limpios seguidos antes de subir
        if (adapt.cap < adapt.max && t > bloqueoHasta) {   // primero píxeles (solo 12 %)
          capAntesSubida = adapt.cap; subidaDesde = t; buenas = 0;
          adapt.cap = Math.min(adapt.max, Math.round(adapt.cap * 1.12)); st.fixPR(); gob.cap = adapt.cap;
        } else if (detalle.idx < detalle.techo) {          // sin más píxeles que ganar: la holgura se gasta en detalle lejano (más árboles, rocas y plantas a distancia)
          detSubida = t; buenas = 0;
          fijarDetalle(detalle.idx + 1); gob.detalle = detalle.factor;
        }
      }
    } else buenas = 0;
  });

  ctx.onFrame((dt) => {
    elapsed += dt;
    if (elapsed - pt > 0.7) { pt = elapsed; st.fixPR(); }
    if (!ctx.dinos.length || dt > 0.5) return;
    acc += dt; n++;
    const real = performance.now(); if (ultReal) intervalos.push(real - ultReal); ultReal = real;
    if (acc < 4) return;
    const fps = n / acc;
    acc = 0; n = 0;
    if (box) {
      intervalos.sort((a, b) => a - b);
      const med = intervalos[intervalos.length >> 1] || 0, p95 = intervalos[Math.floor(intervalos.length * 0.95)] || 0;
      const irregulares = intervalos.filter((v) => v > med * 1.4).length / Math.max(1, intervalos.length);
      jitter = `${pantalla.hz} Hz · ritmo ${gob.ritmo || "-"} · cuadro mediano ${med.toFixed(1)} ms · p95 ${p95.toFixed(1)} ms · irregulares ${(irregulares * 100).toFixed(0)} %\n`;
    }
    intervalos.length = 0;
    if (box) box.style.whiteSpace = "pre";
    if (box) box.textContent = jitter + `${ctx.engine.name} · ${fps.toFixed(0)} fps · ${ctx.dinos.length} dinos · ${ctx.scene.getActiveMeshes().length} mallas · escala ${ctx.engine.getHardwareScalingLevel().toFixed(2)} · detalle ×${detalle.factor}`;
    if (ctx.quality.name === "alta") return;   // en calidad alta nunca se quitan dinosaurios ni resolución
    if (fps < 24) {
      if (ctx.dinos.length > minKeep) {
        for (const d of ctx.dinos.splice(-3, 3)) d.root.dispose();
      } else if (ctx.engine.getHardwareScalingLevel() < 1) ctx.engine.setHardwareScalingLevel(1);
    }
  });

  ctx.onDispose(() => {
    window.removeEventListener("resize", onResize);
    box?.remove();
  });
}
