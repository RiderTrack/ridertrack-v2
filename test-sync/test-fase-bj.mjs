// ═══════════════════════════════════════════════════════════
// 💜 TEST FASE BJ — v0.11.36 (EL COMPROBANTE DE YAPE VA AL
// YAPE DE LA EMPRESA)
// Reporte de Rudy (28-nov): «está calculando bien lo que es
// indriver, me yapea a mi cuenta personal; pero cuando pongo lo
// que es la empresa — mi primer pedido salió 60 soles — va a mi
// cuenta personal y no al de la empresa que está en 0.00. Hay
// dos secciones: mi yape (donde anoto inDriver y lo mío) y el
// yape de la empresa (los pedidos de los clientes), pero los
// pedidos me los está sumando a mi yape personal.»
// Corre con: node test-sync/test-fase-bj.mjs
//   G0. yapeCore puro: planPagoTrabajo REGRESIÓN intacta
//       (yape-plin→empresa · yape-rudy→personal+origen · otro
//       método→retira) — el bug NO estaba en el plan
//   G1. servicio sincronizarPagoTrabajo AHORA DEVUELVE el chape
//       creado (cuenta + monto + nota) para el toast: empresa /
//       personal / null cuando no anota (efectivo, retira)
//   G2. contrato de fuente: RutaView mapea el comprobante
//       'yape' → 'yape-plin' (antes 'yape-rudy' = el BUG); el
//       QR sigue marcando yape-plin; useClientes dispara
//       rt-yape-trabajo con el chape; App.tsx lo escucha y
//       toastea 🏢 empresa / 💜 personal
//   G3. versiones 0.11.36
// ═══════════════════════════════════════════════════════════
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
import { readFileSync } from 'node:fs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require2 = createRequire(path.join(REPO, 'package.json'));
const esbuild = require2('esbuild');

const STUB_FS = path.join(REPO, 'test-sync', 'stub-firestore.cjs');
const STUB_DB = path.join(REPO, 'test-sync', 'stub-db.cjs');
const OUT_YAPE = path.join(REPO, 'test-sync', 'yape-bj.compilado.cjs');
const OUT_CORE = path.join(REPO, 'test-sync', 'yapeCore-bj.compilado.cjs');

const stubPlugin = {
  name: 'stubs-fase-bj',
  setup(build) {
    build.onResolve({ filter: /^firebase\/firestore$/ }, () => ({ path: STUB_FS }));
    build.onResolve({ filter: /^\.\/firebase$/ }, (a) => ({ path: STUB_DB }));
  },
};

await esbuild.build({
  entryPoints: [path.join(REPO, 'src/services/yape.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: OUT_YAPE,
  plugins: [stubPlugin],
  logLevel: 'silent',
});
await esbuild.build({
  entryPoints: [path.join(REPO, 'src/utils/yapeCore.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: OUT_CORE,
  logLevel: 'silent',
});
console.log('✓ yape.ts y yapeCore.ts reales compilados con stubs');

// ── globals de navegador (mismo patrón test-fase-bi) ──
const lsMap = new Map();
globalThis.localStorage = {
  getItem: k => (lsMap.has(k) ? lsMap.get(k) : null),
  setItem: (k, v) => lsMap.set(k, String(v)),
  removeItem: k => lsMap.delete(k),
};
const eventos = [];
globalThis.CustomEvent = class {
  constructor(type, params) { this.type = type; this.detail = params?.detail; }
};
globalThis.window = {
  dispatchEvent: (e) => { eventos.push(e.type); return true; },
};

const requireLocal = createRequire(import.meta.url);
const yape = requireLocal(OUT_YAPE);
const core = requireLocal(OUT_CORE);
const { arrancarYape, snapshotYape, aplicarChapeSync, sincronizarPagoTrabajo } = yape;
const T = globalThis.__SYNC_TEST__;

const esperarTick = () => new Promise(r => setTimeout(r, 30));
let pass = 0, fail = 0;
const ok = (nombre, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${nombre}`); }
  else { fail++; console.log(`  ✗ ${nombre} ${extra}`); }
};

const f = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
const HOY = f(0);
const resetTest = () => { T.snapActual = null; T.setDocCalls = []; T.setDocImpl = null; eventos.length = 0; };

// ══ G0. yapeCore puro — REGRESIÓN: el plan sigue igual ══
console.log('\n▶ G0 — planPagoTrabajo intacto (el bug NO estaba en el plan)');
{
  const { planPagoTrabajo, planViajeIndriver } = core;

  // el pedido de 60 de Rudy, pagado con el Yape de la empresa
  const pEmp = planPagoTrabajo({ clienteId: 11, nombre: 'Cliente 60', monto: 60, st: 'yape-plin', fecha: HOY });
  ok('yape-plin 60 → chape EMPRESA (el pedido de Rudy de hoy)',
    pEmp.crear?.cuenta === 'empresa' && pEmp.crear?.monto === 60);
  ok('…nota «Cliente Cliente 60 — pagó productos»', pEmp.crear?.nota === 'Cliente Cliente 60 — pagó productos');

  // te yapearon directo → personal
  const pRudy = planPagoTrabajo({ clienteId: 12, nombre: 'Juan', monto: 25.5, st: 'yape-rudy', fecha: HOY });
  ok('yape-rudy → chape PERSONAL + origen empresa (sigue igual)',
    pRudy.crear?.cuenta === 'personal' && pRudy.crear?.origen === 'empresa' && pRudy.crear?.monto === 25.5);

  // cualquier otro método → retira
  const pEfe = planPagoTrabajo({ clienteId: 12, nombre: 'Juan', monto: 25.5, st: 'efectivo', fecha: HOY });
  ok('efectivo → no crea, retira los dos ids por si estaban',
    !pEfe.crear && pEfe.borrarIds?.length === 2);

  // el viaje inDrive sigue yapeando al personal (REGRESIÓN)
  const pV = planViajeIndriver({ id: 'v1', fecha: HOY, entregado: true, tarifa: 9, comision: 1.34, neto: 7.66, cliente: 'Ana' }, 'entero');
  ok('inDrive entregado → sigue en tu Yape personal (intacto)',
    pV.crear?.cuenta === 'personal' && pV.crear?.origen === 'indriver' && pV.crear?.monto === 9);
}

// ══ G1. servicio — sincronizarPagoTrabajo DEVUELVE el chape ══
console.log('\n▶ G1 — sincronizarPagoTrabajo devuelve el chape (para el toast A DÓNDE fue)');
{
  resetTest();
  arrancarYape('bj1');
  await esperarTick();

  // el pedido de 60 con el Yape de la empresa → devuelve el chape EMPRESA
  const r60 = await sincronizarPagoTrabajo('bj1', { clienteId: 11, nombre: 'Cliente 60', monto: 60, st: 'yape-plin' });
  await esperarTick();
  ok('devuelve el chape: cuenta empresa + monto 60',
    r60?.cuenta === 'empresa' && r60?.monto === 60);
  ok('…con la nota «Cliente Cliente 60 — pagó productos»',
    r60?.nota === 'Cliente Cliente 60 — pagó productos');
  let s = core.saldosYape(snapshotYape().movs);
  ok('el saldo empresa subió a 60 (el caso de hoy de Rudy)',
    Math.abs(s.empresa - 60) < 0.001 && Math.abs(s.personal) < 0.001);

  // corregir el monto → devuelve el chape ACTUALIZADO
  const r80 = await sincronizarPagoTrabajo('bj1', { clienteId: 11, nombre: 'Cliente 60', monto: 80, st: 'yape-plin' });
  await esperarTick();
  ok('corregir 60→80 → devuelve el chape reemplazado (80, no suma)',
    r80?.cuenta === 'empresa' && r80?.monto === 80);
  s = core.saldosYape(snapshotYape().movs);
  ok('saldo empresa 80 exacto (un solo chape)', Math.abs(s.empresa - 80) < 0.001);

  // yape directo → devuelve el chape PERSONAL
  const rRudy = await sincronizarPagoTrabajo('bj1', { clienteId: 12, nombre: 'Juan', monto: 25.5, st: 'yape-rudy' });
  await esperarTick();
  ok('yape directo → devuelve chape personal + origen empresa',
    rRudy?.cuenta === 'personal' && rRudy?.origen === 'empresa' && rRudy?.monto === 25.5);

  // efectivo → null (nada que toastear)
  const rEfe = await sincronizarPagoTrabajo('bj1', { clienteId: 12, nombre: 'Juan', monto: 25.5, st: 'efectivo' });
  await esperarTick();
  ok('efectivo → null (no hay toast que mostrar)', rEfe === null);

  // pendiente / fallido → null
  const rPend = await sincronizarPagoTrabajo('bj1', { clienteId: 13, nombre: 'Ana', monto: 40, st: 'pendiente' });
  ok('pendiente → null (no anota)', rPend === null);

  // monto 0 → null
  const r0 = await sincronizarPagoTrabajo('bj1', { clienteId: 14, nombre: 'Ana', monto: 0, st: 'yape-plin' });
  ok('monto 0 → null (no crea chape vacío)', r0 === null);

  // sin duplicar jamás (id fijo)
  await sincronizarPagoTrabajo('bj1', { clienteId: 11, nombre: 'Cliente 60', monto: 80, st: 'yape-plin' });
  await esperarTick();
  const nChapes = snapshotYape().movs.filter(m => m.id.startsWith('ytrab_') && m.id.endsWith('_11')).length;
  ok('re-marcar idéntico → sigue UN chape (jamás duplica)', nChapes === 1);

  // error de nube → el chape IGUAL vuelve (quedó anotado en el
  // teléfono, guardarRemoto no revienta — el toast es honesto y
  // la nube se actualiza cuando vuelve la señal)
  T.setDocImpl = () => { throw new Error('nube caída'); };
  const rErr = await sincronizarPagoTrabajo('bj1', { clienteId: 15, nombre: 'Ana', monto: 30, st: 'yape-plin' });
  ok('nube caída → el chape vuelve igual (anotado en el teléfono, toast honesto)',
    rErr?.cuenta === 'empresa' && rErr?.monto === 30);
  T.setDocImpl = null;
}

// ══ G2. contrato de fuente — los 4 parches ══
console.log('\n▶ G2 — contrato de fuente: comprobante→empresa + toast A DÓNDE fue');
{
  const leer = (p) => readFileSync(path.join(REPO, p), 'utf8');
  const ruta = leer('src/components/RutaView.tsx');
  const hook = leer('src/hooks/useClientes.ts');
  const app = leer('src/App.tsx');

  // EL BUG: el comprobante con método Yape ya NO marca yape-rudy
  const mapa = "const estadoMap: Record<string, string> = { yape: 'yape-plin', plin: 'yape-plin', efectivo: 'efectivo', transferencia: 'transferencia', pos: 'pos', mixto: 'mixto' };";
  ok('RutaView: el comprobante Yape → yape-plin (el Yape de la EMPRESA)', ruta.includes(mapa));
  ok('RutaView: ya NO existe el mapeo yape→yape-rudy del comprobante',
    !/estadoMap[^;]*\{[^}]*yape: 'yape-rudy'/.test(ruta));
  ok('RutaView: el comentario FASE BJ explica el caso de los 60',
    ruta.includes('FASE BJ') && ruta.includes('Yape de la EMPRESA'));

  // el QR sigue marcando yape-plin (REGRESIÓN)
  ok('RutaView: el QR del cliente sigue marcando yape-plin (intacto)',
    /cambiarEstado\(live\.id, 'yape-plin'\)/.test(ruta));

  // el toast: useClientes dispara el evento con el chape
  ok('useClientes: dispara rt-yape-trabajo con el chape que volvió',
    hook.includes("rt-yape-trabajo") && hook.includes('detail: { cuenta: mov.cuenta, monto: mov.monto, nombre: previa.nombre }'));
  ok('useClientes: solo toastea si mov existe (nada que anotar → silencio)',
    /\.then\(mov => \{\s*\n\s*if \(!mov\) return;/.test(hook));

  // App.tsx escucha y toastea los DOS destinos
  ok('App.tsx: escucha rt-yape-trabajo',
    app.includes("window.addEventListener('rt-yape-trabajo', alYape)"));
  ok('App.tsx: toast 🏢 «Anotado en el Yape de la empresa»',
    app.includes("'🏪 Anotado en el Yape de la empresa'"));
  ok('App.tsx: toast 💜 «Anotado en tu Yape personal» (te yapeó directo)',
    app.includes("'💜 Anotado en tu Yape personal'") && app.includes('te yapeó directo (tu trabajo)'));
  ok('App.tsx: el toast dice el monto con S/ y 2 decimales',
    /S\/ \$\{monto\.toFixed\(2\)\}/.test(app));

  // el botón Yape Rudy y el botón Yape/Plin siguen IGUAL (no se tocó la grilla)
  ok('RutaView: la grilla de pagos sigue igual (Yape Rudy / Yape/Plin intactos)',
    ruta.includes("['yape-rudy', '📲', 'Yape Rudy']") && ruta.includes("['yape-plin', '📲', 'Yape/Plin']"));
}

// ══ G3. versiones ══
console.log('\n▶ G3 — versiones');
{
  const leer = (p) => readFileSync(path.join(REPO, p), 'utf8');
  const pkg = leer('package.json');
  const aj = leer('src/drivertrack/components/AjustesView.tsx');
  ok('package.json → 0.11.36', pkg.includes('"version": "0.11.36"'));
  ok('AjustesView → v0.11.36 + FASE BJ en el changelog',
    aj.includes('v0.11.36') && aj.includes('FASE BJ') && aj.includes('comprobante'));
}

console.log(`\n${'═'.repeat(52)}`);
console.log(`💜 FASE BJ: ${pass} ✓ · ${fail} ✗`);
console.log('═'.repeat(52));
if (fail > 0) { console.log('❌ HAY FALLOS — NO entregar'); process.exit(1); }
console.log('✅ TODO BIEN — listo para el build');
