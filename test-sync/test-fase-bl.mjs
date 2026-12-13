// ═══════════════════════════════════════════════════════════
// 🔓 TEST FASE BL — v0.11.39
// EL DÍA QUE REABRISTE NUNCA SE PIERDE.
// Reporte de Rudy (6-dic): «cuando cierro caja un día anterior,
// al día siguiente la reabro para modificarla, pongo la fecha del
// día anterior, pongo lo que gasté para que me cuadre, le pongo
// okay y DESAPARECE — busco la fecha y ya no aparece, tampoco su
// mensajito para el jefe, desaparece por completo».
//
// Corre con: node test-sync/test-fase-bl.mjs
//   G0. cajaCore puro: el gasto PERTENECE al día de su campo
//       `fecha` (gastos viejos sin campo → día de su ts, igual
//       que siempre)
//   G1. servicio REAL compilado — el flujo COMPLETO de Rudy:
//       cerrar ayer → reabrir ayer → PENDIENTE en el teléfono →
//       gasto con fecha de ayer → re-cerrar ayer → el día vuelve
//       a existir CON el gasto adentro (cuadra) y el pendiente
//       se limpia solo
//   G2. el OK nunca más se traga: con la nube COLGADA (setDoc
//       que jamás resuelve) agregarGasto y cerrarCaja terminan
//       solos (techo de 10 s) y TODO queda guardado en el
//       teléfono — el día re-cerrado sobrevive igual
//   G3. 🔄 FASE W intacta: tombstones anti-resurrección +
//       re-cierre nuevo sobrevive (regresión BG)
//   G4. contrato de fuente: los 6 parches presentes en
//       cajaCore/caja.ts/CajaCard + versiones 0.11.39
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
const OUT_CAJA = path.join(REPO, 'test-sync', 'caja-bl.compilado.cjs');
const OUT_CORE = path.join(REPO, 'test-sync', 'cajaCore-bl.compilado.cjs');

const stubPlugin = {
  name: 'stubs-fase-bl',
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

// ── globals de navegador (mismo patrón BG) ──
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
const { arrancarCaja, snapshotCaja, cerrarCaja, reabrirCaja, agregarGasto, pendienteDeReabrir, cambiarFechaCierre } = caja;
const T = globalThis.__SYNC_TEST__;

const esperar = ms => new Promise(r => setTimeout(r, ms));
const esperarTick = () => esperar(30);
let pass = 0, fail = 0;
const ok = (nombre, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${nombre}`); }
  else { fail++; console.log(`  ✗ ${nombre} ${extra}`); }
};

const f = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
const HOY = f(0), AYER = f(-1), ANTEAYER = f(-2);
const tsDe = iso => new Date(`${iso}T12:00:00`).getTime();
const docCaja = (cajaObj) => ({ exists: () => true, data: () => ({ caja: cajaObj }) });
const resetTest = () => { lsMap.clear(); T.snapActual = null; T.setDocCalls = []; T.setDocImpl = null; eventos.length = 0; };

const resumenBase = {
  entregas: 3, efectivoCobrado: 100, digitalRider: 0, empresa: 0,
  cobradoTotal: 100, gastosEfectivo: 0, gastosDigital: 0, nGastos: 0,
  esperado: 100, netoDelDia: 100, fallidos: 0,
};

// ══ G0. cajaCore puro — el gasto pertenece a SU día ══
console.log('\n▶ G0 — cajaCore puro: fechaDeGasto / gastosDeFecha (FASE BL)');
{
  const { fechaDeGasto, gastosDeFecha, fechaLocalDe } = core;

  const gHoy = { id: 'a', ts: tsDe(HOY), categoria: 'gasolina', concepto: '', monto: 10, pago: 'efectivo' };
  const gAyerConFecha = { id: 'b', ts: tsDe(HOY), categoria: 'comida', concepto: '', monto: 20, pago: 'efectivo', fecha: AYER };
  const gAyerViejo = { id: 'c', ts: tsDe(AYER), categoria: 'peaje', concepto: '', monto: 5, pago: 'efectivo' };

  ok('gasto SIN campo → día de su ts (regresión exacta)', fechaDeGasto(gHoy) === HOY && fechaDeGasto(gAyerViejo) === AYER);
  ok('gasto CON fecha → ese día (aunque su ts sea de hoy)', fechaDeGasto(gAyerConFecha) === AYER);
  ok('fecha basura en el campo → cae al día de su ts', fechaDeGasto({ ...gAyerConFecha, fecha: 'hola' }) === HOY);

  const lista = [gHoy, gAyerConFecha, gAyerViejo];
  const deAyer = gastosDeFecha(lista, AYER);
  ok('gastosDeFecha(AYER): el de fecha=AYER + el viejo de ts de AYER',
    deAyer.length === 2 && deAyer.some(g => g.id === 'b') && deAyer.some(g => g.id === 'c'));
  ok('gastosDeFecha(HOY): solo el de hoy (el de fecha=AYER NO entra)',
    gastosDeFecha(lista, HOY).length === 1 && gastosDeFecha(lista, HOY)[0].id === 'a');
  ok('fechaLocalDe sigue igual (regresión)', fechaLocalDe(tsDe(AYER)) === AYER);
}

// ══ G1. servicio REAL — el flujo COMPLETO de Rudy ══
console.log('\n▶ G1 — el flujo de Rudy, de punta a punta (reabrir → corregir → re-cerrar)');
{
  resetTest();
  arrancarCaja('bl1');
  await esperarTick();

  // día 3 (AYER): Rudy cerró su caja a su hora
  await cerrarCaja('bl1', { contado: 100, resumen: resumenBase, fecha: AYER });
  ok('1. AYER cerrado (chip visible)', snapshotCaja().cierres.some(c => c.fecha === AYER));

  // al día siguiente lo REABRE para corregir el gasto en efectivo
  await reabrirCaja('bl1', AYER);
  ok('2. tras reabrir: el cierre de AYER se borró', !snapshotCaja().cierres.some(c => c.fecha === AYER));
  const pend = pendienteDeReabrir('bl1');
  ok('3. el TELÉFONO recuerda el día reabierto (pendiente)', pend && pend.fecha === AYER);
  ok('4. y lo recuerda aunque "se salga de la app" (re-lectura)', (() => { const p2 = pendienteDeReabrir('bl1'); return p2?.fecha === AYER; })());

  // pone lo que gastó — con la fecha del día que corrige
  const g = await agregarGasto('bl1', { categoria: 'gasolina', concepto: 'lo que me faltó', monto: 20, pago: 'efectivo', fecha: AYER });
  ok('5. el gasto quedó con fecha=AYER (pertenece a ese día)', g.fecha === AYER);
  ok('6. el gasto NO cuenta para HOY', (() => { const { gastosDeFecha } = core; return gastosDeFecha(snapshotCaja().gastos, HOY).length === 0; })());

  // le da OK: cierra con la fecha del día anterior
  const rec = await cerrarCaja('bl1', { contado: 80, resumen: resumenBase, fecha: AYER });
  ok('7. re-cerrar AYER funciona → EL DÍA VOLVIÓ A EXISTIR', snapshotCaja().cierres.some(c => c.fecha === AYER));
  ok('8. el gasto de la corrección viaja DENTRO del cierre (cuadra)',
    rec.gastos.length === 1 && rec.gastos[0].fecha === AYER && Math.abs(rec.gastos[0].monto - 20) < 0.001);
  ok('9. la subida a la nube lleva el cierre de AYER + el gasto',
    (() => { const sub = T.setDocCalls[T.setDocCalls.length - 1].caja;
      return sub.cierres.some(c => c.fecha === AYER) && sub.gastos.some(x => x.fecha === AYER); })());
  ok('10. el pendiente se limpió solo al cerrar ese día', pendienteDeReabrir('bl1') === null);

  // regresión: agregarGasto SIN fecha → hoy, igual que siempre
  const g2 = await agregarGasto('bl1', { categoria: 'comida', concepto: '', monto: 8, pago: 'efectivo' });
  ok('11. gasto sin fecha → sin campo, cae en HOY (regresión)', g2.fecha === undefined);
}

// ══ G2. el OK nunca más se traga — nube COLGADA ══
console.log('\n▶ G2 — nube colgada (setDoc que jamás resuelve): todo termina y nada se pierde');
{
  resetTest();
  arrancarCaja('bl2');
  await esperarTick();

  await cerrarCaja('bl2', { contado: 100, resumen: resumenBase, fecha: AYER });
  await reabrirCaja('bl2', AYER);
  ok('1. AYER reabierto (pendiente marcado)', pendienteDeReabrir('bl2')?.fecha === AYER);

  // la nube se cuelga: getDoc lento + setDoc que JAMÁS resuelve
  T.setDocImpl = () => new Promise(() => undefined);
  const t0 = Date.now();
  const g = await agregarGasto('bl2', { categoria: 'gasolina', concepto: '', monto: 20, pago: 'efectivo', fecha: AYER });
  const tg = Date.now() - t0;
  ok('2. agregarGasto TERMINÓ solo (techo de tiempo) — no se congela más', tg < 12000, `tardó ${tg}ms`);
  ok('3. y el gasto quedó guardado en el teléfono al toque', snapshotCaja().gastos.some(x => x.fecha === AYER));

  const t1 = Date.now();
  const rec = await cerrarCaja('bl2', { contado: 80, resumen: resumenBase, fecha: AYER });
  const tc = Date.now() - t1;
  ok('4. cerrarCaja (el OK de Rudy) TERMINÓ solo', tc < 12000, `tardó ${tc}ms`);
  ok('5. EL DÍA VOLVIÓ A EXISTIR aunque la nube esté colgada', snapshotCaja().cierres.some(c => c.fecha === AYER));
  ok('6. con el gasto de la corrección adentro (cuadra)', rec.gastos.some(x => x.fecha === AYER && x.monto === 20));
  ok('7. pendiente limpio', pendienteDeReabrir('bl2') === null);
}

// ══ G3. FASE W intacta — tombstones + re-cierre sobrevive ══
console.log('\n▶ G3 — regresión FASE W/BG: anti-resurrección y re-cierre nuevo');
{
  resetTest();
  arrancarCaja('bl3');
  await esperarTick();

  await cerrarCaja('bl3', { contado: 100, resumen: resumenBase, fecha: AYER });
  await cerrarCaja('bl3', { contado: 200, resumen: resumenBase }); // HOY
  await reabrirCaja('bl3', AYER);
  ok('1. AYER borrado, HOY intacto',
    !snapshotCaja().cierres.some(c => c.fecha === AYER) && snapshotCaja().cierres.some(c => c.fecha === HOY));

  // la nube VIEJA manda el cierre de AYER otra vez → no resucita
  const cierreAyerViejo = { fecha: AYER, at: Date.now() - 60000, contado: 100, entregas: 3, fondoInicial: 0, efectivoCobrado: 100, digitalRider: 0, empresa: 0, gastosEfectivo: 0, gastosDigital: 0, esperado: 100, diferencia: 0, netoDelDia: 100, gastos: [] };
  T.ultimoCb(docCaja({ fondo: 0, gastos: [], cierres: [cierreAyerViejo, ...snapshotCaja().cierres], at: Date.now() + 100 }));
  ok('2. el cierre de AYER NO resucita (tombstone intacto)', !snapshotCaja().cierres.some(c => c.fecha === AYER));

  // re-cerrar AYER → el nuevo cierre (at posterior) sobrevive al tombstone
  const re = await cerrarCaja('bl3', { contado: 111, resumen: resumenBase, fecha: AYER });
  ok('3. re-cerrar AYER sobrevive (contado 111)', re.contado === 111 && snapshotCaja().cierres.some(c => c.fecha === AYER && c.contado === 111));

  // la nube vieja vuelve a mandar su copia → la NUEVA gana
  T.ultimoCb(docCaja({ fondo: 0, gastos: [], cierres: [cierreAyerViejo, ...snapshotCaja().cierres.filter(c => c.fecha !== AYER)], at: Date.now() + 200 }));
  ok('4. la copia vieja de la nube NO pisa el re-cierre nuevo', (() => {
    const c = snapshotCaja().cierres.find(x => x.fecha === AYER); return c && c.contado === 111;
  })());

  // cambiar fecha: mover ANTEAYER→AYER bloqueado si AYER existe (regresión BE)
  await cerrarCaja('bl3', { contado: 50, resumen: resumenBase, fecha: ANTEAYER });
  let choco = false;
  try { await cambiarFechaCierre('bl3', ANTEAYER, AYER); } catch { choco = true; }
  ok('5. mover un cierre a un día ocupado sigue RECHAZADO (regresión BE)', choco);
}

// ══ G4. contrato de fuente — los parches viven donde deben ══
console.log('\n▶ G4 — contrato de fuente (cajaCore / caja.ts / CajaCard / versiones)');
{
  const leer = p => readFileSync(path.join(REPO, p), 'utf8');
  const coreS = leer('src/utils/cajaCore.ts');
  const svS = leer('src/services/caja.ts');
  const uiS = leer('src/components/CajaCard.tsx');
  const pkg = leer('package.json');
  const aj = leer('src/drivertrack/components/AjustesView.tsx');

  // core
  ok('cajaCore: Gasto gana `fecha?`', /fecha\?: string;/.test(coreS) && /día al que PERTENECE este gasto/.test(coreS));
  ok('cajaCore: fechaDeGasto exportado', /export function fechaDeGasto/.test(coreS));
  ok('cajaCore: gastosDeFecha usa fechaDeGasto', /filter\(\(g\) => fechaDeGasto\(g\) === fechaISO\)/.test(coreS));

  // servicio
  ok('caja.ts: TIMEOUT_GUARDO_MS (el OK nunca se traga)', /TIMEOUT_GUARDO_MS = 10_000/.test(svS) && /Promise\.race/.test(svS));
  ok('caja.ts: la fusión se aplica ANTES del setDoc (sin congelar)', (() => {
    const i = svS.indexOf('await Promise.race(['); const f = svS.indexOf('estado = fusion;', i); const s = svS.indexOf('await setDoc(', i);
    return i >= 0 && f > 0 && s > 0 && f < s;
  })());
  ok('caja.ts: DatosGasto.fecha (gasto del día corregido)', /fecha\?: string;/.test(svS) && /día al que PERTENECE el gasto/.test(svS));
  ok('caja.ts: pendienteDeReabrir exportado', /export function pendienteDeReabrir/.test(svS));
  ok('caja.ts: reabrirCaja marca pendiente de OTRO día',
    /if \(dia !== hoyLocal\(\)\) marcarPendiente\(uid, dia, cierreViejo\)/.test(svS));
  ok('caja.ts: cerrarCaja limpia el pendiente al cerrar ese día', /pendiente\.fecha === fechaCierre\) limpiarPendiente\(uid\)/.test(svS));
  ok('caja.ts: cambiarFechaCierre limpia pendiente al llegar a ese día', /pendiente\.fecha === nueva\) limpiarPendiente\(uid\)/.test(svS));
  ok('caja.ts: podarGastos usa fechaDeGasto', /fechasConCierre\.has\(fechaDeGasto\(g\)\)/.test(svS));

  // UI
  ok('CajaCard: importa pendienteDeReabrir', /pendienteDeReabrir,/.test(uiS));
  ok('CajaCard: memo del pendiente (se oculta si ya se cerró)', /pendienteDeReabrir\(uid\)/.test(uiS) && /c\.fecha === p\.fecha/.test(uiS));
  ok('CajaCard: preset del form con el día pendiente', /setFechaCierre\(pendiente\)/.test(uiS));
  ok('CajaCard: banner-pendiente visible', /data-testid="banner-pendiente"/.test(uiS) && /reabierta — falta volverla a cerrar/.test(uiS));
  ok('CajaCard: gastosSeccion sigue al día del cierre', /const gastosSeccion = useMemo\(\(\) => \(esOtroDia \? gastosCierre : gastosHoy\)/.test(uiS));
  ok('CajaCard: agregarGasto recibe la fecha del cierre', /\.\.\.\(esOtroDia \? \{ fecha: fechaCierre \} : \{\}\)/.test(uiS));
  ok('CajaCard: toast del gasto dice a qué caja entra', /caja del \$\{fechaCorta\(fechaCierre\)\}/.test(uiS));
  ok('CajaCard: título de gastos según el día', /Gastos del \$\{fechaCorta\(fechaCierre\)\}/.test(uiS) && /Gastos de hoy/.test(uiS));

  // versiones
  ok('package.json → 0.11.39', pkg.includes('"version": "0.11.39"'));
  ok('AjustesView → v0.11.39 + FASE BL en el changelog', aj.includes('v0.11.39') && aj.includes('FASE BL'));
}

// ══ resumen ══
console.log(`\n══ RESULTADO: ${pass} ✓ / ${fail} ✗ ══`);
process.exit(fail === 0 ? 0 : 1);
