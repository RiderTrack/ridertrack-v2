// ═══════════════════════════════════════════════════════════
// ⬇️ TEST FASE BP — v0.14.1 (la que FUNCIONA)
// LA DESCARGA SE VE: al tocar «Actualizar ahora», el APK se baja
// con el HTTP NATIVO del teléfono (Filesystem.downloadFile —
// chau «Failed to fetch», GitHub NO manda CORS en los assets de
// release) y queda escrito DIRECTO en la carpeta Documentos.
// Progreso REAL por eventos (bytes + contentLength). En la web
// la baja el navegador. Respaldo: «Reintentar» o descargar por
// el navegador como siempre.
// Corre con: node test-sync/test-fase-bp.mjs
// ═══════════════════════════════════════════════════════════
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
import { readFileSync } from 'node:fs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require2 = createRequire(path.join(REPO, 'package.json'));
const esbuild = require2('esbuild');

const OUT_ACT = path.join(REPO, 'test-sync', 'actualizacion-bp.compilado.cjs');

// compilar el servicio real con stubs de @capacitor/core y
// @capacitor/filesystem → así probamos la rama NATIVA del APK
// desde node (isNativePlatform true/false controlable)
await esbuild.build({
  entryPoints: [path.join(REPO, 'src/services/actualizacion.ts')],
  bundle: true, platform: 'node', format: 'cjs', outfile: OUT_ACT,
  logLevel: 'silent',
  alias: {
    '@capacitor/core': path.join(REPO, 'test-sync/stub-cap-core.cjs'),
    '@capacitor/filesystem': path.join(REPO, 'test-sync/stub-cap-fs.cjs'),
  },
});
console.log('✓ actualizacion.ts real compilado (con stubs nativos)');

// ── globals de navegador ──
const lsMap = new Map();
globalThis.localStorage = {
  getItem: k => (lsMap.has(k) ? lsMap.get(k) : null),
  setItem: (k, v) => lsMap.set(k, String(v)),
  removeItem: k => lsMap.delete(k),
};
let ventanaAbierta = '';
globalThis.window = { open: (u) => { ventanaAbierta = u; return true; } };

const requireLocal = createRequire(import.meta.url);
const act = requireLocal(OUT_ACT);
const { descargarApkConProgreso, VERSION_APP } = act;

let pass = 0, fail = 0;
const ok = (nombre, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${nombre}`); }
  else { fail++; console.log(`  ✗ ${nombre} ${extra}`); }
};

/** info de release como la que devuelve buscarUltimaVersion */
const info = {
  tag: 'v0.14.2',
  version: '0.14.2',
  urlApk: 'https://github.com/RiderTrack/ridertrack-v2/releases/download/v0.14.2/RiderTrackV2.apk',
  notas: 'notas del release',
  fecha: '2026-12-29T00:00:00Z',
};

// los crea el TEST primero — los stubs los reusan (misma referencia)
const T = globalThis.__CAP_T__ || (globalThis.__CAP_T__ = {});   // stub @capacitor/core
const FS = globalThis.__CAP_FS__ || (globalThis.__CAP_FS__ = {}); // stub @capacitor/filesystem

console.log('⬇️ TEST FASE BP — LA DESCARGA SE VE (v0.14.1, nativa)\n');

// ══ BP0. APK nativo: Filesystem.downloadFile con progreso REAL ══
console.log('▶ BP0 — descarga NATIVA: progreso real, directo a Documentos');
{
  T.nativo = true;
  FS.pasos = [0, 512, 1024]; FS.total = 1024; FS.tirar = null; FS.removidos = 0;
  const eventos = [];
  const destino = await descargarApkConProgreso(info, (p) => eventos.push(p));
  ok('nativo → «documentos» (escrito directo, sin blob intermedio)', destino === 'documentos');
  ok('descarga el link del APK del release de GitHub', FS.ultima && FS.ultima.url === info.urlApk);
  ok('archivo con nombre + versión (RiderTrackV2-v0.14.2.apk)', FS.ultima && FS.ultima.path === 'RiderTrackV2-v0.14.2.apk');
  ok('carpeta Documentos (la de siempre, la ve el explorador)', FS.ultima && FS.ultima.directory === 'DOCUMENTS');
  ok('progress: true (sin eso no llegan los eventos)', FS.ultima && FS.ultima.progress === true);
  ok('el progreso arranca en 0%', eventos.length > 0 && eventos[0].recibidos === 0 && eventos[0].porcentaje === 0);
  ok('llega al 50% a mitad de camino', eventos.some(e => e.porcentaje === 50 && e.recibidos === 512 && e.total === 1024));
  ok('termina en 100% con el total exacto',
    eventos[eventos.length - 1].porcentaje === 100 && eventos[eventos.length - 1].recibidos === 1024);
  ok('oyente de progreso removido al terminar (no queda escuchando)', FS.removidos >= 1);

  // sin content-length → barra indeterminada: MB contando, sin mentir porcentajes
  // (bytes acumulados, como los manda el plugin real)
  FS.pasos = [300, 800]; FS.total = 0; FS.removidos = 0;
  const evIndet = [];
  const dIndet = await descargarApkConProgreso(info, (p) => evIndet.push(p));
  ok('sin contentLength → porcentaje 0 (indeterminada, sin mentir)', evIndet.every(e => e.porcentaje === 0));
  ok('igual cuenta los bytes acumulados (800) y termina',
    evIndet.length > 0 && evIndet[evIndet.length - 1].recibidos === 800 && dIndet === 'documentos');

  // cancelada antes de empezar → no mueve la barra, resuelve silencioso
  FS.pasos = [100, 500, 1024]; FS.total = 1024; FS.removidos = 0;
  const control = new AbortController();
  control.abort();
  const evCancel = [];
  const dCancel = await descargarApkConProgreso(info, (p) => evCancel.push(p), control.signal);
  ok('cancelada → no mueve la barra (eventos ignorados)', evCancel.length === 0);
  ok('cancelada → resuelve silencioso (la pantallita ya volvió a «info»)', dCancel === 'documentos');

  // errores del nativo → en español, para la pantallita de Reintentar
  FS.tirar = 'timeout of 8000ms exceeded';
  let errTimeout = '';
  try { await descargarApkConProgreso(info, () => {}); }
  catch (e) { errTimeout = String(e.message || e); }
  ok('timeout → mensaje en español que dice qué hacer', errTimeout.includes('tardó demasiado') || errTimeout.includes('revisá tu internet'));

  FS.tirar = 'network error bajando el APK';
  let errRed = '';
  try { await descargarApkConProgreso(info, () => {}); }
  catch (e) { errRed = String(e.message || e); }
  ok('error de red → mensaje en español (nada de «Failed to fetch» crudo)', errRed.includes('conectar') && !/failed to fetch/i.test(errRed));

  FS.tirar = 'cualquier otra cosa';
  let errOtro = '';
  try { await descargarApkConProgreso(info, () => {}); }
  catch (e) { errOtro = String(e.message || e); }
  ok('otro error → respaldo claro (reintentar o navegador)', errOtro.includes('por el navegador'));
}

// ══ BP0b. WEB: el navegador la baja (GitHub no da CORS al fetch) ══
console.log('\n▶ BP0b — web: la baja el navegador, sin tocar el plugin');
{
  T.nativo = false;
  FS.ultima = null; FS.pasos = []; FS.total = 0;
  ventanaAbierta = '';
  const eventos = [];
  const destino = await descargarApkConProgreso(info, (p) => eventos.push(p));
  ok('web → abre el link del APK en el navegador', ventanaAbierta === info.urlApk);
  ok('web → pantallita dice «descargas del navegador»', destino === 'web');
  ok('web → no toca el Filesystem nativo', FS.ultima === null);
  ok('web → sin eventos de progreso (los muestra el navegador)', eventos.length === 0);
}

// ══ BP1. contrato de fuente — la descarga vive donde debe ══
console.log('\n▶ BP1 — contrato de fuente (pantallita / servicio / Ajustes)');
{
  const leer = p => readFileSync(path.join(REPO, p), 'utf8');
  const actS = leer('src/services/actualizacion.ts');
  const bnS = leer('src/components/BannerActualizacion.tsx');
  const ajS = leer('src/drivertrack/components/AjustesView.tsx');
  const pkg = leer('package.json');

  // servicio: descarga NATIVA + progreso por eventos
  ok('servicio: exporta descargarApkConProgreso + ProgresoDescarga',
    /export async function descargarApkConProgreso/.test(actS) && /export interface ProgresoDescarga/.test(actS));
  ok('servicio: descarga NATIVA con Filesystem.downloadFile (chau fetch con CORS)',
    /Filesystem\.downloadFile/.test(actS) && /progress: true/.test(actS));
  ok('servicio: progreso REAL por eventos (bytes + contentLength)',
    /addListener\(\s*'progress'/.test(actS) && /contentLength/.test(actS));
  ok('servicio: guarda directo en la carpeta Documentos',
    /Directory\.Documents/.test(actS));
  ok('servicio: respeta AbortSignal (cancelar la descarga)',
    /senal\?: AbortSignal/.test(actS) && /senal\?\.aborted/.test(actS));
  ok('servicio: web → la baja el navegador (GitHub no da CORS)',
    /abrirDescargaApk\(info\.urlApk\)/.test(actS));
  ok('servicio: YA NO fetchea el APK en el WebView (el «Failed to fetch» de la 0.14.0)',
    !/const r = await fetch\(url/.test(actS));

  // pantallita: los 4 estados de la descarga
  ok('pantallita: estados info / descargando / listo / error',
    /'info'/.test(bnS) && /'descargando'/.test(bnS) && /'listo'/.test(bnS) && /'error'/.test(bnS));
  ok('pantallita: barra de progreso con porcentaje + MB + testids',
    /data-testid="barra-progreso-actualizacion"/.test(bnS) && /data-testid="porcentaje-actualizacion"/.test(bnS) && /data-testid="texto-progreso-actualizacion"/.test(bnS));
  ok('pantallita: barra indeterminada cuando no hay tamaño', /bp-rayas/.test(bnS) && /calculando tamaño/.test(bnS));
  ok('pantallita: CANCELAR corta al toque (abort + vuelve a «info»)',
    /data-testid="boton-cancelar-descarga"/.test(bnS) && /abort\(\)/.test(bnS) && /setEstado\('info'\)/.test(bnS));
  ok('pantallita: listo → pasos para instalar (Documentos + ENCIMA)',
    /data-testid="estado-listo"/.test(bnS) && /Documentos/.test(bnS) && /ENCIMA/.test(bnS));
  ok('pantallita: error → Reintentar + navegador de respaldo',
    /data-testid="boton-reintentar-descarga"/.test(bnS) && /abrirDescargaApk\(info\.urlApk\)/.test(bnS));
  ok('pantallita: le pasa la INFO completa al servicio (no solo el link)',
    /descargarApkConProgreso\(info,/.test(bnS));
  ok('pantallita: ya no pasa por descargarArchivo (descarga nativa directa)',
    !/descargarArchivo/.test(bnS));
  ok('pantallita: mientras descarga, tocar afuera NO corta el progreso',
    /estado !== 'descargando'/.test(bnS));
  ok('pantallita: sigue habiendo UNA sola forma de posponer (la ✖ del banner)',
    (bnS.match(/ignorarVersion\(/g) || []).length === 1);
  ok('pantallita: escucha el evento de Ajustes (una sola experiencia)',
    /rt-abrir-actualizacion/.test(bnS) && /rt-abrir-actualizacion/.test(ajS));

  // versiones 0.14.1
  ok('package.json → 0.14.1', pkg.includes('"version": "0.14.1"'));
  ok(`VERSION_APP → 0.14.1 (compilado dice ${VERSION_APP})`, VERSION_APP === '0.14.1' && actS.includes("VERSION_APP = '0.14.1'"));
  ok('AjustesView → v0.14.1 + el arregló del «Failed to fetch» en el changelog',
    ajS.includes('v0.14.1') && /failed to fetch/i.test(ajS) && ajS.includes('FASE BQ'));
}

console.log(`\n═══ FASE BP (v0.14.1): ${pass} ✓ · ${fail} ✗ ═══`);
process.exit(fail > 0 ? 1 : 0);
