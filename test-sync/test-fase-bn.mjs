// ═══════════════════════════════════════════════════════════
// 🔄 TEST FASE BN+BO+BP — v0.14.1
// ACTUALIZADOR DENTRO DE LA APP (como el de MusicTrack) +
// PANTALLITA QUE SALTA SOLA (FASE BO): consulta releases/latest
// del repo, compara semver con la versión instalada y, si hay
// nueva, al abrir la app salta el MODAL al centro «¡Hay una
// nueva versión! — Actualizar ahora» (imposible de perder);
// «Más tarde» lo cierra y queda el banner de recordatorio +
// botón de chequeo manual en Ajustes. El workflow publica el
// APK como release público (link directo, sin login).
// Corre con: node test-sync/test-fase-bn.mjs
// ═══════════════════════════════════════════════════════════
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
import { readFileSync } from 'node:fs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require2 = createRequire(path.join(REPO, 'package.json'));
const esbuild = require2('esbuild');

const OUT_ACT = path.join(REPO, 'test-sync', 'actualizacion-bn.compilado.cjs');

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
const {
  VERSION_APP, compararVersiones, versionDesdeTag,
  buscarUltimaVersion, esMasNueva, ignorarVersion, versionIgnorada, abrirDescargaApk,
} = act;

let pass = 0, fail = 0;
const ok = (nombre, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${nombre}`); }
  else { fail++; console.log(`  ✗ ${nombre} ${extra}`); }
};
const releaseGitHub = (tag, conApk = true) => ({
  tag_name: tag,
  body: 'notas del release',
  published_at: '2026-12-14T12:00:00Z',
  assets: conApk
    ? [{ name: 'RiderTrackV2.apk', browser_download_url: `https://github.com/RiderTrack/ridertrack-v2/releases/download/${tag}/RiderTrackV2.apk` }]
    : [],
});

console.log('🔄 TEST FASE BN+BO+BP — v0.14.1\n');

// ══ N0. puro — semver y tags ══
console.log('▶ N0 — versiones: comparar y limpiar tags');
{
  ok('versionDesdeTag: v0.11.39 → 0.11.39', versionDesdeTag('v0.11.39') === '0.11.39');
  ok('versionDesdeTag: v0.11.39-bm (sufijo) → 0.11.39', versionDesdeTag('v0.11.39-bm') === '0.11.39');
  ok('comparar: 0.11.39 < 0.11.40', compararVersiones('0.11.39', '0.11.40') === -1);
  ok('comparar: 0.11.39 = 0.11.39', compararVersiones('0.11.39', '0.11.39') === 0);
  ok('comparar: 0.12.0 > 0.11.39 (por el segundo número también)',
    compararVersiones('0.12.0', '0.11.39') === 1 && compararVersiones('1.0.0', '0.11.39') === 1);
  ok('comparar: basura → 0 (nunca miente ni explota)',
    compararVersiones('hola', '0.11.39') === 0 && compararVersiones('', '') === 0);
}

// ══ N1. buscarUltimaVersion — contra la API de GitHub (stub) ══
console.log('\n▶ N1 — buscarUltimaVersion: el release con el APK');
{
  const fetchReal = globalThis.fetch;
  // release nuevo con APK → info completa (una versión FUTURA — hoy instalamos 0.14.1)
  globalThis.fetch = async () => ({ ok: true, json: async () => releaseGitHub('v0.14.2') });
  let info = await buscarUltimaVersion();
  ok('release con APK → versión 0.14.2 + link directo del .apk',
    info && info.version === '0.14.2' && /RiderTrackV2\.apk$/.test(info.urlApk) && info.notas === 'notas del release');

  // ¿es más nueva que la instalada? sí → pantallita + banner
  ok('esMasNueva: 0.14.2 > instalada → true', esMasNueva(info) === true);

  // la MISMA versión → no molestar
  globalThis.fetch = async () => ({ ok: true, json: async () => releaseGitHub(`v${VERSION_APP}`) });
  info = await buscarUltimaVersion();
  ok(`esMasNueva: ${VERSION_APP} (la mía) → false (estás al día)`, esMasNueva(info) === false);

  // más VIEJA → tampoco
  globalThis.fetch = async () => ({ ok: true, json: async () => releaseGitHub('v0.11.30') });
  info = await buscarUltimaVersion();
  ok('esMasNueva: 0.11.30 (más vieja) → false', esMasNueva(info) === false);

  // release SIN apk → null (no hay nada que descargar)
  globalThis.fetch = async () => ({ ok: true, json: async () => releaseGitHub('v0.14.2', false) });
  ok('release sin APK → null', (await buscarUltimaVersion()) === null);

  // API caída (500) → null silencioso
  globalThis.fetch = async () => ({ ok: false, json: async () => ({}) });
  ok('API caída → null (sin trueno)', (await buscarUltimaVersion()) === null);

  // sin internet (fetch explota) → null silencioso
  globalThis.fetch = async () => { throw new Error('sin internet'); };
  ok('sin internet → null (silencio, la app sigue)', (await buscarUltimaVersion()) === null);

  globalThis.fetch = fetchReal;
}

// ══ N2. posponer — no molestar hasta el próximo release ══
console.log('\n▶ N2 — posponer la versión (el banner no insiste)');
{
  ok('al principio no hay ninguna pospuesta', versionIgnorada() === '');
  ignorarVersion('v0.11.40');
  ok('pospuesta v0.11.40 → versionIgnorada la recuerda', versionIgnorada() === 'v0.11.40');
  ignorarVersion('v0.11.41');
  ok('la última pospuesta gana', versionIgnorada() === 'v0.11.41');
}

// ══ N3. abrir la descarga ══
console.log('\n▶ N3 — abrir el link del APK');
{
  // el servicio llama window.open (en el celular abre el navegador del sistema)
  let abierta = '';
  globalThis.window = { open: (url, target, feats) => { abierta = url; return true; } };
  ok('abrirDescargaApk abre el link en otra pestaña',
    abrirDescargaApk('https://github.com/RiderTrack/ridertrack-v2/releases/download/v0.14.1/RiderTrackV2.apk') === true &&
    abierta.includes('RiderTrackV2.apk'));

  // window.open que explota → false, sin trueno
  globalThis.window = { open: () => { throw new Error('bloqueado'); } };
  ok('window.open bloqueado → false (sin trueno)', abrirDescargaApk('https://x') === false);
  delete globalThis.window;
}

// ══ N4. contrato de fuente — el actualizador vive donde debe ══
console.log('\n▶ N4 — contrato de fuente (servicio / banner / App / Ajustes / workflow)');
{
  const leer = p => readFileSync(path.join(REPO, p), 'utf8');
  const svS = leer('src/services/actualizacion.ts');
  const bnS = leer('src/components/BannerActualizacion.tsx');
  const appS = leer('src/App.tsx');
  const ajS = leer('src/drivertrack/components/AjustesView.tsx');
  const wfS = leer('.github/workflows/build-apk.yml');
  const pkg = leer('package.json');

  // servicio
  ok('servicio: VERSION_APP coincide con package.json',
    svS.includes(`VERSION_APP = '${JSON.parse(pkg).version}'`));
  ok('servicio: repo correcto (RiderTrack/ridertrack-v2)',
    svS.includes('RiderTrack/ridertrack-v2'));
  ok('servicio: consulta releases/latest con timeout',
    /releases\/latest/.test(svS) && /TIMEOUT_MS = 8000/.test(svS));
  ok('servicio: solo assets .apk', /\.endsWith\('\.apk'\)/.test(svS));

  // banner
  ok('banner: testid + botón descargar + posponer',
    /data-testid="banner-actualizacion"/.test(bnS) && /data-testid="boton-descargar-actualizacion"/.test(bnS) && /ignorarVersion/.test(bnS));
  ok('banner: solo sale con versión NUEVA no pospuesta',
    /esMasNueva\(i\) && versionIgnorada\(\) !== i\.tag/.test(bnS));

  // App: montado arriba del contenido (todas las vistas)
  ok('App: banner montado en el <main>', /<BannerActualizacion \/>/.test(appS));

  // Ajustes: chequeo manual
  ok('Ajustes: botón «Buscar actualización ahora» + aviso',
    /data-testid="boton-buscar-actualizacion"/.test(ajS) && /data-testid="aviso-actualizacion"/.test(ajS));
  ok('Ajustes: muestra tu versión (VERSION_APP)', /Tenés la /.test(ajS) && /v\{VERSION_APP\}/.test(ajS));

  // workflow: el APK se publica como release (el link directo del actualizador)
  ok('workflow: crea el release público con el APK (gh release create --latest)',
    /gh release create/.test(wfS) && /--latest/.test(wfS) && /gh release upload/.test(wfS));
  ok('workflow: el tag sale de package.json (v + versión)',
    /node -p "require\('\.\/package\.json'\)\.version"/.test(wfS));
  ok('workflow: el artifact sigue subiéndose (regresión)', /actions\/upload-artifact@v4/.test(wfS));

  // versiones
  ok('package.json → 0.14.1', pkg.includes('"version": "0.14.1"'));
  ok('AjustesView → v0.14.1 + FASE BN en el changelog', ajS.includes('v0.14.1') && ajS.includes('FASE BN'));
}

// ══ N5. FASE BO — LA PANTALLITA: salta sola, actualizar ya ══
console.log('\n▶ N5 — FASE BO: la pantallita de actualización');
{
  const leer = p => readFileSync(path.join(REPO, p), 'utf8');
  const bnS = leer('src/components/BannerActualizacion.tsx');
  const ajS = leer('src/drivertrack/components/AjustesView.tsx');

  // el modal existe y está al centro de la pantalla
  ok('modal: data-testid + role dialog (pantallita al centro)',
    /data-testid="modal-actualizacion"/.test(bnS) && /role="dialog"/.test(bnS) && /fixed inset-0/.test(bnS));

  // SALTA SOLA apenas abre la app (no la tenés que ir a buscar)
  ok('modal: se abre SOLO al detectar versión nueva (setPantallitaAbierta(true) tras el chequeo)',
    /setPantallitaAbierta\(true\)/.test(bnS) && /esMasNueva\(i\) && versionIgnorada\(\) !== i\.tag/.test(bnS));

  // ⬇️ FASE BP: el botón grande «Actualizar ahora» descarga CON PROGRESO
  // (el navegador queda como respaldo en error/listo)
  ok('modal: botón «Actualizar ahora» → descarga con progreso (FASE BP)',
    /data-testid="boton-actualizar-ahora"/.test(bnS) && /descargarApkConProgreso/.test(bnS) && /Actualizar ahora/.test(bnS));

  // «Más tarde» cierra sin posponer: la próxima apertura vuelve a saltar
  ok('modal: «Más tarde» cierra SIN posponer (la ✖ del banner es la única que pospone)',
    /data-testid="boton-mas-tarde"/.test(bnS) && /Más tarde/.test(bnS) &&
    (bnS.match(/ignorarVersion\(/g) || []).length === 1);

  // cerrada la pantallita, el banner queda de recordatorio
  ok('banner: sigue existiendo como recordatorio después del modal',
    /data-testid="banner-actualizacion"/.test(bnS) && /data-testid="boton-descargar-actualizacion"/.test(bnS));

  // tocar afuera NO te encierra: se cierra y seguís trabajando
  // (FASE BP: solo mientras DESCARGA se protege, para no perder el progreso)
  ok('modal: tocar afuera lo cierra — y mientras descarga protege el progreso',
    /estado !== 'descargando'/.test(bnS) && /stopPropagation/.test(bnS));

  // Ajustes cuenta la novedad
  ok('Ajustes: la sección menciona la pantallita', /pantallita/.test(ajS));

  // ⬇️ FASE BP: LA DESCARGA SE VE (barra + MB + estados)
  ok('FASE BP: barra de progreso con porcentaje y MB',
    /data-testid="barra-progreso-actualizacion"/.test(bnS) && /data-testid="porcentaje-actualizacion"/.test(bnS) && /data-testid="texto-progreso-actualizacion"/.test(bnS));
  ok('FASE BP: se puede cancelar la descarga (abort)',
    /data-testid="boton-cancelar-descarga"/.test(bnS) && /abort\(\)/.test(bnS));
  ok('FASE BP: estado listo → pasos para instalar ENCIMA (Documentos)',
    /data-testid="estado-listo"/.test(bnS) && /Documentos/.test(bnS) && /ENCIMA/.test(bnS));
  ok('FASE BP: error → Reintentar + respaldo por el navegador',
    /data-testid="estado-error"/.test(bnS) && /data-testid="boton-reintentar-descarga"/.test(bnS) && /abrirDescargaApk\(info\.urlApk\)/.test(bnS));
  ok('FASE BP: el botón del banner abre la pantallita (misma experiencia)',
    /data-testid="boton-descargar-actualizacion"/.test(bnS) && /onClick=\{\(\) => setPantallitaAbierta\(true\)\}/.test(bnS));
  ok('FASE BP: Ajustes abre la misma pantallita (evento rt-abrir-actualizacion)',
    /rt-abrir-actualizacion/.test(bnS) && /rt-abrir-actualizacion/.test(ajS));
  ok('FASE BP: descarga NATIVA (Filesystem.downloadFile) directo a Documentos',
    /descargarApkConProgreso\(info,/.test(bnS) && leer('src/services/actualizacion.ts').includes('Filesystem.downloadFile'));
}

console.log(`\n═══ FASE BN+BO: ${pass} ✓ · ${fail} ✗ ═══`);
process.exit(fail > 0 ? 1 : 0);
