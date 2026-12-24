// Triángulos activos por cuadro y por grupo de mallas (con el LOD elegido). Uso: node scripts/perfil/triangulos.mjs [mundo] ["lod=0"] (con `vite preview --port 4175`)
import { chromium } from "playwright";
const [,, mundo, qs] = process.argv;
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium", args: ["--enable-webgl","--ignore-gpu-blocklist","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 480, height: 270 }, userAgent: "Mozilla/5.0 (Linux; Android 13; V2202) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36" });
p.on("console", m => { if (/lod|montañas|arte/.test(m.text())) console.log("LOG", m.text().slice(0,160)); });
await p.goto(`http://127.0.0.1:4175/?mundo=${mundo}&q=alta&${qs||""}`);
await p.waitForFunction(() => document.querySelector("#loadtext")?.textContent === "¡Listo!", null, { timeout: 300000 });
await p.locator("#btnExplore").click();
await p.waitForTimeout(8000);
console.log(mundo, qs, await p.evaluate(() => { const s = window.huellasVR.ctx.scene; const cam=window.huellasVR.ctx.camera; const g={}; const am=s.getActiveMeshes(); for(let i=0;i<am.length;i++){const m=am.data[i]; const l=m.getLOD?.(cam)||m; const src=l.sourceMesh??l; const k=src.name.replace(/[\d.]+/g,"#").replace(/^.*:/,"").slice(0,26)+(src.skeleton?"|skel":""); g[k]=(g[k]||[0,0]); g[k][0]+=Math.round((src.getTotalIndices?.()||0)/3000); g[k][1]++;}
 return { top: Object.entries(g).sort((a,b)=>b[1][0]-a[1][0]).slice(0,12).map(e=>e[0]+" "+e[1][0]+"k x"+e[1][1]), trisK: Math.round(s.getActiveIndices()/3000), calls: s.getActiveMeshes().length }; }));
await b.close();
