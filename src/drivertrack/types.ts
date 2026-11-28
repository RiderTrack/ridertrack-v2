// ═══════════════════════════════════════════════════════════
// 🏍️ DriverTrack — Tipos centrales (F-ID1 + F-ID2 + F-ID3)
// ═══════════════════════════════════════════════════════════

export type OrigenViaje = 'indrive' | 'rappi' | 'pedidosya' | 'directo';

// FASE AT: ❌ quién canceló el pedido DESPUÉS de aceptarlo — inDrive
// igual te cobra la comisión (consume saldo), pero no entró plata.
// 'cliente' = te lo cancelaron · 'yo' = lo cancelaste vos.
export type CanceladoPor = 'cliente' | 'yo';

// F-ID3: un punto del recorrido GPS grabado durante un viaje
export interface PuntoRuta {
  lat: number;  // redondeado a 5 decimales (~1 m)
  lng: number;
  t: number;    // epoch en SEGUNDOS (cuándo pasó por acá)
}

export interface Viaje {
  id: string;
  fecha: string;       // YYYY-MM-DD (hora local Lima)
  hora: string;        // HH:MM
  origen: OrigenViaje;
  cliente: string;
  zona: string;
  direccion: string;   // F-ID2.5: dirección de ENTREGA propia (antes vivía perdida en notas)
                         // FASE C: es la dirección B (entrega); la A (recojo) va en dirA
  dirA?: string;       // FASE C: dirección de RECOJO (A) — de dónde salís a buscar el pedido
  paradas?: string[];  // FASE M: entregas EXTRA (multi-punto) en orden de ruta, DESPUÉS de la B
                        // ("un pedido con tres puntos de un solo cliente": A → B → C → D)
                        // la escanea el escáner v5 o se cargan a mano en el formulario
  observacion?: string; // FASE I: comentarios del pedido escaneados — QUÉ llevás (una bolsa, un artefacto…)
                         // se muestra en la tarjeta del viaje para verlo antes de pasar a buscar
  celular: string;     // F-ID2.5: WhatsApp del cliente → botón de cobro
  celularEnvia?: string;  // FASE C: teléfono de QUIEN ENVÍA el paquete (si es delivery)
  celularRecibe?: string; // FASE C: teléfono de QUIEN RECIBE el paquete en destino
  yapeNombre: string;  // F-ID2.6: nombre de la cuenta yape del pedido (ej: "Mk" en "Mk yape 980811297")
  yapeNumero: string;  // F-ID2.6: número yape/plin del pedido — para saber QUIÉN pagó
  kmGPS: number;       // F-ID3: km REALES grabados con GPS mientras manejabas (0 = sin grabar)
  duracionSeg: number; // F-ID3: cuánto duró el trayecto grabado (segundos de movimiento)
  ruta?: PuntoRuta[];  // F-ID3: el trazado para el mapa (se guarda comprimido, máx ~1500 puntos)
  coordenadas?: { lat: number; lng: number }; // F-ID3.2: dónde es la ENTREGA (pin en el mapa, se pone a mano o por GPS)
  coordenadasA?: { lat: number; lng: number }; // FASE C: pin del RECOJO (dirección A)
  kmEstimado?: number;   // FASE F: km A→B calculados SOLOS (Google por calles, o recta ×1.35 de respaldo)
  minEstimados?: number; // FASE F: minutos estimados de manejo A→B
  entregado?: boolean;   // FASE F: ✓ entrega completada — para saber cuántos quedan pendientes
  entregadoHora?: string; // FASE F: HH:MM de cuándo marcaste la entrega
  fotoEntrega?: string;   // FASE H: 📷 evidencia de la entrega (dataURL comprimido ~50-90 KB)
                           // NO viaja a la nube (pesa, como la ruta GPS): queda en el teléfono que la sacó
  fotoEntregaHora?: string; // FASE H: HH:MM de cuándo se guardó la evidencia
  tarifa: number;      // lo que cobra la app / el cliente
  comisionPct: number; // % que se queda la plataforma
  comision: number;    // monto de la comisión
  neto: number;        // tarifa - comisión
  notas: string;
  /** FASE AT: ❌ el pedido se CANCELÓ después de aceptarlo — inDrive
   *  igual te cobró comisión del SALDO (el contador la descuenta),
   *  pero NO entró plata: neto 0 y no cuenta en el bruto de la Caja.
   *  undefined = viaje normal completado. */
  canceladoPor?: CanceladoPor;
}

// ═══ F-ID6: 💸 Gastos del día ═══
// "Hice varios viajes, me quedé sin saldo y recargué — que me descuente."
// Todo lo que sale del bolsillo (recarga de saldo, gasolina, comida…)
// se anota como gasto y se descuenta del neto → lo que queda EN MANO.
export type TipoGasto = 'saldo' | 'gasolina' | 'comida' | 'otro';

export interface Gasto {
  id: string;
  fecha: string;      // YYYY-MM-DD — el día que salió del bolsillo
  hora: string;       // HH:MM
  tipo: TipoGasto;
  monto: number;      // lo que se gastó (S/), siempre positivo
  nota: string;       // opcional — ej: "recarga completa"
}

export const TIPOS_GASTO: { id: TipoGasto; nombre: string; emoji: string }[] = [
  { id: 'saldo', nombre: 'Recarga', emoji: '📶' },
  { id: 'gasolina', nombre: 'Gasolina', emoji: '⛽' },
  { id: 'comida', nombre: 'Comida', emoji: '🍔' },
  { id: 'otro', nombre: 'Otro', emoji: '📦' },
];

export function nombreGasto(t: TipoGasto): string {
  return TIPOS_GASTO.find(x => x.id === t)?.nombre ?? t;
}

export function emojiGasto(t: TipoGasto): string {
  return TIPOS_GASTO.find(x => x.id === t)?.emoji ?? '📦';
}

export interface Billetera {
  numero: string;
  titular: string;
  qrBase64: string;    // imagen del QR comprimida (JPEG base64)
}

// ═══ FASE K: 🎯 Recarga semanal (comisión prepagada) ═══
// En inDrive el cliente le paga DIRECTO al conductor (efectivo/yape):
// la comisión no sale de esa plata, sale del SALDO inDrive que se
// recarga. En vez de recargar todos los días, se recarga UNA vez por
// semana el monto calculado → y la app deja de descontar el % en cada
// carrera: la tarifa completa entra como ganancia (la comisión ya está
// pagada por adelantado con la recarga).
export interface RecargaSemanal {
  /** true = modo COMISIÓN PREPAGADA: los viajes inDrive nuevos se guardan
   *  con comisión 0 (la tarifa completa es tuya). */
  activa: boolean;
  /** ¿Cuánto querés hacerte por día? (S/ de tarifa) — para el cálculo. */
  metaDiaria: number;
  /** % de comisión de inDrive que usa la calculadora (default: el de Ajustes). */
  pct: number;
  /** Días que vas a trabajar por semana (5/6/7). */
  dias: number;
  /** Cuánto recargaste la última vez (S/) — 0 = todavía sin recarga. */
  monto: number;
  /** Cuándo recargaste: 'YYYY-MM-DD HH:MM' (hora Lima) — desde acá se
   *  cuenta la comisión acumulada de tus viajes inDrive. */
  fecha: string;
  /** FASE AT: ✏️ corrección manual del contador (S/, puede ser NEGATIVA):
   *  cuando sincronizás el contador con el saldo REAL que te muestra
   *  inDrive (cancelados que no registraste, comisiones distintas…),
   *  acá queda el delta. 0 = sin ajuste. Una recarga nueva lo pone en 0. */
  ajuste?: number;
}

export const RECARGA_DEFECTO: RecargaSemanal = {
  activa: false,
  metaDiaria: 0,
  pct: 0,
  dias: 7,
  monto: 0,
  fecha: '',
  ajuste: 0, // FASE AT: sin corrección manual del contador
};

export interface ConfigDT {
  metaDiaria: number;                       // S/ objetivo del día
  comisiones: Record<OrigenViaje, number>;  // % default por origen
  yape: Billetera;
  plin: Billetera;
  geminiKey: string;                        // F-ID2: key de AI Studio para el escáner (vive solo en el teléfono)
  claudeKey: string;                        // F-ID2.5: token de Anthropic — el escáner lo usa de RESPALDO si Gemini falla
  miNombre: string;                         // F-ID3.3: TU nombre — sale grande en tu QR para los clientes
  miCelular: string;                        // F-ID3.3: TU WhatsApp — el QR lo abre directo (una vez, como tu Yape)
  robotActivo: boolean;                     // F-ID5: el botón Cobrar manda el cobro por el robot (automático, con tu QR)
  robotUrl: string;                         // F-ID5: dónde escucha el puente del robot (mismo teléfono → localhost)
  robotToken: string;                       // F-ID5: secreto compartido con el puente (tiene que ser IGUAL en el bot)
  /** FASE C: textos editables de los avisos del robot (si un tipo no
   * está, se usa el original). Se editan en Ajustes → 💬 Mensajes
   * del robot y viajan en el backup y la sincronización en la nube. */
  plantillas?: Record<string, string>;
  /** FASE H: mensaje que va CON la foto de la entrega (Ajustes →
   * 📷 Foto de entrega). Etiquetas {cliente} {direccion} {hora}
   * {miNombre} {firma}. Vacío → MENSAJE_FOTO_DEF de utils. */
  mensajeFoto?: string;
  /** FASE K: 🎯 recarga semanal — comisión prepagada + calculadora.
   *  Viaja al cel 2 con el sync de la config (objeto anidado → merge). */
  recarga?: RecargaSemanal;
  /** 💜 FASE BC: TU mensaje del cobro por QR de Yape (con etiquetas
   *  {cliente} {monto} {direccion} {numero} {titular}). Vacío/sin
   *  guardar → el automático de siempre. Viaja al cel 2 y a los
   *  backups con el sync de la config. */
  mensajeQrYape?: string;
  /** 💜 FASE BC: ídem Plin */
  mensajeQrPlin?: string;
  /** 💜 FASE BC: la LIBRERÍA de variantes guardadas por billetera
   *  (chips con nombre para cargar en un toque). */
  libreriaQr?: { yape?: { id: string; nombre: string; texto: string }[]; plin?: { id: string; nombre: string; texto: string }[] };
  /** 💜 FASE BI: cómo se anotan en el Yape PERSONAL los viajes de
   *  inDrive al marcarlos ✓ entregados: 'entero' = lo que pagó el
   *  cliente (sin descontar la comisión — default: es la plata que
   *  de verdad entró al Yape) · 'neto' = lo que queda después de la
   *  comisión de inDrive · 'off' = no anotar automático. Se elige
   *  en la pestaña Viajes de inDrive y viaja al otro cel con el sync
   *  de la config y en los backups. */
  yapeViajes?: 'entero' | 'neto' | 'off';
}

export interface ResumenDia {
  n: number;
  bruto: number;
  comision: number;
  neto: number;
  porOrigen: Record<OrigenViaje, { n: number; neto: number }>;
}

export const ORIGENES: { id: OrigenViaje; nombre: string; emoji: string }[] = [
  { id: 'indrive', nombre: 'inDrive', emoji: '🟢' },
  { id: 'rappi', nombre: 'Rappi', emoji: '🟠' },
  { id: 'pedidosya', nombre: 'PedidosYa', emoji: '🔴' },
  { id: 'directo', nombre: 'Directo', emoji: '🔵' },
];

export function nombreOrigen(o: OrigenViaje): string {
  return ORIGENES.find(x => x.id === o)?.nombre ?? o;
}
