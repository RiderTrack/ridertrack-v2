// ═══════════════════════════════════════════════════════════
// 💜 YAPE CORE — RiderTrack V2 (FASE BI · v0.11.35)
// Tus dos Yapes en un solo vistazo: el PERSONAL (tu cuenta) y
// el de la EMPRESA. Núcleo PURO de cálculo, sin Firebase ni
// React (mismo patrón que cajaCore) → se testea con Node
// directamente.
//
// 💜 FASE BI — SINCRONIZACIÓN AUTOMÁTICA: los pagos del trabajo y
// los viajes entregados de inDrive se anotan SOLOS en el Yape que
// les toca, con id FIJO (por día) → re-marcar no duplica nunca.
// 💜 FASE BK (aclaración de Rudy 29-nov, RUTA CORREGIDA):
//   · YAPE RUDY (tu otro Yape, el de cobros de clientes) → Yape de
//     la EMPRESA («yo separo la plata de los clientes en un yape»)
//   · yape-plin / POS / transf. / J.Smith / pago-link → se paga
//     DIRECTO en las cuentas de la empresa, plata que NO es tuya →
//     NO se anota en ningún Yape
//
// La plata se anota como MOVIMIENTOS y el saldo SIEMPRE sale de
// la suma (nada se guarda suelto → nunca se des-cuadra):
//   · 💜 chape     → te yapearon plata → tu Yape + (o el de la
//                    empresa, si un cliente pagó productos)
//   · 💸 gasto     → gastaste de un Yape (gasolina, comida…) → −
//   · 🏦 deposito  → 💜 FASE BH: pasaste la plata del Yape de la
//                    EMPRESA a la cuenta de la empresa (ellos)
//                    → empresa −. Los depósitos viejos (≤0.11.33)
//                    se guardaron con cuenta=personal y conservan
//                    su efecto antiguo (−tuyas / +empresa) → el
//                    saldo de lo ya anotado NUNCA se rompe
//   · 💵 retiro    → sacaste plata del Yape de la empresa al tuyo
//   · ⚙️ ajuste    → "fijar saldo": cuadra con la app de Yape
//
//   saldo personal = yapes + retiros − gastos − depósitos viejos + ajustes
//   saldo empresa  = yapes de clientes + depósitos viejos −
//                    depósitos − retiros − gastos + ajustes
//
// ⚠️ NOMBRES INTERNOS: el tipo 'chape' se llama así por
// compatibilidad con la data ya guardada (v0.11.33) — en
// pantalla siempre dice «te yapearon».
// ═══════════════════════════════════════════════════════════

import { fechaLocalDe } from './cajaCore';

// ── Tipos ─────────────────────────────────────────────────

/** las dos cuentas que se vigilan */
export type CuentaYape = 'personal' | 'empresa';

/** qué le pasó a la plata */
export type TipoMovYape = 'chape' | 'gasto' | 'deposito' | 'retiro' | 'ajuste';

/** 💜 FASE BH: de dónde salió la plata que te yapearon al
 *  Yape PERSONAL — "me llamaron, ¿de inDriver o de la
 *  empresa?". Solo aplica a chapes de la cuenta personal
 *  (los clientes que pagan productos van al Yape de la
 *  empresa y no llevan origen). */
export type OrigenYape = 'indriver' | 'empresa';

/** Un movimiento de plata en los Yapes */
export interface MovimientoYape {
  /** id único (prefijo anti-colisión con la nube) */
  id: string;
  /** ms epoch — orden y clave anti-dedupe */
  ts: number;
  /** a qué cuenta afecta (para deposito/retiro son las dos) */
  cuenta: CuentaYape;
  tipo: TipoMovYape;
  /** S/ del movimiento (positivo; el ajuste puede ser negativo) */
  monto: number;
  /** 💜 FASE BH: origen del chape (solo chapes personales) */
  origen?: OrigenYape;
  /** concepto libre corto ("de la carrera de San Juan", "gasolina") */
  nota?: string;
}

/** Resumen vivo de los Yapes (saldos + lo que pasó HOY) */
export interface ResumenYape {
  saldoPersonal: number;
  saldoEmpresa: number;
  /** 💜 S/ que te yapearon HOY (todas las cuentas) */
  hoyChapes: number;
  /** cuántos yapes HOY (todas las cuentas) */
  hoyNChapes: number;
  /** 💜 FASE BH — split de los yapes personales de HOY:
   *  de inDriver (carreras) vs de tu trabajo en la empresa */
  hoyChapesIndriver: number;
  hoyNChapesIndriver: number;
  hoyChapesTrabajo: number;
  hoyNChapesTrabajo: number;
  /** 🛍️ FASE BH — clientes que pagaron productos de HOY al
   *  Yape de la empresa */
  hoyChapesClientes: number;
  hoyNChapesClientes: number;
  /** 🏦 S/ depositados a la empresa HOY */
  hoyDepositado: number;
  /** 💵 S/ retirados de la empresa HOY */
  hoyRetirado: number;
  /** 💸 S/ gastados HOY del Yape personal */
  hoyGastoPersonal: number;
  /** 💸 S/ gastados HOY del Yape de la empresa */
  hoyGastoEmpresa: number;
  /** movimientos de HOY (chapes + gastos + depósitos…) */
  hoyN: number;
}

// ── Efectos (la ÚNICA fuente de verdad de los signos) ─────

/** cuánto mueve un movimiento cada cuenta */
export function efectoDe(m: MovimientoYape): { personal: number; empresa: number } {
  const monto = Number(m.monto) || 0;
  switch (m.tipo) {
    case 'chape':
      // te yapearon → entra a esa cuenta (💜 FASE BH: puede ser
      // un cliente pagando productos al Yape de la empresa)
      return m.cuenta === 'empresa' ? { personal: 0, empresa: monto } : { personal: monto, empresa: 0 };
    case 'gasto':
      // gastaste de esa cuenta
      return m.cuenta === 'empresa' ? { personal: 0, empresa: -monto } : { personal: -monto, empresa: 0 };
    case 'deposito':
      // 💜 FASE BH: pasaste la plata del Yape de la EMPRESA a la
      // cuenta de la empresa (ellos) → se descuenta del Yape de
      // la empresa. Los depósitos VIEJOS (v0.11.33, cuenta=
      // 'personal') conservan su efecto antiguo → el saldo de lo
      // ya anotado no se rompe al actualizar.
      return m.cuenta === 'empresa'
        ? { personal: 0, empresa: -monto }
        : { personal: -monto, empresa: monto };
    case 'retiro':
      // sacaste plata del Yape de la empresa al tuyo
      return { personal: monto, empresa: -monto };
    case 'ajuste':
      // cuadre con la app de Yape (puede ser negativo)
      return m.cuenta === 'empresa' ? { personal: 0, empresa: monto } : { personal: monto, empresa: 0 };
  }
}

/** Saldos de las dos cuentas = suma de TODO el historial */
export function saldosYape(movs: MovimientoYape[]): { personal: number; empresa: number } {
  let personal = 0;
  let empresa = 0;
  for (const m of movs || []) {
    const e = efectoDe(m);
    personal += e.personal;
    empresa += e.empresa;
  }
  return { personal, empresa };
}

/** movimientos de una fecha YYYY-MM-DD */
export function movsDeFecha(movs: MovimientoYape[], fechaISO: string): MovimientoYape[] {
  return (movs || []).filter((m) => fechaLocalDe(m.ts || 0) === fechaISO);
}

/** Resumen de los Yapes (saldos + lo de HOY) */
export function resumenYape(movs: MovimientoYape[], hoyISO: string): ResumenYape {
  const saldos = saldosYape(movs);
  let hoyChapes = 0;
  let hoyNChapes = 0;
  let hoyChapesIndriver = 0;
  let hoyNChapesIndriver = 0;
  let hoyChapesTrabajo = 0;
  let hoyNChapesTrabajo = 0;
  let hoyChapesClientes = 0;
  let hoyNChapesClientes = 0;
  let hoyDepositado = 0;
  let hoyRetirado = 0;
  let hoyGastoPersonal = 0;
  let hoyGastoEmpresa = 0;
  let hoyN = 0;
  for (const m of movsDeFecha(movs, hoyISO)) {
    hoyN++;
    const monto = Math.abs(Number(m.monto) || 0);
    if (m.tipo === 'chape') {
      hoyChapes += monto;
      hoyNChapes++;
      // 💜 FASE BH: split por cuenta y origen
      if (m.cuenta === 'empresa') {
        hoyChapesClientes += monto;
        hoyNChapesClientes++;
      } else if (m.origen === 'empresa') {
        hoyChapesTrabajo += monto;
        hoyNChapesTrabajo++;
      } else {
        hoyChapesIndriver += monto;
        hoyNChapesIndriver++;
      }
    } else if (m.tipo === 'deposito') hoyDepositado += monto;
    else if (m.tipo === 'retiro') hoyRetirado += monto;
    else if (m.tipo === 'gasto') {
      if (m.cuenta === 'empresa') hoyGastoEmpresa += monto;
      else hoyGastoPersonal += monto;
    }
  }
  return {
    saldoPersonal: saldos.personal,
    saldoEmpresa: saldos.empresa,
    hoyChapes,
    hoyNChapes,
    hoyChapesIndriver,
    hoyNChapesIndriver,
    hoyChapesTrabajo,
    hoyNChapesTrabajo,
    hoyChapesClientes,
    hoyNChapesClientes,
    hoyDepositado,
    hoyRetirado,
    hoyGastoPersonal,
    hoyGastoEmpresa,
    hoyN,
  };
}

// ── Info para la UI ───────────────────────────────────────

/** icono + nombre corto de cada tipo (para la lista) */
export function infoTipoYape(tipo: TipoMovYape): { icono: string; nombre: string } {
  switch (tipo) {
    case 'chape':
      return { icono: '💜', nombre: 'Te yapearon' };
    case 'gasto':
      return { icono: '💸', nombre: 'Gasto' };
    case 'deposito':
      return { icono: '🏦', nombre: 'Depositaste a la empresa' };
    case 'retiro':
      return { icono: '💵', nombre: 'Retiraste de la empresa' };
    case 'ajuste':
      return { icono: '⚙️', nombre: 'Ajuste (cuadre)' };
  }
}

// ── Compactación (el saldo nunca se rompe) ────────────────

/** máximo de movimientos que se guardan; los más viejos se
 *  FOLDAN en un ajuste base por cuenta (su efecto neto queda
 *  exacto → el saldo no cambia, el store no crece infinito) */
export const MAX_MOVS = 400;

/** ids fijos de los movimientos base (historial viejo compactado) */
export const ID_BASE_PERSONAL = 'ybase_p';
export const ID_BASE_EMPRESA = 'ybase_e';

/**
 * FASE BG — compacta el historial: se queda con los MAX_MOVS
 * movimientos más recientes y el resto (los más viejos) se
 * reemplaza por UN ajuste base por cuenta con el efecto neto
 * exacto de todo lo compactado (los base viejos incluidos).
 * El saldo queda IDÉNTICO antes y después — puro y testeable
 * con `ahora` inyectable.
 */
export function compactarMovs(movs: MovimientoYape[]): MovimientoYape[] {
  const lista = [...(movs || [])].sort((a, b) => (b.ts || 0) - (a.ts || 0));
  if (lista.length <= MAX_MOVS) return lista;
  const vivos = lista.slice(0, MAX_MOVS - 2); // 2 asientos para las bases
  const viejos = lista.slice(MAX_MOVS - 2);
  let netoP = 0;
  let netoE = 0;
  for (const m of viejos) {
    const e = efectoDe(m);
    netoP += e.personal;
    netoE += e.empresa;
  }
  const fuera: MovimientoYape[] = [...vivos];
  if (Math.abs(netoP) >= 0.005) {
    fuera.push({
      id: ID_BASE_PERSONAL,
      ts: 0,
      cuenta: 'personal',
      tipo: 'ajuste',
      monto: netoP,
      nota: 'Saldo base (historial viejo compactado)',
    });
  }
  if (Math.abs(netoE) >= 0.005) {
    fuera.push({
      id: ID_BASE_EMPRESA,
      ts: 0,
      cuenta: 'empresa',
      tipo: 'ajuste',
      monto: netoE,
      nota: 'Saldo base (historial viejo compactado)',
    });
  }
  return fuera.sort((a, b) => (b.ts || 0) - (a.ts || 0));
}

// ── Saneo defensivo (localStorage / nube pueden venir rotos) ──

const TIPOS_VALIDOS: TipoMovYape[] = ['chape', 'gasto', 'deposito', 'retiro', 'ajuste'];

/** 💜 FASE BH: orígenes válidos de un chape personal */
const ORIGENES_VALIDOS: OrigenYape[] = ['indriver', 'empresa'];

/** id de movimiento aleatorio (prefijo anti-colisión con remoto) */
export function nuevoMovId(): string {
  return `y${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Sanea un movimiento crudo: id/ts/cuenta/tipo válidos, monto
 * finito; para TODO tipo salvo 'ajuste' el monto tiene que ser
 * > 0 (un gasto en 0 o negativo es basura → se TIRA, no se
 * inventa). Devuelve null si no hay nada utilizable.
 */
function sanearMov(bruto: unknown): MovimientoYape | null {
  if (!bruto || typeof bruto !== 'object') return null;
  const o = bruto as Record<string, unknown>;
  const id = String(o.id || '').trim();
  if (!id) return null;
  const tipo = (TIPOS_VALIDOS as string[]).includes(String(o.tipo)) ? (o.tipo as TipoMovYape) : null;
  if (!tipo) return null;
  const monto = Number(o.monto);
  if (!Number.isFinite(monto)) return null;
  if (tipo !== 'ajuste' && monto <= 0) return null;
  const cuenta: CuentaYape = o.cuenta === 'empresa' ? 'empresa' : 'personal';
  const ts = Number(o.ts);
  const fuera: MovimientoYape = {
    id,
    ts: Number.isFinite(ts) ? ts : Date.now(),
    cuenta,
    tipo,
    monto,
  };
  const nota = String(o.nota || '').trim().slice(0, 80);
  if (nota) fuera.nota = nota;
  // 💜 FASE BH: el origen solo viaja en los chapes personales
  // (inDriver / tu trabajo); basura → se cae, no se inventa
  if (tipo === 'chape' && cuenta === 'personal') {
    const origen = (ORIGENES_VALIDOS as string[]).includes(String(o.origen)) ? (o.origen as OrigenYape) : null;
    if (origen) fuera.origen = origen;
  }
  return fuera;
}

/** Sanea una lista cruda de movimientos (dedupe por id incluido) */
export function normalizarMovs(bruto: unknown): MovimientoYape[] {
  if (!Array.isArray(bruto)) return [];
  const mapa = new Map<string, MovimientoYape>();
  for (const crudo of bruto) {
    const m = sanearMov(crudo);
    if (!m) continue;
    const previo = mapa.get(m.id);
    if (!previo || (m.ts || 0) >= (previo.ts || 0)) mapa.set(m.id, m);
  }
  return Array.from(mapa.values()).sort((a, b) => (b.ts || 0) - (a.ts || 0));
}

// ── Fusiones local vs remoto (patrón FASE W de la caja) ────

/** 🔄 FASE W — tombstones de yape: movimientos eliminados */
export interface BorradoYape {
  movs: { id: string; ts: number }[];
}

export const BORRADO_YAPE_VACIO: BorradoYape = { movs: [] };

/** tombstone de un movimiento que se está borrando ahora */
export function tombstoneMov(id: string): { id: string; ts: number } {
  return { id, ts: Date.now() };
}

/** Une dos sets de tombstones (por id, gana el más reciente) */
export function fusionarBorradosYape(a?: BorradoYape | null, b?: BorradoYape | null): BorradoYape {
  const mapa = new Map<string, { id: string; ts: number }>();
  for (const t of [...(a?.movs || []), ...(b?.movs || [])]) {
    if (!t?.id) continue;
    const previo = mapa.get(t.id);
    if (!previo || (t.ts || 0) >= (previo.ts || 0)) mapa.set(t.id, t);
  }
  return { movs: [...mapa.values()] };
}

/** Saca tombstones viejos (más de `dias` días) */
export function podarBorradosYape(b: BorradoYape, dias: number): BorradoYape {
  const limite = Date.now() - dias * 24 * 60 * 60 * 1000;
  return { movs: (b.movs || []).filter((t) => (t.ts || 0) >= limite) };
}

/**
 * Aplica los tombstones: fuera todo movimiento borrado DESPUÉS
 * de su propio ts (re-agregar crea id nuevo → sobrevive, que es
 * lo correcto). Los ids base NUNCA se reutilizan salvo por la
 * compactación → el tombstone gana y listo.
 */
export function filtrarBorradosYape(movs: MovimientoYape[], b?: BorradoYape | null): MovimientoYape[] {
  if (!b || !(b.movs || []).length) return movs;
  const fuera = new Map(b.movs.map((t) => [t.id, t.ts || 0]));
  return (movs || []).filter((m) => !m || (fuera.get(m.id) || 0) < (m.ts || 0));
}

/**
 * Fusiona movimientos locales y remotos: dedupe por id, gana el
 * más reciente si se repite (ts mayor). Ordenado desc por ts.
 */
export function fusionarMovs(a: MovimientoYape[], b: MovimientoYape[]): MovimientoYape[] {
  const mapa = new Map<string, MovimientoYape>();
  for (const m of [...(a || []), ...(b || [])]) {
    if (!m || !m.id) continue;
    const previo = mapa.get(m.id);
    if (!previo || (m.ts || 0) >= (previo.ts || 0)) mapa.set(m.id, m);
  }
  return Array.from(mapa.values()).sort((x, y) => (y.ts || 0) - (x.ts || 0));
}

/** días que vive un tombstone en el store */
export const MAX_DIAS_BORRADO_YAPE = 60;

// ── 💜 FASE BI: sincronización automática (pagos y viajes → Yapes) ──

/** el chape que la sincronización crea (id FIJO → nunca duplica) */
export interface ChapeSync {
  id: string;
  cuenta: CuentaYape;
  monto: number; // > 0
  origen?: OrigenYape;
  nota?: string;
}

/** el plan de sincronización: qué chape crear (con id fijo — el
 *  mismo pedido/viaje siempre es EL MISMO chape) y cuáles retirar
 *  (el método cambió → la plata fantasma no existe). Puro → se
 *  testea con Node directo. */
export interface PlanChapeSync {
  crear?: ChapeSync;
  borrarIds: string[];
}

/** fecha Lima de HOY (YYYY-MM-DD) — para los ids de sync del
 *  trabajo: el mismo cliente puede pagar en días distintos y cada
 *  día es UN chape distinto (nunca se pisan entre días). */
export function fechaLimaHoy(): string {
  try {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
  } catch {
    return fechaLocalDe(Date.now());
  }
}

/** id fijo del chape de un pago del trabajo cobrado con el
 *  Yape/Plin de la EMPRESA. 💜 FASE BK: ese chape YA NO SE CREA
 *  (esa plata cae en las cuentas de la empresa y no es tuya) —
 *  el id queda VIVO solo para retirar lo que las versiones BI/BJ
 *  pudieron haber anotado con la ruta vieja. */
export function idSyncPagoEmpresa(fecha: string, clienteId: string | number): string {
  const f = String(fecha || '').replace(/[^0-9-]/g, '').slice(0, 10);
  return f ? `ytrab_${f}_${String(clienteId)}` : `ytrab_${String(clienteId)}`;
}

/** id fijo del chape de un pago del trabajo cobrado con TU
 *  Yape Rudy — tu otro Yape, el exclusivo de los cobros de los
 *  clientes → FASE BK: entra al Yape de la EMPRESA de la sección
 *  Yape (la plata de los clientes que vos separás) */
export function idSyncPagoRudy(fecha: string, clienteId: string | number): string {
  const f = String(fecha || '').replace(/[^0-9-]/g, '').slice(0, 10);
  return f ? `yrudy_${f}_${String(clienteId)}` : `yrudy_${String(clienteId)}`;
}

/** id fijo del chape de un viaje de inDrive entregado (la fecha
 *  es la del VIAJE — no cambia aunque lo marques pasada la
 *  medianoche) */
export function idSyncViajeIndriver(fecha: string, viajeId: string | number): string {
  const f = String(fecha || '').replace(/[^0-9-]/g, '').slice(0, 10);
  return f ? `yind_${f}_${String(viajeId)}` : `yind_${String(viajeId)}`;
}

/** 💜 FASE BI — el plan de un PAGO del trabajo: qué chape crear y
 *  cuáles retirar para que el Yape refleje SIEMPRE el último método
 *  marcado. 💜 FASE BK (aclaración de Rudy 29-nov): el botón YAPE
 *  RUDY es su OTRO Yape, el exclusivo de los cobros de clientes
 *  («yo separo la plata de los clientes en un yape») → el chape
 *  entra al Yape de la EMPRESA de la sección Yape · yape-plin /
 *  POS / transferencia / jose-smith / pago-link / empresa (todo lo
 *  que no sea efectivo ni Yape Rudy) se paga DIRECTO en las
 *  cuentas de la empresa — plata que NO es tuya → NO se anota en
 *  ningún Yape · efectivo, pendiente, fallido… → tampoco: se
 *  retira lo que hubiera (la plata fantasma no existe). Puro →
 *  testeable. */
export function planPagoTrabajo(opts: {
  clienteId: string | number;
  nombre?: string;
  monto?: number | string;
  st: string;
  /** fecha Lima YYYY-MM-DD del día de la ruta (hoy) */
  fecha: string;
}): PlanChapeSync {
  const idEmp = idSyncPagoEmpresa(opts.fecha, opts.clienteId);
  const idRudy = idSyncPagoRudy(opts.fecha, opts.clienteId);
  const monto = Math.round((Number(opts.monto) || 0) * 100) / 100;
  const nombre = String(opts.nombre || '').trim().slice(0, 40) || 'Cliente';
  const st = String(opts.st || '');
  if (st === 'yape-rudy') {
    // te pagaron a TU Yape de cobros (Yape Rudy) → es plata de
    // clientes que vos separás → Yape de la EMPRESA de la sección Yape
    return {
      crear:
        monto > 0
          ? { id: idRudy, cuenta: 'empresa', monto, nota: `Cliente ${nombre} — pagó productos (Yape Rudy)` }
          : undefined,
      borrarIds: [idEmp],
    };
  }
  // yape-plin / POS / transferencia / jose-smith / pago-link /
  // empresa / yape-efectivo / mixto / efectivo / pendiente / fallido…
  // → la plata NO entró a ninguno de tus Yapes (se pagó directo a
  // las cuentas de la empresa, fue efectivo a la caja, o no pagó) →
  // nada se crea y lo viejo de este cliente se retira
  return { borrarIds: [idEmp, idRudy] };
}

/** 💜 FASE BI — cómo se anotan los viajes entregados de inDrive en
 *  tu Yape personal: 'entero' = lo que pagó el cliente (sin
 *  descontar la comisión) · 'neto' = lo que queda después de la
 *  comisión de inDrive · 'off' = no anotar automático. */
export type ModoYapeViajes = 'entero' | 'neto' | 'off';

/** default: ENTERO — la plata que de verdad entró al Yape (el
 *  cliente paga el monto completo; la comisión sale del saldo
 *  prepagado de inDrive, no del Yape). */
export const MODO_YAPE_VIAJES_DEF: ModoYapeViajes = 'entero';

/** sanea el modo crudo (config local/nube/backup) */
export function modoYapeViajesDe(bruto: unknown): ModoYapeViajes {
  return bruto === 'neto' || bruto === 'off' ? bruto : MODO_YAPE_VIAJES_DEF;
}

/** el viaje tal como lo necesita el plan (estructural: no
 *  importa el tipo de DriverTrack, se testea con objetos planos) */
export interface ViajeYapeLike {
  id: string | number;
  fecha?: string;
  entregado?: boolean;
  /** FASE AT: el pedido se canceló → no pagó nada */
  canceladoPor?: unknown;
  tarifa?: number | string;
  comision?: number | string;
  neto?: number | string;
  cliente?: string;
  zona?: string;
}

/** 💜 FASE BI — el plan de un VIAJE de inDrive: entregado → chape
 *  en tu Yape PERSONAL con origen inDriver y nota «Pagado por
 *  inDriver» (entero o neto según tu elección); desmarcado /
 *  cancelado / borrado / 'off' → se retira. Puro → testeable. */
export function planViajeIndriver(v: ViajeYapeLike | null | undefined, modo: unknown): PlanChapeSync {
  const m = modoYapeViajesDe(modo);
  const id = idSyncViajeIndriver(String(v?.fecha || ''), v?.id ?? '');
  if (!v || !v.id || m === 'off' || !v.entregado || v.canceladoPor) {
    return { borrarIds: [id] };
  }
  const tarifa = Math.round((Number(v.tarifa) || 0) * 100) / 100;
  const neto =
    Math.round(
      ((Number(v.neto) || 0) > 0 ? Number(v.neto) : tarifa - (Number(v.comision) || 0)) * 100
    ) / 100;
  const monto = m === 'neto' ? neto : tarifa;
  const partes = ['Pagado por inDriver'];
  const cliente = String(v.cliente || '').trim().slice(0, 40);
  const zona = String(v.zona || '').trim().slice(0, 40);
  if (cliente) partes.push(cliente);
  if (zona) partes.push(zona);
  return {
    crear:
      monto > 0
        ? { id, cuenta: 'personal', monto, origen: 'indriver', nota: partes.join(' · ').slice(0, 80) }
        : undefined,
    borrarIds: [],
  };
}
