// ═══════════════════════════════════════════════════════════
// 💰 CAJA CORE — RiderTrack V2 (Fase 3.39 · Paso 3 del plan)
// Cierre de caja + gastos del día. Núcleo PURO de cálculo, sin
// Firebase ni React (mismo patrón que odometroCore y
// mantenimientoCore) → se testea con Node directamente.
//
// La caja física del rider se arma así:
//   · Efectivo / Cambio          → entra S/ cobrar a la caja 💵
//   · Yape + Efectivo            → entra mEf, SALE el vuelto mVt
//   · Mixto                      → entra la parte efectivo mEf
//   · Yape Rudy / Yape-Plin / POS / Empresa / Transferencia… →
//     plata DIGITAL o de la empresa: NO pasa por la caja física
//   · Gastos pagados en EFECTIVO → salen de la caja
//   · Gastos pagados por YAPE    → NO salen de la caja física
//
//   esperado = fondo inicial + efectivo cobrado − gastos efectivo
//   diferencia = contado (lo que cuentas al final) − esperado
//   (> 0 sobrante, < 0 faltante)
// ═══════════════════════════════════════════════════════════

// ── Tipos ─────────────────────────────────────────────────

/** Un gasto del día (gasolina, comida, reparación...) */
export interface Gasto {
  id: string;
  /** ms epoch — también sirve de orden y de clave anti-dedupe */
  ts: number;
  /** categoría del catálogo (gasolina, aceite, comida...) */
  categoria: string;
  /** concepto libre corto ("6 galones", "menú Chifa") */
  concepto: string;
  /** S/ del gasto (siempre positivo) */
  monto: number;
  /** ¿con qué pagaste? efectivo = sale de la caja física */
  pago: 'efectivo' | 'yape';
  /** 🔓 FASE BL: día al que PERTENECE este gasto (YYYY-MM-DD).
   *  Sin esto, un gasto anotado HOY corrigiendo la caja de AYER
   *  caía en la caja de hoy y el día corregido nunca cuadraba
   *  (reporte de Rudy: «pongo lo que gasté para que me cuadre
   *  otra vez… y desaparece»). Los gastos VIEJOS no traen el
   *  campo → siguen cayendo en el día de su ts, como siempre. */
  fecha?: string;
}

/** Cliente "like" — lo mínimo que la caja necesita de la ruta */
export interface ClienteCajaLike {
  st?: string;
  cobrar?: number | string;
  mEf?: number | string;
  mYp?: number | string;
  mEmp?: number | string;
  mVt?: number | string;
}

/** 💜 FASE BC: st que cuentan como FALLIDOS en el mensaje al jefe —
 *  los MISMOS 6 del contador ❌ del header de Mi Ruta (useClientes
 *  cuenta 'reprogramar' como fallido) para que el número del cuadre
 *  cuadre con el que ves todo el día. */
const ST_FALLIDOS_CAJA = ['fallida', 'rechazado', 'cancelado', 'ausente', 'no-contesta', 'reprogramar'];

/** Resumen vivo de la caja del día */
export interface ResumenCaja {
  /** entregas cobradas (st entregado) */
  entregas: number;
  /** S/ que ENTRARON a la caja física (efectivo, mEf, − vuelto) */
  efectivoCobrado: number;
  /** S/ digitales A FAVOR DEL RIDER (yape-rudy + mYp de yape-efectivo) */
  digitalRider: number;
  /** S/ que cobra la empresa directo (empresa, pos, transferencia...) */
  empresa: number;
  /** total del día (efectivo + digital rider + empresa) */
  cobradoTotal: number;
  /** gastos de hoy pagados en efectivo */
  gastosEfectivo: number;
  /** gastos de hoy pagados por yape */
  gastosDigital: number;
  /** número de gastos de hoy */
  nGastos: number;
  /** fondo inicial + efectivoCobrado − gastosEfectivo */
  esperado: number;
  /** lo que el día te deja: efectivo + digital − gastos */
  netoDelDia: number;
  /** 💜 FASE BC: pedidos FALLIDOS de hoy (fallida, rechazado,
   *  cancelado, ausente, no-contesta, reprogramar — el mismo ❌ del
   *  header) → viaja en el cuadre al jefe ({fallidos}) */
  fallidos: number;
}

/** Cierre guardado — snapshot inmutable del día */
export interface CierreCaja {
  fecha: string;            // YYYY-MM-DD
  at: number;               // ms epoch del cierre
  fondoInicial: number;
  entregas: number;
  efectivoCobrado: number;
  digitalRider: number;
  empresa: number;
  gastosEfectivo: number;
  gastosDigital: number;
  esperado: number;
  contado: number;
  /** contado − esperado: > 0 sobrante, < 0 faltante */
  diferencia: number;
  netoDelDia: number;
  /** snapshot de los gastos del día (para el detalle) */
  gastos: Gasto[];
  nota?: string;
  /** 💜 FASE BC: pedidos FALLIDOS del día, congelados al cierre (los
   *  6 estados del ❌ del header) → viajan en el cuadre al jefe con
   *  {fallidos} / {detallePedidos}. Cierres viejos sin el campo → 0. */
  fallidos?: number;
  /** 🛵 FASE Q: tu paga por pedidos del día, congelada al cierre
   * (S/9 por entrega normal, S/12 en distrito lejano — FASE D).
   * Se descuenta del cuadre al jefe. Cierres viejos sin este
   * campo → descuento 0 → cuadre igual que la FASE O/P. */
  pagoRuta?: PagoRutaCierre;
}

/** 🛵 FASE Q — snapshot de tu paga por pedidos al cerrar la caja */
export interface PagoRutaCierre {
  /** la temporada estaba activa al cerrar */
  activo: boolean;
  /** pedidos entregados que cobran tarifa normal (S/9) */
  cantidadNormal: number;
  /** pedidos entregados que cobran tarifa lejana (S/12) */
  cantidadLejos: number;
  /** 💰 FASE BF: rechazados en puerta del día (pagan el MEDIO).
   *  Opcional — los cierres viejos no lo tienen → los lectores lo tratan como 0. */
  cantidadRechazados?: number;
  /** 💰 FASE BF: S/ de los rechazados (la mitad de su tarifa). Opcional. */
  montoRechazados?: number;
  /** S/ por pedido normal con el que se cerró el día */
  tarifaNormal: number;
  /** S/ por pedido lejano con el que se cerró el día */
  tarifaLejos: number;
  /** S/ total que te corresponde (normales + lejanos + medios) */
  total: number;
}

// ── Catálogo de gastos ────────────────────────────────────

export interface CategoriaGasto {
  id: string;
  icono: string;
  nombre: string;
}

export const CATEGORIAS_GASTO: CategoriaGasto[] = [
  { id: 'gasolina', icono: '⛽', nombre: 'Gasolina' },
  { id: 'aceite', icono: '🛢️', nombre: 'Aceite' },
  { id: 'reparacion', icono: '🔧', nombre: 'Reparación' },
  { id: 'comida', icono: '🍽️', nombre: 'Comida' },
  { id: 'peaje', icono: '🛃', nombre: 'Peaje' },
  { id: 'pasaje', icono: '🚏', nombre: 'Pasaje' },
  { id: 'otros', icono: '📦', nombre: 'Otros' },
];

const CATEGORIA_FALLBACK: CategoriaGasto = { id: 'otros', icono: '📦', nombre: 'Otros' };

export function categoriaInfo(id: string): CategoriaGasto {
  return CATEGORIAS_GASTO.find((c) => c.id === id) || CATEGORIA_FALLBACK;
}

// ── Estados de pago (mismas listas que realData.ts / stats.ts) ──

/** st entregados (mismos que ST_ENTREGADOS de stats.ts) */
export const ST_ENTREGADOS = [
  'efectivo', 'yape-rudy', 'yape-efectivo', 'mixto', 'pos',
  'transferencia', 'yape-plin', 'pago-link', 'jose-smith', 'empresa', 'cambio',
];

/** st que cobran la EMPRESA directo (no pasan por la caja) */
const ST_EMPRESA = ['empresa', 'pos', 'transferencia', 'pago-link', 'jose-smith', 'yape-plin'];

// ── Cálculo principal ─────────────────────────────────────

function num(v: number | string | undefined | null): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
}

/**
 * Arma el resumen de la caja del día.
 * @param clientes  clientes de HOY: la ruta viva + los snapshots
 *                  de las rutas cerradas hoy (historial_rutas)
 * @param gastos    gastos de HOY (ya filtrados por fecha)
 * @param fondo     S/ con los que abriste el día (cambio/vuelto)
 */
export function resumenCajaDia(clientes: ClienteCajaLike[], gastos: Gasto[], fondo: number | string): ResumenCaja {
  let entregas = 0;
  let efectivoCobrado = 0;
  let digitalRider = 0;
  let empresa = 0;
  let fallidos = 0; // 💜 FASE BC: el ❌ del header, para el cuadre al jefe

  for (const c of clientes || []) {
    const st = c.st || '';
    if (!ST_ENTREGADOS.includes(st)) {
      // 💜 FASE BC: los fallidos se cuentan aunque no paguen — el jefe
      // quiere saber cuántos pedidos no llegaron
      if (ST_FALLIDOS_CAJA.includes(st)) fallidos++;
      continue;
    }
    entregas++;
    const cobrar = num(c.cobrar);
    const mEf = num(c.mEf);
    const mYp = num(c.mYp);
    const mVt = num(c.mVt);

    switch (st) {
      case 'efectivo':
      case 'cambio':
        // todo el cobro entra en billetes a la caja
        efectivoCobrado += cobrar;
        break;
      case 'yape-rudy':
        // el cliente yapea a Rudy → digital, nunca toca la caja
        digitalRider += cobrar;
        break;
      case 'yape-efectivo':
        // parte en billetes, parte yape; el vuelto sale de la caja
        efectivoCobrado += mEf - mVt;
        digitalRider += mYp;
        break;
      case 'mixto':
        // la parte efectivo es tuya, la digital la cobra la empresa
        efectivoCobrado += mEf;
        empresa += num(c.mEmp);
        break;
      default:
        if (ST_EMPRESA.includes(st)) {
          empresa += cobrar;
        } else {
          // estado entregado desconocido → lo menos sorpresivo:
          // contarlo como cobro de la empresa (no inventar efectivo)
          empresa += cobrar;
        }
    }
  }

  let gastosEfectivo = 0;
  let gastosDigital = 0;
  for (const g of gastos || []) {
    const monto = Math.abs(num(g.monto));
    if (g.pago === 'yape') gastosDigital += monto;
    else gastosEfectivo += monto;
  }

  const cobradoTotal = efectivoCobrado + digitalRider + empresa;
  const fondoNum = num(fondo);
  const esperado = fondoNum + efectivoCobrado - gastosEfectivo;
  const netoDelDia = efectivoCobrado + digitalRider - gastosEfectivo - gastosDigital;

  return {
    entregas,
    efectivoCobrado,
    digitalRider,
    empresa,
    cobradoTotal,
    gastosEfectivo,
    gastosDigital,
    nGastos: (gastos || []).length,
    esperado,
    netoDelDia,
    fallidos,
  };
}

/** diferencia = contado − esperado (positivo = sobrante) */
export function calcularDiferencia(esperado: number, contado: number): number {
  return contado - esperado;
}

/**
 * 🔓 FASE BM — el resumen del RE-CIERRE de una caja reabierta.
 * Reporte de Rudy (14-dic): reabría la caja del día anterior para
 * corregirla y, con la ruta de HOY ya asignada, el cierre contaba
 * los pedidos de HOY (o de los dos días juntos) — el monto no
 * cuadraba nunca. Ahora los PEDIDOS del día NO se recalculan
 * desde la ruta viva ni desde el historial (que puede tardar o
 * fallar con datos móviles): salen CONGELADOS del cierre original
 * — la ruta que ya habías terminado ese día. Solo los GASTOS se
 * recalculan (los de la fecha: es lo que estás corrigiendo) y el
 * fondo es el que ESE día arrancó. Puro: testeable con Node.
 */
export function resumenDeCierreReabierto(cierre: CierreCaja, gastos: Gasto[]): ResumenCaja {
  let gastosEfectivo = 0;
  let gastosDigital = 0;
  for (const g of gastos || []) {
    const monto = Math.abs(num(g.monto));
    if (g.pago === 'yape') gastosDigital += monto;
    else gastosEfectivo += monto;
  }
  const efectivoCobrado = num(cierre.efectivoCobrado);
  const digitalRider = num(cierre.digitalRider);
  const empresa = num(cierre.empresa);
  return {
    entregas: num(cierre.entregas),
    efectivoCobrado,
    digitalRider,
    empresa,
    cobradoTotal: efectivoCobrado + digitalRider + empresa,
    gastosEfectivo,
    gastosDigital,
    nGastos: (gastos || []).length,
    esperado: num(cierre.fondoInicial) + efectivoCobrado - gastosEfectivo,
    netoDelDia: efectivoCobrado + digitalRider - gastosEfectivo - gastosDigital,
    fallidos: num(cierre.fallidos),
  };
}

// ── Filtros y helpers de gastos ───────────────────────────

/** fecha local YYYY-MM-DD de un ts (ms) */
export function fechaLocalDe(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

/** 🔓 FASE BL: el día de un gasto — su campo `fecha` si lo trae
 *  (gasto anotado corrigiendo la caja de OTRO día), si no el día
 *  de su ts (como toda la vida). */
export function fechaDeGasto(g: Gasto): string {
  return typeof g?.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(g.fecha)
    ? g.fecha
    : fechaLocalDe(g?.ts || 0);
}

/** se queda solo con los gastos de esa fecha YYYY-MM-DD */
export function gastosDeFecha(gastos: Gasto[], fechaISO: string): Gasto[] {
  return (gastos || []).filter((g) => fechaDeGasto(g) === fechaISO);
}

/** ¿hay un cierre guardado de esa fecha? (el más reciente) */
export function cierreDeFecha(cierres: CierreCaja[], fechaISO: string): CierreCaja | null {
  const delDia = (cierres || []).filter((c) => c.fecha === fechaISO);
  if (delDia.length === 0) return null;
  return delDia.reduce((a, b) => (b.at > a.at ? b : a));
}

// ── 📅 FASE BE: la fecha del cierre se elige ────────────────

/** 📅 FASE BE: hasta cuántos días atrás puede ser la fecha de un
 *  cierre. Más atrás no tiene sentido (los gastos sueltos ya se
 *  podaron a los 45 días y la ruta de ese día no está en ningún
 *  lado) — y evita cierres "fantasma" de hace meses por toque
 *  accidental en el calendario del celular. */
export const MAX_DIAS_ATRAS_CIERRE = 60;

/**
 * 📅 FASE BE — sanea la fecha de un cierre. Reporte de Rudy:
 * «terminé mi ruta el 2 de noviembre pero me olvidé cerrar caja;
 * al día siguiente la cierro y me queda con la fecha del 3, que
 * no es correcto porque el 3 es otra ruta nueva». Ahora la fecha
 * SE ELIGE al cerrar (y se puede cambiar después) — este helper
 * decide si la fecha que llegó es de verdad un día utilizable:
 *   · formato YYYY-MM-DD y fecha de calendario REAL (2026-02-31
 *     no existe) — el <input type="date"> ya lo garantiza en la
 *     app, esto defiende al servicio de cualquier otra fuente
 *   · no futura (cerrar la caja de mañana no tiene sentido)
 *   · a lo sumo MAX_DIAS_ATRAS_CIERRE días atrás
 * Si algo no cuadra → devuelve `hoy` (el comportamiento de toda
 * la vida, cero sorpresas). Puro: `hoy` entra por parámetro →
 * testeable con Node sin relojes falsos.
 */
export function normalizarFechaCierre(bruto: unknown, hoy: string): string {
  const t = typeof bruto === 'string' ? bruto.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return hoy;
  const [yS, mS, dS] = t.split('-');
  const y = Number(yS);
  const mes = Number(mS);
  const d = Number(dS);
  // fecha de calendario real (new Date aplana 2026-02-31 → 3-mar)
  const dt = new Date(y, mes - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mes - 1 || dt.getDate() !== d) return hoy;
  // YYYY-MM-DD se compara bien como texto (mismo largo, ceros a la izq)
  if (t > hoy) return hoy; // futuro → hoy
  if (t < hoy) {
    const limite = new Date(`${hoy}T00:00:00`);
    limite.setDate(limite.getDate() - MAX_DIAS_ATRAS_CIERRE);
    const p = (n: number) => String(n).padStart(2, '0');
    const limiteISO = `${limite.getFullYear()}-${p(limite.getMonth() + 1)}-${p(limite.getDate())}`;
    if (t < limiteISO) return hoy; // muy viejo → hoy
  }
  return t;
}

// ── Formato ───────────────────────────────────────────────

/** 12.5 → "S/ 12.50" (sin símbolo raro, siempre 2 decimales) */
export function formatearSoles(n: number): string {
  const v = Number.isFinite(n) ? n : 0;
  const signo = v < 0 ? '− ' : '';
  return `${signo}S/ ${Math.abs(v).toFixed(2)}`;
}

/** S/ + etiqueta de la diferencia (sobrante/faltante/cuadra) */
export function etiquetaDiferencia(dif: number): { texto: string; clase: 'ok' | 'sobra' | 'falta' } {
  const e = 0.01; // tolerancia de centavos por redondeo
  if (Math.abs(dif) <= e) return { texto: '✓ cuadra exacto', clase: 'ok' };
  if (dif > 0) return { texto: `sobran ${formatearSoles(dif)}`, clase: 'sobra' };
  return { texto: `faltan ${formatearSoles(Math.abs(dif))}`, clase: 'falta' };
}

/** hora corta "18:42" de un ts */
export function horaCorta(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "23 ago" de un ISO YYYY-MM-DD */
export function fechaCorta(iso: string): string {
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
  const [, m, d] = iso.split('-').map(Number);
  if (!m || !d) return iso;
  return `${d} ${MESES[(m || 1) - 1]}`;
}

// ── Mensaje para el grupo MATE ────────────────────────────

/**
 * Arma el mensaje de WhatsApp del cierre (lo manda el bot con la
 * acción enviar_grupo_mate). Formato tipo v1: compacto y legible.
 */
export function armarMensajeCierre(cierre: CierreCaja, riderNombre?: string): string {
  const L: string[] = [];
  const quien = riderNombre?.trim() || 'Rider';
  L.push(`💰 *CIERRE DE CAJA — ${quien}*`);
  L.push(`📅 ${cierre.fecha}`);
  L.push('');
  L.push(`📦 Entregas: ${cierre.entregas}`);
  L.push(`💵 Efectivo cobrado: S/ ${cierre.efectivoCobrado.toFixed(2)}`);
  if (cierre.digitalRider > 0) {
    L.push(`📱 Yape digital: S/ ${cierre.digitalRider.toFixed(2)}`);
  }
  if (cierre.empresa > 0) {
    L.push(`🏪 Empresa: S/ ${cierre.empresa.toFixed(2)}`);
  }
  L.push(`🧾 Total día: S/ ${(cierre.efectivoCobrado + cierre.digitalRider + cierre.empresa).toFixed(2)}`);
  L.push('');
  if (cierre.gastos.length > 0) {
    L.push('💸 *Gastos:*');
    for (const g of cierre.gastos) {
      const cat = categoriaInfo(g.categoria);
      const det = g.concepto ? ` — ${g.concepto}` : '';
      L.push(`  ${cat.icono} ${cat.nombre}: S/ ${Math.abs(g.monto).toFixed(2)}${det}`);
    }
    L.push('');
  }
  L.push(`🔑 Fondo inicial: S/ ${cierre.fondoInicial.toFixed(2)}`);
  L.push(`🧮 Esperado en caja: S/ ${cierre.esperado.toFixed(2)}`);
  L.push(`🤲 Contado: S/ ${cierre.contado.toFixed(2)}`);
  const dif = cierre.diferencia;
  if (Math.abs(dif) <= 0.01) {
    L.push('✅ Caja cuadra exacto');
  } else if (dif > 0) {
    L.push(`⚠️ Sobran S/ ${dif.toFixed(2)}`);
  } else {
    L.push(`🔴 Faltan S/ ${Math.abs(dif).toFixed(2)}`);
  }
  L.push('');
  L.push(`🏷️ Neto del día (− gastos): S/ ${cierre.netoDelDia.toFixed(2)}`);
  if (cierre.nota?.trim()) {
    L.push('');
    L.push(`📝 ${cierre.nota.trim()}`);
  }
  return L.join('\n');
}

// ── Cuadre de entrega (FASE O) ────────────────────────────

/** Cómo le entregás la plata a tu jefe al final del día */
export interface CuadreEntrega {
  /** 🛵 FASE Q: tu paga de la ruta — se queda contigo, no se entrega */
  loTuyo: number;
  /** 🛵 FASE S: cuánto de tu paga te lo descuentás del Yape antes de
   * depositar (lo normal: TODA tu paga — así lo hace Rudy en la vida
   * real, el efectivo va completo al jefe) */
  pagaDelYape: number;
  /** 🛵 FASE S: si el Yape del día no alcanzó para cubrir tu paga,
   * lo que te quedás de los billetes (día cobrado casi todo en efectivo) */
  pagaDelEfectivo: number;
  /** 🛵 FASE Q: si tu paga superó toda la plata del día, lo que la
   * empresa te tiene que completar (se ve en el mensaje al jefe) */
  teDebe: number;
  /** lo que le das en billetes (lo que contaste − tu fondo; tu paga
   * YA no sale de acá, salvo que el Yape no alcanzara para cubrirla) */
  efectivo: number;
  /** lo que depositás por Yape (el digital del día − tu paga) */
  yape: number;
  /** efectivo + yape = todo lo que recibe por tu mano */
  total: number;
}

/**
 * FASE Q — tu paga de la ruta puede llegar como número (preview
 * en vivo) o como el snapshot del cierre (objeto con .total).
 * Cualquier cosa rara (null, texto, objeto sin total) → 0 → el
 * cuadre queda igual que la FASE O/P (sin descuento).
 */
function pagoRutaTotal(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.max(0, v);
  if (v && typeof v === 'object') {
    const n = Number((v as Record<string, unknown>).total);
    if (Number.isFinite(n)) return Math.max(0, n);
  }
  return 0;
}

/**
 * FASE O + Q + S — el cuadre de la entrega. La app dice "te quedó
 * S/400 en efectivo y S/300 en yape", pero en la vida real (yapeos,
 * cambios, vueltos) a veces tenés OTRA plata en la mano. Este
 * cálculo parte de lo que CONTASTE al cerrar y reparte el total:
 *   · loTuyo = tu paga por pedidos (S/9 × normales + S/12 × lejanos
 *     + el MEDIO de los rechazados, FASE D/BF) — se queda contigo
 *   · FASE S: tu paga te la descontás del YAPE primero (Rudy: "si
 *     tengo 140 en el Yape le resto mis 72 y me los paso a mi
 *     cuenta") → el efectivo contado va COMPLETO al jefe. Si el
 *     Yape del día no alcanza a cubrir tu paga, el resto sale de
 *     los billetes (pagaDelEfectivo)
 *   · efectivo = contado − fondo (− lo que faltó de tu paga si el
 *     Yape no alcanzó) — el fondo es tuyo, no se entrega
 *   · yape = (neto del día − loTuyo) − efectivo (lo que depositás:
 *     el digital del día menos tu paga; gastos ya descontados)
 *   · teDebe = si tu paga superó TODO el neto del día, lo que la
 *     empresa te tiene que completar (pasa cuando casi todo se
 *     cobró directo por la empresa)
 */
export function calcularCuadreEntrega(e: {
  contado: number;
  fondoInicial: number;
  netoDelDia: number;
  /** 🛵 FASE Q: tu paga por pedidos del día (número o snapshot) */
  pagoRuta?: number | PagoRutaCierre;
}): CuadreEntrega {
  const loTuyo = pagoRutaTotal(e.pagoRuta);
  // billetes sin el fondo (el fondo es tuyo, no se entrega)
  const efectivoSinFondo = e.contado - e.fondoInicial;
  // lo digital del día según lo que contaste: lo que falta del neto
  const yapeDisponible = Math.max(0, e.netoDelDia - Math.max(0, efectivoSinFondo));
  // FASE S: tu paga sale PRIMERO del Yape — el efectivo va completo
  const pagaDelYape = Math.min(loTuyo, yapeDisponible);
  // si el Yape no alcanza, el resto de tu paga sale de los billetes
  const pagaDelEfectivo = Math.max(0, loTuyo - yapeDisponible);
  const efectivo = Math.max(0, efectivoSinFondo - pagaDelEfectivo);
  const totalJefe = Math.max(0, e.netoDelDia - loTuyo);
  const yape = Math.max(0, totalJefe - efectivo);
  const teDebe = Math.max(0, loTuyo - e.netoDelDia);
  return { loTuyo, pagaDelYape, pagaDelEfectivo, teDebe, efectivo, yape, total: efectivo + yape };
}

/**
 * FASE O (redefinida en P) — mensaje directo para el WhatsApp del
 * jefe: ahora es la plantilla por defecto aplicada al cierre (ver
 * PLANTILLA_CUADRE_DEFECTO). SIN "sobran/faltan" y SIN el split
 * según la app — solo lo que entregás en efectivo y lo que
 * depositás por Yape, calculado desde lo que CONTASTE.
 */
export function armarMensajeCuadreJefe(cierre: CierreCaja, riderNombre?: string): string {
  return aplicarPlantillaCuadre(PLANTILLA_CUADRE_DEFECTO, cierre, riderNombre);
}

/** FASE O — normaliza el WhatsApp del jefe: solo dígitos; 9 dígitos → 51 (Perú) */
export function normalizarCelJefe(texto: string): string {
  const d = (texto || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 9) return '51' + d;
  return d;
}

// ── Plantillas del cuadre (FASE P) ─────────────────────────

/** Una plantilla guardada del mensaje al jefe (FASE P) */
export interface PlantillaCuadre {
  id: string;
  /** nombre corto ("Corto", "Con gastos"…) */
  nombre: string;
  /** texto con variables {efectivo} {yape} {total}… */
  texto: string;
  /** ms epoch de creación/edición */
  at: number;
}

/** id de plantilla aleatorio (prefijo anti-colisión) */
export function nuevoPlantillaId(): string {
  return `pl${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * FASE P — la plantilla por defecto del mensaje al jefe. LIMPIA:
 * sin "sobran/faltan" ni el split según la app (pedido de Rudy:
 * si la app calculó 150 pero contaste 270, el mensaje dice
 * directamente "te entrego 270" — sin comparaciones que confundan
 * al jefe). Los números salen de lo que CONTASTE.
 */
export const PLANTILLA_CUADRE_DEFECTO = [
  '💰 *CUADRE DEL DÍA — {nombre}*',
  '📅 {fecha}',
  '',
  '💵 *Cobrado del día: {cobrado}*',
  '{detallePedidos}',
  '{empresa}',
  '{gastos}',
  '{loTuyo}',
  '',
  '🤲 *Te entrego en efectivo: {efectivo}*',
  '📲 *El resto te lo deposito por Yape: {yape}*',
  '{teDebe}',
  '',
  '📄 *Recibe en total: {total}*',
  '{nota}',
].join('\n');

/** Variables disponibles para las plantillas (para los chips de la UI) */
export const VARIABLES_CUADRE: { clave: string; ej: string }[] = [
  { clave: 'nombre', ej: 'Rudy' },
  { clave: 'fecha', ej: '8 oct' },
  { clave: 'entregas', ej: '12' },
  { clave: 'cobrado', ej: 'S/ 1182.37' },
  { clave: 'efectivo', ej: 'S/ 300.00' },
  { clave: 'yape', ej: 'S/ 882.37' },
  { clave: 'total', ej: 'S/ 1182.37' },
  { clave: 'loTuyo', ej: '🛵 Mi paga de la ruta (10 pedidos + 2 al medio): S/ 99.00 — ya descontada del Yape (vacío si no hay)' },
  { clave: 'teDebe', ej: '⚠️ La empresa me queda debiendo: S/ 40.00 (vacío si no hay)' },
  { clave: 'gastos', ej: '· gastos de la ruta: S/ 20.00 (2) — ya descontados (vacío si no hay)' },
  { clave: 'empresa', ej: '· la empresa cobra directo: S/ 80.00 (vacío si no hay)' },
  { clave: 'nota', ej: '📝 tu nota del cierre (vacío si no hay)' },
  // 💜 FASE BC: el detalle de pedidos que pidió Rudy — “cuántos
  // pedidos son de 9, cuántos de 12, cuántos fallidos”
  { clave: 'detallePedidos', ej: '📦 Pedidos: 8 de S/ 9 + 2 de S/ 12 (lejos) + 1 rechazado al medio (S/ 4.50) · 10 entregados · ❌ fallidos: 1 (vacío si no hubo)' },
  { clave: 'pedidos9', ej: '8 (los de tarifa normal)' },
  { clave: 'pedidos12', ej: '2 (los de distrito lejano)' },
  { clave: 'medios', ej: '1 (rechazados en puerta: pagan la mitad)' },
  { clave: 'fallidos', ej: '1 (fallida, rechazado, cancelado, ausente, no-contesta o reprogramar — el rechazado te paga el medio)' },
];

/**
 * FASE P — aplica una plantilla al cierre: reemplaza las
 * variables {efectivo} {yape} {total}… por los números REALES del
 * día (calculados desde lo que contaste). Las variables
 * desconocidas quedan literal. Las líneas que quedan vacías
 * (gastos/empresa/nota cuando no hay) se colapsan.
 */
export function aplicarPlantillaCuadre(texto: string, cierre: CierreCaja, riderNombre?: string): string {
  const q = calcularCuadreEntrega(cierre); // FASE Q: lee cierre.pagoRuta (objeto) si está
  const mon = (n: number) => `S/ ${Math.max(0, n).toFixed(2)}`;
  const gastos = cierre.gastosEfectivo + cierre.gastosDigital;
  const pr = cierre.pagoRuta;
  const nPedidos = (pr?.cantidadNormal || 0) + (pr?.cantidadLejos || 0) + (pr?.cantidadRechazados || 0);
  const mapa: Record<string, string> = {
    nombre: riderNombre?.trim() || 'Rider',
    fecha: fechaCorta(cierre.fecha),
    entregas: String(cierre.entregas),
    cobrado: mon(cierre.efectivoCobrado + cierre.digitalRider + cierre.empresa),
    efectivo: mon(q.efectivo),
    yape: mon(q.yape),
    total: mon(q.total),
    // 💜 FASE BC: el detalle de pedidos que pidió Rudy — “que sea un
    // poco más detallado: cuántos pedidos son de 9, cuántos de 12,
    // cuántos fallidos”. pedidos9/pedidos12 salen del snapshot de la
    // temporada (pagoRuta); fallidos, del cierre. Sin temporada → la
    // línea solo dice entregados + fallidos.
    pedidos9: String(pr?.cantidadNormal ?? 0),
    pedidos12: String(pr?.cantidadLejos ?? 0),
    fallidos: String(cierre.fallidos ?? 0),
    // 💰 FASE BF: rechazados en puerta (pagan el medio) — para plantillas propias
    medios: String(pr?.cantidadRechazados ?? 0),
    detallePedidos: (() => {
      const fall = cierre.fallidos ?? 0;
      const entregados = cierre.entregas ?? 0;
      if (entregados <= 0 && fall <= 0) return '';
      if (pr && (pr.cantidadNormal > 0 || pr.cantidadLejos > 0 || (pr.cantidadRechazados || 0) > 0)) {
        const partes = [`${pr.cantidadNormal} de S/ ${pr.tarifaNormal.toFixed(0)}`];
        if (pr.cantidadLejos > 0) partes.push(`${pr.cantidadLejos} de S/ ${pr.tarifaLejos.toFixed(0)} (lejos)`);
        // 💰 FASE BF: los rechazados en puerta pagan el MEDIO
        if ((pr.cantidadRechazados || 0) > 0) {
          partes.push(`${pr.cantidadRechazados} rechazado${(pr.cantidadRechazados || 0) === 1 ? '' : 's'} al medio (S/ ${(pr.montoRechazados || 0).toFixed(2)})`);
        }
        return `📦 Pedidos: ${partes.join(' + ')} · ${entregados} entregados · ❌ fallidos: ${fall}`;
      }
      return `📦 Pedidos: ${entregados} entregados · ❌ fallidos: ${fall}`;
    })(),
    // 🛵 FASE S: la línea de tu paga ahora dice DE DÓNDE la restaste —
    // del Yape (lo normal), del efectivo (día sin digital) o mezcla
    loTuyo: (() => {
      if (q.loTuyo <= 0) return '';
      const base = `🛵 Mi paga de la ruta (${nPedidos || cierre.entregas} pedidos): ${mon(q.loTuyo)} — ya descontada`;
      if (q.pagaDelEfectivo <= 0) return `${base} del Yape`;
      if (q.pagaDelYape <= 0) return `${base} del efectivo`;
      return `${base} (${mon(q.pagaDelYape)} del Yape + ${mon(q.pagaDelEfectivo)} del efectivo)`;
    })(),
    teDebe: q.teDebe > 0 ? `⚠️ La empresa me queda debiendo: ${mon(q.teDebe)}` : '',
    gastos: gastos > 0 ? `· gastos de la ruta: ${mon(gastos)} (${cierre.gastos.length}) — ya descontados` : '',
    empresa: cierre.empresa > 0 ? `· la empresa cobra directo: ${mon(cierre.empresa)} (no pasa por mis manos)` : '',
    nota: cierre.nota?.trim() ? `📝 ${cierre.nota.trim()}` : '',
  };
  const reemplazo = (texto || '').replace(/\{(\w+)\}/g, (m, k: string) => (k in mapa ? mapa[k] : m));
  // líneas: trim individual + colapsar vacías múltiples (variables vacías)
  return reemplazo
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** máximo de plantillas guardadas */
export const MAX_PLANTILLAS_CUADRE = 10;

/**
 * FASE P — saneo defensivo de las plantillas guardadas (viene de
 * localStorage / JSON que puede venir roto): filtra basura, corta
 * nombres/textos largos y respeta el máximo.
 */
export function normalizarPlantillasCuadre(bruto: unknown): PlantillaCuadre[] {
  if (!Array.isArray(bruto)) return [];
  const fuera: PlantillaCuadre[] = [];
  for (const p of bruto) {
    if (!p || typeof p !== 'object') continue;
    const nombre = String((p as Record<string, unknown>).nombre || '').trim().slice(0, 40);
    const texto = String((p as Record<string, unknown>).texto || '').slice(0, 4000);
    if (!nombre || !texto.trim()) continue;
    const id = String((p as Record<string, unknown>).id || '') || nuevoPlantillaId();
    const at = Number((p as Record<string, unknown>).at) || Date.now();
    fuera.push({ id, nombre, texto, at });
  }
  return fuera.slice(0, MAX_PLANTILLAS_CUADRE);
}

// ── Fusiones local vs remoto ──────────────────────────────

/** id de gasto aleatorio (prefijo anti-colisión con remoto) */
export function nuevoGastoId(): string {
  return `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * 🔄 FASE W — TOMBSTONES de la caja: qué se borró y cuándo.
 * El merge local↔nube es por UNIÓN (nada se pisa), pero sin esto
 * lo que borrás en un celular lo resucitaría el merge (la nube
 * todavía lo tiene). Con el tombstone, cualquier teléfono sabe
 * "esto se borró DESPUÉS de lo que dice el ítem" → lo mantiene
 * borrado. Si volvés a agregar/cerrar, el ítem nuevo tiene su
 * propio ts/at posterior → sobrevive al filtro.
 */
export interface BorradoCaja {
  /** gastos eliminados: id + cuándo se borró */
  gastos: { id: string; ts: number }[];
  /** cierres reabiertos: fecha + cuándo se borró */
  cierres: { fecha: string; ts: number }[];
}

export const BORRADO_VACIO: BorradoCaja = { gastos: [], cierres: [] };

/** tombstone de un gasto que se está borrando ahora */
export function tombstoneGasto(id: string): { id: string; ts: number } {
  return { id, ts: Date.now() };
}

/** tombstone de un cierre (reabrir) que se está borrando ahora */
export function tombstoneCierre(fecha: string): { fecha: string; ts: number } {
  return { fecha, ts: Date.now() };
}

/** Une dos sets de tombstones (por clave, gana el más reciente) */
export function fusionarBorrados(a?: BorradoCaja | null, b?: BorradoCaja | null): BorradoCaja {
  const gastos = new Map<string, { id: string; ts: number }>();
  for (const t of [...(a?.gastos || []), ...(b?.gastos || [])]) {
    if (!t?.id) continue;
    const previo = gastos.get(t.id);
    if (!previo || (t.ts || 0) >= (previo.ts || 0)) gastos.set(t.id, t);
  }
  const cierres = new Map<string, { fecha: string; ts: number }>();
  for (const t of [...(a?.cierres || []), ...(b?.cierres || [])]) {
    if (!t?.fecha) continue;
    const previo = cierres.get(t.fecha);
    if (!previo || (t.ts || 0) >= (previo.ts || 0)) cierres.set(t.fecha, t);
  }
  return { gastos: [...gastos.values()], cierres: [...cierres.values()] };
}

/** Saca tombstones viejos (más de `dias` días) — el merge ya no
 * los necesita: lo que iba a resucitar ya no existe en la nube */
export function podarBorrados(b: BorradoCaja, dias: number): BorradoCaja {
  const limite = Date.now() - dias * 24 * 60 * 60 * 1000;
  const vivos = (t: { ts: number }) => (t.ts || 0) >= limite;
  return { gastos: b.gastos.filter(vivos), cierres: b.cierres.filter(vivos) };
}

/**
 * Aplica los tombstones a gastos y cierres: fuera todo lo que se
 * borró DESPUÉS de su propio ts/at (re-agregar/re-cerrar crea
 * ítems más nuevos → sobreviven, que es lo correcto).
 *
 * OJO con los empates (mismo ms): los ids de gasto NUNCA se
 * reutilizan (nuevoGastoId es único) → el tombstone gana y listo.
 * Los cierres se re-crean con la MISMA fecha → el re-cierre gana
 * el empate (así reabrir+cerrar en el mismo ms no se pierde).
 */
export function filtrarBorrados(
  gastos: Gasto[],
  cierres: CierreCaja[],
  b?: BorradoCaja | null
): { gastos: Gasto[]; cierres: CierreCaja[] } {
  if (!b || (!b.gastos.length && !b.cierres.length)) return { gastos, cierres };
  const gastosFuera = new Map(b.gastos.map((t) => [t.id, t.ts || 0]));
  const cierresFuera = new Map(b.cierres.map((t) => [t.fecha, t.ts || 0]));
  return {
    gastos: gastos.filter((g) => !g || (gastosFuera.get(g.id) || 0) < (g.ts || 0)),
    cierres: cierres.filter((c) => !c || (cierresFuera.get(c.fecha) || 0) <= (c.at || 0)),
  };
}

/**
 * Fusiona gastos locales y remotos: dedupe por id, gana el más
 * reciente si se repite (ts mayor). Ordenado desc por ts.
 */
export function fusionarGastos(a: Gasto[], b: Gasto[]): Gasto[] {
  const mapa = new Map<string, Gasto>();
  for (const g of [...(a || []), ...(b || [])]) {
    if (!g || !g.id) continue;
    const previo = mapa.get(g.id);
    if (!previo || (g.ts || 0) >= (previo.ts || 0)) mapa.set(g.id, g);
  }
  return Array.from(mapa.values()).sort((x, y) => (y.ts || 0) - (x.ts || 0));
}

/**
 * Fusiona cierres locales y remotos: un cierre por fecha (gana
 * el de `at` mayor). Ordenado desc por at.
 */
export function fusionarCierres(a: CierreCaja[], b: CierreCaja[]): CierreCaja[] {
  const mapa = new Map<string, CierreCaja>();
  for (const c of [...(a || []), ...(b || [])]) {
    if (!c || !c.fecha) continue;
    const previo = mapa.get(c.fecha);
    if (!previo || (c.at || 0) >= (previo.at || 0)) mapa.set(c.fecha, c);
  }
  return Array.from(mapa.values()).sort((x, y) => (y.at || 0) - (x.at || 0));
}

/** máximo de cierres que se guardan (historial) */
export const MAX_CIERRES = 90;

/** días que sobrevive un gasto suelto (sin cierre) en el store */
export const MAX_DIAS_GASTO = 45;
