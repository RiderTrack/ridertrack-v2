// ═══════════════════════════════════════════════════════════
// 💰 CAJA DEL DÍA — UI (Fase 3.39 · paso 3 del plan)
// Cierre de caja + gastos. Dos piezas (patrón F3.36/3.38):
//   · CajaCard       → gestor COMPLETO: fondo inicial, resumen
//                      vivo del día, gastos rápidos, cierre con
//                      conteo físico (esperado vs contado), envío
//                      del cierre al grupo MATE e historial.
//                      Vive en el MODAL del menú hamburguesa ☰ —
//                      NO satura Mi ruta ni el Seguimiento.
//   · CajaMenuStats  → bloque del menú ☰: esperado en caja +
//                      gastos de hoy + candado si ya cerraste.
//                      Al tocarlo abre el gestor completo.
//
// La plata de los clientes NO se guarda aquí: se lee VIVO de la
// ruta (ruta_activa) + los registros de hoy (historial_rutas),
// así la caja siempre cuadra con lo que la app ya sabe. Aquí
// solo viven fondo, gastos y cierres (usuarios/{uid}.caja).
// ═══════════════════════════════════════════════════════════

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Wallet, Plus, Trash2, Lock, Unlock, Send, RefreshCw, CalendarDays, Coins } from 'lucide-react';
import {
  arrancarCaja,
  recargarCaja,
  snapshotCaja,
  suscribirCaja,
  agregarGasto,
  eliminarGasto,
  fijarFondo,
  // 📅 FASE BE: la fecha del cierre se elige (y se puede cambiar)
  cambiarFechaCierre,
  cerrarCaja,
  reabrirCaja,
  gastosDeHoy,
  cierreDeHoy,
  // 🔓 FASE BL: la caja reabierta de otro día no se pierde
  pendienteDeReabrir,
  EstadoCaja,
  EVENTO_CAJA_REMOTA,
} from '../services/caja';
import { Cliente, leerHistorial, subscribeToRutaActiva } from '../services/firestore';
import { hoyISO } from '../utils/stats'; // ⚡ F3.48: hoy en hora de Lima
import { enviarAGrupoMate } from '../utils/chatBaileys';
import {
  ConfigPagoPedidos,
  ResumenPagoPedidos,
  calcularPagoPedidos,
  cargarConfigPagoPedidos,
} from '../utils/pagoPedidosCore'; // 🛵 FASE D/Q
import {
  CATEGORIAS_GASTO,
  CierreCaja,
  Gasto,
  MAX_DIAS_ATRAS_CIERRE,
  MAX_PLANTILLAS_CUADRE,
  PagoRutaCierre,
  PlantillaCuadre,
  PLANTILLA_CUADRE_DEFECTO,
  ResumenCaja,
  VARIABLES_CUADRE,
  armarMensajeCierre,
  aplicarPlantillaCuadre,
  calcularCuadreEntrega,
  categoriaInfo,
  etiquetaDiferencia,
  fechaCorta,
  formatearSoles,
  gastosDeFecha,
  horaCorta,
  normalizarFechaCierre,
  normalizarCelJefe,
  normalizarPlantillasCuadre,
  nuevoPlantillaId,
  resumenCajaDia,
  resumenDeCierreReabierto,
} from '../utils/cajaCore';

type OnShowToast = (title: string, desc?: string, type?: 'success' | 'info' | 'warning' | 'error') => void;

// ── Hooks ─────────────────────────────────────────────────

/** Store de la caja en vivo */
function useCaja(): EstadoCaja {
  return useSyncExternalStore(suscribirCaja, snapshotCaja);
}

// ── Clientes de HOY (cache compartido — 1 lectura por sesión) ──

/** Cache módulo-level: los registros de un día se leen UNA vez por
 *  sesión (leerHistorial lee hasta 40 docs — no lo repetimos en
 *  cada montaje del bloque del menú). Se invalida al finalizar
 *  una ruta (evento rt-ruta-finalizada). 📅 FASE BE: ahora cachea
 *  por uid+FECHA — además del de hoy puede leer el de otro día
 *  (para cerrar la caja de ayer que quedó pendiente). */
let _cacheCerrados: { uid: string; fecha: string; clientes: Cliente[] } | null = null;
let _cargandoCerrados: { uid: string; fecha: string; promesa: Promise<Cliente[]> } | null = null;

/** 📅 FASE BE — los clientes de las rutas FINALIZADAS ese día
 *  (historial_rutas). Con fecha=hoy es la de toda la vida; con
 *  otra fecha sirve para cerrar la caja de un día anterior (la
 *  ruta que finalizaste ayer y no cerraste caja). */
async function cerradosDeFecha(uid: string, fecha: string): Promise<Cliente[]> {
  if (_cacheCerrados?.uid === uid && _cacheCerrados.fecha === fecha) return _cacheCerrados.clientes;
  if (_cargandoCerrados?.uid === uid && _cargandoCerrados.fecha === fecha) return _cargandoCerrados.promesa;
  const promesa = (async () => {
    try {
      const registros = await leerHistorial(uid, 40);
      const delDia: Cliente[] = [];
      for (const r of registros) {
        if (r.fecha !== fecha) continue;
        for (const c of r.clientes || []) {
          delDia.push({
            id: `${r.id}_${c.id}`,
            num: c.num || 0,
            nombre: c.nombre || '',
            cel: c.cel || '',
            prod: c.prod || '',
            precio: 0,
            cobrar: parseFloat(String(c.cobrar || 0)),
            dir: c.dir || '',
            dist: c.dist || '',
            obs: '',
            st: c.st || 'pendiente',
            mEf: parseFloat(String(c.mEf || 0)),
            mYp: parseFloat(String(c.mYp || 0)),
            mEmp: parseFloat(String(c.mEmp || 0)),
            mVt: parseFloat(String(c.mVt || 0)),
            mEM: '',
            hora: c.hora || '',
            nota: '',
            // 🛵 FASE Q: la marca lejos del cliente viaja al
            // historial (FASE D) — sin esto los pedidos cerrados
            // contarían siempre como S/9 en la paga de la caja
            ...(typeof c.lejos === 'boolean' ? { lejos: c.lejos } : {}),
          });
        }
      }
      _cacheCerrados = { uid, fecha, clientes: delDia };
      return delDia;
    } catch {
      // sin internet → la ruta viva igual muestra el día
      return _cacheCerrados?.uid === uid && _cacheCerrados.fecha === fecha ? _cacheCerrados.clientes : [];
    } finally {
      _cargandoCerrados = null;
    }
  })();
  _cargandoCerrados = { uid, fecha, promesa };
  return promesa;
}

async function asegurarCerrados(uid: string): Promise<Cliente[]> {
  // ⚡ F3.48: hoy en Lima (antes UTC: la caja de "hoy" cambiaba de día después de 7pm)
  return cerradosDeFecha(uid, hoyISO());
}

/** Invalida y vuelve a leer (al finalizar una ruta) */
async function refrescarCerrados(uid: string): Promise<Cliente[]> {
  _cacheCerrados = null;
  return asegurarCerrados(uid);
}

/**
 * Clientes de HOY para la caja: la ruta VIVA (ruta_activa, en
 * tiempo real) + los snapshots de las rutas cerradas HOY
 * (historial_rutas, cache de 1 lectura por sesión). Si cerraste
 * la ruta y la lista quedó vacía, el cierre de caja sigue
 * teniendo los números del día.
 */
function useClientesDeHoy(uid?: string | null): { clientes: Cliente[]; cargando: boolean } {
  const [vivos, setVivos] = useState<Cliente[]>([]);
  const [cerrados, setCerrados] = useState<Cliente[]>([]);
  const [cargando, setCargando] = useState(true);

  // 1. Ruta viva (tiempo real — incluye los cobros de hace un minuto)
  useEffect(() => {
    const unsub = subscribeToRutaActiva((clientes) => {
      setVivos(clientes || []);
    });
    return () => unsub();
  }, []);

  // 2. Registros de HOY: cache compartido (1 lectura por sesión),
  //    refrescado al finalizar una ruta
  useEffect(() => {
    let vivo = true;
    if (!uid) {
      setCargando(false);
      return;
    }
    void asegurarCerrados(uid).then((lista) => {
      if (vivo) {
        setCerrados(lista);
        setCargando(false);
      }
    });
    const alFinalizar = () => {
      void refrescarCerrados(uid).then((lista) => {
        if (vivo) setCerrados(lista);
      });
    };
    window.addEventListener('rt-ruta-finalizada', alFinalizar);
    return () => {
      vivo = false;
      window.removeEventListener('rt-ruta-finalizada', alFinalizar);
    };
  }, [uid]);

  return { clientes: [...vivos, ...cerrados], cargando };
}

/** Resumen vivo: caja + clientes + gastos → todo junto */
export function useResumenCaja(uid?: string | null): {
  caja: EstadoCaja;
  gastosHoy: Gasto[];
  resumen: ResumenCaja;
  cierreHoy: ReturnType<typeof cierreDeHoy>;
  cargando: boolean;
  /** clientes de HOY (ruta viva + cerradas hoy) — F3.41: el
   *  resumen diario los cuenta para el mensaje de WhatsApp */
  clientes: Cliente[];
  /** 🛵 FASE Q: tu paga por pedidos de HOY (S/9 normal / S/12
   *  lejano, temporada FASE D). Con la temporada APAGADA da 0 →
   *  la caja se ve y cuadra exactamente igual que siempre. */
  pagoRuta: ResumenPagoPedidos;
  /** 🛵 FASE Q: la config de la temporada (para el snapshot del cierre) */
  cfgPago: ConfigPagoPedidos;
} {
  const caja = useCaja();
  const { clientes, cargando } = useClientesDeHoy(uid);
  const cfgPago = useCfgPago();

  // arranca el servicio al montar (una sola vez por uid)
  useEffect(() => {
    if (uid) arrancarCaja(uid);
  }, [uid]);

  const gastosHoy = useMemo(() => gastosDeHoy(caja), [caja]);
  const resumen = useMemo(
    () => resumenCajaDia(clientes, gastosHoy, caja.fondo),
    [clientes, gastosHoy, caja.fondo]
  );
  const cierreHoy = useMemo(() => cierreDeHoy(caja), [caja]);

  // 🛵 FASE Q: tu paga del día (misma cuenta que el header/Resumen)
  const pagoRuta = useMemo(() => calcularPagoPedidos(clientes, cfgPago), [clientes, cfgPago]);

  return { caja, gastosHoy, resumen, cierreHoy, cargando, clientes, pagoRuta, cfgPago };
}

/** 🛵 FASE Q: config del cobro por pedido (temporada FASE D) en
 * vivo — mismo patrón que App/RutaView: si la cambiás en
 * Configuración, la caja se refresca sola. */
function useCfgPago(): ConfigPagoPedidos {
  const [cfg, setCfg] = useState<ConfigPagoPedidos>(() => cargarConfigPagoPedidos());
  useEffect(() => {
    const refrescar = () => setCfg(cargarConfigPagoPedidos());
    window.addEventListener('pago-pedidos:changed', refrescar);
    return () => window.removeEventListener('pago-pedidos:changed', refrescar);
  }, []);
  return cfg;
}

// ── Estilos compartidos ───────────────────────────────────

const inputNum =
  'bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm font-bold text-white focus:outline-none focus:border-cyan-500 tabular-nums placeholder:font-normal placeholder:text-slate-600';
const inputTexto =
  'bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500 placeholder:text-slate-600';
const btnChip = (activo: boolean) =>
  `px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-all active:scale-95 ${
    activo ? 'bg-cyan-600 border-cyan-500 text-white' : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-700'
  }`;

/** parsea "12,50" / "12.50" / "S/12" → 12.5 */
function parsearSoles(texto: string): number {
  const limpio = texto.replace(/[^0-9.,]/g, '').replace(',', '.');
  const n = parseFloat(limpio);
  return Number.isFinite(n) ? Math.max(0, n) : NaN;
}

// ── FASE O: WhatsApp del jefe (directo, sin robot) ─────────
const JEFE_KEY = 'rt_whatsapp_jefe';
function leerJefe(): string {
  try { return localStorage.getItem(JEFE_KEY) || ''; } catch { return ''; }
}

// ── FASE P: plantillas del mensaje al jefe (localStorage) ──
const PLANTILLAS_KEY = 'rt_plantillas_cuadre_v1';
const PLANTILLA_ACTIVA_KEY = 'rt_plantilla_cuadre_activa';

function leerPlantillas(): PlantillaCuadre[] {
  try {
    return normalizarPlantillasCuadre(JSON.parse(localStorage.getItem(PLANTILLAS_KEY) || '[]'));
  } catch { return []; }
}

function leerPlantillaActiva(): string {
  try { return localStorage.getItem(PLANTILLA_ACTIVA_KEY) || 'auto'; } catch { return 'auto'; }
}

// ═══════════════════════════════════════════════════════════
// 💰 GESTOR COMPLETO (vive en el modal del menú ☰)
// ═══════════════════════════════════════════════════════════

interface CajaCardProps {
  uid?: string | null;
  riderName?: string;
  onShowToast?: OnShowToast;
}

export const CajaCard: React.FC<CajaCardProps> = ({ uid, riderName, onShowToast }) => {
  // 📅 FASE BE: también CLIENTES (ruta viva + cerradas de hoy) — el
  // cierre de otro día usa estos cuando no hay rutas finalizadas
  const { caja, gastosHoy, resumen, cierreHoy, cargando, pagoRuta, cfgPago, clientes } = useResumenCaja(uid);
  const cerrada = !!cierreHoy;

  // 🔄 FASE W: la caja ya se sincroniza EN VIVO entre celulares —
  // cuando algo llega desde el otro (cierre, gasto, fondo), avisá
  // sin asustar: los números de abajo ya se actualizaron solos.
  useEffect(() => {
    const alCambiarRemoto = () => {
      onShowToast?.('🔄 Caja actualizada', 'Se sincronizó desde tu otro celular', 'info');
    };
    window.addEventListener(EVENTO_CAJA_REMOTA, alCambiarRemoto);
    return () => window.removeEventListener(EVENTO_CAJA_REMOTA, alCambiarRemoto);
  }, [onShowToast]);

  const [fondoInput, setFondoInput] = useState<string | null>(null); // null = usa el guardado
  const [gastoCat, setGastoCat] = useState('gasolina');
  const [gastoMonto, setGastoMonto] = useState('');
  const [gastoPago, setGastoPago] = useState<'efectivo' | 'yape'>('efectivo');
  const [gastoConcepto, setGastoConcepto] = useState('');
  const [contadoInput, setContadoInput] = useState('');
  const [notaCierre, setNotaCierre] = useState('');
  const [guardando, setGuardando] = useState(false);
  // 📅 FASE T: día que estás viendo — null = HOY (la caja de siempre,
  // que arranca en 0 porque es un día nuevo); 'YYYY-MM-DD' = la caja
  // de OTRO día, leída de su cierre guardado (90 días de historia).
  const [fechaVer, setFechaVer] = useState<string | null>(null);

  // ── 📅 FASE BE: el DÍA de la caja que vas a cerrar ──
  // Reporte de Rudy: terminó la ruta del 2-nov, se olvidó de cerrar
  // caja y al cerrarla el 3-nov quedaba fechada 3-nov (mal — el 3
  // era otra ruta nueva). Ahora el formulario de cierre trae el
  // día: default HOY (la caja de siempre, cero cambios) y si
  // elegís otro día, el cierre se guarda con ESA fecha, congela
  // los gastos de ESE día y usa las rutas finalizadas ese día (si
  // las hay; si no, lo que la caja está mostrando — la ruta viva).
  const hoyStr = hoyISO();
  const [fechaCierre, setFechaCierre] = useState<string>(hoyStr);
  const esOtroDia = fechaCierre !== hoyStr;

  // ── 🔓 FASE BL: la caja reabierta de OTRO día se recuerda ──
  // Reporte de Rudy: reabría la caja del día anterior, la corregía,
  // le daba OK… y el día DESAPARECÍA (ni chip ni mensajito). El
  // reabrir borra el cierre: si el re-cierre no llega, el día se
  // pierde. Ahora el TELÉFONO recuerda el día reabierto (vive en
  // localStorage) y el form vuelve armado con ESE día aunque se
  // cierre el modal, se cambie de pantalla o se reinicie la app.
  const pendienteInfo = useMemo(() => {
    if (!uid) return null;
    const p = pendienteDeReabrir(uid);
    if (!p || p.fecha === hoyStr) return null;
    // ya se volvió a cerrar (acá o en tu otro celular) → cumplido
    if (caja.cierres.some((c) => c.fecha === p.fecha)) return null;
    return p;
  }, [uid, caja.cierres, hoyStr]);
  const pendiente = pendienteInfo?.fecha ?? null;
  // 🔓 FASE BM: la caja reabierta trae SU cierre original congelado
  // → el re-cierre cuenta los pedidos DE ESE DÍA (la ruta que ya
  // habías terminado), NUNCA la ruta viva de hoy ni el historial
  // que puede tardar o fallar con datos móviles (reporte de Rudy:
  // corregía la caja del miércoles y le contaba los pedidos del
  // jueves — o de los dos días juntos — y el monto no cuadraba)
  const cierrePendiente =
    pendienteInfo?.cierre && fechaCierre === pendienteInfo.fecha ? pendienteInfo.cierre : null;
  const [presetPendiente, setPresetPendiente] = useState<string | null>(null);
  useEffect(() => {
    if (!pendiente || presetPendiente === pendiente) return;
    setPresetPendiente(pendiente);
    setFechaCierre(pendiente); // el form vuelve armado con el día pendiente
  }, [pendiente, presetPendiente]);
  const fechaMinCierre = useMemo(() => {
    const d = new Date(`${hoyStr}T00:00:00`);
    d.setDate(d.getDate() - MAX_DIAS_ATRAS_CIERRE);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }, [hoyStr]);
  // gastos DEL DÍA del cierre (hoy = los de siempre)
  const gastosCierre = useMemo(() => gastosDeFecha(caja.gastos, fechaCierre), [caja.gastos, fechaCierre]);
  // 🔓 FASE BL: la sección de gastos muestra (y anota) los del día
  // que estás cerrando — corrigiendo la caja de otro día veés SUS
  // gastos y lo nuevo entra a esa caja; HOY → los de hoy, igual que siempre
  const gastosSeccion = useMemo(() => (esOtroDia ? gastosCierre : gastosHoy), [esOtroDia, gastosCierre, gastosHoy]);
  // rutas finalizadas ese día (para cerrar la caja de un día atrás)
  const [clientesOtroDia, setClientesOtroDia] = useState<Cliente[] | null>(null);
  useEffect(() => {
    if (!esOtroDia || !uid) {
      setClientesOtroDia(null);
      return;
    }
    let vivo = true;
    void cerradosDeFecha(uid, fechaCierre).then((lista) => {
      if (vivo) setClientesOtroDia(lista);
    });
    return () => {
      vivo = false;
    };
  }, [esOtroDia, fechaCierre, uid]);
  // clientes del cierre: hoy → los de siempre (ruta viva + cerradas
  // hoy); otro día → las rutas FINALIZADAS ese día si las hay, si no
  // lo que la caja está mostrando (la ruta viva que quedó sin cerrar)
  const clientesCierre = esOtroDia
    ? (clientesOtroDia && clientesOtroDia.length > 0 ? clientesOtroDia : clientes)
    : clientes;
  // 🔓 FASE BM: caja reabierta de otro día → el resumen sale del
  // cierre ORIGINAL congelado (pedidos + fondo de ESE día) con
  // los gastos actuales de esa fecha; sin pendiente congelado se
  // calcula como siempre (FASE BE: rutas finalizadas ese día o la
  // ruta viva que quedó sin cerrar)
  const resumenCierre = useMemo(
    () =>
      cierrePendiente
        ? resumenDeCierreReabierto(cierrePendiente, gastosCierre)
        : resumenCajaDia(clientesCierre, gastosCierre, caja.fondo),
    [cierrePendiente, clientesCierre, gastosCierre, caja.fondo]
  );
  // 🛵 FASE Q/FASE BM: la paga se congela con los pedidos del día del
  // cierre — en una caja reabierta, la CONGELADA de ese día
  const pagoRutaCierre = useMemo(() => calcularPagoPedidos(clientesCierre, cfgPago), [clientesCierre, cfgPago]);
  const pagoRutaVer = cierrePendiente
    ? {
        cantidadNormal: cierrePendiente.pagoRuta?.cantidadNormal || 0,
        cantidadLejos: cierrePendiente.pagoRuta?.cantidadLejos || 0,
        cantidadRechazados: cierrePendiente.pagoRuta?.cantidadRechazados || 0,
        total: cierrePendiente.pagoRuta?.total || 0,
      }
    : pagoRutaCierre;
  // el fondo que muestra la fórmula: el DEL DÍA en una caja reabierta
  const fondoCierreMostrar = cierrePendiente ? cierrePendiente.fondoInicial : caja.fondo;
  // 🔓 FASE BM: la sección de abajo muestra el DÍA que se está
  // cerrando — corrigiendo la caja del miércoles veés los números
  // DEL MIÉRCOLES, no los de la ruta viva de hoy
  const resumenDiaSeccion = esOtroDia ? resumenCierre : resumen;
  const pagoRutaSeccion = esOtroDia
    ? {
        entregados: pagoRutaVer.cantidadNormal + pagoRutaVer.cantidadLejos,
        cantidadRechazados: pagoRutaVer.cantidadRechazados,
        total: pagoRutaVer.total,
      }
    : pagoRuta;

  // ── 📅 FASE BE: cambiarle la fecha a un cierre YA guardado ──
  const [editandoFechaDe, setEditandoFechaDe] = useState<string | null>(null);
  const [fechaNueva, setFechaNueva] = useState('');

  // ── FASE O: cuadre de entrega + WhatsApp del jefe ──
  const cuadreHoy = cierreHoy ? calcularCuadreEntrega(cierreHoy) : null;
  const [jefe, setJefe] = useState(leerJefe);
  const [jefeEdit, setJefeEdit] = useState(() => !leerJefe());

  // ── FASE P: plantillas + editor del mensaje al jefe ──
  const [plantillas, setPlantillas] = useState<PlantillaCuadre[]>(leerPlantillas);
  const [plantillaId, setPlantillaId] = useState<string>(leerPlantillaActiva);
  const [editandoMsg, setEditandoMsg] = useState(false);
  const [textoEdit, setTextoEdit] = useState('');
  const [pidiendoNombre, setPidiendoNombre] = useState(false);
  const [nombrePlantilla, setNombrePlantilla] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const plantillaActiva = plantillaId !== 'auto' ? plantillas.find((p) => p.id === plantillaId) : undefined;
  const textoActivo = plantillaActiva?.texto ?? PLANTILLA_CUADRE_DEFECTO;
  const mensajeJefe = cierreHoy ? aplicarPlantillaCuadre(textoActivo, cierreHoy, riderName) : '';
  const previewEditando = cierreHoy ? aplicarPlantillaCuadre(textoEdit, cierreHoy, riderName) : '';

  // ── 📅 FASE T: la caja de OTRO día — su cierre congelado. Los cierres
  // ya se guardan 90 días (nube + teléfono, usuarios/{uid}.caja); lo
  // nuevo es poder VOLVER a verlos enteros: "ayer cuánto hice", y así.
  const cierresPorFecha = useMemo(
    () => [...caja.cierres].sort((a, b) => (a.fecha < b.fecha ? 1 : -1)),
    [caja.cierres]
  );
  // 📅 FASE BE: ¿ya hay un cierre guardado con el día elegido al
  // cerrar? (se reemplaza, igual que re-cerrar hoy — conviene saberlo)
  const cierreEnFechaElegida = useMemo(
    () => cierresPorFecha.find((c) => c.fecha === fechaCierre) ?? null,
    [cierresPorFecha, fechaCierre]
  );
  const cierreVer = useMemo(
    () => (fechaVer ? cierresPorFecha.find((c) => c.fecha === fechaVer) ?? null : null),
    [fechaVer, cierresPorFecha]
  );
  const cuadreVer = useMemo(
    () => (cierreVer ? calcularCuadreEntrega(cierreVer) : null),
    [cierreVer]
  );
  const mensajeJefeVer = useMemo(
    () => (cierreVer ? aplicarPlantillaCuadre(textoActivo, cierreVer, riderName) : ''),
    [cierreVer, textoActivo, riderName]
  );
  const nPedidosVer = cierreVer
    ? (cierreVer.pagoRuta?.cantidadNormal || 0) + (cierreVer.pagoRuta?.cantidadLejos || 0) + (cierreVer.pagoRuta?.cantidadRechazados || 0) || cierreVer.entregas
    : 0;

  const fondoEfectivo = fondoInput != null ? parsearSoles(fondoInput) : caja.fondo;

  // ── fondo ──
  const aplicarFondo = async (monto: number) => {
    if (!uid || isNaN(monto)) return;
    setFondoInput(null);
    await fijarFondo(uid, monto);
  };

  // ── gastos ──
  const agregar = async () => {
    if (!uid || guardando) return;
    const monto = parsearSoles(gastoMonto);
    if (isNaN(monto) || monto <= 0) {
      onShowToast?.('Monto inválido', 'Escribe cuánto gastaste (ej: 20 o 12.50)', 'warning');
      return;
    }
    setGuardando(true);
    try {
      const cat = categoriaInfo(gastoCat);
      // 🔓 FASE BL: si estás cerrando/corrigiendo la caja de OTRO
      // día, el gasto PERTENECE a ese día — así «pongo lo que
      // gasté para que me cuadre» por fin cuadra de verdad (antes
      // caía en hoy y el día corregido quedaba descuadrado para
      // siempre). Cerrando HOY → sin fecha → hoy, como siempre.
      await agregarGasto(uid, {
        categoria: gastoCat,
        concepto: gastoConcepto,
        monto,
        pago: gastoPago,
        ...(esOtroDia ? { fecha: fechaCierre } : {}),
      });
      setGastoMonto('');
      setGastoConcepto('');
      onShowToast?.(
        '💸 Gasto anotado',
        esOtroDia
          ? `${cat.icono} ${cat.nombre} — ${formatearSoles(monto)} (${gastoPago}) · caja del ${fechaCorta(fechaCierre)}`
          : `${cat.icono} ${cat.nombre} — ${formatearSoles(monto)} (${gastoPago})`,
        'success'
      );
    } catch (e: any) {
      onShowToast?.('No se pudo anotar', e?.message || 'Quedó en el teléfono — reintenta', 'warning');
    } finally {
      setGuardando(false);
    }
  };

  const quitar = async (id: string) => {
    if (!uid) return;
    try {
      await eliminarGasto(uid, id);
    } catch {
      onShowToast?.('No se pudo borrar', 'Quedó en el teléfono — reintenta', 'warning');
    }
  };

  // ── cierre ──
  const cerrar = async () => {
    if (!uid || guardando) return;
    const contado = parsearSoles(contadoInput);
    if (isNaN(contado)) {
      onShowToast?.('Cuéntalo primero', 'Escribe cuánta plata tienes ENCIMA al final del día', 'warning');
      return;
    }
    setGuardando(true);
    try {
      // 🛵 FASE Q: congela tu paga del día DENTRO del cierre (con
      // las tarifas con las que cerraste) para que el cuadre al
      // jefe siempre descuadre lo del día — aunque después cambies
      // la config o la ruta. Temporada OFF → sin snapshot → el
      // cuadre queda como en la FASE O/P (sin descuento).
      // 📅 FASE BE: con los pedidos del DÍA DEL CIERRE (pagoRutaCierre),
      // no de hoy — si cerrás la caja de ayer, tu paga es la de ayer.
      // 🔓 FASE BM: caja reabierta → la paga CONGELADA del cierre
      // original (las tarifas y pedidos con los que ESE día cerró).
      const pagoRutaSnap: PagoRutaCierre | undefined =
        cierrePendiente?.pagoRuta
          ? cierrePendiente.pagoRuta
          : cfgPago.activo
          ? {
              activo: true,
              cantidadNormal: pagoRutaCierre.cantidadNormal,
              cantidadLejos: pagoRutaCierre.cantidadLejos,
              // 💰 FASE BF: el medio de los rechazados se congela igual
              cantidadRechazados: pagoRutaCierre.cantidadRechazados,
              montoRechazados: pagoRutaCierre.montoRechazados,
              tarifaNormal: cfgPago.tarifaNormal,
              tarifaLejos: cfgPago.tarifaLejos,
              total: pagoRutaCierre.total,
            }
          : undefined;
      // 📅 FASE BE: fechaCierre = el día que elegiste (default hoy) y
      // resumenCierre = los números de ese día (gastos y rutas de ese
      // día — no los de hoy)
      // 🔓 FASE BM: el fondo viaja del DÍA en una caja reabierta
      const cierre = await cerrarCaja(uid, {
        contado,
        resumen: resumenCierre,
        nota: notaCierre,
        pagoRuta: pagoRutaSnap,
        fecha: fechaCierre,
        ...(cierrePendiente ? { fondoInicial: cierrePendiente.fondoInicial } : {}),
      });
      const et = etiquetaDiferencia(cierre.diferencia);
      setContadoInput('');
      setNotaCierre('');
      setFechaCierre(hoyStr); // 📅 FASE BE: el próximo cierre vuelve a HOY
      onShowToast?.(
        Math.abs(cierre.diferencia) <= 0.01 ? '🔒 Caja cerrada' : cierre.diferencia > 0 ? '🔒 Caja cerrada — sobró plata' : '🔒 Caja cerrada — faltó plata',
        `Caja del ${fechaCorta(cierre.fecha)} · contado ${formatearSoles(cierre.contado)} · ${et.texto}` +
          (cierre.pagoRuta?.total ? ` · 🛵 tu paga ${formatearSoles(cierre.pagoRuta.total)} se queda contigo` : ''),
        Math.abs(cierre.diferencia) <= 0.01 ? 'success' : cierre.diferencia > 0 ? 'info' : 'warning'
      );
    } catch (e: any) {
      onShowToast?.('No se pudo cerrar', e?.message || 'Quedó en el teléfono — reintenta', 'warning');
    } finally {
      setGuardando(false);
    }
  };

  const reabrir = async () => {
    if (!uid || !cierreHoy) return;
    if (!confirm('¿Reabrir la caja de hoy?\n\nEl cierre se borra para que corrijas el conteo o los gastos.')) return;
    try {
      await reabrirCaja(uid);
      setContadoInput(String(cierreHoy.contado || '')); // pre-carga el conteo viejo
      onShowToast?.('🔓 Caja reabierta', 'Corrige lo que necesites y vuelve a cerrar', 'info');
    } catch {
      onShowToast?.('No se pudo reabrir', 'Quedó en el teléfono — reintenta', 'warning');
    }
  };

  const mandarAMate = async () => {
    if (!cierreHoy) return;
    try {
      onShowToast?.('📤 MATE', 'Enviando el cierre al grupo…', 'info');
      await enviarAGrupoMate(armarMensajeCierre(cierreHoy, riderName));
      onShowToast?.('✅ Cierre enviado', 'El grupo MATE recibe el resumen de tu caja', 'success');
    } catch (e: any) {
      onShowToast?.('No se pudo enviar', e?.message || 'Revisa tu internet e inténtalo de nuevo', 'error');
    }
  };

  // ── 📅 FASE T: mandar el cuadre / el cierre de OTRO día ──
  const mandarAlJefeDia = (cierre: CierreCaja) => {
    const tel = normalizarCelJefe(jefe);
    if (!tel) {
      setJefeEdit(true);
      onShowToast?.('Falta el número', 'Escribe el WhatsApp de tu jefe (ej: 987654321)', 'warning');
      return;
    }
    const textoFinal = aplicarPlantillaCuadre(textoActivo, cierre, riderName);
    window.open(`https://wa.me/${tel}?text=${encodeURIComponent(textoFinal)}`, '_blank');
    onShowToast?.('📲 Cuadre listo', `Se abrió tu WhatsApp con el cuadre del ${fechaCorta(cierre.fecha)} — dale enviar`, 'success');
  };

  const mandarAMateDia = async (cierre: CierreCaja) => {
    try {
      onShowToast?.('📤 MATE', `Enviando el cierre del ${fechaCorta(cierre.fecha)}…`, 'info');
      await enviarAGrupoMate(armarMensajeCierre(cierre, riderName));
      onShowToast?.('✅ Cierre enviado', 'El grupo MATE recibe el resumen de ese día', 'success');
    } catch (e: any) {
      onShowToast?.('No se pudo enviar', e?.message || 'Revisa tu internet e inténtalo de nuevo', 'error');
    }
  };

  // ── 📅 FASE BE: cambiarle la fecha a un cierre guardado ──
  const confirmarCambiarFecha = async (fechaVieja: string) => {
    if (!uid || guardando) return;
    try {
      const movido = await cambiarFechaCierre(uid, fechaVieja, fechaNueva);
      setEditandoFechaDe(null);
      setFechaNueva('');
      setFechaCierre(hoyStr); // 📅 FASE BE: el próximo cierre vuelve a HOY
      // si estabas viendo ese día, seguilo viendo con su fecha nueva
      if (fechaVer === fechaVieja) setFechaVer(movido.fecha);
      onShowToast?.(
        '📅 Fecha cambiada',
        `La caja quedó fechada ${fechaCorta(movido.fecha)} — hoy vuelve a estar libre para tu ruta nueva`,
        'success'
      );
    } catch (e: any) {
      onShowToast?.('No se pudo cambiar la fecha', e?.message || 'Quedó en el teléfono — reintenta', 'warning');
    }
  };

  // ── 💜 FASE BG: reabrir la caja de OTRO día (ayer,
  // anteayer…) — pasando el día la opción ya NO desaparece ──
  const reabrirDia = async (cierre: CierreCaja) => {
    if (!uid) return;
    if (
      !confirm(
        `¿Reabrir la caja del ${fechaCorta(cierre.fecha)}?\n\nEl cierre se borra para que corrijas el conteo, los gastos o lo vuelvas a cerrar.`
      )
    )
      return;
    try {
      await reabrirCaja(uid, cierre.fecha);
      // volvé a HOY y dejá el form listo para re-cerrar ese día:
      // fecha elegida + el conteo viejo pre-cargado
      setFechaVer(null);
      setFechaCierre(cierre.fecha);
      setContadoInput(String(cierre.contado || ''));
      onShowToast?.(
        '🔓 Caja reabierta',
        `La del ${fechaCorta(cierre.fecha)} quedó libre — corrigé y volvé a cerrarla`,
        'info'
      );
    } catch {
      onShowToast?.('No se pudo reabrir', 'Quedó en el teléfono — reintenta', 'warning');
    }
  };

  /** el mini-form de cambiar fecha (aparece en la caja de hoy
   *  cerrada y en la vista de otro día — misma pieza) */
  const formCambiarFecha = (cierre: CierreCaja) => {
    if (editandoFechaDe !== cierre.fecha) return null;
    return (
      <div
        className="mt-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5"
        data-testid="form-cambiar-fecha"
      >
        <p className="text-[10px] font-bold text-amber-300 leading-snug">
          📅 ¿De qué día es en realidad esta caja? Los números NO se tocan — solo la fecha.
        </p>
        <div className="mt-1.5 flex items-center gap-1.5">
          <input
            type="date"
            value={fechaNueva}
            min={fechaMinCierre}
            max={hoyStr}
            onChange={(e) => setFechaNueva(e.target.value)}
            className={`${inputTexto} flex-1 min-w-0 py-2`}
            data-testid="input-fecha-nueva"
          />
          <button
            onClick={() => void confirmarCambiarFecha(cierre.fecha)}
            disabled={!fechaNueva || fechaNueva === cierre.fecha}
            className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-black transition-all active:scale-[0.98] disabled:opacity-30 flex-shrink-0"
            data-testid="boton-confirmar-fecha"
          >
            ✓ cambiar
          </button>
          <button
            onClick={() => {
              setEditandoFechaDe(null);
              setFechaNueva('');
            }}
            className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-400 text-sm font-bold transition-colors flex-shrink-0"
          >
            ✖
          </button>
        </div>
      </div>
    );
  };

  // ── FASE O: guardar número / mandar cuadre al jefe ──
  const guardarJefe = () => {
    const tel = normalizarCelJefe(jefe);
    if (!tel) {
      onShowToast?.('Número inválido', 'Escribe el WhatsApp del jefe (ej: 987654321)', 'warning');
      return;
    }
    try { localStorage.setItem(JEFE_KEY, tel); } catch { /* sin storage: sigue en memoria */ }
    setJefe(tel);
    setJefeEdit(false);
    onShowToast?.('✓ Jefe guardado', `El cuadre irá a +${tel}`, 'success');
  };

  const mandarAlJefe = (texto?: string) => {
    if (!cierreHoy) return;
    const tel = normalizarCelJefe(jefe);
    if (!tel) {
      setJefeEdit(true);
      onShowToast?.('Falta el número', 'Escribe el WhatsApp de tu jefe (ej: 987654321)', 'warning');
      return;
    }
    // FASE P: usa la plantilla activa (o el texto del editor si viene)
    const textoFinal = aplicarPlantillaCuadre(texto ?? textoActivo, cierreHoy, riderName);
    window.open(`https://wa.me/${tel}?text=${encodeURIComponent(textoFinal)}`, '_blank');
    setEditandoMsg(false);
    onShowToast?.('📲 Cuadre listo', 'Se abrió tu WhatsApp con el mensaje — dale enviar', 'success');
  };

  // ── FASE P: plantillas del mensaje ──
  const elegirPlantilla = (id: string) => {
    setPlantillaId(id);
    setEditandoMsg(false);
    try { localStorage.setItem(PLANTILLA_ACTIVA_KEY, id); } catch { /* sin storage: en memoria */ }
  };

  const abrirEditorMsg = () => {
    setTextoEdit(textoActivo);
    setNombrePlantilla(plantillaActiva?.nombre ?? '');
    setPidiendoNombre(false);
    setEditandoMsg(true);
  };

  /** pega {variable} donde está el cursor del editor */
  const insertarVariable = (clave: string) => {
    const token = `{${clave}}`;
    const ta = textareaRef.current;
    if (!ta) {
      setTextoEdit((t) => t + token);
      return;
    }
    const ini = ta.selectionStart ?? textoEdit.length;
    const fin = ta.selectionEnd ?? textoEdit.length;
    setTextoEdit(textoEdit.slice(0, ini) + token + textoEdit.slice(fin));
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(ini + token.length, ini + token.length);
    });
  };

  const confirmarGuardarPlantilla = () => {
    const nombre = nombrePlantilla.trim();
    if (!nombre) {
      onShowToast?.('Ponle un nombre', 'Ej: "Corto" o "Con gastos"', 'warning');
      return;
    }
    // mismo nombre (no distingue mayúsculas) → actualiza; si no → crea
    const idx = plantillas.findIndex((p) => p.nombre.toLowerCase() === nombre.toLowerCase());
    let nuevas: PlantillaCuadre[];
    let idActiva: string;
    if (idx >= 0) {
      nuevas = [...plantillas];
      nuevas[idx] = { ...nuevas[idx], nombre, texto: textoEdit, at: Date.now() };
      idActiva = nuevas[idx].id;
    } else {
      if (plantillas.length >= MAX_PLANTILLAS_CUADRE) {
        onShowToast?.('Llegaste al límite', `Máximo ${MAX_PLANTILLAS_CUADRE} plantillas — borra una primero`, 'warning');
        return;
      }
      const nueva: PlantillaCuadre = { id: nuevoPlantillaId(), nombre, texto: textoEdit, at: Date.now() };
      nuevas = [...plantillas, nueva];
      idActiva = nueva.id;
    }
    setPlantillas(nuevas);
    setPlantillaId(idActiva);
    try {
      localStorage.setItem(PLANTILLAS_KEY, JSON.stringify(nuevas));
      localStorage.setItem(PLANTILLA_ACTIVA_KEY, idActiva);
    } catch { /* sin storage: en memoria */ }
    setPidiendoNombre(false);
    setEditandoMsg(false);
    onShowToast?.('💾 Plantilla guardada', `"${nombre}" queda lista para los próximos días`, 'success');
  };

  const borrarPlantillaActiva = () => {
    if (!plantillaActiva) return;
    if (!confirm(`¿Borrar la plantilla "${plantillaActiva.nombre}"?`)) return;
    const nuevas = plantillas.filter((p) => p.id !== plantillaActiva.id);
    setPlantillas(nuevas);
    setPlantillaId('auto');
    try {
      localStorage.setItem(PLANTILLAS_KEY, JSON.stringify(nuevas));
      localStorage.setItem(PLANTILLA_ACTIVA_KEY, 'auto');
    } catch { /* sin storage: en memoria */ }
    setEditandoMsg(false);
    onShowToast?.('🗑 Plantilla borrada', 'Vuelve el mensaje automático de la app', 'info');
  };

  // ── render helpers ──
  const fila = (icono: string, etiqueta: string, valor: string, claseValor = 'text-white') => (
    <div className="flex items-center justify-between py-1">
      <span className="text-xs text-slate-400 flex items-center gap-1.5 min-w-0">
        <span className="w-4 text-center flex-shrink-0">{icono}</span>
        <span className="truncate">{etiqueta}</span>
      </span>
      <span className={`text-sm font-bold tabular-nums flex-shrink-0 ${claseValor}`}>{valor}</span>
    </div>
  );

  return (
    <div className="space-y-3">
      {!cierreVer && (<>
      {/* ── 🔓 FASE BL: la caja reabierta que falta cerrar ──
          el día no se pierde aunque salgas de la app: mientras
          no la vuelvas a cerrar, este aviso te lo recuerda y el
          form de abajo vuelve armado con ese día */}
      {pendiente && (
        <div
          className="rounded-2xl border border-violet-500/40 bg-violet-500/10 px-3 py-2.5"
          data-testid="banner-pendiente"
        >
          <p className="text-[11px] font-bold text-violet-300 leading-snug">
            🔓 Caja del {fechaCorta(pendiente)} reabierta — falta volverla a cerrar
          </p>
          <p className="text-[10px] text-slate-400 leading-snug mt-0.5">
            Anotá lo que falte (los gastos entran a ese día) y cerrala con la fecha {fechaCorta(pendiente)} — no se pierde aunque salgas de la app.
          </p>
        </div>
      )}
      {/* ── Encabezado ── */}
      <div
        className={`rounded-2xl border p-3.5 ${
          cerrada
            ? 'border-emerald-500/40 bg-gradient-to-br from-emerald-500/10 via-slate-900/80 to-slate-900/80'
            : 'border-cyan-500/40 bg-gradient-to-br from-cyan-500/10 via-slate-900/80 to-slate-900/80'
        }`}
      >
        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 border ${
              cerrada ? 'bg-emerald-500/20 border-emerald-500/40' : 'bg-cyan-500/15 border-cyan-500/40'
            }`}
          >
            {cerrada ? <Lock className="w-5 h-5 text-emerald-400" /> : <Wallet className="w-5 h-5 text-cyan-400" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] uppercase tracking-wider font-bold text-slate-400">Caja del día</p>
            <p className="text-xl font-black text-white leading-tight">
              {cerrada ? `Cerrada · neto ${formatearSoles(cierreHoy!.netoDelDia)}` : `${resumen.entregas} entregas · ${formatearSoles(resumen.cobradoTotal)}`}
            </p>
            <p className="text-[10px] text-slate-500">
              {cerrada
                ? `contado ${formatearSoles(cierreHoy!.contado)} · ${etiquetaDiferencia(cierreHoy!.diferencia).texto}`
                : cargando
                  ? 'cargando el día…'
                  : 'esperado en caja abajo · cuadra al final'}
            </p>
          </div>
          <button
            onClick={async () => {
              if (!uid) return;
              await recargarCaja(uid);
            }}
            className="p-1.5 rounded-lg text-slate-500 hover:text-cyan-400 hover:bg-slate-800 transition-colors"
            title="Recargar desde la nube · 🔄 la caja ya se sincroniza sola entre tus celulares"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>
      </>)}

      {/* ── 📅 FASE T: tus otros días. La caja de la nueva ruta arranca en 0
          porque es OTRO día; los anteriores quedan guardados con TODOS sus
          números. Tocá una fecha y la ves entera (ayer, anteayer, y así). ── */}
      {cierresPorFecha.length > 0 && (
        <div className="rounded-2xl border border-slate-700/60 bg-slate-900/60 p-3" data-testid="caja-dias">
          <div className="flex items-center justify-between mb-2">
            <p className="text-[10px] uppercase tracking-wider font-bold text-slate-400">
              📅 Ver otro día <span className="normal-case tracking-normal text-slate-600">({cierresPorFecha.length} con cierre)</span>
            </p>
            {fechaVer && (
              <button
                onClick={() => setFechaVer(null)}
                className="px-2.5 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-bold transition-all active:scale-95"
                data-testid="boton-volver-hoy"
              >
                ← hoy
              </button>
            )}
          </div>
          <div className="flex gap-1.5 overflow-x-auto custom-scrollbar pb-1">
            <button
              onClick={() => setFechaVer(null)}
              className={`flex-shrink-0 rounded-xl px-3 py-1.5 border text-center transition-all active:scale-95 ${
                fechaVer == null
                  ? 'bg-cyan-600 border-cyan-500 text-white'
                  : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
              }`}
              data-testid="chip-hoy"
            >
              <span className="block text-[11px] font-black leading-tight">Hoy</span>
              <span className="block text-[9px] leading-tight text-slate-400">
                {cerrada
                  ? `neto ${formatearSoles(cierreHoy!.netoDelDia)}`
                  : cargando
                    ? 'cargando…'
                    : `${resumen.entregas} entregas`}
              </span>
            </button>
            {cierresPorFecha.map((c) => {
              const activo = fechaVer === c.fecha;
              const et = etiquetaDiferencia(c.diferencia);
              return (
                <button
                  key={`${c.fecha}_${c.at}`}
                  onClick={() => setFechaVer(c.fecha)}
                  className={`flex-shrink-0 rounded-xl px-3 py-1.5 border text-center transition-all active:scale-95 ${
                    activo
                      ? 'bg-violet-600 border-violet-500 text-white'
                      : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                  }`}
                  data-testid={`chip-dia-${c.fecha}`}
                  title={`Caja del ${fechaCorta(c.fecha)} — ${et.texto}`}
                >
                  <span className="block text-[11px] font-black leading-tight">{fechaCorta(c.fecha)}</span>
                  <span className={`block text-[9px] font-bold leading-tight tabular-nums ${activo ? 'text-violet-200' : 'text-emerald-400'}`}>
                    {formatearSoles(c.netoDelDia)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!cierreVer && (<>
      {/* ── Fondo inicial ── */}
      <div className="rounded-2xl border border-slate-700/60 bg-slate-900/60 p-3">
        <p className="text-[10px] uppercase tracking-wider font-bold text-slate-400 mb-2 flex items-center gap-1">
          <Coins className="w-3 h-3 text-amber-400" /> Fondo inicial (cambio para vueltos)
        </p>
        <div className="flex items-center gap-2 flex-wrap">
          {[20, 50, 100].map((f) => (
            <button key={f} disabled={cerrada} onClick={() => void aplicarFondo(f)} className={btnChip(fondoEfectivo === f && fondoInput == null)}>
              S/ {f}
            </button>
          ))}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-500 font-bold">Otro:</span>
            <input
              className={`${inputNum} w-24 py-1.5`}
              placeholder="S/"
              inputMode="decimal"
              disabled={cerrada}
              value={fondoInput != null ? fondoInput : caja.fondo > 0 ? String(caja.fondo) : ''}
              onChange={(e) => setFondoInput(e.target.value)}
              onBlur={() => {
                if (fondoInput != null && !isNaN(parsearSoles(fondoInput))) void aplicarFondo(parsearSoles(fondoInput));
                else setFondoInput(null);
              }}
            />
          </div>
        </div>
        <p className="text-[9px] text-slate-600 leading-tight mt-1.5">
          Con cuánta plata abriste el día. Ese dinero ES TUYO — no cuenta como ganancia, solo sirve para dar vueltos.
        </p>
      </div>

      {/* ── Resumen del día ── */}
      <div className="rounded-2xl border border-slate-700/60 bg-slate-900/60 p-3">
        <p className="text-[10px] uppercase tracking-wider font-bold text-slate-400 mb-1.5" data-testid="titulo-ruta-cierre">
          {esOtroDia ? `📋 Ruta del ${fechaCorta(fechaCierre)} (la caja que estás cerrando)` : '📋 Resumen del día (vivo)'}
        </p>
        {esOtroDia && cierrePendiente && (
          <p className="text-[10px] text-violet-300/90 leading-snug -mt-1 mb-1.5">
            🔓 Congelada del cierre original: los {resumenCierre.entregas} pedidos de ESE día (la ruta que ya habías terminado) — no los de hoy.
          </p>
        )}
        {esOtroDia && !cierrePendiente && clientesOtroDia && clientesOtroDia.length === 0 && (
          <div
            className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 mb-2"
            data-testid="banner-ruta-no-encontrada"
          >
            <p className="text-[10px] font-bold text-amber-300 leading-snug">
              ⚠️ No encontré la ruta finalizada del {fechaCorta(fechaCierre)} — esta caja va a contar la ruta que muestra HOY.
            </p>
            <p className="text-[9px] text-slate-400 leading-snug mt-0.5">
              Si la ruta de ese día quedó guardada con otra fecha (p. ej. la terminaste después de medianoche), corregila en Historial → 📅 y volvé a cerrar esta caja.
            </p>
          </div>
        )}
        {fila('💵', 'Efectivo cobrado (en tu caja)', formatearSoles(resumenDiaSeccion.efectivoCobrado), 'text-emerald-300')}
        {resumenDiaSeccion.digitalRider !== 0 && fila('📱', 'Yape digital (no está en tu caja)', formatearSoles(resumenDiaSeccion.digitalRider), 'text-violet-300')}
        {resumenDiaSeccion.empresa !== 0 && fila('🏪', 'Cobra la empresa directo', formatearSoles(resumenDiaSeccion.empresa), 'text-slate-300')}
        {fila('🧾', 'Total del día', formatearSoles(resumenDiaSeccion.cobradoTotal), 'text-white')}
        {fila('💸', `Gastos ${esOtroDia ? 'del día' : 'hoy'} (${resumenDiaSeccion.nGastos})`, formatearSoles(resumenDiaSeccion.gastosEfectivo + resumenDiaSeccion.gastosDigital), 'text-orange-300')}
        {/* 🛵 FASE Q: tu paga por pedidos — solo con la temporada FASE D
            activa y entregas hechas; con S/0 la caja se ve igual que siempre.
            💰 FASE BF: los rechazados en puerta pagan el MEDIO y van
            en la misma cifra (con su renglón aparte en el label).
            🔓 FASE BM: cerrando otro día, la paga congelada de ESE día. */}
        {pagoRutaSeccion.total > 0 &&
          fila('🛵', `Tu paga (${pagoRutaSeccion.entregados} pedidos${pagoRutaSeccion.cantidadRechazados > 0 ? ` + ${pagoRutaSeccion.cantidadRechazados} al medio` : ''})`, formatearSoles(pagoRutaSeccion.total), 'text-amber-300')}
        {pagoRutaSeccion.cantidadRechazados > 0 && (
          <p className="text-[9px] text-slate-600 leading-tight mt-1.5">
            💰 los rechazados en puerta pagan el MEDIO: S/ {(cfgPago.tarifaNormal / 2).toFixed(2)} normal · S/ {(cfgPago.tarifaLejos / 2).toFixed(2)} lejos — ya está adentro de la cifra de arriba.
          </p>
        )}
        <div className="border-t border-slate-700/60 my-1.5" />
        {fila('🧮', 'Deberías tener en el bolsillo', formatearSoles(resumenDiaSeccion.esperado), 'text-cyan-300 text-base')}
        <p className="text-[9px] text-slate-600 leading-tight mt-1.5">
          fondo {formatearSoles(esOtroDia ? fondoCierreMostrar : caja.fondo)} + efectivo cobrado {formatearSoles(resumenDiaSeccion.efectivoCobrado)} − gastos en efectivo {formatearSoles(resumenDiaSeccion.gastosEfectivo)}. El yape y lo de la empresa NO está en tu bolsillo.
        </p>
      </div>

      {/* ── Gastos del día (🔓 FASE BL: sigue al día del cierre —
          corrigiendo la caja del 5-dic, los gastos que anotás
          entran a ESA caja y por fin cuadra) ── */}
      <div className="rounded-2xl border border-slate-700/60 bg-slate-900/60 p-3">
        <p className="text-[10px] uppercase tracking-wider font-bold text-slate-400 mb-2">
          {esOtroDia ? `💸 Gastos del ${fechaCorta(fechaCierre)} (la caja que estás cerrando)` : '💸 Gastos de hoy'}
        </p>
        {esOtroDia && (
          <p className="text-[10px] text-amber-300/90 leading-snug -mt-1.5 mb-2">
            🔓 Lo que anotes acá entra a la caja del {fechaCorta(fechaCierre)} — para que cuadre con lo que gastaste ese día.
          </p>
        )}

        {/* categorías */}
        <div className="flex flex-wrap gap-1.5 mb-2">
          {CATEGORIAS_GASTO.map((c) => (
            <button
              key={c.id}
              disabled={cerrada}
              onClick={() => setGastoCat(c.id)}
              className={btnChip(gastoCat === c.id)}
              title={c.nombre}
            >
              {c.icono} {c.nombre}
            </button>
          ))}
        </div>

        {/* fila de alta rápida */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <input
            className={`${inputNum} w-24 py-1.5`}
            placeholder="S/"
            inputMode="decimal"
            disabled={cerrada}
            value={gastoMonto}
            onChange={(e) => setGastoMonto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void agregar();
            }}
          />
          <div className="flex rounded-lg border border-slate-700 overflow-hidden">
            <button
              disabled={cerrada}
              onClick={() => setGastoPago('efectivo')}
              className={`px-2 py-1.5 text-[11px] font-bold transition-colors ${gastoPago === 'efectivo' ? 'bg-cyan-600 text-white' : 'bg-slate-900 text-slate-400 hover:bg-slate-700'}`}
              title="Sale de tu caja física"
            >
              💵 efectivo
            </button>
            <button
              disabled={cerrada}
              onClick={() => setGastoPago('yape')}
              className={`px-2 py-1.5 text-[11px] font-bold transition-colors ${gastoPago === 'yape' ? 'bg-violet-600 text-white' : 'bg-slate-900 text-slate-400 hover:bg-slate-700'}`}
              title="Pagado con yape — no sale de tu caja física"
            >
              📱 yape
            </button>
          </div>
          <input
            className={`${inputTexto} flex-1 min-w-28 py-1.5`}
            placeholder="de qué fue (opcional)"
            disabled={cerrada}
            value={gastoConcepto}
            onChange={(e) => setGastoConcepto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void agregar();
            }}
          />
          <button
            disabled={cerrada || guardando || !gastoMonto.trim()}
            onClick={() => void agregar()}
            className="px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold transition-all active:scale-95 disabled:opacity-30 flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> anotar
          </button>
        </div>

        {/* lista */}
        {gastosSeccion.length === 0 ? (
          <p className="text-[10px] text-slate-600 mt-2">{esOtroDia ? 'Sin gastos anotados ese día.' : 'Sin gastos anotados hoy.'}</p>
        ) : (
          <div className="mt-2 space-y-1 max-h-36 overflow-y-auto custom-scrollbar pr-0.5">
            {gastosSeccion.map((g) => {
              const cat = categoriaInfo(g.categoria);
              return (
                <div key={g.id} className="flex items-center gap-2 bg-slate-800/50 rounded-lg px-2 py-1.5">
                  <span className="text-sm w-5 text-center flex-shrink-0">{cat.icono}</span>
                  <span className="text-[11px] text-slate-400 tabular-nums flex-shrink-0">{horaCorta(g.ts)}</span>
                  <span className="text-xs text-slate-200 font-medium truncate flex-1 min-w-0">
                    {cat.nombre}
                    {g.concepto ? <span className="text-slate-500"> · {g.concepto}</span> : null}
                  </span>
                  <span className={`text-xs font-bold tabular-nums flex-shrink-0 ${g.pago === 'yape' ? 'text-violet-300' : 'text-orange-300'}`}>
                    {g.pago === 'yape' ? '📱' : '💵'} {formatearSoles(g.monto)}
                  </span>
                  {!cerrada && (
                    <button
                      onClick={() => void quitar(g.id)}
                      className="p-1 rounded text-slate-600 hover:text-red-400 hover:bg-slate-700/50 transition-colors flex-shrink-0"
                      title="Borrar gasto"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {cerrada && <p className="text-[9px] text-slate-600 mt-1.5">🔒 Caja cerrada — reábrela para editar gastos.</p>}
      </div>

      {/* ── Cierre ── */}
      {cerrada ? (
        <div className="rounded-2xl border border-emerald-500/40 bg-gradient-to-br from-emerald-500/10 via-slate-900/80 to-slate-900/80 p-3.5">
          <p className="text-[10px] uppercase tracking-wider font-bold text-slate-400 mb-2">🔒 Caja de hoy cerrada</p>
          {fila('🤲', 'Contado', formatearSoles(cierreHoy!.contado))}
          {fila('🧮', 'Esperado', formatearSoles(cierreHoy!.esperado))}
          {(() => {
            const et = etiquetaDiferencia(cierreHoy!.diferencia);
            const color = et.clase === 'ok' ? 'text-emerald-300' : et.clase === 'sobra' ? 'text-amber-300' : 'text-red-300';
            return (
              <div className="flex items-center justify-between py-1">
                <span className="text-xs text-slate-400">⚖️ Diferencia</span>
                <span className={`text-base font-black ${color}`}>{et.texto}</span>
              </div>
            );
          })()}
          {/* FASE P: aclaración — la diferencia compara SOLO el efectivo anotado */}
          {Math.abs(cierreHoy!.diferencia) > 0.01 && (
            <p className="text-[9px] text-slate-600 leading-tight">
              ⚖️ compara solo lo anotado como EFECTIVO — lo del Yape nunca pasó por tu bolsillo. Para tu jefe va lo que CONTASTE (abajo 👇).
            </p>
          )}
          {fila('🏷️', 'Neto del día (− gastos)', formatearSoles(cierreHoy!.netoDelDia), 'text-emerald-300')}
          {cierreHoy!.nota && <p className="text-[10px] text-slate-500 mt-1 italic">📝 {cierreHoy!.nota}</p>}
          {cuadreHoy && (
            <div className="mt-2.5 rounded-xl border border-violet-500/40 bg-violet-500/10 p-2.5">
              <p className="text-[10px] uppercase tracking-wider font-bold text-violet-300 mb-1">📲 Cuadre para tu jefe</p>
              {/* 🛵 FASE Q/S: tu paga se descuenta ANTES de entregar —
                  FASE S: del YAPE primero, el efectivo va completo */}
              {cuadreHoy.loTuyo > 0 &&
                fila('🛵', `Te quedás de tu ruta (${(cierreHoy!.pagoRuta?.cantidadNormal || 0) + (cierreHoy!.pagoRuta?.cantidadLejos || 0) + (cierreHoy!.pagoRuta?.cantidadRechazados || 0) || cierreHoy!.entregas} pedidos)`, formatearSoles(cuadreHoy.loTuyo), 'text-amber-300')}
              {fila('🤲', 'Le entregás en efectivo', formatearSoles(cuadreHoy.efectivo), 'text-emerald-300')}
              {fila('📲', cuadreHoy.loTuyo > 0 ? 'Depositás por Yape (tu paga ya restada)' : 'Depositás por Yape', formatearSoles(cuadreHoy.yape), 'text-violet-300')}
              {cuadreHoy.teDebe > 0 &&
                fila('⚠️', 'La empresa te queda debiendo', formatearSoles(cuadreHoy.teDebe), 'text-red-300')}
              {fila('🧾', 'Recibe en total', formatearSoles(cuadreHoy.total), 'text-white')}
              <p className="text-[9px] text-slate-600 leading-tight mt-1.5">
                {cuadreHoy.teDebe > 0
                  ? `Tu paga (${formatearSoles(cuadreHoy.loTuyo)}) es más que lo que pasó por tus manos — te quedás TODO el efectivo contado (${formatearSoles(cierreHoy!.contado)}) y la empresa te completa.`
                  : cuadreHoy.loTuyo > 0
                    ? cuadreHoy.pagaDelEfectivo <= 0
                      ? `El efectivo que contaste (${formatearSoles(cierreHoy!.contado)}${cierreHoy!.fondoInicial > 0 ? ` − tu fondo ${formatearSoles(cierreHoy!.fondoInicial)}` : ''}) va COMPLETO al jefe — tu paga de ruta (${formatearSoles(cuadreHoy.loTuyo)}) te la descuentás del Yape antes de depositar.`
                      : `Tu paga de ruta (${formatearSoles(cuadreHoy.loTuyo)}) salió del Yape (${formatearSoles(cuadreHoy.pagaDelYape)}) y de los billetes (${formatearSoles(cuadreHoy.pagaDelEfectivo)}) — eso es tuyo. El resto va al jefe.`
                    : `De lo que contaste (${formatearSoles(cierreHoy!.contado)}) se resta tu fondo (${formatearSoles(cierreHoy!.fondoInicial)}) — eso es tuyo. El resto sale por Yape.`}
              </p>
            </div>
          )}
          <div className="flex gap-2 mt-3">
            <button
              onClick={() => void mandarAMate()}
              className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold transition-all active:scale-[0.98] flex items-center justify-center gap-2"
            >
              <Send className="w-4 h-4" /> Enviar a MATE
            </button>
            <button
              onClick={() => void reabrir()}
              className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-300 text-sm font-bold transition-all active:scale-[0.98] flex items-center gap-1.5"
              title="Borrar el cierre de hoy para corregirlo"
            >
              <Unlock className="w-4 h-4" /> Reabrir
            </button>
          </div>
          {/* 📅 FASE BE: ¿te olvidaste de cerrar la caja de AYER y la
              cerraste recién hoy con fecha de hoy? Acá se arregla —
              cambiás el día y los números quedan exactamente igual */}
          <button
            onClick={() => {
              setEditandoFechaDe(editandoFechaDe === cierreHoy!.fecha ? null : cierreHoy!.fecha);
              setFechaNueva('');
            }}
            className="w-full mt-1.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-300 text-xs font-bold transition-all active:scale-[0.98]"
            data-testid="boton-cambiar-fecha-hoy"
          >
            📅 Cambiar la fecha de esta caja
          </button>
          {formCambiarFecha(cierreHoy!)}
          {/* ── FASE O/P: WhatsApp directo al jefe + plantillas ── */}
          <div className="mt-2.5 rounded-xl border border-violet-500/40 bg-slate-950/60 p-2.5">
            {jefe && !jefeEdit ? (
              <>
                <div className="flex items-center gap-1.5 mb-2">
                  <span className="text-[10px] text-slate-400 flex-1 truncate">👤 Tu jefe: +{jefe}</span>
                  <button
                    onClick={() => setJefeEdit(true)}
                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-400 hover:text-white text-[10px] font-bold transition-colors"
                    title="Cambiar el número"
                  >
                    ✏️ editar
                  </button>
                </div>

                {/* FASE P: preview — así le llega al jefe */}
                <div className="rounded-xl bg-slate-900/80 border border-slate-700/60 p-2.5 mb-2">
                  <p className="text-[9px] uppercase tracking-wider font-bold text-slate-500 mb-1">💬 Así le llega a tu jefe</p>
                  <div className="max-h-40 overflow-y-auto custom-scrollbar">
                    <pre className="text-[11px] text-slate-200 whitespace-pre-wrap font-sans leading-relaxed">{mensajeJefe}</pre>
                  </div>
                </div>

                {/* FASE P: chips de plantillas */}
                <div className="flex flex-wrap gap-1.5 mb-2">
                  <button
                    onClick={() => elegirPlantilla('auto')}
                    className={btnChip(!plantillaActiva)}
                    title="El mensaje que arma la app con los números de hoy"
                  >
                    🤖 Automática
                  </button>
                  {plantillas.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => elegirPlantilla(p.id)}
                      className={btnChip(plantillaId === p.id)}
                      title="Tu plantilla guardada"
                    >
                      📝 {p.nombre}
                    </button>
                  ))}
                </div>

                {!editandoMsg ? (
                  <>
                    <button
                      onClick={() => mandarAlJefe()}
                      className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-bold transition-all active:scale-[0.98] flex items-center justify-center gap-2"
                    >
                      📲 Mandar el cuadre al jefe
                    </button>
                    <button
                      onClick={abrirEditorMsg}
                      className="w-full mt-1.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-300 text-xs font-bold transition-all active:scale-[0.98]"
                    >
                      ✏️ Ver / editar el mensaje
                    </button>
                    <p className="text-[9px] text-slate-600 leading-tight mt-1.5">
                      Se abre tu WhatsApp con el mensaje listo. Se arma con lo que CONTASTE — sin líos de "sobran/faltan". Va directo, el robot no participa.
                    </p>
                  </>
                ) : (
                  <>
                    {/* FASE P: editor del mensaje */}
                    <textarea
                      ref={textareaRef}
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-violet-500 leading-relaxed custom-scrollbar"
                      rows={8}
                      value={textoEdit}
                      onChange={(e) => setTextoEdit(e.target.value)}
                      placeholder="Escribe tu mensaje para el jefe…"
                    />
                    <p className="text-[9px] text-slate-600 leading-tight mt-1 mb-1.5">
                      Tocá una variable y se pega donde está el cursor — se llena sola con los números de HOY:
                    </p>
                    <div className="flex flex-wrap gap-1 mb-2">
                      {VARIABLES_CUADRE.map((v) => (
                        <button
                          key={v.clave}
                          onClick={() => insertarVariable(v.clave)}
                          className="px-2 py-1 rounded-lg bg-violet-500/15 border border-violet-500/40 text-violet-300 text-[10px] font-bold hover:bg-violet-500/30 transition-colors active:scale-95"
                          title={v.ej}
                        >
                          {'{'}{v.clave}{'}'}
                        </button>
                      ))}
                    </div>
                    <div className="rounded-xl bg-slate-900/80 border border-slate-700/60 p-2.5 mb-2">
                      <p className="text-[9px] uppercase tracking-wider font-bold text-slate-500 mb-1">👀 Así queda con los números de hoy</p>
                      <div className="max-h-36 overflow-y-auto custom-scrollbar">
                        <pre className="text-[11px] text-slate-200 whitespace-pre-wrap font-sans leading-relaxed">{previewEditando}</pre>
                      </div>
                    </div>

                    {pidiendoNombre ? (
                      <div className="flex items-center gap-1.5 mb-1.5">
                        <input
                          className={`${inputTexto} flex-1 min-w-0 py-2`}
                          placeholder="nombre (ej: Corto)"
                          value={nombrePlantilla}
                          onChange={(e) => setNombrePlantilla(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') confirmarGuardarPlantilla();
                          }}
                          autoFocus
                        />
                        <button
                          onClick={confirmarGuardarPlantilla}
                          className="px-3 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-bold transition-all active:scale-[0.98] flex-shrink-0"
                        >
                          ✓ guardar
                        </button>
                        <button
                          onClick={() => setPidiendoNombre(false)}
                          className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-400 text-sm font-bold transition-colors flex-shrink-0"
                        >
                          ✖
                        </button>
                      </div>
                    ) : (
                      <div className="flex gap-1.5 flex-wrap">
                        <button
                          onClick={() => mandarAlJefe(textoEdit)}
                          className="flex-1 min-w-32 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold transition-all active:scale-[0.98]"
                        >
                          📲 Enviar así
                        </button>
                        <button
                          onClick={() => {
                            setNombrePlantilla(plantillaActiva?.nombre ?? '');
                            setPidiendoNombre(true);
                          }}
                          className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-300 text-xs font-bold transition-colors"
                          title="Guardar este texto para reusarlo los próximos días"
                        >
                          💾 Guardar plantilla
                        </button>
                        {plantillaActiva && (
                          <button
                            onClick={borrarPlantillaActiva}
                            className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-red-900/50 border border-slate-600 text-slate-400 hover:text-red-300 text-xs font-bold transition-colors"
                            title={`Borrar la plantilla "${plantillaActiva.nombre}"`}
                          >
                            🗑
                          </button>
                        )}
                        <button
                          onClick={() => setEditandoMsg(false)}
                          className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-400 text-xs font-bold transition-colors"
                        >
                          ✖
                        </button>
                      </div>
                    )}
                  </>
                )}
              </>
            ) : (
              <div className="flex items-center gap-1.5">
                <input
                  className={`${inputTexto} flex-1 min-w-0 py-2`}
                  placeholder="WhatsApp del jefe (ej: 987654321)"
                  inputMode="tel"
                  value={jefe}
                  onChange={(e) => setJefe(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') guardarJefe();
                  }}
                />
                <button
                  onClick={guardarJefe}
                  className="px-3 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-bold transition-all active:scale-[0.98] flex-shrink-0"
                >
                  ✓ guardar
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-cyan-500/40 bg-gradient-to-br from-cyan-500/10 via-slate-900/80 to-slate-900/80 p-3.5">
          <p className="text-[10px] uppercase tracking-wider font-bold text-slate-400 mb-1">🔒 Cerrar la caja</p>
          <p className="text-[11px] text-slate-400 leading-relaxed mb-2.5">
            Al final del día, cuenta la plata que tienes encima y escríbela. La app la compara con lo que <b>deberías</b> tener ({formatearSoles(resumenCierre.esperado)}).
          </p>
          {/* 📅 FASE BE: el DÍA de esta caja. Default HOY (la caja de
              siempre). ¿Te olvidaste de cerrar la caja de AYER y la
              ruta sigue en la pantalla? Elegí AYER: se guarda con esa
              fecha, congela los gastos de ese día y HOY queda libre
              para tu ruta nueva. */}
          <div className="flex items-center gap-2 flex-wrap mb-2">
            <span className="text-xs text-slate-500 font-bold">📅 Día de esta caja:</span>
            <input
              type="date"
              value={fechaCierre}
              min={fechaMinCierre}
              max={hoyStr}
              onChange={(e) => setFechaCierre(e.target.value || hoyStr)}
              className={`${inputTexto} py-1.5`}
              data-testid="input-fecha-cierre"
            />
            {esOtroDia && (
              <button onClick={() => setFechaCierre(hoyStr)} className="text-[10px] text-cyan-400 underline">
                volver a hoy
              </button>
            )}
          </div>
          {esOtroDia && (
            <div className="mb-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-2.5 py-2" data-testid="banner-otro-dia">
              <p className="text-[10px] font-bold text-amber-300 leading-snug">
                📅 Estás cerrando la caja del {fechaCorta(fechaCierre)} — se guarda con ESA fecha y hoy queda libre para tu ruta nueva.
              </p>
              <p className="text-[9px] text-amber-200/70 leading-snug mt-0.5">
                {clientesOtroDia === null
                  ? 'Buscando las rutas que finalizaste ese día…'
                  : clientesOtroDia.length > 0
                    ? `Rutas finalizadas ese día: ${clientesOtroDia.length} clientes · gastos de ese día: ${gastosCierre.length}`
                    : `Se congela lo que la caja está mostrando (${clientes.length} clientes) · gastos de ese día: ${gastosCierre.length}`}
              </p>
              {cierreEnFechaElegida && (
                <p className="text-[9px] text-red-300 font-bold leading-snug mt-0.5">
                  ⚠️ Ya existe una caja cerrada el {fechaCorta(fechaCierre)} — si cerrás, la REEMPLAZÁS.
                </p>
              )}
            </div>
          )}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs text-slate-500 font-bold">Contado:</span>
            <input
              className={`${inputNum} w-32`}
              placeholder="S/"
              inputMode="decimal"
              value={contadoInput}
              onChange={(e) => setContadoInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void cerrar();
              }}
            />
            {(() => {
              const contado = parsearSoles(contadoInput);
              if (contadoInput.trim() === '' || isNaN(contado)) return null;
              const et = etiquetaDiferencia(contado - resumenCierre.esperado);
              const color = et.clase === 'ok' ? 'text-emerald-300' : et.clase === 'sobra' ? 'text-amber-300' : 'text-red-300';
              return <span className={`text-sm font-black ${color}`}>{et.texto}</span>;
            })()}
          </div>
          {(() => {
            // FASE O/Q: preview del cuadre mientras escribís el conteo
            // 📅 FASE BE: con los números del DÍA ELEGIDO (resumenCierre)
            const contado = parsearSoles(contadoInput);
            if (contadoInput.trim() === '' || isNaN(contado)) return null;
            const q = calcularCuadreEntrega({ contado, fondoInicial: fondoCierreMostrar, netoDelDia: resumenCierre.netoDelDia, pagoRuta: pagoRutaVer.total });
            return (
              <p className="text-[10px] text-slate-400 leading-relaxed mt-1.5">
                → cuadre:{' '}
                <b className="text-emerald-300">S/ {q.efectivo.toFixed(2)} en efectivo</b> +{' '}
                <b className="text-violet-300">S/ {q.yape.toFixed(2)} por Yape</b> para tu jefe
                {q.loTuyo > 0 ? (
                  <>
                    {' '}(tu paga{' '}
                    <b className="text-amber-300">S/ {q.loTuyo.toFixed(2)}</b>
                    {q.pagaDelEfectivo <= 0
                      ? ' te la descuentás del Yape — el efectivo va completo'
                      : q.pagaDelYape <= 0
                        ? ' sale de los billetes (no hubo Yape hoy)'
                        : `: S/ ${q.pagaDelYape.toFixed(2)} del Yape + S/ ${q.pagaDelEfectivo.toFixed(2)} de los billetes`}
                    ; tu fondo se queda afuera)
                  </>
                ) : (
                  ' (tu fondo se queda afuera)'
                )}
              </p>
            );
          })()}
          <input
            className={`${inputTexto} w-full mt-2`}
            placeholder="nota del cierre (opcional — ej: faltó 2 porque di vuelto mal)"
            value={notaCierre}
            onChange={(e) => setNotaCierre(e.target.value)}
          />
          <button
            onClick={() => void cerrar()}
            disabled={guardando || contadoInput.trim() === ''}
            className="w-full mt-2.5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold transition-all active:scale-[0.98] disabled:opacity-30 flex items-center justify-center gap-2"
            data-testid="boton-cerrar-caja"
          >
            <Lock className="w-4 h-4" /> {esOtroDia ? `Cerrar caja del ${fechaCorta(fechaCierre)}` : 'Cerrar caja de hoy'}
          </button>
          <p className="text-[9px] text-slate-600 leading-tight mt-1.5">
            El cierre congela los números del día elegido (gastos incluidos). Después puedes mandarlo al grupo MATE. ¿Te equivocaste? Reábrela.
          </p>
        </div>
      )}
      </>)}

      {/* ── 📅 FASE T: la caja de OTRO día, entera — congelada tal como
          cerraste ese día. Los números no se recalculan: son los que
          quedaron guardados en el cierre (sobreviven a rutas nuevas). ── */}
      {cierreVer && cuadreVer && (
        <>
          {/* encabezado del día */}
          <div className="rounded-2xl border border-violet-500/40 bg-gradient-to-br from-violet-500/10 via-slate-900/80 to-slate-900/80 p-3.5" data-testid="dia-header">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 border bg-violet-500/15 border-violet-500/40">
                <CalendarDays className="w-5 h-5 text-violet-400" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] uppercase tracking-wider font-bold text-slate-400">
                  Caja del {fechaCorta(cierreVer.fecha)} · cerrada {horaCorta(cierreVer.at)}
                </p>
                <p className="text-xl font-black text-white leading-tight">neto {formatearSoles(cierreVer.netoDelDia)}</p>
                <p className="text-[10px] text-slate-500">
                  {cierreVer.entregas} entregas · contado {formatearSoles(cierreVer.contado)}
                </p>
              </div>
            </div>
            {/* 📅 FASE BE: re-fechar este cierre (¿quedó con el día
                equivocado?) — los números no se tocan */}
            <button
              onClick={() => {
                setEditandoFechaDe(editandoFechaDe === cierreVer.fecha ? null : cierreVer.fecha);
                setFechaNueva('');
              }}
              className="w-full mt-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-300 text-xs font-bold transition-all active:scale-[0.98]"
              data-testid="boton-cambiar-fecha-dia"
            >
              📅 Cambiar la fecha de esta caja
            </button>
            {formCambiarFecha(cierreVer)}
            {/* 💜 FASE BG: reabrir ESTA caja — el mismo Reabrir que
                tiene la de HOY, ahora también acá: "quisiera reabrir
                los del día de ayer o antes de ayer". El cierre se
                borra y el form de cierre queda listo con ese día */}
            <button
              onClick={() => void reabrirDia(cierreVer)}
              className="w-full mt-1.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-300 text-xs font-bold transition-all active:scale-[0.98] flex items-center justify-center gap-1.5"
              title="Borrar el cierre de este día para corregirlo y volver a cerrarlo"
              data-testid="boton-reabrir-dia"
            >
              <Unlock className="w-3.5 h-3.5" /> Reabrir esta caja
            </button>
          </div>

          {/* resumen congelado de ese día */}
          <div className="rounded-2xl border border-slate-700/60 bg-slate-900/60 p-3">
            <p className="text-[10px] uppercase tracking-wider font-bold text-slate-400 mb-1.5">📋 Resumen de ese día</p>
            {fila('💵', 'Efectivo cobrado', formatearSoles(cierreVer.efectivoCobrado), 'text-emerald-300')}
            {cierreVer.digitalRider !== 0 && fila('📱', 'Yape digital', formatearSoles(cierreVer.digitalRider), 'text-violet-300')}
            {cierreVer.empresa !== 0 && fila('🏪', 'Cobró la empresa directo', formatearSoles(cierreVer.empresa), 'text-slate-300')}
            {fila('🧾', 'Total cobrado', formatearSoles(cierreVer.efectivoCobrado + cierreVer.digitalRider + cierreVer.empresa), 'text-white')}
            {fila('💸', `Gastos (${cierreVer.gastos.length})`, formatearSoles(cierreVer.gastosEfectivo + cierreVer.gastosDigital), 'text-orange-300')}
            {cierreVer.pagoRuta?.total ? fila('🛵', `Tu paga (${nPedidosVer} pedidos)`, formatearSoles(cierreVer.pagoRuta.total), 'text-amber-300') : null}
            <div className="border-t border-slate-700/60 my-1.5" />
            {fila('🤲', 'Contado', formatearSoles(cierreVer.contado))}
            {fila('🧮', 'Esperado', formatearSoles(cierreVer.esperado))}
            {(() => {
              const et = etiquetaDiferencia(cierreVer.diferencia);
              const color = et.clase === 'ok' ? 'text-emerald-300' : et.clase === 'sobra' ? 'text-amber-300' : 'text-red-300';
              return (
                <div className="flex items-center justify-between py-1">
                  <span className="text-xs text-slate-400">⚖️ Diferencia</span>
                  <span className={`text-base font-black ${color}`}>{et.texto}</span>
                </div>
              );
            })()}
            {fila('🏷️', 'Neto del día (− gastos)', formatearSoles(cierreVer.netoDelDia), 'text-emerald-300')}
            {cierreVer.fondoInicial > 0 && fila('🔑', 'Fondo inicial', formatearSoles(cierreVer.fondoInicial))}
            {cierreVer.nota && <p className="text-[10px] text-slate-500 mt-1 italic">📝 {cierreVer.nota}</p>}
          </div>

          {/* gastos de ese día (snapshot congelado) */}
          {cierreVer.gastos.length > 0 && (
            <div className="rounded-2xl border border-slate-700/60 bg-slate-900/60 p-3">
              <p className="text-[10px] uppercase tracking-wider font-bold text-slate-400 mb-2">💸 Gastos de ese día</p>
              <div className="space-y-1 max-h-36 overflow-y-auto custom-scrollbar pr-0.5">
                {cierreVer.gastos.map((g) => {
                  const cat = categoriaInfo(g.categoria);
                  return (
                    <div key={g.id} className="flex items-center gap-2 bg-slate-800/50 rounded-lg px-2 py-1.5">
                      <span className="text-sm w-5 text-center flex-shrink-0">{cat.icono}</span>
                      <span className="text-[11px] text-slate-400 tabular-nums flex-shrink-0">{horaCorta(g.ts)}</span>
                      <span className="text-xs text-slate-200 font-medium truncate flex-1 min-w-0">
                        {cat.nombre}
                        {g.concepto ? <span className="text-slate-500"> · {g.concepto}</span> : null}
                      </span>
                      <span className={`text-xs font-bold tabular-nums flex-shrink-0 ${g.pago === 'yape' ? 'text-violet-300' : 'text-orange-300'}`}>
                        {g.pago === 'yape' ? '📱' : '💵'} {formatearSoles(g.monto)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* cuadre al jefe de ese día */}
          <div className="rounded-2xl border border-violet-500/40 bg-gradient-to-br from-violet-500/10 via-slate-900/80 to-slate-900/80 p-3.5">
            <p className="text-[10px] uppercase tracking-wider font-bold text-slate-400 mb-2">📲 Cuadre para tu jefe (ese día)</p>
            {cuadreVer.loTuyo > 0 && fila('🛵', `Te quedaste de tu ruta (${nPedidosVer} pedidos)`, formatearSoles(cuadreVer.loTuyo), 'text-amber-300')}
            {fila('🤲', 'Le entregaste en efectivo', formatearSoles(cuadreVer.efectivo), 'text-emerald-300')}
            {fila('📲', cuadreVer.loTuyo > 0 ? 'Depositaste por Yape (tu paga ya restada)' : 'Depositaste por Yape', formatearSoles(cuadreVer.yape), 'text-violet-300')}
            {cuadreVer.teDebe > 0 && fila('⚠️', 'La empresa te quedó debiendo', formatearSoles(cuadreVer.teDebe), 'text-red-300')}
            {fila('🧾', 'Recibió en total', formatearSoles(cuadreVer.total), 'text-white')}
          </div>

          {/* enviar: jefe + MATE */}
          <div className="rounded-2xl border border-violet-500/40 bg-slate-950/60 p-3">
            {jefe && !jefeEdit ? (
              <>
                <div className="flex items-center gap-1.5 mb-2">
                  <span className="text-[10px] text-slate-400 flex-1 truncate">👤 Tu jefe: +{jefe}</span>
                  <button
                    onClick={() => setJefeEdit(true)}
                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-400 hover:text-white text-[10px] font-bold transition-colors"
                    title="Cambiar el número"
                  >
                    ✏️ editar
                  </button>
                </div>
                <div className="rounded-xl bg-slate-900/80 border border-slate-700/60 p-2.5 mb-2">
                  <p className="text-[9px] uppercase tracking-wider font-bold text-slate-500 mb-1">💬 Así le llega a tu jefe</p>
                  <div className="max-h-40 overflow-y-auto custom-scrollbar">
                    <pre className="text-[11px] text-slate-200 whitespace-pre-wrap font-sans leading-relaxed" data-testid="dia-mensaje-jefe">{mensajeJefeVer}</pre>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => mandarAlJefeDia(cierreVer)}
                    className="flex-1 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-bold transition-all active:scale-[0.98] flex items-center justify-center gap-2"
                    data-testid="dia-mandar-jefe"
                  >
                    📲 Mandar el cuadre del {fechaCorta(cierreVer.fecha)}
                  </button>
                  <button
                    onClick={() => void mandarAMateDia(cierreVer)}
                    className="px-3 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold transition-all active:scale-[0.98] flex items-center gap-1.5"
                    title="Reenviar el cierre de ese día al grupo MATE"
                    data-testid="dia-mandar-mate"
                  >
                    <Send className="w-4 h-4" /> MATE
                  </button>
                </div>
                <p className="text-[9px] text-slate-600 leading-tight mt-1.5">
                  Se arma con los números congelados de ese día — se abre tu WhatsApp listo para enviar.
                </p>
              </>
            ) : (
              <div className="flex items-center gap-1.5">
                <input
                  className={`${inputTexto} flex-1 min-w-0 py-2`}
                  placeholder="WhatsApp del jefe (ej: 987654321)"
                  inputMode="tel"
                  value={jefe}
                  onChange={(e) => setJefe(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') guardarJefe();
                  }}
                />
                <button
                  onClick={guardarJefe}
                  className="px-3 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-bold transition-all active:scale-[0.98] flex-shrink-0"
                >
                  ✓ guardar
                </button>
              </div>
            )}
          </div>

          {/* volver a hoy */}
          <button
            onClick={() => setFechaVer(null)}
            className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-300 text-sm font-bold transition-all active:scale-[0.98]"
            data-testid="boton-volver-hoy-grande"
          >
            ← Volver a la caja de hoy
          </button>
        </>
      )}
    </div>
  );
};

// ═══════════════════════════════════════════════════════════
// 🔘 BOTÓN DE MENÚ (F3.40) — fila IGUAL a las demás opciones del
// ☰ (icono + "Caja" + badge con el esperado en caja / candado).
// Reemplaza al bloque grande que saturaba el menú. Toca → gestor.
// ═══════════════════════════════════════════════════════════

interface CajaMenuBotonProps {
  uid?: string | null;
  /** Sidebar colapsado → solo el icono */
  colapsado?: boolean;
  onAbrir?: () => void;
}

export const CajaMenuBoton: React.FC<CajaMenuBotonProps> = ({ uid, colapsado, onAbrir }) => {
  const { caja, resumen, cierreHoy } = useResumenCaja(uid);
  const [cargando, setCargando] = useState(true);
  const cerrada = !!cierreHoy;

  useEffect(() => {
    if (!uid) {
      setCargando(false);
      return;
    }
    let vivo = true;
    recargarCaja(uid).finally(() => {
      if (vivo) setCargando(false);
    });
    return () => {
      vivo = false;
    };
  }, [uid]);

  const badge = cargando
    ? { texto: '…', clase: 'bg-slate-800 text-slate-400 border-slate-700' }
    : cerrada
      ? { texto: formatearSoles(cierreHoy!.netoDelDia), clase: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' }
      : { texto: formatearSoles(resumen.esperado), clase: 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30' };

  return (
    <button
      onClick={onAbrir}
      title={
        colapsado
          ? 'Caja del día'
          : cerrada
            ? `Caja CERRADA · ${etiquetaDiferencia(cierreHoy!.diferencia).texto} — toca para ver el cierre`
            : `En caja 💵 ${formatearSoles(resumen.esperado)}${resumen.nGastos > 0 ? ` · ${resumen.nGastos} gastos` : ''} — toca para anotar / cerrar`
      }
      className="group relative flex items-center w-full px-3 py-2.5 rounded-xl font-medium text-sm transition-all duration-200 text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 active:scale-[0.98]"
    >
      {cerrada ? (
        <Lock className="w-5 h-5 flex-shrink-0 text-emerald-400 transition-transform duration-200 group-hover:scale-105" />
      ) : (
        <Wallet className="w-5 h-5 flex-shrink-0 text-cyan-400 transition-transform duration-200 group-hover:scale-105" />
      )}
      {!colapsado && <span className="ml-3 truncate font-medium">Caja</span>}
      {!colapsado && (
        <span className={`ml-auto px-2 py-0.5 text-[10px] font-bold rounded-full border tabular-nums ${badge.clase}`}>
          {badge.texto}
        </span>
      )}
      {colapsado && (
        <div className="absolute left-full ml-3 px-2.5 py-1.5 bg-slate-800 text-white text-xs font-semibold rounded-lg shadow-xl border border-slate-700 whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity duration-200 z-50">
          Caja del día
        </div>
      )}
    </button>
  );
};
