// ═══════════════════════════════════════════════════════════
// ⬇️ TEST FASE BP — v0.14.0
// LA DESCARGA SE VE: al tocar «Actualizar ahora», la pantallita
// descarga el APK DENTRO de la app con barra de progreso REAL
// (fetch por stream + content-length de GitHub), y al terminar
// lo guarda con el descargarArchivo de siempre (APK → carpeta
// Documentos; web → descarga del navegador). Respaldo: si algo
// falla, «Reintentar» o descargar por el navegador como siempre.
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

await esbuild.build({
  entryPoints: [path.join(REPO, 'src/services/actualizacion.ts')],
  bundle: true, platform: 'node', format: 'cjs', outfile: OUT_ACT,
  logLevel: 'silent',
});
console.log('✓ actualizacion.ts real compilado');

// ── globals de navegador ──
const lsMap = new Map();
globalThis.localStorage = {
  getItem: k => (lsMap.has(k) ? lsMap.get(k) : null),
  setItem: (k, v) => lsMap.set(k, String(v)),
  removeItem: k => lsMap.delete(k),
};

const requireLocal = createRequire(import.meta.url);
const act = requireLocal(OUT_ACT);
const { descargarApkConProgreso, VERSION_APP } = act;

let pass = 0, fail = 0;
const ok = (nombre, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${nombre}`); }
  else { fail++; console.log(`  ✗ ${nombre} ${extra}`); }
};

/** Respuesta fetch con stream real: chunks en Bytes, total en bytes. */
const respuestaStream = (chunks, total) => ({
  ok: true,
  status: 200,
  headers: { get: (n) => (n === 'content-length' ? (total ? String(total) : null) : null) },
  body: new ReadableStream({
    start(c) { for (const ch of chunks) c.enqueue(ch); c.close(); },
  }),
});

console.log('⬇️ TEST FASE BP — LA DESCARGA SE VE (v0.14.0)\n');

// ══ BP0. descargarApkConProgreso — el progreso es REAL ══
console.log('▶ BP0 — descarga por stream: porcentaje y MB en vivo');
{
  const fetchReal = globalThis.fetch;

  // 2 trozos de 512 con content-length 1024 → 0%, 50%, 100%
  globalThis.fetch = async () => respuestaStream([new Uint8Array(512), new Uint8Array(512)], 1024);
  const eventos = [];
  const blob = await descargarApkConProgreso('https://github.com/x/RiderTrackV2.apk', (p) => eventos.push(p));
  ok('baja el archivo completo (1024 bytes)', blob.size === 1024);
  ok('el progreso arranca en 0%', eventos.length > 0 && eventos[0].recibidos === 0 && eventos[0].porcentaje === 0);
  ok('llega al 50% a mitad de camino', eventos.some(e => e.porcentaje === 50 && e.recibidos === 512 && e.total === 1024));
  ok('termina en 100% con el total exacto', eventos[eventos.length - 1].porcentaje === 100 && eventos[eventos.length - 1].recibidos === 1024);
  ok('es un blob (se guarda con descargarArchivo)', typeof blob.size === 'number');

  // sin content-length → barra indeterminada: porcentaje 0 pero MB contando
  globalThis.fetch = async () => respuestaStream([new Uint8Array(300), new Uint8Array(500)], 0);
  const evIndet = [];
  const blobIndet = await descargarApkConProgreso('https://x/apk', (p) => evIndet.push(p));
  ok('sin content-length → porcentaje 0 (indeterminada, sin mentir)', evIndet.every(e => e.porcentaje === 0));
  ok('igual cuenta los bytes recibidos (300 + 500 = 800)', evIndet.length > 0 && evIndet[evIndet.length - 1].recibidos === 800 && blobIndet.size === 800);

  // sin stream (WebView viejo) → blob de una, 100%
  globalThis.fetch = async () => ({
    ok: true, status: 200,
    headers: { get: () => '2048' },
    body: null,
    blob: async () => new Blob([new Uint8Array(2048)]),
  });
  const evSinStream = [];
  const blobSin = await descargarApkConProgreso('https://x/apk', (p) => evSinStream.push(p));
  ok('sin ReadableStream → blob directo al 100%', blobSin.size === 2048 && evSinStream[evSinStream.length - 1].porcentaje === 100);

  // respuesta de error → rechaza con el código (la pantallita muestra Reintentar)
  globalThis.fetch = async () => ({ ok: false, status: 503, headers: { get: () => null } });
  let error503 = '';
  try { await descargarApkConProgreso('https://x/apk', () => {}); }
  catch (e) { error503 = String(e.message || e); }
  ok('GitHub 503 → rechaza con el código (se puede reintentar)', error503.includes('503'));

  // sin internet → rechaza (nada de quedarse colgado)
  globalThis.fetch = async () => { throw new Error('sin internet'); };
  let errorRed = '';
  try { await descargarApkConProgreso('https://x/apk', () => {}); }
  catch (e) { errorRed = String(e.message || e); }
  ok('sin internet → rechaza (la pantallita muestra el error)', errorRed.includes('sin internet'));

  // descarga vacía (0 bytes) → rechaza, no entrega un APK roto
  globalThis.fetch = async () => respuestaStream([], 1024);
  let errorVacia = '';
  try { await descargarApkConProgreso('https://x/apk', () => {}); }
  catch (e) { errorVacia = String(e.message || e); }
  ok('descarga vacía → rechaza (nunca un APK roto)', errorVacia.length > 0);

  globalThis.fetch = fetchReal;
}

// ══ BP1. contrato de fuente — la descarga vive donde debe ══
console.log('\n▶ BP1 — contrato de fuente (pantallita / servicio / Ajustes)');
{
  const leer = p => readFileSync(path.join(REPO, p), 'utf8');
  const actS = leer('src/services/actualizacion.ts');
  const bnS = leer('src/components/BannerActualizacion.tsx');
  const ajS = leer('src/drivertrack/components/AjustesView.tsx');
  const pkg = leer('package.json');

  // servicio: stream + content-length + sin trueno
  ok('servicio: exporta descargarApkConProgreso + ProgresoDescarga',
    /export async function descargarApkConProgreso/.test(actS) && /export interface ProgresoDescarga/.test(actS));
  ok('servicio: lee content-length (progreso real, no fingido)',
    /content-length/.test(actS) && /getReader\(\)/.test(actS));
  ok('servicio: respeta AbortSignal (cancelar la descarga)',
    /senal\?: AbortSignal/.test(actS) && /signal: senal/.test(actS));
  ok('servicio: sin stream → blob (WebView viejo)', /if \(!r\.body\)/.test(actS));

  // pantallita: los 4 estados de la descarga
  ok('pantallita: estados info / descargando / listo / error',
    /'info'/.test(bnS) && /'descargando'/.test(bnS) && /'listo'/.test(bnS) && /'error'/.test(bnS));
  ok('pantallita: barra de progreso con porcentaje + MB + testids',
    /data-testid="barra-progreso-actualizacion"/.test(bnS) && /data-testid="porcentaje-actualizacion"/.test(bnS) && /data-testid="texto-progreso-actualizacion"/.test(bnS));
  ok('pantallita: barra indeterminada cuando no hay tamaño', /bp-rayas/.test(bnS) && /calculando tamaño/.test(bnS));
  ok('pantallita: se puede CANCELAR mientras descarga', /data-testid="boton-cancelar-descarga"/.test(bnS) && /abort\(\)/.test(bnS));
  ok('pantallita: listo → pasos para instalar (Documentos + ENCIMA)',
    /data-testid="estado-listo"/.test(bnS) && /Documentos/.test(bnS) && /ENCIMA/.test(bnS));
  ok('pantallita: error → Reintentar + navegador de respaldo',
    /data-testid="boton-reintentar-descarga"/.test(bnS) && /abrirDescargaApk\(info\.urlApk\)/.test(bnS));
  ok('pantallita: guarda el APK con descargarArchivo (mismo mecanismo de siempre)',
    /descargarArchivo/.test(bnS) && /RiderTrackV2-v\$\{info\.version\}\.apk/.test(bnS));
  ok('pantallita: mientras descarga, tocar afuera NO corta el progreso',
    /estado !== 'descargando'/.test(bnS));
  ok('pantallita: sigue habiendo UNA sola forma de posponer (la ✖ del banner)',
    (bnS.match(/ignorarVersion\(/g) || []).length === 1);
  ok('pantallita: escucha el evento de Ajustes (una sola experiencia)',
    /rt-abrir-actualizacion/.test(bnS) && /rt-abrir-actualizacion/.test(ajS));

  // versiones 0.14.0
  ok('package.json → 0.14.0', pkg.includes('"version": "0.14.0"'));
  ok(`VERSION_APP → 0.14.0 (compilado dice ${VERSION_APP})`, VERSION_APP === '0.14.0' && actS.includes("VERSION_APP = '0.14.0'"));
  ok('AjustesView → v0.14.0 + FASE BP en el changelog', ajS.includes('v0.14.0') && ajS.includes('FASE BP'));
}

console.log(`\n═══ FASE BP: ${pass} ✓ · ${fail} ✗ ═══`);
process.exit(fail > 0 ? 1 : 0);
