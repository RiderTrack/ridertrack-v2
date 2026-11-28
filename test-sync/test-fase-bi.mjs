// ═══════════════════════════════════════════════════════════
// 💜 TEST FASE BI — v0.11.35 (TODO SE ANOTA SOLO)
// Reporte de Rudy (28-nov): «cuando escaneo la foto en inDrive y
// marco YA ENTREGADO, que el saldo o lo que gané de ese viaje se
// sincronice con mi cuenta yape personal y que abajo en la
// historia salga "pagado por indriver" — y yo escoger si es CON
// COMISIÓN o SIN COMISIÓN. Igual los pagos de la empresa: el
// cliente me pagó 69.0, que vaya directo al yape de la empresa,
// igualito como la app de trabajo calcula solita.»
// Corre con: node test-sync/test-fase-bi.mjs
//   G0. yapeCore puro: planPagoTrabajo (💜 FASE BK: yape-rudy→
//       empresa · yape-plin/POS/transf.→NADA · otro método→retira) con ids
//       FIJOS por día; planViajeIndriver (entero/neto/off/
//       desmarcado/cancelado); modoYapeViajesDe; fechaLimaHoy
//   G1. servicio aplicarChapeSync: crea sin duplicar, corregir
//       monto REEMPLAZA, cambiar método RETIRA (con tombstone),
//       borrar fantasma no gasta writes, re-marcar idéntico no
//       escribe; el viaje inDrive entra con origen + nota
//       «Pagado por inDriver»; quitar+recrear en el mismo ms
//       NO se mata
//   G2. la nube vieja no resucita lo retirado; los ids fijos
//       pasan el saneo (localStorage/nube)
//   G3. contrato de fuente: useClientes sincroniza el pago,
//       DriverTrackView sincroniza el ✓ entregado + chip 💜,
//       PanelCajaDT también, storage sanea yapeViajes
//   G4. versiones 0.11.35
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
const OUT_YAPE = path.join(REPO, 'test-sync', 'yape-bi.compilado.cjs');
const OUT_CORE = path.join(REPO, 'test-sync', 'yapeCore-bi.compilado.cjs');

const stubPlugin = {
  name: 'stubs-fase-bi',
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

// ── globals de navegador (mismo patrón test-fase-bg/bh) ──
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
const HOY = f(0), AYER = f(-1);
const docYape = (yapeObj) => ({ exists: () => true, data: () => ({ yape: yapeObj }) });
const resetTest = () => { T.snapActual = null; T.setDocCalls = []; T.setDocImpl = null; eventos.length = 0; };

// ══ G0. yapeCore puro — los planes ══
console.log('\n▶ G0 — planes puros: pago del trabajo y viaje de inDrive');
{
  const {
    planPagoTrabajo, planViajeIndriver, modoYapeViajesDe, MODO_YAPE_VIAJES_DEF,
    idSyncPagoEmpresa, idSyncPagoRudy, idSyncViajeIndriver, fechaLimaHoy,
  } = core;

  // ── el pago del trabajo ──
  // 💜 FASE BK (aclaración de Rudy 29-nov, ruta corregida): el botón
  // YAPE RUDY es su OTRO Yape, el exclusivo de los cobros de clientes
  // («yo separo la plata de los clientes en un yape») → el chape entra
  // al Yape de la EMPRESA de la sección Yape; el Yape/Plin de la
  // grilla se paga DIRECTO en las cuentas de la empresa — plata que
  // NO es tuya → NO se anota en ningún Yape.
  const p69 = planPagoTrabajo({ clienteId: 7, nombre: 'María', monto: 69.0, st: 'yape-rudy', fecha: HOY });
  ok('yape-rudy 69 → chape EMPRESA (el Yape de los cobros de clientes)',
    p69.crear?.cuenta === 'empresa' && p69.crear?.monto === 69);
  ok('yape-rudy: nota «Cliente María — pagó productos (Yape Rudy)»',
    p69.crear?.nota === 'Cliente María — pagó productos (Yape Rudy)');
  ok('yape-rudy: SIN origen (los chapes de empresa no llevan origen)',
    p69.crear?.origen === undefined);
  ok('yape-rudy: retira el chape de empresa viejo por si estaba',
    p69.borrarIds.includes(idSyncPagoEmpresa(HOY, 7)) && p69.borrarIds.length === 1);

  // yape-rudy con monto 0 (no cobraba nada) → no crea
  const p0 = planPagoTrabajo({ clienteId: 8, monto: 0, st: 'yape-rudy', fecha: HOY });
  ok('yape-rudy monto 0 → no crea nada (pero retira lo viejo)',
    !p0.crear && p0.borrarIds.includes(idSyncPagoEmpresa(HOY, 8)));

  // yape-plin / POS / transf. / J.Smith → plata de la EMPRESA, no tuya
  const pl = planPagoTrabajo({ clienteId: 90, nombre: 'Rosa', monto: 69, st: 'yape-plin', fecha: HOY });
  ok('yape-plin 69 → NO crea NADA (se paga directo en las cuentas de la empresa — no es plata tuya)',
    !pl.crear && pl.borrarIds.length === 2 &&
      pl.borrarIds.includes(idSyncPagoEmpresa(HOY, 90)) && pl.borrarIds.includes(idSyncPagoRudy(HOY, 90)));

  // cualquier otro método (efectivo, pendiente, fallido…) → retira todo
  for (const st of ['efectivo', 'pendiente', 'fallida', 'rechazado', 'empresa', 'pos', 'cambio', 'mixto', 'yape-efectivo']) {
    const px = planPagoTrabajo({ clienteId: 10, monto: 50, st, fecha: HOY });
    if (!(!px.crear && px.borrarIds.length === 2 &&
        px.borrarIds.includes(idSyncPagoEmpresa(HOY, 10)) && px.borrarIds.includes(idSyncPagoRudy(HOY, 10)))) {
      ok(`método ${st} → retira ambos chapes`, false, JSON.stringify(px));
    }
  }
  ok('cualquier OTRO método (efectivo/pendiente/POS/transf./J.Smith…) → retira ambos, no crea',
    ['efectivo', 'pendiente', 'fallida', 'rechazado', 'empresa', 'pos', 'transferencia', 'jose-smith', 'pago-link', 'cambio', 'mixto', 'yape-efectivo', 'yape-plin']
      .every(st => {
        const px = planPagoTrabajo({ clienteId: 10, monto: 50, st, fecha: HOY });
        return !px.crear && px.borrarIds.length === 2;
      }));

  // ids por DÍA: el mismo cliente mañana es OTRO chape (nunca se pisan)
  ok('ids con fecha: el mismo cliente en otro día NO se pisa',
    idSyncPagoEmpresa(HOY, 7) !== idSyncPagoEmpresa(AYER, 7) &&
    idSyncPagoRudy(HOY, 7) !== idSyncPagoRudy(AYER, 7) &&
    idSyncViajeIndriver(HOY, 'v1') !== idSyncViajeIndriver(AYER, 'v1'));
  ok('fecha rara → id sin fecha (no explota)',
    idSyncPagoEmpresa('', 7) === 'ytrab_7' && idSyncViajeIndriver('basura', 'v1') === 'yind_v1');

  // ── el viaje de inDrive ──
  const viaje = { id: 'v123', fecha: HOY, entregado: true, tarifa: 9, comision: 1.34, neto: 7.66, cliente: 'Ana', zona: 'San Juan' };
  // default ENTERO: lo que pagó el cliente (sin descontar comisión)
  const vEntero = planViajeIndriver(viaje, undefined);
  ok('viaje entregado, default → ENTERO (lo que pagó el cliente)',
    vEntero.crear?.monto === 9 && vEntero.crear?.cuenta === 'personal');
  ok('…con origen inDriver y nota «Pagado por inDriver · Ana · San Juan»',
    vEntero.crear?.origen === 'indriver' && vEntero.crear?.nota === 'Pagado por inDriver · Ana · San Juan');
  ok('entero explícito = mismo resultado', planViajeIndriver(viaje, 'entero').crear?.monto === 9);
  ok('NETO (menos la comisión de inDrive) → 7.66', planViajeIndriver(viaje, 'neto').crear?.monto === 7.66);

  // sin campo neto → tarifa − comisión
  const vSinNeto = { ...viaje, neto: 0 };
  ok('sin neto guardado → tarifa − comisión (7.66)',
    planViajeIndriver(vSinNeto, 'neto').crear?.monto === 7.66);

  // off / desmarcado / cancelado / sin tarifa → RETIRA
  ok('modo off → retira (no crea)', (() => { const p = planViajeIndriver(viaje, 'off'); return !p.crear && p.borrarIds.length === 1; })());
  ok('desmarcado → retira', (() => { const p = planViajeIndriver({ ...viaje, entregado: false }, 'entero'); return !p.crear && p.borrarIds.length === 1; })());
  ok('cancelado (FASE AT) → retira (no pagó nada)', (() => { const p = planViajeIndriver({ ...viaje, canceladoPor: 'cliente' }, 'entero'); return !p.crear && p.borrarIds.length === 1; })());
  ok('tarifa 0 → no crea', (() => { const p = planViajeIndriver({ ...viaje, tarifa: 0, neto: 0, comision: 0 }, 'entero'); return !p.crear; })());

  // saneo del modo
  ok('modoYapeViajesDe: basura → entero · neto → neto · off → off',
    modoYapeViajesDe('cualquiercosa') === 'entero' && modoYapeViajesDe(undefined) === MODO_YAPE_VIAJES_DEF &&
    modoYapeViajesDe('neto') === 'neto' && modoYapeViajesDe('off') === 'off');

  // fecha Lima
  ok('fechaLimaHoy: YYYY-MM-DD (America/Lima)', /^\d{4}-\d{2}-\d{2}$/.test(fechaLimaHoy()));

  // nota larguísima → recortada a 80
  const clienteLargo = 'X'.repeat(120);
  const pLargo = planViajeIndriver({ ...viaje, cliente: clienteLargo, zona: 'z'.repeat(120) }, 'entero');
  ok('nota recortada a 80 caracteres', pLargo.crear?.nota?.length === 80);
}

// ══ G1. servicio: aplicarChapeSync — crea sin duplicar, corrige, retira ══
console.log('\n▶ G1 — aplicarChapeSync: el pago de 69 entra SOLO al Yape de la empresa');
{
  resetTest();
  arrancarYape('bi1');
  await esperarTick();

  // 💜 FASE BK: el cliente paga 69 con YAPE RUDY (tu Yape de cobros
  // de clientes — el ejemplo de Rudy) → entra al Yape de la EMPRESA
  await sincronizarPagoTrabajo('bi1', { clienteId: 7, nombre: 'María', monto: 69.0, st: 'yape-rudy' });
  await esperarTick();
  let movs = snapshotYape().movs;
  const chape = movs.find(m => m.id.startsWith('yrudy_') && m.id.endsWith('_7'));
  ok('el chape nace con id fijo yrudy_…_7', !!chape && chape.tipo === 'chape' && chape.cuenta === 'empresa');
  ok('monto 69 y nota «Cliente María — pagó productos (Yape Rudy)»',
    chape?.monto === 69 && chape?.nota === 'Cliente María — pagó productos (Yape Rudy)');
  let s = core.saldosYape(movs);
  ok('saldo EMPRESA +69 · personal 0 (la plata de los productos es de ellos)',
    Math.abs(s.empresa - 69) < 0.001 && Math.abs(s.personal) < 0.001);
  ok('subió a usuarios/{uid}.yape', T.setDocCalls.length >= 1 && !!T.setDocCalls[T.setDocCalls.length - 1].yape);

  // re-marcar LO MISMO → NO duplica y NO gasta otro write
  const writesAntes = T.setDocCalls.length;
  await sincronizarPagoTrabajo('bi1', { clienteId: 7, nombre: 'María', monto: 69.0, st: 'yape-rudy' });
  await esperarTick();
  movs = snapshotYape().movs;
  ok('re-marcar idéntico: SIGUE siendo UN solo chape (id fijo, jamás duplica)',
    movs.filter(m => m.id.startsWith('yrudy_') && m.id.endsWith('_7')).length === 1);
  ok('re-marcar idéntico: cero writes extra (la nube no se gasta)',
    T.setDocCalls.length === writesAntes);

  // corregir el monto 69 → 80 → REEMPLAZA (no suma)
  await sincronizarPagoTrabajo('bi1', { clienteId: 7, nombre: 'María', monto: 80, st: 'yape-rudy' });
  await esperarTick();
  movs = snapshotYape().movs;
  const corregido = movs.filter(m => m.id.startsWith('yrudy_') && m.id.endsWith('_7'));
  ok('corregir el monto → REEMPLAZA (1 chape, 80, no 69+80)',
    corregido.length === 1 && corregido[0].monto === 80);
  s = core.saldosYape(movs);
  ok('saldo empresa 80 exacto (sin dobles cuentas)', Math.abs(s.empresa - 80) < 0.001);

  // cambiar el método a EFECTIVO → la plata fantasma se retira
  await sincronizarPagoTrabajo('bi1', { clienteId: 7, nombre: 'María', monto: 80, st: 'efectivo' });
  await esperarTick();
  movs = snapshotYape().movs;
  ok('cambiar a efectivo → el chape se RETIRA',
    !movs.some(m => m.id.startsWith('yrudy_') && m.id.endsWith('_7')));
  s = core.saldosYape(movs);
  ok('saldo empresa vuelve a 0 (nada fantasma)', Math.abs(s.empresa) < 0.001);

  // 💜 FASE BK: yape-plin (el cliente le pagó a las CUENTAS de la
  // empresa) → NO se anota en NINGÚN Yape (plata que no es tuya)
  await sincronizarPagoTrabajo('bi1', { clienteId: 9, nombre: 'Juan', monto: 25.5, st: 'yape-plin' });
  await esperarTick();
  movs = snapshotYape().movs;
  ok('yape-plin → NINGÚN chape (la plata fue directo a la empresa)',
    !movs.some(m => (m.id.startsWith('yrudy_') || m.id.startsWith('ytrab_')) && m.id.endsWith('_9')));
  s = core.saldosYape(movs);
  ok('saldos en 0 (la plata nunca pasó por tus Yapes)',
    Math.abs(s.empresa) < 0.001 && Math.abs(s.personal) < 0.001);

  // ── el viaje de inDrive: ✓ entregado → Yape personal «Pagado por inDriver» ──
  const planV = core.planViajeIndriver({ id: 'v123', fecha: HOY, entregado: true, tarifa: 9, comision: 1.34, neto: 7.66, cliente: 'Ana', zona: 'San Juan' }, 'entero');
  const movV = await aplicarChapeSync('bi1', planV);
  await esperarTick();
  ok('viaje entregado → chape «Pagado por inDriver · Ana · San Juan» en tu Yape personal',
    movV?.origen === 'indriver' && movV?.cuenta === 'personal' && movV?.monto === 9 &&
    movV?.nota === 'Pagado por inDriver · Ana · San Juan');
  const r2 = core.resumenYape(snapshotYape().movs, HOY);
  ok('el resumen de HOY lo cuenta como inDriver (9.00)',
    Math.abs(r2.hoyChapesIndriver - 9) < 0.001 && r2.hoyNChapesIndriver === 1);

  // DESMARCAR el viaje → se retira
  await aplicarChapeSync('bi1', core.planViajeIndriver({ id: 'v123', fecha: HOY, entregado: false, tarifa: 9 }, 'entero'));
  await esperarTick();
  ok('desmarcar el viaje → el chape se retira del Yape',
    !snapshotYape().movs.some(m => m.id.startsWith('yind_')));

  // quitar y re-marcar en el MISMO milisegundo → el chape nuevo SOBREVIVE
  await aplicarChapeSync('bi1', core.planViajeIndriver({ id: 'v999', fecha: HOY, entregado: true, tarifa: 12 }, 'entero'));
  await aplicarChapeSync('bi1', core.planViajeIndriver({ id: 'v999', fecha: HOY, entregado: false, tarifa: 12 }, 'entero'));
  await aplicarChapeSync('bi1', core.planViajeIndriver({ id: 'v999', fecha: HOY, entregado: true, tarifa: 12 }, 'entero'));
  await esperarTick();
  const rapidin = snapshotYape().movs.filter(m => m.id.startsWith('yind_') && m.id.includes('v999'));
  ok('quitar y re-marcar al toque → queda UNO (el tombstone no lo mata)',
    rapidin.length === 1 && rapidin[0].monto === 12);

  // borrar un id fantasma (nunca existió) → no write
  const wAntes = T.setDocCalls.length;
  await aplicarChapeSync('bi1', { borrarIds: ['yind_2099-01-01_inexistente'] });
  await esperarTick();
  ok('borrar un id que no existe → cero writes', T.setDocCalls.length === wAntes);
}

// ══ G1-bis. 🩹 regresión E2E: el estado recién nacido ══
console.log('\n▶ G1-bis — Yape recién nacido (sin borrados) + plan con borrarIds VACÍO');
{
  // E2E 28-nov: al marcar el PRIMER viaje entregado sobre un Yape sin
  // movimientos ni tombstones, aplicarChapeSync leía 'movs' de
  // undefined → TypeError → el chape nunca nacía (silencioso).
  resetTest();
  arrancarYape('bi3');
  await esperarTick();
  const planSoloCrear = core.planViajeIndriver(
    { id: 'vFresh', fecha: HOY, entregado: true, tarifa: 12, comision: 1.79, neto: 10.21, cliente: 'Luis' },
    'neto',
  );
  ok('el plan de un viaje entregado no lleva nada que borrar',
    planSoloCrear.borrarIds.length === 0 && !!planSoloCrear.crear);
  const mv = await aplicarChapeSync('bi3', planSoloCrear);
  await esperarTick();
  ok('estado sin borrados + borrarIds vacío → crea SIN explotar (10.21 neto)',
    mv?.monto === 10.21 && snapshotYape().movs.length === 1);
  const s = core.saldosYape(snapshotYape().movs);
  ok('saldo personal 10.21 exacto', Math.abs(s.personal - 10.21) < 0.001);
  // y el retiro sobre ese mismo estado tampoco explota
  await aplicarChapeSync('bi3', { borrarIds: [core.idSyncViajeIndriver(HOY, 'vFresh')] });
  await esperarTick();
  ok('retirar sobre estado sin borrados previos → queda limpio',
    snapshotYape().movs.length === 0 && Math.abs(core.saldosYape(snapshotYape().movs).personal) < 0.001);
}

// ══ G2. la nube vieja NO resucita lo retirado; el saneo respeta los ids ══
console.log('\n▶ G2 — fusión: lo retirado no resucita · los ids fijos sobreviven el saneo');
{
  resetTest();
  arrancarYape('bi2');
  await esperarTick();

  // 💜 FASE BK: marcó YAPE RUDY y después corrigió a efectivo → quedó el tombstone
  await sincronizarPagoTrabajo('bi2', { clienteId: 5, nombre: 'Rosa', monto: 69, st: 'yape-rudy' });
  await esperarTick();
  await sincronizarPagoTrabajo('bi2', { clienteId: 5, nombre: 'Rosa', monto: 69, st: 'efectivo' });
  await esperarTick();
  ok('retirado en el teléfono', !snapshotYape().movs.some(m => m.id.startsWith('yrudy_')));

  // la nube VIEJA (otro cel sin la corrección, versión BI/BJ con la
  // ruta vieja) lo manda de vuelta como chape personal…
  const idViejo = core.idSyncPagoRudy(core.fechaLimaHoy(), 5);
  T.ultimoCb(docYape({ movs: [{ id: idViejo, tipo: 'chape', cuenta: 'personal', monto: 69, ts: Date.now() - 60_000 }], at: Date.now() - 1000 }));
  await esperarTick();
  ok('…y NO resucita (el tombstone gana)', !snapshotYape().movs.some(m => m.id === idViejo));

  // los ids fijos pasan el saneo de localStorage/nube tal cual
  const saneados = core.normalizarMovs([
    { id: 'yind_2026-11-28_v123', tipo: 'chape', cuenta: 'personal', monto: 9, ts: Date.now(), origen: 'indriver', nota: 'Pagado por inDriver · Ana' },
    { id: 'ytrab_2026-11-28_7', tipo: 'chape', cuenta: 'empresa', monto: 69, ts: Date.now(), nota: 'Cliente María — pagó productos' },
    { id: 'yrudy_2026-11-28_9', tipo: 'chape', cuenta: 'personal', monto: 25.5, ts: Date.now(), origen: 'empresa' },
  ]);
  ok('los 3 ids fijos (viaje/pago empresa/pago directo) sobreviven el saneo',
    saneados.length === 3 && saneados.every(m => m.tipo === 'chape'));
  ok('…con su origen y su nota intactos',
    saneados.find(m => m.id.startsWith('yind_'))?.origen === 'indriver' &&
    saneados.find(m => m.id.startsWith('yrudy_'))?.origen === 'empresa' &&
    saneados.find(m => m.id.startsWith('ytrab_'))?.nota === 'Cliente María — pagó productos');
}

// ══ G3. contrato de fuente: la app llama a la sincronización ══
console.log('\n▶ G3 — contrato de fuente (quién llama a qué)');
{
  const uc = readFileSync(path.join(REPO, 'src/hooks/useClientes.ts'), 'utf8');
  const sv = readFileSync(path.join(REPO, 'src/services/yape.ts'), 'utf8');
  const yc = readFileSync(path.join(REPO, 'src/utils/yapeCore.ts'), 'utf8');
  const dtv = readFileSync(path.join(REPO, 'src/drivertrack/DriverTrackView.tsx'), 'utf8');
  const pcd = readFileSync(path.join(REPO, 'src/drivertrack/panels/PanelCajaDT.tsx'), 'utf8');
  const ysdt = readFileSync(path.join(REPO, 'src/drivertrack/services/yapeSyncDT.ts'), 'utf8');
  const tp = readFileSync(path.join(REPO, 'src/drivertrack/types.ts'), 'utf8');
  const st = readFileSync(path.join(REPO, 'src/drivertrack/storage.ts'), 'utf8');

  // el trabajo: cambiarEstado sincroniza el pago
  ok('useClientes: importa sincronizarPagoTrabajo', uc.includes("import { sincronizarPagoTrabajo } from '../services/yape'"));
  ok('useClientes: cambiarEstado sincroniza con el Yape que le toca',
    uc.includes('void sincronizarPagoTrabajo(user.uid, {') && uc.includes("clienteId: previa.id") && uc.includes("st: estado"));

  // el servicio y el core
  ok('services/yape: aplicarChapeSync (id fijo + tombstone) + sincronizarPagoTrabajo',
    sv.includes('export async function aplicarChapeSync') && sv.includes('export async function sincronizarPagoTrabajo'));
  ok('yapeCore: los planes puros (pago y viaje) + modo entero/neto/off',
    yc.includes('export function planPagoTrabajo') && yc.includes('export function planViajeIndriver') &&
    yc.includes("export type ModoYapeViajes = 'entero' | 'neto' | 'off'") && yc.includes('MODO_YAPE_VIAJES_DEF'));

  // inDrive: marcar ✓ entregado sincroniza
  ok('DriverTrackView: al marcar ✓ entregado llama syncViajeYape',
    dtv.includes('void syncViajeYape(nuevo, config.yapeViajes)'));
  ok('DriverTrackView: borrar el viaje retira el chape (quitarViajeYape)',
    dtv.includes('void quitarViajeYape(borrado)'));
  ok('DriverTrackView: editar un viaje entregado re-sincroniza (tarifa corregida)',
    dtv.includes('void syncViajeYape(v, config.yapeViajes)'));
  ok('DriverTrackView: chip 💜 con los 3 botones (entero/neto/no anotar)',
    dtv.includes('data-testid="chip-yape-viajes"') &&
    dtv.includes('data-testid={`boton-yape-viajes-${modo}`}') &&
    dtv.includes("['entero', 'Entero', 'lo que pagó el cliente']") &&
    dtv.includes("['neto', 'Neto', 'menos la comisión de inDrive']") &&
    dtv.includes("['off', 'No anotar', 'solo lo que anotes vos']"));
  ok('DriverTrackView: toast confirma «💜 S/ … anotado en tu Yape personal»',
    dtv.includes('anotado en tu Yape personal'));

  // la Caja de inDrive también sincroniza borrar/editar
  ok('PanelCajaDT: borrar viaje retira el chape',
    pcd.includes('void quitarViajeYape(borrado)'));
  ok('PanelCajaDT: editar viaje re-sincroniza', pcd.includes('void syncViajeYape(v, config.yapeViajes)'));

  // el puente DT
  ok('yapeSyncDT: puente viaje→Yape (syncViajeYape + quitarViajeYape)',
    ysdt.includes('export async function syncViajeYape') && ysdt.includes('export async function quitarViajeYape'));

  // config: el modo viaja y se sanea
  ok('types: ConfigDT.yapeViajes (entero/neto/off)', tp.includes("yapeViajes?: 'entero' | 'neto' | 'off'"));
  ok('storage: normalizarConfig sanea yapeViajes (default entero)',
    st.includes("resto.yapeViajes === 'neto' || resto.yapeViajes === 'off'") && st.includes('yapeViajes, // 💜 FASE BI'));
}

// ══ G4. versiones ══
console.log('\n▶ G4 — versiones');
{
  const pkg = readFileSync(path.join(REPO, 'package.json'), 'utf8');
  const aj = readFileSync(path.join(REPO, 'src/drivertrack/components/AjustesView.tsx'), 'utf8');
  ok('package.json → 0.11.37', pkg.includes('"version": "0.11.37"'));
  // 💜 FASE BK: la versión siguió avanzando (0.11.37) — el texto de BI
  ok('AjustesView → v0.11.37 + FASE BK en el changelog',
    aj.includes('v0.11.37') && aj.includes('FASE BK') && aj.includes('Yape Rudy'));
}

console.log(`\n═══ RESULTADO: ${pass} ✓ · ${fail} ✗ ═══`);
process.exit(fail ? 1 : 0);
