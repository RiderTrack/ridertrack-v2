// ═══════════════════════════════════════════════════════════
// 💾 DriverTrack — Persistencia local (localStorage) + helpers
// Local-first: los datos viven en el teléfono. Backup JSON en Ajustes.
// ═══════════════════════════════════════════════════════════

import { ConfigDT, Gasto, RECARGA_DEFECTO, RecargaSemanal, ResumenDia, TIPOS_GASTO, TipoGasto, Viaje } from './types';
// 💜 FASE BC: saneo de la librería de mensajes QR
import { sanearLibreriaQr } from './mensajesQr';
// FASE BA: 📊 migración del % de inDrive al valor real (14.9%)
import { migrarPctIndrive } from './services/recarga';
// FASE C: ☁️ cada cambio en el storage avisa al sync de la nube
// (si hay sesión abierta, sube con debounce; si no, no hace nada)
import { avisarCambioDT } from './services/syncDT';

const K_VIAJES = 'dt_viajes_v1';
const K_CONFIG = 'dt_config_v1';
const K_GASTOS = 'dt_gastos_v1'; // F-ID6: 💸 gastos que descuentan del neto
const K_META_FECHA = 'dt_meta_celebrada_fecha';

export const CONFIG_DEFECTO: ConfigDT = {
  metaDiaria: 100,
  comisiones: { indrive: 14.9, rappi: 25, pedidosya: 25, directo: 0 }, // FASE BA: % real de inDrive (antes 10)
  yape: { numero: '', titular: '', qrBase64: '' },
  plin: { numero: '', titular: '', qrBase64: '' },
  geminiKey: '',
  claudeKey: '',
  miNombre: '',
  miCelular: '',
  robotActivo: false,
  robotUrl: 'http://127.0.0.1:3001',
  robotToken: 'rudy-drivertrack',
};

export function fechaHoy(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${dia}`;
}

export function horaAhora(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function fechaBonita(f: string): string {
  const [y, m, d] = f.split('-').map(Number);
  const dias = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
  const dt = new Date(y, m - 1, d);
  return `${dias[dt.getDay()]} ${d} ${meses[m - 1]}`;
}

export function cargarViajes(): Viaje[] {
  try {
    const raw = localStorage.getItem(K_VIAJES);
    if (!raw) return [];
    const lista = JSON.parse(raw) as Partial<Viaje>[];
    // F-ID2.5/2.6: los viajes guardados antes no tienen
    // direccion/celular/yape → se completan vacíos para que no rompan nada
    // F-ID3: ídem con kmGPS/duracionSeg (los viejos no se grabaron con GPS)
    return lista.map(v => ({
      ...v,
      direccion: v.direccion ?? '',
      dirA: v.dirA ?? '',               // FASE C: dirección de recojo (A)
      celular: v.celular ?? '',
      celularEnvia: v.celularEnvia ?? '',   // FASE C: quién envía
      celularRecibe: v.celularRecibe ?? '', // FASE C: quién recibe
      yapeNombre: v.yapeNombre ?? '',
      yapeNumero: v.yapeNumero ?? '',
      kmGPS: v.kmGPS ?? 0,
      duracionSeg: v.duracionSeg ?? 0,
      // FASE F: ✓ entrega completada + km/min A→B calculados (viajes
      // viejos no los tienen — undefined = todavía no calculado / no marcado)
      entregado: v.entregado === true,
      ...(v.entregadoHora ? { entregadoHora: v.entregadoHora } : {}),
      ...(v.kmEstimado != null ? { kmEstimado: v.kmEstimado } : {}),
      ...(v.minEstimados != null ? { minEstimados: v.minEstimados } : {}),
      // FASE H: 📷 evidencia de la entrega (foto comprimida + hora) —
      // undefined en los viajes viejos o sin foto
      ...(v.fotoEntrega ? { fotoEntrega: v.fotoEntrega } : {}),
      ...(v.fotoEntregaHora ? { fotoEntregaHora: v.fotoEntregaHora } : {}),
    })) as Viaje[];
  } catch {
    return [];
  }
}

export function guardarViajes(v: Viaje[]): void {
  // FASE H: las FOTOS de evidencia pesan casi como las rutas GPS —
  // si hay que alivianar, se sueltan las de los viajes MÁS VIEJOS
  // primero (junto con las rutas); los números nunca se pierden.
  const alivianar = (x: Viaje, conFoto: boolean): Viaje =>
    conFoto ? x : { ...x, fotoEntrega: undefined, fotoEntregaHora: undefined };
  try {
    localStorage.setItem(K_VIAJES, JSON.stringify(v));
  } catch {
    // F-ID3: las RUTAS GPS (los trazados para el mapa) son lo más
    // pesado. Si el localStorage se llena, se sueltan las rutas de
    // los viajes MÁS VIEJOS (los km numéricos quedan, solo se
    // pierde el dibujo) y se reintenta.
    try {
      const alivianados = v.map((x, i) =>
        i < v.length / 2
          ? alivianar({ ...x, ruta: undefined }, false)
          : alivianar(x, true),
      );
      localStorage.setItem(K_VIAJES, JSON.stringify(alivianados));
    } catch {
      // último recurso: sin rutas ni fotos en absoluto, los números nunca se pierden
      try {
        localStorage.setItem(
          K_VIAJES,
          JSON.stringify(v.map(x => alivianar({ ...x, ruta: undefined }, false))),
        );
      } catch {
        /* sin espacio ni para eso: no hay mucho más que hacer */
      }
    }
  }
  avisarCambioDT(); // ☁️ FASE C
}

/** FASE K: la recarga semanal viaja entera entre cels/backups — acá se
 *  limpia lo que venga raro (texto en números, días 0…). */
function normalizarRecarga(r?: Partial<RecargaSemanal>): RecargaSemanal {
  const base = { ...RECARGA_DEFECTO, ...(r ?? {}) };
  const num = (x: unknown, def = 0) => {
    const n = typeof x === 'number' ? x : parseFloat(String(x ?? ''));
    return Number.isFinite(n) && n >= 0 ? n : def;
  };
  // FASE AT: el ajuste del contador es el ÚNICO número firmado de la
  // recarga (la corrección manual puede restar S/ si tu inDrive real
  // quedó más bajo que el contador)
  const numSigned = (x: unknown) => {
    const n = typeof x === 'number' ? x : parseFloat(String(x ?? ''));
    return Number.isFinite(n) ? n : 0;
  };
  const dias = Math.round(num(base.dias, 7));
  return {
    activa: base.activa === true,
    metaDiaria: +num(base.metaDiaria).toFixed(2),
    pct: +Math.min(num(base.pct), 100).toFixed(2),
    dias: dias >= 1 && dias <= 7 ? dias : 7,
    monto: +num(base.monto).toFixed(2),
    fecha: String(base.fecha ?? ''),
    ajuste: +numSigned(base.ajuste).toFixed(2), // FASE AT
  };
}

/** F-ID2.5: completa defaults y MIGRA la key de Claude si quedó pegada en el campo de Gemini. */
export function normalizarConfig(c: Partial<ConfigDT>): ConfigDT {
  // El campo geminiKey nació como "la key de IA que sea": si el usuario
  // pegó ahí su token de Claude (sk-ant-…), se pasa a su propio campo
  let geminiKey = (c.geminiKey ?? '').trim();
  let claudeKey = (c.claudeKey ?? '').trim();
  if (geminiKey.startsWith('sk-ant-') && !claudeKey) {
    claudeKey = geminiKey;
    geminiKey = '';
  }
  // FASE BA: la comisión de inDrive se migra AL VALOR REAL (14.9%) —
  // el 10.89/10 viejo atrasaba el contador del saldo contra inDrive.
  // migrarPctIndrive es auto-curativa: cubre config local, nube y
  // backups (TODO pasa por acá). 0 = sin configurar, se respeta.
  const comisiones = { ...CONFIG_DEFECTO.comisiones, ...(c.comisiones ?? {}) };
  const recarga = normalizarRecarga(c.recarga); // FASE K
  // 💜 FASE BC: mensajes del QR por billetera — recorte defensivo y
  // librería saneada (lo que venga raro del storage/nube/backup no
  // rompe: sin ids repetidos, tope 30 por billetera). Las claves
  // crudas se sacan ANTES del spread para que la basura no quede.
  const { mensajeQrYape: mqYapeCrudo, mensajeQrPlin: mqPlinCrudo, libreriaQr: libCruda, ...resto } = c;
  const mensajeQrYape = String(mqYapeCrudo ?? '').slice(0, 1500);
  const mensajeQrPlin = String(mqPlinCrudo ?? '').slice(0, 1500);
  const libreriaQr =
    libCruda && (Array.isArray((libCruda as Record<string, unknown>).yape) || Array.isArray((libCruda as Record<string, unknown>).plin))
      ? {
          yape: sanearLibreriaQr((libCruda as Record<string, unknown>).yape),
          plin: sanearLibreriaQr((libCruda as Record<string, unknown>).plin),
        }
      : undefined;
  // 💜 FASE BI: el modo de anotar los viajes entregados en el Yape
  // personal (entero/neto/off) — lo raro del storage/nube/backup
  // cae al default ENTERO (lo que pagó el cliente)
  const yapeViajes: 'entero' | 'neto' | 'off' =
    resto.yapeViajes === 'neto' || resto.yapeViajes === 'off' ? resto.yapeViajes : 'entero';
  return {
    ...CONFIG_DEFECTO,
    ...resto,
    geminiKey,
    claudeKey,
    comisiones: { ...comisiones, indrive: migrarPctIndrive(comisiones.indrive) }, // FASE BA
    yape: { ...CONFIG_DEFECTO.yape, ...(c.yape ?? {}) },
    plin: { ...CONFIG_DEFECTO.plin, ...(c.plin ?? {}) },
    miNombre: (c.miNombre ?? '').trim(),
    miCelular: (c.miCelular ?? '').trim(),
    robotActivo: c.robotActivo === true,
    robotUrl: (c.robotUrl ?? '').trim() || 'http://127.0.0.1:3001',
    robotToken: (c.robotToken ?? '').trim() || 'rudy-drivertrack',
    recarga: { ...recarga, pct: migrarPctIndrive(recarga.pct) }, // FASE BA: el contador recalcula vivo
    ...(mensajeQrYape.trim() ? { mensajeQrYape } : {}), // 💜 FASE BC
    ...(mensajeQrPlin.trim() ? { mensajeQrPlin } : {}), // 💜 FASE BC
    ...(libreriaQr ? { libreriaQr } : {}), // 💜 FASE BC
    yapeViajes, // 💜 FASE BI: siempre presente y saneado
  };
}

export function cargarConfig(): ConfigDT {
  try {
    const raw = localStorage.getItem(K_CONFIG);
    if (!raw) return { ...CONFIG_DEFECTO };
    const c = JSON.parse(raw) as Partial<ConfigDT>;
    const normalizada = normalizarConfig(c);
    // F-ID2.5: si la migración movió el token de Claude de campo (o
    // recortó espacios), se persiste en el ACTO — el storage se
    // autocura solo, sin esperar a que el usuario toque Ajustes
    // FASE BA: ídem la migración del % de inDrive (10/10.89 → 14.9) —
    // así el localStorage nunca vuelve a guardar el valor viejo
    if (
      normalizada.geminiKey !== (c.geminiKey ?? '').trim() ||
      normalizada.claudeKey !== (c.claudeKey ?? '').trim() ||
      normalizada.comisiones.indrive !== (c.comisiones ?? {}).indrive ||
      normalizada.recarga.pct !== (c.recarga ?? RECARGA_DEFECTO).pct
    ) {
      guardarConfig(normalizada);
    }
    return normalizada;
  } catch {
    return { ...CONFIG_DEFECTO };
  }
}

export function guardarConfig(c: ConfigDT): void {
  localStorage.setItem(K_CONFIG, JSON.stringify(c));
  avisarCambioDT(); // ☁️ FASE C
}

// ── F-ID6: 💸 Gastos (recargas, gasolina, comida…) ──

export function cargarGastos(): Gasto[] {
  try {
    const raw = localStorage.getItem(K_GASTOS);
    if (!raw) return [];
    const lista = JSON.parse(raw) as Partial<Gasto>[];
    // Migración defensiva: un gasto guardado raro (sin tipo, sin hora)
    // no rompe la Caja — se completa con defaults
    return lista
      .filter(g => g && typeof g.monto === 'number' && g.monto > 0)
      .map(g => ({
        ...g,
        id: g.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        fecha: g.fecha ?? fechaHoy(),
        hora: g.hora ?? '',
        tipo: (TIPOS_GASTO.some(t => t.id === g.tipo) ? g.tipo : 'otro') as TipoGasto,
        monto: +Number(g.monto).toFixed(2),
        nota: g.nota ?? '',
      })) as Gasto[];
  } catch {
    return [];
  }
}

export function guardarGastos(g: Gasto[]): void {
  try {
    localStorage.setItem(K_GASTOS, JSON.stringify(g));
  } catch {
    /* si no hay espacio, se pierde el guardado pero no crashea la app */
  }
  avisarCambioDT(); // ☁️ FASE C
}

/** F-ID6: cuánto salió del bolsillo en un día (para descontarlo del neto) */
export function totalGastosDia(gastos: Gasto[], fecha: string): number {
  return gastos.filter(g => g.fecha === fecha).reduce((s, g) => s + g.monto, 0);
}

// ── Meta del día: se celebra 1 vez por día (no cada vez que abre la app) ──
export function metaYaCelebrada(): boolean {
  return localStorage.getItem(K_META_FECHA) === fechaHoy();
}
export function marcarMetaCelebrada(): void {
  localStorage.setItem(K_META_FECHA, fechaHoy());
}

// ── Resumen de un día ──
export function resumenDia(viajes: Viaje[], fecha: string): ResumenDia {
  const delDia = viajes.filter(v => v.fecha === fecha);
  const porOrigen = {} as ResumenDia['porOrigen'];
  for (const v of delDia) {
    if (!porOrigen[v.origen]) porOrigen[v.origen] = { n: 0, neto: 0 };
    porOrigen[v.origen].n += 1;
    porOrigen[v.origen].neto += v.neto;
  }
  return {
    n: delDia.length,
    // FASE AT: un pedido CANCELADO no generó plata → no cuenta en el
    // bruto del día (igual consume comisión del saldo, pero eso lo
    // lleva el contador de la recarga, no la Caja)
    bruto: delDia.reduce((s, v) => s + (v.canceladoPor ? 0 : v.tarifa), 0),
    comision: delDia.reduce((s, v) => s + v.comision, 0),
    neto: delDia.reduce((s, v) => s + v.neto, 0),
    porOrigen,
  };
}

export function fechasConViajes(viajes: Viaje[]): string[] {
  return [...new Set(viajes.map(v => v.fecha))].sort().reverse();
}
