// ═══════════════════════════════════════════════════════════
// 🔒 TEST FASE BM — v0.11.39
// LA CAJA CORREGIDA CIERRA CON SU RUTA (no con la de hoy)
// Reporte de Rudy (14-dic): reabría la caja del día anterior
// para corregirla y, con la ruta nueva de HOY ya asignada, el
// re-cierre contaba los pedidos de HOY (o de los dos días
// juntos) — el monto no cuadraba nunca.
// Corre con: node test-sync/test-fase-bm.mjs
// (servicio REAL compilado con esbuild + stubs, sin React)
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
const OUT_CAJA = path.join(REPO, 'test-sync', 'caja-bm.compilado.cjs');
const OUT_CORE = path.join(REPO, 'test-sync', 'cajaCore-bm.compilado.cjs');

const stubPlugin = {
  name: 'stubs-fase-bm',
  setup(build) {
    build.onResolve({ filter: /^firebase\/firestore$/ }, () => ({ path: STUB_FS }));
    build.onResolve({ filter: /^\.\/firebase$/ }, (a) => ({ path: STUB_DB }));
  },
};

await esbuild.build({
  entryPoints: [path.join(REPO, 'src/services/caja.ts')],
  bundle: true, platform: 'node', format: 'cjs', outfile: OUT_CAJA,
  plugins: [stubPlugin], logLevel: 'silent',
});
await esbuild.build({
  entryPoints: [path.join(REPO, 'src/utils/cajaCore.ts')],
  bundle: true, platform: 'node', format: 'cjs', outfile: OUT_CORE,
  plugins: [stubPlugin], logLevel: 'silent',
});
console.log('✓ caja.ts y cajaCore.ts reales compilados con stubs');

// ── globals de navegador (mismo patrón BL) ──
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
globalThis.window = { dispatchEvent: (e) => { eventos.push(e.type); return true; } };

const requireLocal = createRequire(import.meta.url);
const caja = requireLocal(OUT_CAJA);
const core = requireLocal(OUT_CORE);
const { arrancarCaja, snapshotCaja, cerrarCaja, reabrirCaja, agregarGasto, pendienteDeReabrir, fijarFondo } = caja;
const T = globalThis.__SYNC_TEST__;

const esperar = ms => new Promise(r => setTimeout(r, ms));
const esperarTick = () => esperar(30);
let pass = 0, fail = 0;
const ok = (nombre, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${nombre}`); }
  else { fail++; console.log(`  ✗ ${nombre} ${extra}`); }
};

const f = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
const HOY = f(0), AYER = f(-1);
const docCaja = (cajaObj) => ({ exists: () => true, data: () => ({ caja: cajaObj }) });
const resetTest = () => { lsMap.clear(); T.snapActual = null; T.setDocCalls = []; T.setDocImpl = null; eventos.length = 0; };

console.log('🔒 TEST FASE BM — v0.11.39\n');

// ══ G0. cajaCore puro — resumenDeCierreReabierto ══
console.log('▶ G0 — cajaCore puro: el re-cierre sale del cierre CONGELADO');
{
  const { resumenDeCierreReabierto, gastosDeFecha } = core;

  // el cierre del MIÉRCOLES: 10 entregas, S/500 efectivo, fondo 100
  const cierreMiercoles = {
    fecha: AYER, at: 1, fondoInicial: 100, entregas: 10,
    efectivoCobrado: 500, digitalRider: 60, empresa: 140,
    gastosEfectivo: 0, gastosDigital: 0, esperado: 600,
    contado: 600, diferencia: 0, netoDelDia: 560, gastos: [],
    fallidos: 1,
    pagoRuta: { activo: true, cantidadNormal: 8, cantidadLejos: 2, tarifaNormal: 9, tarifaLejos: 12, total: 96 },
  };
  const gHoy = { id: 'h', ts: Date.now(), categoria: 'comida', concepto: '', monto: 15, pago: 'efectivo' };
  const gastos = [gHoy];

  // sin gastos → idéntico al original (los pedidos JAMÁS se recalculan)
  const r0 = resumenDeCierreReabierto(cierreMiercoles, gastosDeFecha(gastos, AYER));
  ok('sin gastos → entregas 10 / efectivo 500 del DÍA (no recalculados)',
    r0.entregas === 10 && r0.efectivoCobrado === 500 && r0.digitalRider === 60 && r0.empresa === 140);
  ok('esperado = fondo DEL DÍA (100) + efectivo (500) = 600', r0.esperado === 600);
  ok('fallidos congelados (1)', r0.fallidos === 1);
  ok('cobradoTotal/netoDelDia coherentes', r0.cobradoTotal === 700 && r0.netoDelDia === 560);

  // con el gasto de HOY en la lista → NO entra (no es del día)
  const rConHoy = resumenDeCierreReabierto(cierreMiercoles, gastosDeFecha([gHoy], AYER));
  ok('un gasto de HOY NO toca la caja de AYER (esperado sigue 600)', rConHoy.esperado === 600);

  // el gasto que SÍ corrige (fecha de ese día) baja el esperado
  const gAyer = { ...gHoy, id: 'a', fecha: AYER, monto: 50, pago: 'efectivo' };
  const rCorregido = resumenDeCierreReabierto(cierreMiercoles, gastosDeFecha([gHoy, gAyer], AYER));
  ok('gasto de ese día → esperado 600 − 50 = 550 (y ahí cuadra)', rCorregido.esperado === 550);
  ok('el gasto por YAPE no toca el esperado (no sale de la caja física)',
    resumenDeCierreReabierto(cierreMiercoles, gastosDeFecha([{ ...gAyer, pago: 'yape' }], AYER)).esperado === 600);

  // cierre VIEJO sin fallidos/pagoRuta → 0/undefined sin explotar
  const rViejo = resumenDeCierreReabierto(
    { fecha: AYER, at: 1, fondoInicial: 0, entregas: 2, efectivoCobrado: 30, digitalRider: 0, empresa: 0, gastosEfectivo: 0, gastosDigital: 0, esperado: 30, contado: 30, diferencia: 0, netoDelDia: 30, gastos: [] },
    []
  );
  ok('cierre viejo sin fallidos/pagoRuta → fallidos 0 sin explotar', rViejo.fallidos === 0 && rViejo.esperado === 30);

  // determinista: llamarlo 2 veces da igual
  ok('determinista (2 llamadas iguales)',
    JSON.stringify(rCorregido) === JSON.stringify(resumenDeCierreReabierto(cierreMiercoles, gastosDeFecha([gHoy, gAyer], AYER))));
}

// ══ G1. servicio REAL — el flujo de Rudy del 14-dic ══
console.log('\n▶ G1 — el flujo de Rudy: la ruta de HOY asignada NO contamina la caja de AYER');
{
  resetTest();
  arrancarCaja('bm1');
  await esperarTick();

  // MIÉRCOLES (AYER): arrancó con fondo 100 y cerró caja con SU ruta terminada
  await fijarFondo('bm1', 100);
  const cierreMiercoles = {
    entregas: 10, efectivoCobrado: 500, digitalRider: 60, empresa: 140,
    cobradoTotal: 700, gastosEfectivo: 0, gastosDigital: 0, nGastos: 0,
    esperado: 600, netoDelDia: 560, fallidos: 1,
  };
  const pagoRutaMiercoles = { activo: true, cantidadNormal: 8, cantidadLejos: 2, cantidadRechazados: 0, montoRechazados: 0, tarifaNormal: 9, tarifaLejos: 12, total: 96 };
  await cerrarCaja('bm1', { contado: 600, resumen: cierreMiercoles, fecha: AYER, pagoRuta: pagoRutaMiercoles });
  ok('1. AYER cerrado (10 entregas, esperado 600)', snapshotCaja().cierres.some(c => c.fecha === AYER && c.esperado === 600));

  // JUEVES (HOY): arrancó un día NUEVO con OTRO fondo — la caja
  // "viva" ya no tiene nada que ver con la de ayer
  await fijarFondo('bm1', 50);
  ok('2. HOY arrancó con fondo 50 (otro día, otra caja)', snapshotCaja().fondo === 50);

  // reabre la de AYER para corregir el gasto que se le olvidó
  await reabrirCaja('bm1', AYER);
  const pend = pendienteDeReabrir('bm1');
  ok('3. el pendiente recuerda el día', pend && pend.fecha === AYER);
  ok('4. 🔒 y ahora también trae el CIERRE CONGELADO (entregas 10 / efectivo 500 / fondo 100)',
    pend && pend.cierre && pend.cierre.entregas === 10 && pend.cierre.efectivoCobrado === 500 && pend.cierre.fondoInicial === 100);
  ok('5. el congelado trae SU paga de ruta (96)', pend && pend.cierre && pend.cierre.pagoRuta && pend.cierre.pagoRuta.total === 96);

  // anota el gasto que le faltó (S/50 efectivo, de ESE día)
  await agregarGasto('bm1', { categoria: 'gasolina', concepto: 'lo que saqué', monto: 50, pago: 'efectivo', fecha: AYER });

  // la UI armaría el resumen así: congelado + gastos del día (NUEVO)
  const { resumenDeCierreReabierto, gastosDeFecha } = core;
  const resumenRecierre = resumenDeCierreReabierto(pend.cierre, gastosDeFecha(snapshotCaja().gastos, AYER));
  ok('6. el resumen del re-cierre: 10 entregas (¡de AYER!) y esperado 550',
    resumenRecierre.entregas === 10 && resumenRecierre.efectivoCobrado === 500 && resumenRecierre.esperado === 550);

  // re-cierre — aunque "hoy" tenga fondo 50, el cierre viaja con el fondo DEL DÍA (100)
  const re = await cerrarCaja('bm1', {
    contado: 550,
    resumen: resumenRecierre,
    fecha: AYER,
    pagoRuta: pend.cierre.pagoRuta,
    fondoInicial: pend.cierre.fondoInicial,
  });
  ok('7. el re-cierre mantiene los pedidos de AYER (10, no los de hoy)',
    re.entregas === 10 && re.efectivoCobrado === 500);
  ok('8. mantiene el fondo de AYER (100) — no el 50 de hoy', re.fondoInicial === 100);
  ok('9. mantiene la paga congelada (96)', re.pagoRuta && re.pagoRuta.total === 96);
  ok('10. CUADRA: contado 550 − esperado 550 = diferencia 0', Math.abs(re.diferencia) < 0.001 && re.esperado === 550);
  ok('11. el gasto corregido viaja DENTRO del cierre', re.gastos.length === 1 && re.gastos[0].monto === 50);

  // la nube recibe el re-cierre con los números del día
  const subida = T.setDocCalls[T.setDocCalls.length - 1].caja;
  ok('12. la subida lleva entregas 10 / fondo 100 / esperado 550',
    subida.cierres[0].entregas === 10 && subida.cierres[0].fondoInicial === 100 && subida.cierres[0].esperado === 550);
  ok('13. pendiente limpio tras cerrar el día', pendienteDeReabrir('bm1') === null);
}

// ══ G2. back-compat — pendientes VIEJOS sin cierre ══
console.log('\n▶ G2 — los pendientes de la FASE BL (sin cierre) siguen funcionando');
{
  resetTest();
  arrancarCaja('bm2');
  await esperarTick();

  // un pendiente escrito por una app 0.11.38 (sin el campo cierre)
  lsMap.set('rt_caja_pendiente_bm2', JSON.stringify({ fecha: AYER, at: 123 }));
  const p = pendienteDeReabrir('bm2');
  ok('pendiente viejo → fecha AYER, sin cierre (camino de siempre)', p && p.fecha === AYER && !p.cierre);

  // pendiente con cierre basura → se ignora el cierre, no explota
  lsMap.set('rt_caja_pendiente_bm2', JSON.stringify({ fecha: AYER, at: 123, cierre: { fecha: 42 } }));
  const p2 = pendienteDeReabrir('bm2');
  ok('cierre basura → ignorado (fecha sí)', p2 && p2.fecha === AYER && !p2.cierre);

  // JSON roto → null como siempre
  lsMap.set('rt_caja_pendiente_bm2', '{esto no es json');
  ok('JSON roto → null (regresión BL)', pendienteDeReabrir('bm2') === null);
}

// ══ G3. contrato de fuente — los parches viven donde deben ══
console.log('\n▶ G3 — contrato de fuente (cajaCore / caja.ts / CajaCard / firestore / versiones)');
{
  const leer = p => readFileSync(path.join(REPO, p), 'utf8');
  const coreS = leer('src/utils/cajaCore.ts');
  const svS = leer('src/services/caja.ts');
  const uiS = leer('src/components/CajaCard.tsx');
  const fsS = leer('src/services/firestore.ts');
  const pkg = leer('package.json');
  const aj = leer('src/drivertrack/components/AjustesView.tsx');

  // core
  ok('cajaCore: resumenDeCierreReabierto exportado (puro)',
    /export function resumenDeCierreReabierto/.test(coreS) && /FASE BM/.test(coreS));

  // servicio
  ok('caja.ts: PendienteReabrir trae el cierre congelado', /cierre\?: CierreCaja;/.test(svS));
  ok('caja.ts: reabrirCaja pasa el cierre al pendiente',
    /marcarPendiente\(uid, dia, cierreViejo\)/.test(svS));
  ok('caja.ts: DatosCierre.fondoInicial (el fondo DEL DÍA)', /fondoInicial\?: number;/.test(svS));
  ok('caja.ts: cerrarCaja usa el fondo del día cuando viene',
    /typeof datos\.fondoInicial === 'number'/.test(svS));

  // UI
  ok('CajaCard: importa resumenDeCierreReabierto', /resumenDeCierreReabierto,/.test(uiS));
  ok('CajaCard: el resumen del re-cierre sale del congelado',
    /cierrePendiente\n        \? resumenDeCierreReabierto\(cierrePendiente, gastosCierre\)/.test(uiS));
  ok('CajaCard: la sección muestra el DÍA que se cierra',
    /Ruta del \$\{fechaCorta\(fechaCierre\)\} \(la caja que estás cerrando\)/.test(uiS) && /resumenDiaSeccion/.test(uiS));
  ok('CajaCard: aviso cuando no encuentra la ruta del día',
    /data-testid="banner-ruta-no-encontrada"/.test(uiS));
  ok('CajaCard: el fondo del re-cierre viaja del DÍA',
    /fondoInicial: cierrePendiente\.fondoInicial/.test(uiS));
  ok('CajaCard: la paga congelada del re-cierre',
    /cierrePendiente\?\.pagoRuta/.test(uiS));

  // firestore: post-medianoche
  ok('firestore: ruta terminada antes de las 6am se fecha como AYER',
    /new Date\(\)\.getHours\(\) < 6/.test(fsS) && /24 \* 60 \* 60 \* 1000/.test(fsS));

  // versiones
  ok('package.json → 0.11.40', pkg.includes('"version": "0.11.40"'));
  ok('AjustesView → v0.11.40 + FASE BM en el changelog', aj.includes('v0.11.40') && aj.includes('FASE BM'));
}

console.log(`\n═══ FASE BM: ${pass} ✓ · ${fail} ✗ ═══`);
process.exit(fail > 0 ? 1 : 0);
