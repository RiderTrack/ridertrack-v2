// ═══════════════════════════════════════════════════════════
// 💜 TEST FASE BK — v0.11.37 (LA RUTA DEL YAPE RUDY CORREGIDA)
// Aclaración de Rudy (29-nov): «los dos son mi cuenta, o sea
// tengo dos yapes a mi nombre: (Yape personal) — inDriver y lo
// que gano de la empresa; (Yape empresa, que es mi otro yape) —
// lo que pagan los clientes cuando marco yaperudy en la sección
// mi ruta. Ojo: cuando ponga pos, yape, Plin, José Smith o
// cualquier otro que no sea efectivo o yape Rudy, eso es de la
// cuenta de la empresa, dinero que yo no tengo.»
// Corre con: node test-sync/test-fase-bk.mjs
//   G0. yapeCore puro: planPagoTrabajo con la ruta CORREGIDA
//       (yape-rudy → EMPRESA · yape-plin/POS/transf./J.Smith/
//       pago-link/empresa/yape-efectivo/mixto/cambio/efectivo
//       → NADA) + inDrive intacto
//   G1. servicio REAL compilado: yape-rudy 60 → chape EMPRESA
//       (el caso de hoy de Rudy: empresa sube a 60, personal 0),
//       corregir reemplaza, cambiar a POS RETIRA, yape-plin
//       → null (nada que anotar)
//   G2. MIGRACIÓN AUTO-SANADORA de la ruta vieja BI/BJ: los
//       chapes yrudy_ que cayeron al PERSONAL pasan al Yape de
//       la EMPRESA (nota nueva, sin origen); los chapes ytrab_
//       (Yape/Plin de la grilla) se ELIMINAN (nunca fue plata
//       tuya); lo borrado a mano NO resucita; idempotente (cero
//       writes si no hay nada que sanar); la copia vieja de la
//       nube no des-hace la sanación
//   G3. contrato de fuente: comprobante con opción 💜 Yape Rudy
//       + labels bonitos, QR diferencia el tuyo del de la
//       empresa, toast «pagó con Yape Rudy», migración colgada
//       del arranque y del refrescar, METODOS_RIDER consistente
//   G4. versiones 0.11.37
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
const OUT_YAPE = path.join(REPO, 'test-sync', 'yape-bk.compilado.cjs');
const OUT_CORE = path.join(REPO, 'test-sync', 'yapeCore-bk.compilado.cjs');

const stubPlugin = {
  name: 'stubs-fase-bk',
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

// ── globals de navegador (mismo patrón test-fase-bj) ──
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
const { arrancarYape, snapshotYape, sincronizarPagoTrabajo, recargarYape } = yape;
const T = globalThis.__SYNC_TEST__;

const esperar = (ms = 80) => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (nombre, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${nombre}`); }
  else { fail++; console.log(`  ✗ ${nombre} ${extra}`); }
};

const f = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
const HOY = f(0);
const resetTest = () => { T.snapActual = null; T.setDocCalls = []; T.setDocImpl = null; };
const docYape = (yapeObj) => ({ exists: () => true, data: () => ({ yape: yapeObj }) });

// ══ G0. yapeCore puro — la ruta CORREGIDA ══
console.log('\n▶ G0 — planPagoTrabajo: Yape Rudy → empresa · todo lo demás → nada');
{
  const { planPagoTrabajo, planViajeIndriver, idSyncPagoEmpresa, idSyncPagoRudy } = core;

  // EL CASO DE HOY DE RUDY: pedido de 60 marcado Yape Rudy (su
  // Yape de cobros de clientes) → chape en el Yape de la EMPRESA
  const pRudy = planPagoTrabajo({ clienteId: 21, nombre: 'Cliente 60', monto: 60, st: 'yape-rudy', fecha: HOY });
  ok('yape-rudy 60 → chape EMPRESA (el Yape de los cobros de clientes)',
    pRudy.crear?.cuenta === 'empresa' && pRudy.crear?.monto === 60);
  ok('…nota «Cliente Cliente 60 — pagó productos (Yape Rudy)»',
    pRudy.crear?.nota === 'Cliente Cliente 60 — pagó productos (Yape Rudy)');
  ok('…SIN origen (los chapes de empresa no llevan origen)',
    pRudy.crear?.origen === undefined);
  ok('…retira el chape ytrab_ viejo por si estaba',
    pRudy.borrarIds.includes(idSyncPagoEmpresa(HOY, 21)) && pRudy.borrarIds.length === 1);

  // sin nombre → fallback «Cliente» (mismo comportamiento de siempre)
  const pSin = planPagoTrabajo({ clienteId: 22, monto: 69, st: 'yape-rudy', fecha: HOY });
  ok('yape-rudy sin nombre → nota con fallback (mismo comportamiento de siempre)',
    pSin.crear?.nota === 'Cliente Cliente — pagó productos (Yape Rudy)');

  // monto 0 → no crea (pero retira lo viejo)
  const p0 = planPagoTrabajo({ clienteId: 23, monto: 0, st: 'yape-rudy', fecha: HOY });
  ok('yape-rudy monto 0 → no crea nada (retira lo viejo)',
    !p0.crear && p0.borrarIds.includes(idSyncPagoEmpresa(HOY, 23)));

  // TODO lo que no es efectivo ni Yape Rudy = plata de la empresa
  // (cuenta de ellos, nunca en tus Yapes) + efectivo/pendiente → nada
  const metodosEmpresa = ['yape-plin', 'pos', 'transferencia', 'jose-smith', 'pago-link', 'empresa', 'yape-efectivo', 'mixto', 'cambio', 'efectivo', 'pendiente', 'fallida', 'rechazado', 'no-contesta'];
  for (const st of metodosEmpresa) {
    const px = planPagoTrabajo({ clienteId: 24, nombre: 'X', monto: 50, st, fecha: HOY });
    if (!(!px.crear && px.borrarIds.length === 2)) {
      ok(`método ${st} → NO crea NADA y retira ambos`, false, JSON.stringify(px));
    }
  }
  ok('POS/Yape/Plin/J.Smith/pago-link/empresa/mixto/yape-efectivo/efectivo… → NADA (retira ambos)',
    metodosEmpresa.every(st => {
      const px = planPagoTrabajo({ clienteId: 24, nombre: 'X', monto: 50, st, fecha: HOY });
      return !px.crear && px.borrarIds.length === 2 &&
        px.borrarIds.includes(idSyncPagoEmpresa(HOY, 24)) && px.borrarIds.includes(idSyncPagoRudy(HOY, 24));
    }));

  // inDrive intacto (REGRESIÓN)
  const pV = planViajeIndriver({ id: 'v1', fecha: HOY, entregado: true, tarifa: 9, comision: 1.34, neto: 7.66, cliente: 'Ana' }, 'entero');
  ok('inDrive entregado → sigue en tu Yape personal (intacto)',
    pV.crear?.cuenta === 'personal' && pV.crear?.origen === 'indriver' && pV.crear?.monto === 9);
}

// ══ G1. servicio REAL — el caso de hoy de Rudy ══
console.log('\n▶ G1 — el pedido de 60 marcado Yape Rudy sube al Yape de la EMPRESA');
{
  resetTest();
  arrancarYape('bk1');
  await esperar();

  const r60 = await sincronizarPagoTrabajo('bk1', { clienteId: 21, nombre: 'Cliente 60', monto: 60, st: 'yape-rudy' });
  await esperar();
  ok('devuelve el chape: cuenta EMPRESA + monto 60',
    r60?.cuenta === 'empresa' && r60?.monto === 60);
  ok('…nota «Cliente Cliente 60 — pagó productos (Yape Rudy)»',
    r60?.nota === 'Cliente Cliente 60 — pagó productos (Yape Rudy)');
  let s = core.saldosYape(snapshotYape().movs);
  ok('EL FIX: saldo EMPRESA 60 · personal 0 (antes era al revés)',
    Math.abs(s.empresa - 60) < 0.001 && Math.abs(s.personal) < 0.001);
  ok('subió a usuarios/{uid}.yape', T.setDocCalls.length >= 1 && !!T.setDocCalls[T.setDocCalls.length - 1].yape);

  // corregir 60 → 69 → REEMPLAZA
  const r69 = await sincronizarPagoTrabajo('bk1', { clienteId: 21, nombre: 'Cliente 60', monto: 69, st: 'yape-rudy' });
  await esperar();
  ok('corregir 60→69 → un chape de 69 (reemplaza, no suma)',
    r69?.monto === 69);
  s = core.saldosYape(snapshotYape().movs);
  ok('saldo empresa 69 exacto', Math.abs(s.empresa - 69) < 0.001);

  // cambiar a POS (pagó directo a la empresa) → RETIRA, sin toast
  const rPos = await sincronizarPagoTrabajo('bk1', { clienteId: 21, nombre: 'Cliente 60', monto: 69, st: 'pos' });
  await esperar();
  ok('cambiar a POS → null y el chape se RETIRA (la plata no es tuya)',
    rPos === null && !snapshotYape().movs.some(m => m.id.startsWith('yrudy_')));
  s = core.saldosYape(snapshotYape().movs);
  ok('saldo empresa vuelve a 0 (nada fantasma)', Math.abs(s.empresa) < 0.001);

  // yape-plin → null (nunca se anota)
  const rPlin = await sincronizarPagoTrabajo('bk1', { clienteId: 25, nombre: 'Juan', monto: 25.5, st: 'yape-plin' });
  await esperar();
  ok('yape-plin → null (pagó directo a las cuentas de la empresa)',
    rPlin === null && !snapshotYape().movs.some(m => m.id.startsWith('ytrab_')));
  s = core.saldosYape(snapshotYape().movs);
  ok('saldos en 0 tras el yape-plin (la plata nunca pasó por tus Yapes)',
    Math.abs(s.empresa) < 0.001 && Math.abs(s.personal) < 0.001);
}

// ══ G2. MIGRACIÓN AUTO-SANADORA de la ruta vieja (BI/BJ) ══
console.log('\n▶ G2 — la migración sana solo lo anotado con la ruta vieja');
{
  // sembrar el teléfono como quedó con BI/BJ: el pedido de 60 del
  // Yape Rudy mal anotado en el PERSONAL + un ytrab_ de empresa
  // (Yape/Plin de la grilla, plata que nunca fue tuya) + un chape
  // manual que NO se toca
  const tsViejo = Date.now() - 7200_000;
  const semilla = {
    movs: [
      { id: 'yrudy_2026-11-29_21', ts: tsViejo, cuenta: 'personal', tipo: 'chape', monto: 60, origen: 'empresa', nota: 'Cliente Prueba — te yapearon directo' },
      { id: 'ytrab_2026-11-29_22', ts: tsViejo + 1000, cuenta: 'empresa', tipo: 'chape', monto: 69, nota: 'Cliente Prueba — pagó productos' },
      { id: 'ymanual123', ts: tsViejo + 2000, cuenta: 'personal', tipo: 'chape', monto: 30, origen: 'indriver', nota: 'anotado a mano' },
    ],
  };
  lsMap.set('rt_yape_bk2', JSON.stringify(semilla));
  resetTest();
  arrancarYape('bk2');
  await esperar(150);

  let movs = snapshotYape().movs;
  const sanado = movs.find(m => m.id === 'yrudy_2026-11-29_21');
  ok('el chape yrudy_ del PERSONAL pasó al Yape de la EMPRESA',
    sanado?.cuenta === 'empresa' && sanado?.monto === 60);
  ok('…la nota se corrigió: «Cliente Prueba — pagó productos (Yape Rudy)»',
    sanado?.nota === 'Cliente Prueba — pagó productos (Yape Rudy)');
  ok('…sin origen (los chapes de empresa no llevan) y ts+1 (gana el merge)',
    sanado?.origen === undefined && (sanado?.ts || 0) === tsViejo + 1);
  ok('el chape ytrab_ se ELIMINÓ (la plata era de la empresa, nunca tuya)',
    !movs.some(m => m.id === 'ytrab_2026-11-29_22'));
  ok('lo anotado a mano NO se toca',
    movs.some(m => m.id === 'ymanual123' && m.cuenta === 'personal' && m.monto === 30));
  let s = core.saldosYape(movs);
  ok('LOS SALDOS DE HOY DE RUDY: empresa 60 (antes 0.00) · personal 30 (solo lo suyo)',
    Math.abs(s.empresa - 60) < 0.001 && Math.abs(s.personal - 30) < 0.001);
  ok('la sanación subió a la nube (el otro cel se sana al fusionar)',
    T.setDocCalls.length >= 1 && !!T.setDocCalls[T.setDocCalls.length - 1].yape);
  ok('…el ytrab_ viaja como tombstone (no resucita en el otro cel)',
    (T.setDocCalls[T.setDocCalls.length - 1].yape.borrados?.movs || []).some(t => t.id === 'ytrab_2026-11-29_22'));

  // idempotente: refrescar de nuevo → cero writes (nada que sanar)
  const wAntes = T.setDocCalls.length;
  await recargarYape('bk2');
  await esperar(100);
  ok('refrescar otra vez → cero writes extra (idempotente)',
    T.setDocCalls.length === wAntes);

  // la nube VIEJA (otro cel aún con 0.11.36) manda sus copias
  // con la ruta vieja… y el merge NO des-hace la sanación
  T.snapActual = docYape({
    movs: [
      { id: 'yrudy_2026-11-29_21', tipo: 'chape', cuenta: 'personal', monto: 60, origen: 'empresa', ts: tsViejo },
      { id: 'ytrab_2026-11-29_22', tipo: 'chape', cuenta: 'empresa', monto: 69, ts: tsViejo + 1000 },
    ],
    at: Date.now() - 5000,
  });
  await recargarYape('bk2');
  await esperar(100);
  movs = snapshotYape().movs;
  ok('la copia vieja de la nube NO des-hace la sanación (yrudy_ sigue empresa)',
    movs.find(m => m.id === 'yrudy_2026-11-29_21')?.cuenta === 'empresa');
  ok('…y el ytrab_ sigue muerto (el tombstone gana)',
    !movs.some(m => m.id === 'ytrab_2026-11-29_22'));
  T.snapActual = null;
}

console.log('\n▶ G2-bis — lo que VOS borraste a mano NO resucita');
{
  const tsViejo = Date.now() - 3600_000;
  // borró el yrudy_ equivocado a mano + un ytrab_ vivo
  lsMap.set('rt_yape_bk3', JSON.stringify({
    movs: [
      { id: 'yrudy_2026-11-29_31', ts: tsViejo, cuenta: 'personal', tipo: 'chape', monto: 60, origen: 'empresa', nota: 'Cliente Borrado — te yapearon directo' },
      { id: 'ytrab_2026-11-29_32', ts: tsViejo + 1000, cuenta: 'empresa', tipo: 'chape', monto: 69, nota: 'Cliente Borrado — pagó productos' },
    ],
    borrados: { movs: [{ id: 'yrudy_2026-11-29_31', ts: tsViejo + 5000 }] },
  }));
  resetTest();
  arrancarYape('bk3');
  await esperar(150);

  const movs = snapshotYape().movs;
  ok('el yrudy_ que VOS borraste NO resucita (tu decisión se respeta)',
    !movs.some(m => m.id === 'yrudy_2026-11-29_31'));
  ok('…y el ytrab_ vivo igual se retira (nunca fue tuyo)',
    !movs.some(m => m.id === 'ytrab_2026-11-29_32'));
  const s = core.saldosYape(movs);
  ok('saldos en 0 (respetó el borrado y limpió el fantasma)',
    Math.abs(s.empresa) < 0.001 && Math.abs(s.personal) < 0.001);
}

// ══ G3. contrato de fuente — los parches BK ══
console.log('\n▶ G3 — contrato de fuente: comprobante + QR + toast + migración');
{
  const leer = (p) => readFileSync(path.join(REPO, p), 'utf8');
  const coreTs = leer('src/utils/yapeCore.ts');
  const svYape = leer('src/services/yape.ts');
  const ruta = leer('src/components/RutaView.tsx');
  const app = leer('src/App.tsx');
  const realData = leer('src/utils/realData.ts');

  // el plan: yape-rudy → empresa, el resto → nada
  ok('yapeCore: el plan crea el chape de Yape Rudy en la EMPRESA',
    coreTs.includes("{ id: idRudy, cuenta: 'empresa', monto, nota: `Cliente ${nombre} — pagó productos (Yape Rudy)` }"));
  ok('yapeCore: yape-plin ya NO crea chape de empresa (cae al retiro total)',
    !/st === 'yape-plin'/.test(coreTs));

  // la migración vive en el servicio y cuelga del arranque/refresco
  ok('services/yape: existe migrarRutaYapeBK',
    /async function migrarRutaYapeBK/.test(svYape));
  ok('services/yape: arrancarYape la corre tras el pull inicial',
    /await migrarRutaYapeBK\(uid\)/.test(svYape));
  ok('services/yape: recargarYape (botón refrescar) también sana',
    /refrescar también sana la ruta vieja/.test(svYape));

  // comprobante: opción Yape Rudy + labels bonitos
  ok('RutaView: el comprobante tiene la opción 💜 Yape Rudy',
    ruta.includes("['yape-rudy', '💜', 'Yape Rudy']"));
  ok('RutaView: estadoMap mapea yape-rudy → yape-rudy',
    ruta.includes("'yape-rudy': 'yape-rudy'"));
  ok('RutaView: el Yape/Plin genérico del comprobante sigue yape-plin (cuentas de la empresa)',
    ruta.includes("yape: 'yape-plin'"));
  ok('RutaView: labels bonitos del método (YAPE RUDY en el reporte a MATE)',
    ruta.includes("'yape-rudy': 'YAPE RUDY'"));
  ok('RutaView: el selector explica qué es Yape Rudy (tooltip)',
    /Te pagó a TU Yape de cobros/.test(ruta));

  // QR: TU QR de cobros marca Yape Rudy · el de la empresa, no
  ok('RutaView: el QR marca yape-rudy con TU QR · yape-plin con el de la EMPRESA',
    /cambiarEstado\(live\.id, esEmpresa \? 'yape-plin' : 'yape-rudy'\)/.test(ruta));

  // toast
  ok('App.tsx: el toast de empresa dice «pagó con Yape Rudy»',
    app.includes('pagó con Yape Rudy'));
  ok('App.tsx: sigue escuchando rt-yape-trabajo',
    app.includes("window.addEventListener('rt-yape-trabajo', alYape)"));

  // el modelo es consistente con la clasificación de siempre
  ok('realData: yape-rudy sigue siendo método del RIDER (tu plata)',
    realData.includes("export const METODOS_RIDER = ['efectivo', 'yape-rudy', 'yape-efectivo', 'mixto', 'cambio']"));
  ok('realData: POS/transf./yape-plin/J.Smith siguen siendo de la EMPRESA',
    realData.includes("export const METODOS_EMPRESA = ['pos', 'transferencia', 'yape-plin', 'pago-link', 'jose-smith', 'empresa']"));
}

// ══ G4. versiones ══
console.log('\n▶ G4 — versiones');
{
  const leer = (p) => readFileSync(path.join(REPO, p), 'utf8');
  const pkg = leer('package.json');
  const aj = leer('src/drivertrack/components/AjustesView.tsx');
  ok('package.json → 0.11.37', pkg.includes('"version": "0.11.37"'));
  ok('AjustesView → v0.11.37 + FASE BK en el changelog',
    aj.includes('v0.11.37') && aj.includes('FASE BK') && aj.includes('Yape Rudy'));
}

console.log(`\n${'═'.repeat(52)}`);
console.log(`💜 FASE BK: ${pass} ✓ · ${fail} ✗`);
console.log('═'.repeat(52));
if (fail > 0) { console.log('❌ HAY FALLOS — NO entregar'); process.exit(1); }
console.log('✅ TODO BIEN — listo para el build');
