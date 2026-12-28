// ═══════════════════════════════════════════════════════════
// 💜 TEST FASE BJ — v0.11.36 (EL COMPROBANTE DE YAPE VA AL
// YAPE DE LA EMPRESA) — re-ancorado a ⬇️ FASE BP (v0.14.0)
// Reporte de Rudy (28-nov): «está calculando bien lo que es
// indriver, me yapea a mi cuenta personal; pero cuando pongo lo
// que es la empresa — mi primer pedido salió 60 soles — va a mi
// cuenta personal y no al de la empresa que está en 0.00. Hay
// dos secciones: mi yape (donde anoto inDrive y lo mío) y el
// yape de la empresa (los pedidos de los clientes), pero los
// pedidos me los está sumando a mi yape personal.»
// Corre con: node test-sync/test-fase-bj.mjs
//   G0. yapeCore puro: 💜 FASE BK — yape-rudy → chape EMPRESA
//       («pagó productos (Yape Rudy)») · yape-plin → NO crea
//       NADA (se paga directo a las cuentas de la empresa)
//   G1. servicio sincronizarPagoTrabajo DEVUELVE el chape
//       creado (cuenta + monto + nota) para el toast: empresa /
//       null cuando no anota (efectivo, yape-plin, retira)
//   G2. contrato de fuente: RutaView mapea el comprobante
//       'yape-rudy' → 'yape-rudy' y 'yape' → 'yape-plin'; el QR
//       diferencia el QR de la EMPRESA (yape-plin) del tuyo
//       (yape-rudy); useClientes dispara rt-yape-trabajo con el
//       chape; App.tsx lo escucha y toastea 🏢 empresa
//   G3. versiones 0.12.0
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
  plugins: [stubPlugin],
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

// ══ G0. yapeCore puro — la ruta FASE BK ══
console.log('\n▶ G0 — planPagoTrabajo (💜 FASE BK: Yape Rudy → empresa · Yape/Plin → nada)');
{
  const { planPagoTrabajo, planViajeIndriver } = core;

  // el pedido de 60 de Rudy, marcado YAPE RUDY (su Yape de cobros
  // de clientes) → chape en el Yape de la EMPRESA
  const pRudy = planPagoTrabajo({ clienteId: 11, nombre: 'Cliente 60', monto: 60, st: 'yape-rudy', fecha: HOY });
  ok('yape-rudy 60 → chape EMPRESA (el pedido de Rudy de hoy)',
    pRudy.crear?.cuenta === 'empresa' && pRudy.crear?.monto === 60);
  ok('…nota «Cliente Cliente 60 — pagó productos (Yape Rudy)»',
    pRudy.crear?.nota === 'Cliente Cliente 60 — pagó productos (Yape Rudy)');

  // yape-plin (el cliente le pagó a las CUENTAS de la empresa) →
  // NADA se anota (plata que no es tuya)
  const pEmp = planPagoTrabajo({ clienteId: 11, nombre: 'Cliente 60', monto: 60, st: 'yape-plin', fecha: HOY });
  ok('yape-plin 60 → NO crea nada (se pagó directo a la empresa)',
    !pEmp.crear && pEmp.borrarIds?.length === 2);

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

  // 💜 FASE BK: el pedido de 60 marcado YAPE RUDY (tu Yape de
  // cobros de clientes) → devuelve el chape EMPRESA
  const r60 = await sincronizarPagoTrabajo('bj1', { clienteId: 11, nombre: 'Cliente 60', monto: 60, st: 'yape-rudy' });
  await esperarTick();
  ok('devuelve el chape: cuenta empresa + monto 60',
    r60?.cuenta === 'empresa' && r60?.monto === 60);
  ok('…con la nota «Cliente Cliente 60 — pagó productos (Yape Rudy)»',
    r60?.nota === 'Cliente Cliente 60 — pagó productos (Yape Rudy)');
  let s = core.saldosYape(snapshotYape().movs);
  ok('el saldo empresa subió a 60 (el caso de hoy de Rudy)',
    Math.abs(s.empresa - 60) < 0.001 && Math.abs(s.personal) < 0.001);

  // corregir el monto → devuelve el chape ACTUALIZADO
  const r80 = await sincronizarPagoTrabajo('bj1', { clienteId: 11, nombre: 'Cliente 60', monto: 80, st: 'yape-rudy' });
  await esperarTick();
  ok('corregir 60→80 → devuelve el chape reemplazado (80, no suma)',
    r80?.cuenta === 'empresa' && r80?.monto === 80);
  s = core.saldosYape(snapshotYape().movs);
  ok('saldo empresa 80 exacto (un solo chape)', Math.abs(s.empresa - 80) < 0.001);

  // 💜 FASE BK: yape-plin (pagó directo a las cuentas de la
  // empresa — plata que no es tuya) → null, nada que toastear
  const rPlin = await sincronizarPagoTrabajo('bj1', { clienteId: 12, nombre: 'Juan', monto: 25.5, st: 'yape-plin' });
  await esperarTick();
  ok('yape-plin → null (NO se anota: la plata no pasó por tus Yapes)', rPlin === null);
  let s2 = core.saldosYape(snapshotYape().movs);
  ok('saldos intactos tras el yape-plin (empresa 80 · personal 0)',
    Math.abs(s2.empresa - 80) < 0.001 && Math.abs(s2.personal) < 0.001);

  // efectivo → null (nada que toastear)
  const rEfe = await sincronizarPagoTrabajo('bj1', { clienteId: 12, nombre: 'Juan', monto: 25.5, st: 'efectivo' });
  await esperarTick();
  ok('efectivo → null (no hay toast que mostrar)', rEfe === null);

  // pendiente / fallido → null
  const rPend = await sincronizarPagoTrabajo('bj1', { clienteId: 13, nombre: 'Ana', monto: 40, st: 'pendiente' });
  ok('pendiente → null (no anota)', rPend === null);

  // monto 0 → null
  const r0 = await sincronizarPagoTrabajo('bj1', { clienteId: 14, nombre: 'Ana', monto: 0, st: 'yape-rudy' });
  ok('monto 0 → null (no crea chape vacío)', r0 === null);

  // sin duplicar jamás (id fijo)
  await sincronizarPagoTrabajo('bj1', { clienteId: 11, nombre: 'Cliente 60', monto: 80, st: 'yape-rudy' });
  await esperarTick();
  const nChapes = snapshotYape().movs.filter(m => m.id.startsWith('yrudy_') && m.id.endsWith('_11')).length;
  ok('re-marcar idéntico → sigue UN chape (jamás duplica)', nChapes === 1);

  // error de nube → el chape IGUAL vuelve (quedó anotado en el
  // teléfono, guardarRemoto no revienta — el toast es honesto y
  // la nube se actualiza cuando vuelve la señal)
  T.setDocImpl = () => { throw new Error('nube caída'); };
  const rErr = await sincronizarPagoTrabajo('bj1', { clienteId: 15, nombre: 'Ana', monto: 30, st: 'yape-rudy' });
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

  // EL MAPA del comprobante: 💜 FASE BK — el Yape genérico del
  // comprobante es el que le paga a las CUENTAS de la empresa →
  // yape-plin (que ya NO se anota en ningún Yape); y la opción
  // NUEVA yape-rudy marca 'yape-rudy' (→ Yape de la empresa)
  const mapa = "const estadoMap: Record<string, string> = { 'yape-rudy': 'yape-rudy', yape: 'yape-plin', plin: 'yape-plin', efectivo: 'efectivo', transferencia: 'transferencia', pos: 'pos', mixto: 'mixto' };";
  ok('RutaView: el comprobante Yape Rudy → yape-rudy (tu Yape de cobros)',
    ruta.includes(mapa));
  ok('RutaView: el comprobante Yape/Plin genérico → yape-plin (cuentas de la empresa)',
    ruta.includes("yape: 'yape-plin'"));
  ok('RutaView: ya NO existe el mapeo yape→yape-rudy del comprobante',
    !/estadoMap[^;]*\{[^}]*yape: 'yape-rudy'/.test(ruta));
  ok('RutaView: el selector del comprobante tiene la opción 💜 Yape Rudy',
    ruta.includes("['yape-rudy', '💜', 'Yape Rudy']"));

  // 💜 FASE BK: el QR diferencia TU QR de cobros del de la EMPRESA
  ok('RutaView: el QR marca yape-plin SOLO si es el QR de la EMPRESA · tu QR de cobros → yape-rudy',
    /cambiarEstado\(live\.id, esEmpresa \? 'yape-plin' : 'yape-rudy'\)/.test(ruta));

  // el toast: useClientes dispara el evento con el chape
  ok('useClientes: dispara rt-yape-trabajo con el chape que volvió',
    hook.includes("rt-yape-trabajo") && hook.includes('detail: { cuenta: mov.cuenta, monto: mov.monto, nombre: previa.nombre }'));
  ok('useClientes: solo toastea si mov existe (nada que anotar → silencio)',
    /\.then\(mov => \{\s*\n\s*if \(!mov\) return;/.test(hook));

  // App.tsx escucha y toastea a dónde fue
  ok('App.tsx: escucha rt-yape-trabajo',
    app.includes("window.addEventListener('rt-yape-trabajo', alYape)"));
  ok('App.tsx: toast 🏢 «Anotado en el Yape de la empresa»',
    app.includes("'🏪 Anotado en el Yape de la empresa'"));
  ok('App.tsx: el toast de empresa dice «pagó con Yape Rudy» (FASE BK)',
    app.includes('pagó con Yape Rudy'));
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
  ok('package.json → 0.14.0', pkg.includes('"version": "0.14.0"'));
  ok('AjustesView → v0.14.0 + FASE BL en el changelog',
    aj.includes('v0.14.0') && aj.includes('FASE BL') && aj.includes('Yape Rudy'));
}

console.log(`\n${'═'.repeat(52)}`);
console.log(`💜 FASE BJ: ${pass} ✓ · ${fail} ✗`);
console.log('═'.repeat(52));
if (fail > 0) { console.log('❌ HAY FALLOS — NO entregar'); process.exit(1); }
console.log('✅ TODO BIEN — listo para el build');
