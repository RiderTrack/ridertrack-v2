// ═══════════════════════════════════════════════════════════
// 🛵 RUTA VIEW - RiderTrack V2
// Pantalla principal de la ruta del día
// Con importar Excel, lista de clientes, botones de pago y control
// ═══════════════════════════════════════════════════════════

import React, { useState, useRef, useMemo, useEffect } from 'react';
import {
  Upload,
  Plus,
  Search,
  Package,
  DollarSign,
  Clock,
  MapPin,
  Phone,
  Trash2,
  Bot,
  Target,
  Camera,
  MessageSquare,
  ChevronDown,
  ChevronUp,
  X,
  FileSpreadsheet,
  TrendingUp,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Pencil,
  StickyNote,
  QrCode,
  CalendarClock,
  History,
  ImageUp,
} from 'lucide-react';
import { Cliente, encolarAccionBot, _botCel, subirFotoPago, ConfigRuta } from '../services/firestore';
// 📷 FASE AG: escáner de EXTRA de WhatsApp — la foto del chat del
// cliente la lee la IA y llena el formulario de agregar ordenadito
import { escanearClienteWhatsApp } from '../services/escanerRuta';
// Las keys de IA son las MISMAS del escáner de inDrive (dt_config_v1)
import { cargarConfig as cargarConfigDT, guardarConfig as guardarConfigDT, normalizarConfig as normalizarConfigDT } from '../drivertrack/storage';
// 🙏 F3.44: modo de aviso por cliente (automático/manual, como la v1)
import { ModoAvisoEntrega, ETIQUETA_MODO, modoAvisoDe, claveAviso, registrarAvisoEnviado } from '../utils/avisoEntrega';
import { useClientes } from '../hooks/useClientes';
import { useAuth } from '../hooks/useAuth';
import { useConfig } from '../hooks/useConfig';
import { FotoEntregaModal } from './FotoEntregaModal';
// 🩷 FASE BB: chicos de venta — contacto + mensaje editable + biblioteca
import VentaModal from './VentaModal';
import { sanearBiblioteca } from '../utils/ventaMensajes';
import { AddressAutocomplete, DireccionElegida } from './AddressAutocomplete';
import { UbicarClienteModal } from './UbicarClienteModal';
import { CronometroRuta } from './CronometroRuta';
// 🎛️ FASE AE: paneles de reprogramados DETRÁS de los botoncitos
// de la barra del buscador (mismo estilo que verificación/obs):
// 🔁 la cola (agendados + fallidos) y 🕐 la última ruta cerrada.
import { ColaReprogramados, UltimaCerradaPanel } from './ReprogramadosPanel';
import { reincidentesDeHoy, sumaDiasISO, dividirCola } from '../services/reprog';
import { recordarCoordenadasCliente, olvidarCoordenadasCliente } from '../services/geocoding';
import { compartirQRWhatsApp } from '../utils/shareQR';
import { Flag, MapPinned, ClipboardList, Copy, Check, Bike, Navigation as NavigationIcon } from 'lucide-react';
// Fase 2.8: exportación a la app Circuit (formato de importación)
import { exportarCircuitRuta } from '../utils/exportarExcel';
// 🏦 FASE AV: las cuentas de banco — texto estilo Yape + números viajan en la acción
import { construirTextoCuenta, construirCuentasAccion, hayCuentasCategoria, cuentaDeCategoria, CategoriaCuenta } from '../utils/cuentasBanco';
// Fase 3.12: navegación GPS propia con voz (modal de pantalla completa)
import { NavegacionGpsModal } from './navegacion/NavegacionGpsModal';
import type { ParadaNav } from '../services/navegacionGps';
// Fase 2.5: detección de direcciones por manzana / sin número (como la v1)
import { tipoDireccion, etiquetaDireccion, claseBadgeDireccion, direccionIncompleta, mensajePedirUbicacion } from '../utils/direcciones';
import { esPagoEmpresa } from '../utils/realData';
import { sonarPago } from '../services/notificaciones';
// 📝 FASE W: panel de observaciones de la ruta (helpers puros)
import { armarTextoObservaciones, clientesConObs, fechaBonitaObs } from '../utils/obsRuta';
// Fase 3.8: JID del grupo MATE (el bot lo necesita para saber a dónde mandar)
import { GRUPO_MATE_JID } from '../utils/chatBaileys';
// 🛵 FASE D: cobro por pedido (temporada) — botón S/9⇄S/12 por cliente
import {
  cargarConfigPagoPedidos,
  esLejos,
  ConfigPagoPedidos,
} from '../utils/pagoPedidosCore';
// 💰 FASE Z: parseo de montos al estilo peruano ("S/ 89,90" → 89.90)
import { parseMonedaPeru } from '../utils/moneda';

interface RutaViewProps {
  onShowToast?: (title: string, desc?: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

// 💜 FASE BK — label bonito del método del comprobante para el
// reporte a MATE (yape-rudy no se escribe con guion)
const METODO_COMPROBANTE_LABEL: Record<string, string> = {
  yape: 'YAPE',
  'yape-rudy': 'YAPE RUDY',
  plin: 'PLIN',
  efectivo: 'EFECTIVO',
  transferencia: 'TRANSFERENCIA',
  pos: 'POS',
  mixto: 'MIXTO',
};

export const RutaView: React.FC<RutaViewProps> = ({ onShowToast }) => {
  const { user, profile } = useAuth();
  const { clientes, loading, sincronizando, stats, cambiarEstado, agregarCliente, eliminarCliente, importarDesdeExcel, sincronizarDesdeModular, finalizarRutaActual, limpiarRuta, optimizarRuta, moverCliente, editarNumeroOrden, actualizarCliente, marcarVerificacion, reprogramados, ultimaCerrada, agendarReprogramado, agregarDeCola, agregarNoEntregado, descartarDeCola } = useClientes();
  const { config, guardar: guardarConfig } = useConfig();

  // 🩷 FASE BB: la biblioteca de mensajes de los chicos de venta
  // (config_empresa.ventasMensajes — saneada por si algo viejo quedó raro)
  const bibliotecaVentas = useMemo(() => sanearBiblioteca(config?.ventasMensajes), [config?.ventasMensajes]);

  // 💜 FASE Y: QR de cobro por cliente — botoncito en cada fila que
  // abre tu QR (Yape/Plin del TRABAJO, "Mi QR Yape/Plin" → config_empresa)
  // con el MONTO que tiene que pagar ese cliente, así no volvés a la
  // sección QR a chequear cuánto era (el dolor literal de Rudy).
  const yapeQR = (config?.yape?.qrBase64 || '').trim();
  const plinQR = (config?.plin?.qrBase64 || '').trim();
  const yapeNum = (config?.yape?.telefono || '').replace(/\D/g, '');
  const plinNum = (config?.plin?.telefono || '').replace(/\D/g, '');
  const yapeTit = (config?.yape?.nombre || '').trim();
  const plinTit = (config?.plin?.nombre || '').trim();
  /** hay ALGO de esa billetera (imagen o número) para mostrar */
  const hayYape = !!(yapeQR || yapeNum);
  const hayPlin = !!(plinQR || plinNum);
  // 🏪 FASE AG: TERCERA billetera del trabajo — el QR que le dio la
  // empresa, para que el cliente le pague DIRECTO a la empresa
  // (se configura en “Mi QR Yape/Plin → 🏪 Empresa”).
  const empresaQR = (config?.qrEmpresa?.qrBase64 || '').trim();
  const empresaNum = (config?.qrEmpresa?.telefono || '').replace(/\D/g, '');
  const empresaTit = (config?.qrEmpresa?.nombre || '').trim();
  const hayEmpresa = !!(empresaQR || empresaNum);
  /** cuántas billeteras del trabajo tienen algo — los chips salen
   * con DOS o más (FASE AG: antes eran solo yape/plin) */
  const nWalletsQR = [hayYape, hayPlin, hayEmpresa].filter(Boolean).length;
  /** billetera por defecto al abrir el QR: la primera con algo */
  const walletDefault: 'yape' | 'plin' | 'empresa' = hayYape ? 'yape' : hayPlin ? 'plin' : 'empresa';
  const [qrCliente, setQrCliente] = useState<Cliente | null>(null);
  const [qrWallet, setQrWallet] = useState<'yape' | 'plin' | 'empresa'>('yape');
  // 💰 FASE Z: editor de monto de emergencia — si el cliente
  // llegó sin monto (Excel con columna renombrada, carga vieja),
  // lo anotás ACÁ mismo en la puerta y queda guardado para
  // siempre (fila + ruta_activa + caja).
  const [qrMontoEdit, setQrMontoEdit] = useState('');
  const [qrMontoGuardando, setQrMontoGuardando] = useState(false);

  // 📅 FASE AD: reprogramar un pedido — el botón 🔄 de la tarjeta
  // abre el “¿Para cuándo?” (Mañana / Pasado / fecha) y agenda.
  const [reprogModalId, setReprogModalId] = useState<string | number | null>(null);
  const [reprogFecha, setReprogFecha] = useState('');
  const [reprogOtra, setReprogOtra] = useState('');
  /** HOY en Lima — la misma regla del resto de la app (stats.hoyISO) */
  const hoyLima = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
  /** clientes de HOY que ya estaban como no entregados en la última
   *  ruta cerrada (los reprogramados que el Excel nuevo trajo) → 🔁 */
  const reincidentes = useMemo(
    () => reincidentesDeHoy(clientes, ultimaCerrada?.noEntregados || []),
    [clientes, ultimaCerrada]
  );
  const clienteReprog = useMemo(
    () => clientes.find((c) => c.id === reprogModalId) || null,
    [clientes, reprogModalId]
  );
  const fechaParaModal = reprogFecha === 'otra' ? reprogOtra : reprogFecha;

  const [search, setSearch] = useState('');
  const [filtroEstado, setFiltroEstado] = useState<'todos' | 'pendientes' | 'entregados' | 'fallidos' | 'noentreg' | 'empresa' | 'mzsn'>('todos');
  const [filtroDistrito, setFiltroDistrito] = useState<string>('');
  const [filtroProducto, setFiltroProducto] = useState<string>('');

  // ── 🛵 FASE D: cobro por pedido (temporada) ──
  const [cfgPago, setCfgPago] = useState<ConfigPagoPedidos>(() => cargarConfigPagoPedidos());
  useEffect(() => {
    const refrescar = () => setCfgPago(cargarConfigPagoPedidos());
    window.addEventListener('pago-pedidos:changed', refrescar);
    return () => window.removeEventListener('pago-pedidos:changed', refrescar);
  }, []);

  // Marcar/desmarcar LEJOS un cliente (persiste en el cliente → viaja
  // al cel 2 por el sync de la ruta, sin colecciones nuevas)
  const toggleLejos = (id: string | number, actual: boolean) => {
    actualizarCliente(id, { lejos: !actual });
  };
  const [clienteExpandido, setClienteExpandido] = useState<string | number | null>(null);
  const [controlModalId, setControlModalId] = useState<string | number | null>(null);
  const [importando, setImportando] = useState(false);
  const [mostrarAgregar, setMostrarAgregar] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 🎛️ FASE AE: UN solo estado para los 4 botoncitos de la barra —
  // 🔁 reprogramados, 🕐 última cerrada, 📋 verificación y 📝
  // observaciones. Solo UNO abierto a la vez (todo armónico, como
  // pidió Rudy: "serían como cuatro botoncitos").
  const [panelAbierto, setPanelAbierto] = useState<'reprog' | 'cerrada' | 'verif' | 'obs' | null>(null);
  const [listadoCopiado, setListadoCopiado] = useState(false);

  // 📝 FASE W: panel de observaciones — TODAS las obs de la ruta
  // de una (leerlas, copiarlas, saltar al cliente) sin abrir
  // cliente por cliente
  const [obsCopiado, setObsCopiado] = useState(false);
  /** cuántos clientes de la ruta tienen obs (para el contador) */
  const nObs = useMemo(() => clientesConObs(clientes).length, [clientes]);

  // 🎛️ FASE AE: cuentas para los badges de los botoncitos 🔁 y 🕐
  // (la cola y la última cerrada ya NO ocupan espacio arriba — viven
  // detrás de sus botoncitos, con contador como observaciones)
  const { paraHoy: reprogHoy, esperando: reprogEsperando, futuro: reprogFuturo, yaEnLista: reprogYaEn } = useMemo(
    () => dividirCola(reprogramados, hoyLima, clientes),
    [reprogramados, hoyLima, clientes]
  );
  const nColaReprog = reprogHoy.length + reprogEsperando.length + reprogFuturo.length + reprogYaEn.length;
  const nCerrada = useMemo(
    () => (ultimaCerrada?.noEntregados || []).filter((c) => c && c.nombre).length,
    [ultimaCerrada]
  );

  // Estado de optimización en curso (Fase 1.3 — progreso real)
  const [optimizando, setOptimizando] = useState(false);
  const [optimizandoMsg, setOptimizandoMsg] = useState('');

  // 🚩 Inicio y fin de ruta (Fase 1.4)
  const [rutaCardAbierta, setRutaCardAbierta] = useState(false);
  const [guardandoRuta, setGuardandoRuta] = useState(false);

  // 📍 Ubicar cliente manualmente (Fase 1.4)
  const [ubicarClienteId, setUbicarClienteId] = useState<string | number | null>(null);
  const ubicarCliente = ubicarClienteId != null ? clientes.find((c) => c.id === ubicarClienteId) || null : null;

  // ✏️ Editar datos del cliente: precio, dirección, teléfono, observaciones (Fase 2.4)
  const [editarId, setEditarId] = useState<string | number | null>(null);
  const editarCliente = editarId != null ? clientes.find((c) => c.id === editarId) || null : null;
  const [editPrecio, setEditPrecio] = useState('');
  const [editDir, setEditDir] = useState('');
  const [editDist, setEditDist] = useState('');
  const [editCel, setEditCel] = useState('');
  const [editObs, setEditObs] = useState('');

  const abrirEdicion = (c: Cliente) => {
    setEditPrecio(String(parseFloat(String(c.cobrar || 0)) || ''));
    setEditDir(c.dir || '');
    setEditDist(c.dist || '');
    setEditCel(c.cel || '');
    setEditObs(c.obs || '');
    setEditarId(c.id);
  };

  const guardarEdicion = () => {
    if (!editarCliente || editarId == null) return;
    const precioNum = parseFloat(editPrecio.replace(',', '.')) || 0;
    const dirNueva = editDir.trim();
    const dirCambio = dirNueva !== (editarCliente.dir || '');
    const cambios: Partial<Cliente> = {
      precio: precioNum,
      cobrar: precioNum,
      dir: dirNueva,
      dist: editDist.trim(),
      cel: editCel.trim(),
      obs: editObs.trim(),
    };
    // Si la dirección cambió → olvidar la ubicación vieja para que la
    // próxima optimización la re-ubique (el pin no queda en la casa anterior)
    if (dirCambio) {
      olvidarCoordenadasCliente(editarId);
      cambios.lat = undefined;
      cambios.lng = undefined;
      cambios.latSrc = undefined;
    }
    actualizarCliente(editarId, cambios);
    setEditarId(null);
    onShowToast?.(
      '✏️ Cliente actualizado',
      dirCambio ? `${editarCliente.nombre}: se re-ubicará al optimizar` : `${editarCliente.nombre}: datos guardados`,
      'success'
    );
  };

  // Estado para edición del número de orden (input local)
  const [editandoNumId, setEditandoNumId] = useState<string | number | null>(null);
  const [numTemporal, setNumTemporal] = useState('');

  // Estado para modal de foto de entrega
  const [fotoEntregaCliente, setFotoEntregaCliente] = useState<Cliente | null>(null);

  // 🧭 (Fase 3.12) Navegación GPS propia con voz
  const [navGpsAbierto, setNavGpsAbierto] = useState(false);
  const [navGpsParadas, setNavGpsParadas] = useState<ParadaNav[]>([]);

  // Estados modal 🤖 Bot (12 botones)
  const [botModalId, setBotModalId] = useState<string | number | null>(null);

  // Estados modal 🚀 Voy en camino (minutos)
  const [llegadaModalId, setLlegadaModalId] = useState<string | number | null>(null);

  // Estados modal 🩷 Chicos de Venta
  const [ventaModalId, setVentaModalId] = useState<string | number | null>(null);

  // Estados modal 🏦 Cuentas de la Empresa
  const [cuentasModalId, setCuentasModalId] = useState<string | number | null>(null);
  // 🏦 FASE AV: ¿le llega al cliente la cuenta MÍA o la de la EMPRESA?
  const [cuentasCategoria, setCuentasCategoria] = useState<CategoriaCuenta>('mia');

  // Estados modal 💬 Otros temas a MATE
  const [otrosMateModalId, setOtrosMateModalId] = useState<string | number | null>(null);
  const [otrosMateTexto, setOtrosMateTexto] = useState('');

  // Estados modal 📸 Reportar pago con foto
  const [pagoFotoModalId, setPagoFotoModalId] = useState<string | number | null>(null);
  const [pagoFotoArchivo, setPagoFotoArchivo] = useState<File | null>(null);
  const [pagoFotoPreview, setPagoFotoPreview] = useState<string | null>(null);
  const [pagoFotoMonto, setPagoFotoMonto] = useState('');
  const [pagoFotoMetodo, setPagoFotoMetodo] = useState<'yape' | 'yape-rudy' | 'plin' | 'efectivo' | 'transferencia' | 'pos' | 'mixto'>('yape');
  const [pagoFotoSubiendo, setPagoFotoSubiendo] = useState(false);
  const [pagoFotoTipo, setPagoFotoTipo] = useState<'comprobante' | 'entregado' | 'otro'>('comprobante');
  // 📱 FASE AX: la foto del reporte TAMBIÉN al cliente (como inDrive
  // manda la foto al que envía y al que recibe). Prendida por defecto
  // solo para «Entregado» — el comprobante es asunto interno tuyo.
  const [pagoFotoAlCliente, setPagoFotoAlCliente] = useState(false);
  // 🎯 v0.11.24: DOS palancas de destino — podés mandar SOLO a MATE,
  // SOLO al cliente, o a los DOS (antes MATE era obligatorio). La de
  // MATE arranca prendida; si apagás las dos, el botón se bloquea.
  const [pagoFotoAMate, setPagoFotoAMate] = useState(true);
  const pagoFotoInputRef = useRef<HTMLInputElement>(null);
  const pagoFotoGaleriaRef = useRef<HTMLInputElement>(null);

  // ═══ 🎯 FASE BD (v0.11.30): LAS PALANCAS SE RECUERDAN ═══
  // Reporte de Rudy (31-oct): «había deshabilitado el grupo de mate y
  // solo puesto cliente… pero igual lo manda al grupo de mate». La
  // mitad era el bot (v3.12 lo respeta); la OTRA mitad era que el modal
  // RESETEABA las palancas en cada envío (MATE volvía a ON y el cliente
  // a OFF) — había que apagar MATE en CADA comprobante. Ahora la última
  // elección de cada tipo de foto queda guardada en el celular
  // (localStorage, mismo patrón que las plantillas de MATE) y el modal
  // abre con los destinos que dejaste.
  const DESTINOS_POR_TIPO: Record<string, { mate: boolean; cliente: boolean }> = {
    comprobante: { mate: true, cliente: false },   // como FASE AY
    entregado: { mate: true, cliente: true },      // como FASE AY
    otro: { mate: true, cliente: false },
  };
  const leerDestinosPago = (tipo: string): { mate: boolean; cliente: boolean; guardado: boolean } => {
    const base = DESTINOS_POR_TIPO[tipo] || DESTINOS_POR_TIPO.comprobante;
    if (!user) return { ...base, guardado: false };
    try {
      const raw = localStorage.getItem(`pago_destinos_${user.uid}`);
      if (!raw) return { ...base, guardado: false };
      const todo = JSON.parse(raw) || {};
      const d = todo[tipo];
      if (!d || typeof d !== 'object') return { ...base, guardado: false };
      return { mate: d.mate !== false, cliente: !!d.cliente, guardado: true };
    } catch { return { ...base, guardado: false }; }
  };
  const guardarDestinosPago = (tipo: string, mate: boolean, cliente: boolean) => {
    if (!user) return;
    try {
      const raw = localStorage.getItem(`pago_destinos_${user.uid}`);
      const todo = raw ? (JSON.parse(raw) || {}) : {};
      todo[tipo] = { mate, cliente };
      localStorage.setItem(`pago_destinos_${user.uid}`, JSON.stringify(todo));
    } catch { /* sin espacio: solo no se recuerda, nada se rompe */ }
  };
  // cambiar el tipo de foto aplica SUS destinos: con memoria → las dos
  // palancas como las dejaste en ese tipo; sin memoria → el default de
  // cliente de FASE AY (MATE no se toca, como siempre).
  const alCambiarTipoFoto = (tipo: 'comprobante' | 'entregado' | 'otro') => {
    setPagoFotoTipo(tipo);
    const d = leerDestinosPago(tipo);
    if (d.guardado) {
      setPagoFotoAMate(d.mate);
      setPagoFotoAlCliente(d.cliente);
    } else {
      setPagoFotoAlCliente(d.cliente);
    }
  };

  // Estados modal 📤 Enviar reporte a MATE (Modal completo tipo Modular)
  const [reporteMateModalId, setReporteMateModalId] = useState<string | number | null>(null);
  const [mateTab, setMateTab] = useState<'estado' | 'mensaje'>('estado');
  const [mateEstadoSel, setMateEstadoSel] = useState<string>('');
  const [mateReprogramar, setMateReprogramar] = useState<string>('');
  // 📅 FASE AD: tilde “agendar en mi ruta” (aprobado por Rudy) — cuando
  // el reporte a MATE dice REPROGRAMAR, el mismo envío agenda el pedido
  // en la cola para que vuelva solo. Prendido por defecto.
  const [mateAgendar, setMateAgendar] = useState(true);
  const [mateMinutos, setMateMinutos] = useState<number | null>(null);
  const [mateMinutosCustom, setMateMinutosCustom] = useState('');
  const [matePlantillaSel, setMatePlantillaSel] = useState<string>('');
  const [mateMensaje, setMateMensaje] = useState('');
  const [mateMotivo, setMateMotivo] = useState('');
  const [mateFrases, setMateFrases] = useState<string[]>([]);
  const [mateNuevaFrase, setMateNuevaFrase] = useState('');
  const [mateMostrarAgregarFrase, setMateMostrarAgregarFrase] = useState(false);
  const [matePlantillas, setMatePlantillas] = useState<{ nombre: string; texto: string }[]>([]);
  const [mateMostrarGuardarPlantilla, setMateMostrarGuardarPlantilla] = useState(false);
  const [mateNuevoNombrePlantilla, setMateNuevoNombrePlantilla] = useState('');

  // Plantillas predefinidas (siempre disponibles en el dropdown)
  const PLANTILLAS_PREDEF = [
    { nombre: '📋 Cliente no contesta', texto: 'Cliente no contesta al teléfono ni responde WhatsApp. [motivo]' },
    { nombre: '👤 Cliente ausente', texto: 'El cliente no se encuentra en la dirección indicada. [motivo]' },
    { nombre: '❌ Entrega fallida', texto: 'No se pudo completar la entrega. [motivo]' },
    { nombre: '📦 Producto dañado', texto: 'El producto llegó dañado y el cliente lo rechazó. [motivo]' },
    { nombre: '📦 Producto equivocado', texto: 'El producto entregado no corresponde al pedido. [motivo]' },
    { nombre: '📍 Dirección incorrecta', texto: 'La dirección registrada no existe o es incorrecta. [motivo]' },
    { nombre: '📅 Reprogramar entrega', texto: 'El cliente solicita reprogramar la entrega. [motivo]' },
    { nombre: '💵 Pago parcial', texto: 'El cliente pagó solo una parte. Falta completar el pago. [motivo]' },
    { nombre: '🚫 Cliente rechazó', texto: 'El cliente rechazó el pedido. [motivo]' },
    { nombre: '💬 Cliente requiere atención', texto: 'El cliente solicita atención especial. [motivo]' },
    { nombre: '🔄 Cliente pide cambio', texto: 'El cliente desea cambiar el producto. [motivo]' },
    { nombre: '⏳ Pendiente de confirmar', texto: 'Pendiente de confirmar con el cliente. [motivo]' },
    { nombre: '✅ Entrega exitosa', texto: 'Entrega completada exitosamente. [motivo]' },
    { nombre: '🚀 En camino', texto: 'Rider en camino a la dirección del cliente. [motivo]' },
  ];

  // Cargar plantillas y frases de localStorage al montar
  useEffect(() => {
    if (!user) return;
    try {
      const pls = localStorage.getItem(`mate_plantillas_${user.uid}`);
      if (pls) setMatePlantillas(JSON.parse(pls));
      const frs = localStorage.getItem(`mate_frases_${user.uid}`);
      if (frs) setMateFrases(JSON.parse(frs));
    } catch (e) {
      console.error('Error cargando plantillas MATE:', e);
    }
  }, [user]);

  // Nuevo cliente manual
  const [nuevoNombre, setNuevoNombre] = useState('');
  const [nuevoCel, setNuevoCel] = useState('');
  const [nuevoProd, setNuevoProd] = useState('');
  const [nuevoMonto, setNuevoMonto] = useState('');
  const [nuevoDir, setNuevoDir] = useState('');
  const [nuevoDist, setNuevoDist] = useState('');
  // 📷 FASE AG: referencia del pedido ("frente a la bodega"…) — la
  // llena el escáner y queda en la obs del cliente (viaja con él)
  const [nuevoObs, setNuevoObs] = useState('');

  // ═══ 📷 FASE AG: ESCÁNER DE EXTRA DE WHATSAPP ═══
  // La función que tiene "viaje sin driver" (escáner IA de inDrive),
  // ahora en Mi Ruta: el cliente manda por WhatsApp el nombre, la
  // dirección, el celular… (un EXTRA que NO está en el Excel) → le
  // sacás foto al chat con la CÁMARA (o galería) → la IA lo lee →
  // ESTE formulario se llena ordenadito → ✅ Agregar y queda en la
  // ruta de hoy. Las keys son las mismas del escáner de inDrive.
  const [scanEscaneando, setScanEscaneando] = useState(false);
  const [scanOk, setScanOk] = useState(false);
  const [scanError, setScanError] = useState('');
  const [scanDetalle, setScanDetalle] = useState('');
  const inputScanCam = useRef<HTMLInputElement>(null);
  const inputScanGal = useRef<HTMLInputElement>(null);
  /** keys de IA (dt_config_v1 — compartidas con el escáner de inDrive) */
  const [keysIA, setKeysIA] = useState(() => cargarConfigDT());
  const [keyGeminiInput, setKeyGeminiInput] = useState(() => (cargarConfigDT().geminiKey || ''));
  const [keyClaudeInput, setKeyClaudeInput] = useState(() => (cargarConfigDT().claudeKey || ''));
  const [verConfigKey, setVerConfigKey] = useState(false);
  const hayKeyIA = !!((keysIA.geminiKey || '').trim() || (keysIA.claudeKey || '').trim());

  // 🚩 Guardar cambios parciales de la config de ruta (inicio/fin)
  const guardarRuta = async (parcial: Partial<ConfigRuta>) => {
    setGuardandoRuta(true);
    try {
      const nuevaRuta = { ...(config?.ruta ?? { inicio: null, fin: null, volverAlInicio: false }), ...parcial };
      await guardarConfig({ ...config, ruta: nuevaRuta });
      onShowToast?.(
        '🚩 Ruta actualizada',
        parcial.inicio ? 'Dirección de inicio guardada' :
        parcial.fin ? 'Dirección de fin guardada' :
        parcial.volverAlInicio !== undefined ? 'Preferencia de regreso guardada' :
        'Dirección quitada',
        'success'
      );
    } catch (e: any) {
      onShowToast?.('❌ Error', 'No se pudo guardar. Revisa tu conexión.', 'error');
    } finally {
      setGuardandoRuta(false);
    }
  };

  // 📍 Guardar la ubicación manual de un cliente (exacta para siempre)
  const guardarUbicacion = (
    clienteId: string | number,
    coords: { lat: number; lng: number; src: 'manual' }
  ) => {
    actualizarCliente(clienteId, { lat: coords.lat, lng: coords.lng, latSrc: 'manual' });
    // Recordarla también en el caché local anti-borrado
    recordarCoordenadasCliente(clienteId, { ...coords, src: 'manual' });
  };

  // Filtrar clientes
  const clientesFiltrados = useMemo(() => {
    let filtrados = clientes;

    // Filtro por estado
    if (filtroEstado === 'pendientes') {
      filtrados = filtrados.filter(c => c.st === 'pendiente' || !c.st);
    } else if (filtroEstado === 'entregados') {
      filtrados = filtrados.filter(c =>
        ['efectivo', 'yape-rudy', 'yape-efectivo', 'mixto', 'pos', 'transferencia', 'yape-plin', 'pago-link', 'jose-smith', 'empresa', 'cambio'].includes(c.st)
      );
    } else if (filtroEstado === 'fallidos' || filtroEstado === 'noentreg') {
      // "No entregados" = fallidos (fallida, rechazado, cancelado, ausente, no-contesta)
      filtrados = filtrados.filter(c =>
        ['fallida', 'rechazado', 'cancelado', 'ausente', 'no-contesta'].includes(c.st)
      );
    } else if (filtroEstado === 'empresa') {
      // 🏢 Pagos de la EMPRESA (Fase 3.14 fix): POS, Pago Link,
      // Yape/Plin, Transferencia, José Smith y En Empresa — todos
      // los cobra la empresa (el rider no recibe esa plata).
      // Antes solo contaba st === 'empresa' y POS/Pago Link/Yape-Plin
      // quedaban fuera del chip.
      filtrados = filtrados.filter(c => esPagoEmpresa(c.st));
    } else if (filtroEstado === 'mzsn') {
      // ⚠️ Direcciones por manzana o sin número (Fase 2.5 — como la v1):
      // verlos juntos para pedirles la ubicación exacta de una vez
      filtrados = filtrados.filter(c => direccionIncompleta(c.dir, c.obs));
    }

    // Filtro por distrito
    if (filtroDistrito) {
      filtrados = filtrados.filter(c => (c.dist || '').toLowerCase().trim() === filtroDistrito.toLowerCase().trim());
    }

    // Filtro por producto
    if (filtroProducto) {
      filtrados = filtrados.filter(c => (c.prod || '').toLowerCase().trim() === filtroProducto.toLowerCase().trim());
    }

    // Filtro por búsqueda
    if (search.trim()) {
      const q = search.toLowerCase().trim();
      filtrados = filtrados.filter(c =>
        (c.nombre || '').toLowerCase().includes(q) ||
        (c.cel || '').includes(q) ||
        (c.prod || '').toLowerCase().includes(q) ||
        (c.dist || '').toLowerCase().includes(q)
      );
    }

    return filtrados;
  }, [clientes, filtroEstado, filtroDistrito, filtroProducto, search]);

  // Listas únicas de distritos y productos para los dropdowns
  const distritosUnicos = useMemo(() => {
    const distritos = clientes.map(c => (c.dist || '').trim()).filter(Boolean);
    return [...new Set(distritos)].sort();
  }, [clientes]);

  const productosUnicos = useMemo(() => {
    const productos = clientes.map(c => (c.prod || '').trim()).filter(Boolean);
    return [...new Set(productos)].sort();
  }, [clientes]);

  // ⚠️ Fase 2.5: contadores para los chips nuevos — clientes con dirección
  // por manzana / sin número (como la v1) y pagados por empresa
  const nMzsn = useMemo(() => clientes.filter(c => direccionIncompleta(c.dir, c.obs)).length, [clientes]);
  const nEmpresa = useMemo(() => clientes.filter(c => esPagoEmpresa(c.st)).length, [clientes]);

  // Botones de pago (iguales que RiderTrack Modular)
  const pagosList = [
    ['efectivo', '💵', 'Efectivo'],
    ['yape-rudy', '📲', 'Yape Rudy'],
    ['yape-efectivo', '💜', 'Yape+Ef.'],
    ['yape-plin', '📲', 'Yape/Plin'],
    ['transferencia', '🏦', 'Transfer.'],
    ['pos', '💳', 'POS'],
    ['pago-link', '🔗', 'Pago Link'],
    ['jose-smith', '🤝', 'J.Smith'],
    ['cambio', '💱', 'Cambio'],
    ['mixto', '🔀', 'Mixto'],
    ['empresa', '🏪', 'Empresa'],
  ];

  const estadosFallidos = [
    ['fallida', '❌', 'Fallida'],
    ['reprogramar', '🔄', 'Reprog.'],
    ['rechazado', '🚫', 'Rechazado · medio'],
    ['ausente', '🚶', 'Ausente'],
    ['no-contesta', '📵', 'N.Cont.'],
    ['cancelado', '✖', 'Cancelado'],
  ];

  // Obtener clase de color según estado
  const getEstadoClase = (st: string) => {
    if (!st || st === 'pendiente') return 'border-l-amber-500 bg-amber-500/5';
    // 🏪 FASE AF: lo que YA pagó el cliente a la empresa se separa de lo
    // tuyo con AZUL fuerte — es la plata que NO tenés que cobrar ni
    // pasar por tu POS (antes se pintaba verde como todo lo entregado
    // y a la hora del pos no se distinguía de lo tuyo → descuadre).
    if (esPagoEmpresa(st)) return 'border-l-blue-500 bg-blue-500/10';
    if (['efectivo', 'yape-rudy', 'yape-efectivo', 'mixto', 'pos', 'transferencia', 'yape-plin', 'pago-link', 'jose-smith', 'empresa', 'cambio'].includes(st))
      return 'border-l-emerald-500 bg-emerald-500/5';
    if (['fallida', 'rechazado', 'cancelado'].includes(st)) return 'border-l-red-500 bg-red-500/5';
    if (st === 'reprogramar') return 'border-l-blue-500 bg-blue-500/5';
    return 'border-l-slate-500';
  };

  const getEstadoTexto = (st: string) => {
    if (!st || st === 'pendiente') return '⏳ Pendiente';
    const found = pagosList.find(p => p[0] === st);
    if (found) return `${found[1]} ${found[2]}`;
    const failed = estadosFallidos.find(e => e[0] === st);
    if (failed) return `${failed[1]} ${failed[2]}`;
    return st;
  };

  // 🛵 Exportar la ruta a la app Circuit (Fase 2.8 — como la v1)
  const handleExportarCircuit = async () => {
    if (clientes.length === 0) {
      onShowToast?.('Sin clientes', 'No hay clientes en la ruta para exportar', 'warning');
      return;
    }
    const orden = [...clientes].sort((a, b) => (a.num || 0) - (b.num || 0));
    await exportarCircuitRuta(orden, onShowToast);
  };

  // Importar Excel
  const handleImportarExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImportando(true);
    try {
      const cantidad = await importarDesdeExcel(file);
      onShowToast?.('Excel importado', `${cantidad} clientes cargados`, 'success');
    } catch (err: any) {
      onShowToast?.('Error', err.message || 'No se pudo importar', 'error');
    } finally {
      setImportando(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // ═══ 📷 FASE AG: escanear el EXTRA de WhatsApp con la cámara ═══
  // Igualito que el "viaje sin driver": cámara (o galería, que la IA
  // lee mejor las capturas) → IA → formulario llenito. Sin key → el
  // mini-panel de keys se abre acá mismo (una vez sola y sirve para
  // inDrive también: son la MISMA configuración).
  function abrirEscanerWA(desdeCamara: boolean) {
    if (scanEscaneando) return;
    setMostrarAgregar(true);
    const cfg = cargarConfigDT(); // fresco — puede haberla configurado en Ajustes inDrive
    setKeysIA(cfg);
    if (!(cfg.geminiKey || '').trim() && !(cfg.claudeKey || '').trim()) {
      setVerConfigKey(true);
      setScanOk(false);
      setScanError('Configurá tu key de IA — gratis en aistudio.google.com/apikey (1 minuto) y sirve también para el escáner de inDrive');
      onShowToast?.('📷 Falta tu key de IA', 'Gemini gratis en aistudio.google.com/apikey — se configura una vez', 'warning');
      return;
    }
    setScanError('');
    setScanDetalle('');
    setScanOk(false);
    (desdeCamara ? inputScanCam : inputScanGal).current?.click();
  }

  async function alElegirFotoScan(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const cfg = cargarConfigDT();
    setKeysIA(cfg);
    setScanEscaneando(true);
    setScanError('');
    setScanDetalle('');
    setScanOk(false);
    try {
      // comprime la foto para que viaje liviano por la red del cel
      const { comprimirImagenParaOCR } = await import('../drivertrack/utils');
      const b64 = await comprimirImagenParaOCR(file);
      const datos = await escanearClienteWhatsApp(b64, cfg.geminiKey, cfg.claudeKey);
      // “que lo ponga en orden”: cada dato a SU campo — todo
      // editable antes de Agregar, como el escáner de inDrive
      if (datos.cliente) setNuevoNombre(datos.cliente);
      if (datos.telefono) setNuevoCel(datos.telefono);
      if (datos.producto) setNuevoProd(datos.producto);
      if (datos.cobrar !== null) setNuevoMonto(String(datos.cobrar));
      if (datos.direccion) setNuevoDir(datos.direccion);
      if (datos.distrito) setNuevoDist(datos.distrito);
      if (datos.referencia) setNuevoObs(datos.referencia);
      setScanOk(true);
      try { navigator.vibrate?.(80); } catch { /* web: no-op */ }
      onShowToast?.('📷 Extra leído', 'Revisá los datos y dale ✅ Agregar Cliente', 'success');
    } catch (err) {
      const e2 = err as Error & { detalle?: string };
      setScanError(e2.message || 'Algo falló escaneando — probá de nuevo o escribí a mano');
      setScanDetalle(e2.detalle ?? '');
    } finally {
      setScanEscaneando(false);
    }
  }

  /** Guarda las keys de IA (dt_config_v1 — las mismas del escáner de inDrive) */
  function guardarKeysIA() {
    const cfg = normalizarConfigDT({
      ...cargarConfigDT(),
      geminiKey: keyGeminiInput.trim(),
      claudeKey: keyClaudeInput.trim(),
    });
    guardarConfigDT(cfg);
    setKeysIA(cfg);
    setVerConfigKey(false);
    setScanError('');
    setScanDetalle('');
    onShowToast?.('🤖 Key guardada', 'Ya podés escanear — sirve también para el escáner de inDrive', 'success');
  }

  // Agregar cliente manual
  const handleAgregar = () => {
    if (!nuevoNombre.trim()) {
      onShowToast?.('Falta nombre', 'Ingresa el nombre del cliente', 'warning');
      return;
    }
    const num = clientes.length > 0 ? Math.max(...clientes.map(c => c.num || 0)) + 1 : 1;
    agregarCliente({
      id: Date.now(),
      num,
      nombre: nuevoNombre.trim(),
      cel: nuevoCel.trim(),
      prod: nuevoProd.trim(),
      precio: parseFloat(nuevoMonto) || 0,
      cobrar: parseFloat(nuevoMonto) || 0,
      dir: nuevoDir.trim(),
      dist: nuevoDist.trim(),
      // 📷 FASE AG: la referencia que leyó el escáner viaja en la obs
      obs: nuevoObs.trim(),
      st: 'pendiente',
      mEf: 0, mYp: 0, mEmp: 0, mVt: 0, mEM: '', hora: '', nota: '',
    });
    setNuevoNombre(''); setNuevoCel(''); setNuevoProd('');
    setNuevoMonto(''); setNuevoDir(''); setNuevoDist('');
    setNuevoObs('');
    setScanOk(false); setScanError(''); setScanDetalle('');
    setMostrarAgregar(false);
    onShowToast?.('Cliente agregado', nuevoNombre, 'success');
  };

  // Botón de WhatsApp (abre wa.me)
  const abrirWhatsApp = (cliente: Cliente) => {
    const cel = String(cliente.cel || '').replace(/\D/g, '');
    const telCompleto = cel.length === 9 ? `51${cel}` : cel;
    window.open(`https://wa.me/${telCompleto}`, '_blank');
  };

  // 📞 Llamar al cliente (Fase 2.7 — como Circuit): botón rápido
  // que abre el marcador del celular con el número listo.
  const llamarCliente = (cliente: Cliente) => {
    const tel = _botCel(cliente.cel || '');
    if (!tel) {
      onShowToast?.('Sin celular', `${cliente.nombre || 'El cliente'} no tiene celular válido`, 'warning');
      return;
    }
    const a = document.createElement('a');
    a.href = `tel:+${tel}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  // 📲 Pedir ubicación exacta por WhatsApp DIRECTO (Fase 2.5 — estilo v1
  // enviarMsgDirIA): para clientes con dirección por manzana o sin número.
  // Abre wa.me con el mensaje listo — no depende del bot.
  const pedirUbicacionDirecta = (cliente: Cliente) => {
    const tel = _botCel(cliente.cel || '');
    if (!tel) {
      onShowToast?.('Sin celular', `${cliente.nombre} no tiene celular válido`, 'warning');
      return;
    }
    const msg = mensajePedirUbicacion(cliente.nombre, config?.empresa?.nombre);
    window.open(`https://wa.me/${tel}?text=${encodeURIComponent(msg)}`, '_blank');
    onShowToast?.('📲 Mensaje listo', `Pide a ${cliente.nombre} su dirección o 📍 ubicación`, 'info');
  };

  // ✅ Fase 2.6 (como la v1 "Registro en la Web"): checks para ir
  // marcando cliente por cliente mientras revisas la página de la
  // empresa. Persiste en el cliente (webReg) → sobrevive al sync
  // con el Modular y a reinicios de la app.
  const toggleVerificado = (c: Cliente) => {
    actualizarCliente(c.id, { webReg: !c.webReg });
  };
  const marcarTodosVerificados = (valor: boolean) => {
    marcarVerificacion(new Set(clientesFiltrados.map((c) => c.id)), valor);
  };

  // 📋 Copiar el listado de verificación (Fase 2.5): texto plano con
  // cliente / S/ / método / hora para pegarlo y cruzarlo con la
  // página de la empresa
  const copiarListadoVerificacion = async () => {
    const stTexto = (st: string) => {
      if (!st || st === 'pendiente') return 'Pendiente';
      const pagos: Record<string, string> = {
        'efectivo': 'Efectivo', 'yape-rudy': 'Yape Rudy', 'yape-efectivo': 'Yape+Efectivo',
        'yape-plin': 'Yape/Plin', 'transferencia': 'Transferencia', 'pos': 'POS',
        'pago-link': 'Pago Link', 'jose-smith': 'J.Smith', 'cambio': 'Cambio', 'mixto': 'Mixto',
        'empresa': 'Empresa', 'fallida': 'Fallida', 'reprogramar': 'Reprogramado',
        'rechazado': 'Rechazado (paga el medio)', 'ausente': 'Ausente', 'no-contesta': 'No contesta', 'cancelado': 'Cancelado',
      };
      return pagos[st] || st;
    };
    const lineas: string[] = [
      `📋 VERIFICACIÓN DE RUTA — ${new Date().toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric' })}`,
      `${clientesFiltrados.length} clientes · Cobrado S/ ${stats.cobrado.toFixed(2)} · Por cobrar S/ ${stats.porCobrar.toFixed(2)}`,
      `${clientesFiltrados.filter((c) => c.webReg).length}/${clientesFiltrados.length} revisados en la página de la empresa`,
      '',
    ];
    clientesFiltrados.forEach((c) => {
      const hora = c.hora ? ` (${c.hora})` : '';
      const check = c.webReg ? '✅' : '⬜';
      lineas.push(`${check} ${c.num || '·'}. ${c.nombre || 'Cliente'} — S/ ${parseFloat(String(c.cobrar || 0)).toFixed(2)} — ${stTexto(c.st)}${hora}`);
    });
    const texto = lineas.join('\n');
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = texto;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setListadoCopiado(true);
    setTimeout(() => setListadoCopiado(false), 2000);
    onShowToast?.('📋 Listado copiado', `${clientesFiltrados.length} clientes listos para pegar`, 'success');
  };

  // 📝 FASE W: copiar TODAS las observaciones de la ruta (texto
  // plano para pegar en WhatsApp — el que coordina horarios con
  // los clientes lo agradece)
  const copiarObservaciones = async () => {
    const lista = clientesConObs(clientesFiltrados);
    if (lista.length === 0) return;
    const texto = armarTextoObservaciones(lista, fechaBonitaObs());
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = texto;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setObsCopiado(true);
    setTimeout(() => setObsCopiado(false), 2000);
    onShowToast?.('📝 Observaciones copiadas', `${lista.length} ${lista.length === 1 ? 'cliente' : 'clientes'} listos para pegar`, 'success');
  };

  // 📝 FASE W: tocás una fila del panel → el cliente queda ABIERTO
  // abajo (con sus botones de pago) y la lista scrollea hasta él
  const saltarACliente = (id: string | number) => {
    setClienteExpandido(id);
    setPanelAbierto(null);
    setTimeout(() => {
      document.getElementById(`cliente-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 150);
  };

  // 🤖 Enviar acción al bot de Baileys vía Firestore
  // ⏱️ FASE AZ: devuelve de dónde salió la acción ('servidor' llegó
  // a la nube / 'local' quedó pendiente por red trabada) para que
  // el modal de foto toastee la verdad — nunca más "✅ enviado"
  // cuando en realidad no pudo subir.
  const enviarAccionBot = async (cliente: Cliente, tipo: string, extra?: Record<string, any>): Promise<'servidor' | 'local'> => {
    if (!user) {
      onShowToast?.('Error', 'No hay sesión activa', 'error');
      return 'local';
    }

    const telefono = _botCel(cliente.cel || '');
    if (!telefono) {
      onShowToast?.('Sin celular', `${cliente.nombre} no tiene celular válido`, 'warning');
      return 'local';
    }

    // 🖼️ AM (22-oct): el QR VIAJA EN LA PROPIA ACCIÓN. Antes el bot
    // tenía que leer ruta_activa (un doc de ~200KB con tu QR adentro)
    // para conseguir la imagen — en red débil esa lectura fallaba y el
    // cliente recibía el mensaje SIN su QR, sin que nadie supiera por
    // qué. Ahora la app le adjunta la imagen que YA tiene en memoria
    // (config_empresa, la misma que ves en «Mi QR»): cero lecturas
    // extra, y el bot v3.4 la usa al toque. Si el bot es viejo la
    // ignora y sigue leyendo ruta_activa como siempre (compatible).
    let extraFinal = extra;
    if (tipo === 'enviar_yape' || tipo === 'enviar_plin') {
      const esYape = tipo === 'enviar_yape';
      const qrImg = esYape ? yapeQR : plinQR;
      const qrNum = esYape ? yapeNum : plinNum;
      const qrTit = esYape ? yapeTit : plinTit;
      if (qrImg) {
        extraFinal = { ...(extra || {}), imagenBase64: qrImg, numero: qrNum, titular: qrTit };
      }
    }

    try {
      const fuente = await encolarAccionBot(user.uid, {
        tipo: tipo,
        clienteId: cliente.id,
        telefono: telefono,
        nombre: cliente.nombre || 'Cliente',
        prod: cliente.prod || '',
        cobrar: parseFloat(String(cliente.cobrar || cliente.precio || 0)),
        dir: cliente.dir || '',
        dist: cliente.dist || '',
        st: cliente.st || 'pendiente',
        rider: {
          nombre: profile?.nombre || 'Rudy',
          telefono: profile?.email || '',
          empresa: 'MATE',
        },
        ...extraFinal,
      });
      // 🙏 F3.44/F3.46: si acabas de mandar el gracias a mano, (1) el
      // disparo automático se calla 5 min (anti doble inmediato) y
      // (2) su ficha queda marcada "graciasEnviado" (persistente —
      // si lo marcaste entregado antes, no vuelve a sonar mañana).
      if (tipo === 'avisar_entrega') {
        registrarAvisoEnviado(claveAviso(cliente.cel));
        actualizarCliente(cliente.id, { graciasEnviado: true });
      }
      if (fuente === 'local') {
        onShowToast?.('⏳ Pendiente', 'La acción quedó esperando la señal — saldrá sola al reconectar', 'warning');
      } else {
        onShowToast?.('🤖 Bot', `Acción enviada: ${tipo}`, 'success');
      }
      return fuente;
    } catch (e: any) {
      onShowToast?.('Error', e.message || 'No se pudo enviar', 'error');
      return 'local';
    }
  };

  // 💰 FASE Z: guardar el monto desde el PROPIO modal del QR (cuando
  // el cliente llegó sin monto — Excel con columna renombrada, carga
  // vieja del bot). Persiste igual que la edición de siempre (fila +
  // ruta_activa + respaldo + caja): lo anotás UNA vez en la puerta
  // y ese cliente nunca más sale "sin monto cargado".
  const guardarQrMonto = () => {
    const live = qrCliente
      ? clientes.find((c) => String(c.id) === String(qrCliente.id)) || qrCliente
      : null;
    if (!live) return;
    // parseo peruano: "89.90", "89,90", "S/ 89.90" — todo vale
    const n = parseMonedaPeru(qrMontoEdit);
    if (n <= 0) {
      onShowToast?.('Monto inválido', 'Escribí cuánto tiene que pagar (ej. 89.90)', 'warning');
      return;
    }
    try {
      actualizarCliente(live.id, { cobrar: n, precio: live.precio || n });
      onShowToast?.(
        '💰 Monto guardado',
        `S/ ${n.toFixed(2)} — ${live.nombre || 'cliente'} ya lo muestra en la fila y el QR`,
        'success'
      );
      setQrMontoEdit('');
    } catch {
      onShowToast?.('Error', 'No se pudo guardar el monto — probá de nuevo', 'error');
    } finally {
      setQrMontoGuardando(false);
    }
  };

  // 💚 Enviar QR de Plin DIRECTO (Fase 2.3) — RESPALDO sin usar por
  // ahora (Fase 3.20: el botón del modal usa la vía del bot con
  // plantilla). Se conserva por si algún día se quiere compartir
  // directo desde tu WhatsApp (bot caído / sin parche).
  const enviarPlinDirecto = async (cliente: Cliente) => {
    const plin = config.plin;
    const numero = (plin?.telefono || '').replace(/\D/g, '');
    if (!numero || !plin?.nombre) {
      onShowToast?.('💚 Plin sin configurar', 'Configura tu número y QR en "Mi QR Yape/Plin" → pestaña 💚 Plin', 'warning');
      return;
    }
    const monto = parseFloat(String(cliente.cobrar || 0)) || 0;
    const lineas = [
      `Hola ${cliente.nombre} 💚`,
      '',
      'Puedes pagarme por *Plin*:',
      `📱 Número: *${numero}*`,
      `👤 Titular: ${plin.nombre}`,
    ];
    if (monto > 0) lineas.push(`💰 Monto: S/ ${monto.toFixed(2)}`);
    lineas.push('', 'Escanea el QR que te adjunto desde la app de tu banco 🙏 ¡Gracias!');

    await compartirQRWhatsApp({
      dataUrl: plin.qrBase64 || '',
      texto: lineas.join('\n'),
      telefono: cliente.cel,
      onShowToast,
    });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-8 h-8 animate-spin text-emerald-500" />
        <span className="ml-3 text-slate-400">Cargando clientes...</span>
      </div>
    );
  }

  // 🧭 (Fase 3.12) Abrir la navegación GPS con voz: arma las
  // paradas pendientes ORDENADAS por nº de ruta (las que ya
  // tienen coordenada) y suelta el modal a pantalla completa.
  const abrirNavegacionGps = () => {
    const pendientes = clientes
      .filter(
        (c) =>
          (c.st === 'pendiente' || !c.st) &&
          typeof c.lat === 'number' &&
          typeof c.lng === 'number' &&
          !isNaN(c.lat!) &&
          !isNaN(c.lng!)
      )
      .sort((a, b) => (a.num ?? 999) - (b.num ?? 999));

    if (pendientes.length === 0) {
      onShowToast?.(
        '🧭 Sin paradas para navegar',
        'Necesitas al menos 1 cliente PENDIENTE con ubicación (usa "Ruta" para ubicarlos primero)',
        'warning'
      );
      return;
    }

    const paradas: ParadaNav[] = pendientes.map((c) => ({
      id: c.id,
      num: c.num ?? 0,
      nombre: c.nombre,
      dir: c.dir,
      dist: c.dist,
      cobrar: c.cobrar || 0,
      lat: c.lat!,
      lng: c.lng!,
    }));

    setNavGpsParadas(paradas);
    setNavGpsAbierto(true);
  };

  // 🧭 (Fase 3.20) Navegar directo a UN cliente desde su ficha:
  // abre la navegación con voz con esa única parada (da igual si
  // está pendiente o ya entregado — tú decides cuándo ir).
  const abrirNavegacionGpsCliente = (c: Cliente) => {
    if (typeof c.lat !== 'number' || typeof c.lng !== 'number' || isNaN(c.lat!) || isNaN(c.lng!)) {
      onShowToast?.(
        '🧭 Primero ubícalo',
        `${c.nombre} no tiene coordenada — tócale 📍 (Ubicar) o pídele su ubicación por WhatsApp`,
        'warning'
      );
      return;
    }
    const paradas: ParadaNav[] = [{
      id: c.id,
      num: c.num ?? 1,
      nombre: c.nombre,
      dir: c.dir,
      dist: c.dist,
      cobrar: c.cobrar || 0,
      lat: c.lat!,
      lng: c.lng!,
    }];
    setBotModalId(null);
    setNavGpsParadas(paradas);
    setNavGpsAbierto(true);
  };

  return (
    <div className="space-y-3 pb-12">
      {/* Hidden file input */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleImportarExcel}
        accept=".xlsx,.xls"
        className="hidden"
      />

      {/* Header con stats - Mobile optimized */}
      <div className="rounded-xl bg-slate-800 border border-slate-700 p-3 sm:p-4">
        <div className="mb-2.5">
            <h1 className="text-lg sm:text-xl font-black text-white flex items-center gap-2">
              <MapPin className="w-5 h-5 sm:w-6 sm:h-6 text-emerald-400" />
              Mi Ruta
              {/* Badge de sincronización con Modular */}
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-emerald-500/10 border border-emerald-500/30 rounded-full text-[9px] text-emerald-400 font-bold">
                <span className={`w-1.5 h-1.5 rounded-full ${sincronizando ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'}`}></span>
                {sincronizando ? 'Sync...' : 'Sync Modular'}
              </span>
            </h1>
            <p className="text-[10px] sm:text-xs text-slate-400 mt-0.5">
              {new Date().toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric', month: 'short' })} · {stats.total} clientes
            </p>
          </div>
          {/* (Fase 2.11) Botonera en UNA sola línea. (Fase 3.12) ahora
              de 4 columnas: Sync | Ruta | GPS | Agregar — el botón GPS
              abre la navegación propia con voz de la Fase 3.12. */}
          <div className="grid grid-cols-4 gap-1.5 mb-3">
            <button
              onClick={async () => {
                const count = await sincronizarDesdeModular();
                onShowToast?.('🔄 Sincronizado', `${count} clientes sincronizados con el Modular`, 'success');
              }}
              disabled={sincronizando}
              className="flex items-center justify-center gap-1 px-1.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[11px] font-bold transition-all active:scale-95 disabled:opacity-50 min-w-0"
              title="Sincronizar con RiderTrack Modular"
            >
              {sincronizando ? <Loader2 className="w-3.5 h-3.5 animate-spin flex-shrink-0" /> : <TrendingUp className="w-3.5 h-3.5 flex-shrink-0" />}
              <span className="truncate">{sincronizando ? 'Sync…' : 'Sync'}</span>
            </button>
            <button
              onClick={async () => {
                const tieneInicio = !!(config?.ruta?.inicio);
                const tieneFin = !!(config?.ruta?.fin);
                const origenTxt = tieneInicio
                  ? `2. Google Maps las ordenará por CALLES REALES desde tu INICIO configurado${tieneFin ? ' y terminando en tu FIN' : ''}`
                  : '2. Google Maps las ordenará por CALLES REALES desde tu posición GPS (configura un Inicio en "🚩 Inicio y fin de ruta" para partir siempre del mismo lugar)';
                if (!confirm(`🚀 ¿Optimizar ruta con Google Maps?\n\n1. Se ubicarán las direcciones que falten (con Google Geocoding — la 1ª vez tarda un poco; si no halla la calle exacta, pone el centro del distrito marcado "aprox.")\n${origenTxt}\n3. Se reasignarán los números de orden (1, 2, 3...) con km y minutos REALES de manejo\n\nLas paradas "aprox." puedes precisarlas luego con el botón 📍 Ubicar de cada cliente.`)) return;
                setOptimizando(true);
                setOptimizandoMsg('Preparando…');
                try {
                  const res = await optimizarRuta((msg) => setOptimizandoMsg(msg), config?.ruta ?? null);
                  if (!res) return;
                  const partes: string[] = [];
                  partes.push(
                    res.motor === 'google'
                      ? `${res.conUbicacion} paradas ordenadas por calles reales (Google)`
                      : `${res.conUbicacion} paradas ordenadas (distancia estimada)`
                  );
                  if (res.geocodificadosAhora > 0) partes.push(`${res.geocodificadosAhora} ubicadas ahora`);
                  if (res.desdeCache > 0) partes.push(`${res.desdeCache} de caché`);
                  if (res.aproximados > 0) partes.push(`${res.aproximados} aprox. (distrito)`);
                  if (res.distanciaDespuesKm > 0) partes.push(`~${res.distanciaDespuesKm} km · ${res.tiempoEstimadoMin} min${res.motor === 'google' ? ' reales' : ''}`);
                  if (res.ahorroPct > 0) partes.push(`${res.ahorroPct}% menos que el orden anterior`);
                  if (res.sinUbicacion > 0) partes.push(`⚠️ ${res.sinUbicacion} sin ubicar (van al final)`);
                  partes.push(
                    res.origen === 'inicio' ? 'Partiste de tu dirección de INICIO' :
                    res.origen === 'gps' ? 'Partiste de tu posición GPS' :
                    'Sin GPS ni inicio: partiste del centro de Lima'
                  );
                  onShowToast?.(
                    res.motor === 'google' ? '🚀 Ruta optimizada con Google Maps' : '🚀 Ruta optimizada',
                    partes.join(' · '),
                    res.sinUbicacion > 0 ? 'warning' : 'success'
                  );
                } catch (e: any) {
                  onShowToast?.('❌ Error', e.message || 'No se pudo optimizar', 'error');
                } finally {
                  setOptimizando(false);
                  setOptimizandoMsg('');
                }
              }}
              disabled={sincronizando || optimizando || clientes.length === 0}
              className="flex items-center justify-center gap-1 px-1.5 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-[11px] font-bold transition-all active:scale-95 disabled:opacity-50 min-w-0"
              title="Optimizar ruta por distancia real (inicio/GPS + geocodificación)"
            >
              {optimizando ? <Loader2 className="w-3.5 h-3.5 animate-spin flex-shrink-0" /> : <MapPin className="w-3.5 h-3.5 flex-shrink-0" />}
              <span className="truncate">{optimizando ? (optimizandoMsg || 'Optimizando…') : 'Ruta'}</span>
            </button>
            {/* 🧭 (Fase 3.12) Navegación GPS propia con voz */}
            <button
              onClick={abrirNavegacionGps}
              className="flex items-center justify-center gap-1 px-1.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-[11px] font-bold transition-all active:scale-95 min-w-0"
              title="Navegación GPS con voz: flechita sobre la ruta, giros anunciados en español y recálculo si te desvías"
            >
              <NavigationIcon className="w-3.5 h-3.5 flex-shrink-0" />
              <span className="truncate">GPS</span>
            </button>
            {/* 📷 FASE AG: escanear el EXTRA de WhatsApp — la misma IA
                del "viaje sin driver" lee el mensaje del cliente (nombre,
                dirección, celular…) y llena el formulario solito */}
            <button
              onClick={() => abrirEscanerWA(true)}
              data-testid="boton-escanear-wa"
              disabled={scanEscaneando}
              className="flex items-center justify-center gap-1 px-1.5 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-[11px] font-bold transition-all active:scale-95 min-w-0 disabled:opacity-60"
              title="Escanear el WhatsApp del cliente: le sacás foto al mensaje (o captura de la galería) y la IA llena nombre, celular, dirección, distrito y monto — dale ✅ Agregar y queda en tu ruta"
            >
              {scanEscaneando ? <Loader2 className="w-3.5 h-3.5 animate-spin flex-shrink-0" /> : <Camera className="w-3.5 h-3.5 flex-shrink-0" />}
              <span className="truncate">{scanEscaneando ? 'Leyendo…' : 'Escanear'}</span>
            </button>
            <button
              onClick={() => setMostrarAgregar(!mostrarAgregar)}
              className="flex items-center justify-center gap-1 px-1.5 py-2 bg-slate-700 hover:bg-slate-600 text-white rounded-lg text-[11px] font-bold transition-all active:scale-95 min-w-0"
              title="Agregar un cliente a mano"
            >
              <Plus className="w-3.5 h-3.5 flex-shrink-0" />
              <span className="truncate">Agregar</span>
            </button>
          </div>

        {/* Stats rápidas - 5 columnas en móvil (Fase 2.5: + NO entregados) */}
        <div className="grid grid-cols-5 gap-1.5">
          <div className="p-2 rounded-lg bg-slate-900 border border-slate-700/50 text-center">
            <div className="text-[9px] text-slate-500 uppercase">Total</div>
            <div className="text-sm font-black text-white">{stats.total}</div>
          </div>
          <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-center">
            <div className="text-[9px] text-emerald-400/70 uppercase">Entreg</div>
            <div className="text-sm font-black text-emerald-400">{stats.entregados}</div>
          </div>
          <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-center">
            <div className="text-[9px] text-amber-400/70 uppercase">Pend</div>
            <div className="text-sm font-black text-amber-400">{stats.pendientes}</div>
          </div>
          <div className="p-2 rounded-lg bg-red-500/10 border border-red-500/20 text-center">
            <div className="text-[9px] text-red-400/70 uppercase">No entreg</div>
            <div className="text-sm font-black text-red-400">{stats.fallidos}</div>
          </div>
          <div className="p-2 rounded-lg bg-blue-500/10 border border-blue-500/20 text-center">
            <div className="text-[9px] text-blue-400/70 uppercase">S/</div>
            <div className="text-sm font-black text-blue-400">{stats.cobrado.toFixed(0)}</div>
          </div>
        </div>

        {/* ⏱ Cronómetro de ruta + aviso silencioso al bot (Fase 2.2) */}
        <CronometroRuta
          uid={user?.uid}
          clientes={clientes}
          riderNombre={profile?.nombre || user?.displayName || 'Rider'}
          riderTelefono={config?.empresa?.telefono || ''}
          empresa={config?.empresa?.nombre || 'MATE'}
          onShowToast={onShowToast}
        />
      </div>

      {/* 🚩 Inicio y fin de ruta (Fase 1.4) — autocompletado estilo Circuit */}
      <div className="rounded-xl bg-slate-800 border border-slate-700 overflow-hidden">
        <button
          onClick={() => setRutaCardAbierta(!rutaCardAbierta)}
          className="w-full flex items-center gap-2.5 p-3 hover:bg-slate-700/40 transition-colors text-left"
        >
          <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
            <Flag className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-white flex items-center gap-2">
              Inicio y fin de ruta
              {(config?.ruta?.inicio || config?.ruta?.fin) && (
                <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[9px] font-bold">
                  configurado
                </span>
              )}
            </p>
            <p className="text-[10px] text-slate-400 truncate">
              {config?.ruta?.inicio
                ? `Desde: ${config.ruta.inicio.nombre}`
                : 'Sin inicio — se usa tu GPS al optimizar'}
              {config?.ruta?.volverAlInicio && !config?.ruta?.fin ? ' · termina donde empezaste' : ''}
              {config?.ruta?.fin ? ` · Hasta: ${config.ruta.fin.nombre}` : ''}
            </p>
          </div>
          {rutaCardAbierta ? (
            <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
          )}
        </button>

        {rutaCardAbierta && (
          <div className="px-3 pb-3 space-y-3 border-t border-slate-700/50 pt-3">
            <AddressAutocomplete
              label="🟢 Dirección de INICIO (tu casa o almacén)"
              placeholder="ej: av sucre 523…"
              icono="inicio"
              valorGuardado={
                config?.ruta?.inicio
                  ? {
                      nombre: config.ruta.inicio.nombre,
                      distrito: undefined,
                      lat: config.ruta.inicio.lat,
                      lng: config.ruta.inicio.lng,
                    }
                  : null
              }
              onElegir={(d) => guardarRuta({ inicio: { nombre: d.nombre, lat: d.lat, lng: d.lng } })}
              onLimpiar={() => guardarRuta({ inicio: null })}
              ayuda="Escribe la avenida/calle y elige de la lista. Se usa como punto de partida de la optimización y aparece en el mapa."
            />

            <AddressAutocomplete
              label="🔴 Dirección de FIN (opcional)"
              placeholder="ej: plaza vea bellavista…"
              icono="fin"
              valorGuardado={
                config?.ruta?.fin
                  ? {
                      nombre: config.ruta.fin.nombre,
                      distrito: undefined,
                      lat: config.ruta.fin.lat,
                      lng: config.ruta.fin.lng,
                    }
                  : null
              }
              onElegir={(d) => guardarRuta({ fin: { nombre: d.nombre, lat: d.lat, lng: d.lng } })}
              onLimpiar={() => guardarRuta({ fin: null })}
              ayuda="Si la defines, la ruta optimizada TERMINA ahí (última parada fija)."
            />

            {/* Toggle: terminar donde empezaste */}
            <button
              onClick={() => guardarRuta({ volverAlInicio: !config?.ruta?.volverAlInicio })}
              disabled={!!config?.ruta?.fin}
              className={`w-full flex items-center justify-between gap-2 p-2.5 rounded-xl border transition-all active:scale-[0.98] disabled:opacity-40 ${
                config?.ruta?.volverAlInicio
                  ? 'bg-emerald-500/10 border-emerald-500/30'
                  : 'bg-slate-900 border-slate-700 hover:border-slate-600'
              }`}
            >
              <div className="text-left">
                <p className="text-xs font-bold text-white">🔁 Terminar donde empezaste</p>
                <p className="text-[10px] text-slate-400">
                  {config?.ruta?.fin
                    ? 'Desactivado: hay una dirección de FIN configurada'
                    : 'La optimización cuenta el regreso a tu inicio'}
                </p>
              </div>
              <div
                className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 ${
                  config?.ruta?.volverAlInicio ? 'bg-emerald-500' : 'bg-slate-600'
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full bg-white transition-transform ${
                    config?.ruta?.volverAlInicio ? 'translate-x-4' : ''
                  }`}
                />
              </div>
            </button>

            <p className="text-[10px] text-slate-500 leading-relaxed">
              💡 El inicio/fin queda guardado en tu cuenta y lo usan la optimización de ruta
              (botón “Ruta”) y el Mapa de Entregas. Ejemplo: escribe “av sucre” y elige
              “Avenida Sucre — San Miguel”.
            </p>
          </div>
        )}
      </div>

      {/* 📷 FASE AG: inputs de cámara/galería del escáner — viven FUERA
          del formulario para que los refs existan SIEMPRE (el botón 📷
          de la barra abre el form y dispara la cámara en el mismo toque) */}
      <input
        ref={inputScanCam}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={alElegirFotoScan}
        className="absolute w-px h-px opacity-0 pointer-events-none"
        data-testid="input-scan-camara"
        aria-label="Foto del WhatsApp del cliente (cámara)"
      />
      <input
        ref={inputScanGal}
        type="file"
        accept="image/*"
        onChange={alElegirFotoScan}
        className="absolute w-px h-px opacity-0 pointer-events-none"
        data-testid="input-scan-galeria"
        aria-label="Captura del WhatsApp del cliente (galería)"
      />

      {/* Formulario agregar manual (📷 FASE AG: con escáner de WhatsApp) */}
      {mostrarAgregar && (
        <div className="rounded-2xl bg-slate-800 border border-slate-700 p-4 space-y-3" data-testid="form-agregar">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Agregar Cliente Manual</h3>
            <button onClick={() => setMostrarAgregar(false)} className="text-slate-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* ═══ 📷 FASE AG: escanear el EXTRA de WhatsApp ═══ */}
          <div className="flex gap-2">
            <button
              onClick={() => abrirEscanerWA(true)}
              disabled={scanEscaneando}
              data-testid="btn-scan-camara"
              className="flex-1 flex items-center justify-center gap-1.5 py-2.5 bg-sky-600 hover:bg-sky-500 border border-sky-400/50 text-white rounded-lg text-xs font-bold transition-all active:scale-95 disabled:opacity-60"
              title="Le sacás foto al mensaje de WhatsApp y la IA llena este formulario"
            >
              {scanEscaneando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
              {scanEscaneando ? 'Leyendo el chat…' : '📷 Escanear WhatsApp'}
            </button>
            <button
              onClick={() => abrirEscanerWA(false)}
              disabled={scanEscaneando}
              data-testid="btn-scan-galeria"
              className="flex items-center justify-center gap-1.5 px-3 py-2.5 bg-slate-700 hover:bg-slate-600 text-white rounded-lg text-xs font-bold transition-all active:scale-95 disabled:opacity-60"
              title="Una CAPTURA de pantalla se lee mejor que una foto — elegila de la galería"
            >
              <ImageUp className="w-4 h-4" />
              Galería
            </button>
            <button
              onClick={() => setVerConfigKey(v => !v)}
              data-testid="btn-scan-key"
              className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg text-xs font-bold transition-all active:scale-95 border ${
                hayKeyIA
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-400 hover:bg-amber-500/20'
              }`}
              title={hayKeyIA ? 'Tu key de IA está lista (la misma del escáner de inDrive)' : 'Configurá tu key de IA — gratis, 1 minuto'}
            >
              🤖 IA {hayKeyIA ? '🟢' : '🔴'}
            </button>
          </div>
          {/* inputs OCULTOS de cámara/galería: viven ARRIBA, fuera del
              formulario — ver el comentario del bloque de inputs */}

          {/* estado del escaneo: error con detalle técnico / el exito */}
          {scanError && (
            <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2" data-testid="scan-error">
              <p className="text-[11px] text-rose-300 font-bold">📷 {scanError}</p>
              {scanDetalle && <p className="text-[9px] text-rose-400/70 mt-0.5">{scanDetalle}</p>}
            </div>
          )}
          {scanOk && !scanEscaneando && (
            <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2" data-testid="scan-ok">
              <p className="text-[11px] text-emerald-300 font-bold">✓ Extra leído — revisá los datos y dale Agregar Cliente (todo se puede editar)</p>
            </div>
          )}

          {/* mini-panel de keys de IA (dt_config_v1 — compartido con inDrive) */}
          {verConfigKey && (
            <div className="rounded-xl bg-slate-900 border border-slate-700 p-3 space-y-2" data-testid="panel-keys-ia">
              <p className="text-[11px] font-bold text-slate-300">🤖 Key de IA — la misma del escáner de inDrive (se guarda una vez)</p>
              <input
                value={keyGeminiInput}
                onChange={e => setKeyGeminiInput(e.target.value)}
                placeholder="Key de Gemini — gratis en aistudio.google.com/apikey (empieza con AIza)"
                className="w-full bg-slate-800 text-white text-xs rounded-lg px-3 py-2 border border-slate-700 focus:border-sky-500 outline-none"
                data-testid="input-key-gemini"
              />
              <input
                value={keyClaudeInput}
                onChange={e => setKeyClaudeInput(e.target.value)}
                placeholder="Token de Claude (opcional, respaldo) — empieza con sk-ant-"
                className="w-full bg-slate-800 text-white text-xs rounded-lg px-3 py-2 border border-slate-700 focus:border-sky-500 outline-none"
                data-testid="input-key-claude"
              />
              <button
                onClick={guardarKeysIA}
                className="w-full py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs font-bold transition-all active:scale-95"
                data-testid="btn-guardar-keys"
              >
                Guardar key
              </button>
              <p className="text-[9px] text-slate-500 leading-relaxed">💡 Gemini es GRATIS: entra a aistudio.google.com/apikey con tu Google, crea la key (AIza…) y pégala acá. Si un día se queda sin créditos, configurá la de Claude de respaldo y el escáner la usa solo.</p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input value={nuevoNombre} onChange={e => setNuevoNombre(e.target.value)} placeholder="Nombre *" data-testid="agregar-nombre" className="bg-slate-900 text-white text-sm rounded-lg px-3 py-2 border border-slate-700 focus:border-emerald-500 outline-none" />
            <input value={nuevoCel} onChange={e => setNuevoCel(e.target.value)} placeholder="Celular" data-testid="agregar-cel" className="bg-slate-900 text-white text-sm rounded-lg px-3 py-2 border border-slate-700 focus:border-emerald-500 outline-none" />
            <input value={nuevoProd} onChange={e => setNuevoProd(e.target.value)} placeholder="Producto" data-testid="agregar-prod" className="bg-slate-900 text-white text-sm rounded-lg px-3 py-2 border border-slate-700 focus:border-emerald-500 outline-none" />
            <input value={nuevoMonto} onChange={e => setNuevoMonto(e.target.value)} type="number" placeholder="Monto S/" data-testid="agregar-monto" className="bg-slate-900 text-white text-sm rounded-lg px-3 py-2 border border-slate-700 focus:border-emerald-500 outline-none" />
            <input value={nuevoDir} onChange={e => setNuevoDir(e.target.value)} placeholder="Dirección" data-testid="agregar-dir" className="bg-slate-900 text-white text-sm rounded-lg px-3 py-2 border border-slate-700 focus:border-emerald-500 outline-none" />
            <input value={nuevoDist} onChange={e => setNuevoDist(e.target.value)} placeholder="Distrito" data-testid="agregar-dist" className="bg-slate-900 text-white text-sm rounded-lg px-3 py-2 border border-slate-700 focus:border-emerald-500 outline-none" />
            <input value={nuevoObs} onChange={e => setNuevoObs(e.target.value)} placeholder="Referencia / obs (ej: frente a la bodega)" data-testid="agregar-obs" className="bg-slate-900 text-white text-sm rounded-lg px-3 py-2 border border-slate-700 focus:border-emerald-500 outline-none sm:col-span-2" />
          </div>
          <button onClick={handleAgregar} data-testid="btn-agregar-cliente" className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-bold">
            ✅ Agregar Cliente
          </button>
        </div>
      )}

      {/* Buscador y filtros - Mobile optimized */}
      <div className="flex flex-col gap-1.5">
        <div className="relative flex gap-1.5">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar..."
              className="w-full bg-slate-800 text-white text-xs rounded-lg pl-8 pr-3 py-2 border border-slate-700 focus:border-emerald-500 outline-none"
            />
          </div>
          {/* 🎛️ FASE AE: 🔁 reprogramados y fallidos — la listita de la
              cola DETRÁS de un botoncito, igual que verificación y
              observaciones (antes era un banner grande siempre abierto
              que se comía la pantalla). El badge se pone ámbar cuando
              hay FALLIDOS esperando (los que más importan). */}
          {nColaReprog > 0 && (
            <button
              onClick={() => setPanelAbierto((p) => (p === 'reprog' ? null : 'reprog'))}
              data-testid="boton-reprog"
              title={`Reprogramados y fallidos (${nColaReprog}) — agendados con 🔄 y fallidos esperando reprogramación; se ven ~3 y el resto con scroll`}
              className={`relative px-3 py-2 rounded-lg text-[11px] font-bold transition-all active:scale-95 border ${
                panelAbierto === 'reprog'
                  ? 'bg-violet-600 border-violet-500 text-white'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
              }`}
            >
              <CalendarClock className="w-4 h-4" />
              <span
                data-testid="contador-reprog"
                className={`absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-black flex items-center justify-center leading-none ${
                  reprogEsperando.length > 0 ? 'bg-amber-500 text-slate-900' : 'bg-violet-500 text-white'
                }`}
              >
                {nColaReprog > 99 ? '99+' : nColaReprog}
              </span>
            </button>
          )}

          {/* 🎛️ FASE AE: 🕐 última ruta cerrada — los no entregados de
              ayer detrás del segundo botoncito (naranja, distinto del
              ámbar de observaciones para no confundirlos). */}
          {nCerrada > 0 && (
            <button
              onClick={() => setPanelAbierto((p) => (p === 'cerrada' ? null : 'cerrada'))}
              data-testid="boton-cerrada"
              title={`Última ruta cerrada (${nCerrada} no entregados) — quiénes volvieron solos 🔁 y a quiénes pasar a hoy`}
              className={`relative px-3 py-2 rounded-lg text-[11px] font-bold transition-all active:scale-95 border ${
                panelAbierto === 'cerrada'
                  ? 'bg-orange-500 border-orange-400 text-slate-900'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
              }`}
            >
              <History className="w-4 h-4" />
              <span
                data-testid="contador-cerrada"
                className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-orange-500 text-slate-900 text-[9px] font-black flex items-center justify-center leading-none"
              >
                {nCerrada > 99 ? '99+' : nCerrada}
              </span>
            </button>
          )}

          {/* 📋 Listado de verificación (Fase 2.5) — para cruzar con la página de la empresa */}
          <button
            onClick={() => setPanelAbierto((p) => (p === 'verif' ? null : 'verif'))}
            className={`px-3 py-2 rounded-lg text-[11px] font-bold transition-all active:scale-95 border ${
              panelAbierto === 'verif'
                ? 'bg-blue-600 border-blue-500 text-white'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
            }`}
            title="Listado de verificación para cruzar con la página de la empresa"
          >
            <ClipboardList className="w-4 h-4" />
          </button>

          {/* 📝 FASE W: observaciones de la ruta de UNA — horarios,
              referencias, notas raras: sin abrir cliente por cliente */}
          <button
            onClick={() => setPanelAbierto((p) => (p === 'obs' ? null : 'obs'))}
            data-testid="boton-obs-ruta"
            title={`Observaciones de la ruta (${nObs} ${nObs === 1 ? 'cliente' : 'clientes'}) — verlas todas de una`}
            className={`relative px-3 py-2 rounded-lg text-[11px] font-bold transition-all active:scale-95 border ${
              panelAbierto === 'obs'
                ? 'bg-amber-500 border-amber-400 text-slate-900'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
            }`}
          >
            <StickyNote className="w-4 h-4" />
            {nObs > 0 && (
              <span
                data-testid="contador-obs"
                className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-slate-900 text-[9px] font-black flex items-center justify-center leading-none"
              >
                {nObs > 99 ? '99+' : nObs}
              </span>
            )}
          </button>
        </div>

        {/* Filtros por estado (chips) — Fase 2.5: + No entregados, Empresa y Mz/SN */}
        <div className="flex gap-1 overflow-x-auto scrollbar-none">
          {[
            { id: 'todos', label: 'Todos', count: stats.total },
            { id: 'pendientes', label: 'Pend', count: stats.pendientes },
            { id: 'entregados', label: 'Entreg', count: stats.entregados },
            { id: 'fallidos', label: '❌ No entreg', count: stats.fallidos },
            { id: 'empresa', label: '🏪 Empresa', count: nEmpresa, title: 'Pagos que cobra la empresa: POS, Pago Link, Yape/Plin, Transferencia, José Smith y En Empresa' },
            { id: 'mzsn', label: '⚠️ Mz/SN', count: nMzsn },
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setFiltroEstado(tab.id as any)}
              title={(tab as any).title}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all border ${
                filtroEstado === tab.id
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : tab.id === 'fallidos'
                  ? 'bg-red-500/10 text-red-400 border-red-500/25 hover:bg-red-500/20'
                  : tab.id === 'empresa'
                  ? 'bg-blue-500/10 text-blue-400 border-blue-500/25 hover:bg-blue-500/20'
                  : tab.id === 'mzsn'
                  ? 'bg-orange-500/10 text-orange-400 border-orange-500/25 hover:bg-orange-500/20'
                  : 'bg-slate-800 text-slate-400 hover:text-white border-slate-700'
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          ))}
        </div>

        {/* 🎛️ FASE AE: panel 🔁 de reprogramados y fallidos — la
            listita (con scroll, ~3 visibles) detrás del botoncito,
            en el MISMO lugar que verificación/observaciones. */}
        {panelAbierto === 'reprog' && nColaReprog > 0 && (
          <ColaReprogramados
            cola={reprogramados}
            clientesHoy={clientes}
            hoy={hoyLima}
            onAgregarDeCola={agregarDeCola}
            onDescartarDeCola={descartarDeCola}
            onShowToast={onShowToast}
          />
        )}

        {/* 🎛️ FASE AE: panel 🕐 de la última ruta cerrada — los no
            entregados de ayer detrás del segundo botoncito. */}
        {panelAbierto === 'cerrada' && nCerrada > 0 && ultimaCerrada && (
          <UltimaCerradaPanel
            ultimaCerrada={ultimaCerrada}
            clientesHoy={clientes}
            cola={reprogramados}
            onAgregarNoEntregado={agregarNoEntregado}
            onShowToast={onShowToast}
          />
        )}

        {/* 📋 Panel de verificación (Fase 2.5) — mini-listado para
            contrastar con la página de la empresa; se filtra igual que la lista.
            ✅ Fase 2.6: checks por cliente (como el "Registro en la Web"
            de la v1) — toca la fila y queda marcado en verde. */}
        {panelAbierto === 'verif' && (() => {
          const nVerif = clientesFiltrados.filter((c) => c.webReg).length;
          const pct = clientesFiltrados.length > 0 ? Math.round((nVerif / clientesFiltrados.length) * 100) : 0;
          return (
          <div className="rounded-xl bg-slate-800 border border-blue-500/30 overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-3 py-2 bg-blue-500/10 border-b border-blue-500/20">
              <div className="flex items-center gap-2 min-w-0">
                <ClipboardList className="w-4 h-4 text-blue-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[11px] font-bold text-white">Verificación con la empresa</div>
                  <div className="text-[9px] text-slate-400 truncate">
                    {nVerif}/{clientesFiltrados.length} revisados · S/ {stats.cobrado.toFixed(2)} cobrado
                  </div>
                </div>
              </div>
              <button
                onClick={copiarListadoVerificacion}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10px] font-bold transition-all active:scale-95 border shrink-0 ${
                  listadoCopiado
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-blue-600 hover:bg-blue-500 border-blue-500 text-white'
                }`}
              >
                {listadoCopiado ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {listadoCopiado ? 'Copiado' : 'Copiar'}
              </button>
            </div>

            {/* Barra de progreso de revisión */}
            {clientesFiltrados.length > 0 && (
              <div className="px-3 pt-2">
                <div className="h-1.5 rounded-full bg-slate-700 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${pct === 100 ? 'bg-emerald-500' : 'bg-blue-500'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            )}

            {/* 🏪 FASE AF: aviso de fondo azul — los pedidos que YA pagaron
                a la empresa, juntos y con su total: es la lista que mirás
                justo antes de pasar todo por el pos de la empresa. */}
            {(() => {
              const emp = clientesFiltrados.filter((c) => esPagoEmpresa(c.st));
              const total = emp.reduce((s, c) => s + parseFloat(String(c.cobrar || 0)), 0);
              return emp.length > 0 ? (
                <div
                  data-testid="banner-empresa-checks"
                  className="mx-2.5 mt-2 px-2 py-1.5 rounded-lg bg-blue-500/15 border border-blue-500/50 text-[10px] font-black text-blue-300 leading-snug"
                >
                  🏪 {emp.length} {emp.length === 1 ? 'pedido YA PAGADO a la empresa' : 'pedidos YA PAGADOS a la empresa'} (S/ {total.toFixed(2)}) — NO los cobres ni los pases por tu pos
                </div>
              ) : null;
            })()}

            {/* Lista con checks — fila entera tocable, verde al marcar */}
            <div className="max-h-56 overflow-y-auto custom-scrollbar divide-y divide-slate-700/40 py-1">
              {clientesFiltrados.length === 0 ? (
                <p className="text-[11px] text-slate-400 text-center py-4">Nada con estos filtros</p>
              ) : (
                clientesFiltrados.map((c) => {
                  const entregado = ['efectivo', 'yape-rudy', 'yape-efectivo', 'mixto', 'pos', 'transferencia', 'yape-plin', 'pago-link', 'jose-smith', 'empresa', 'cambio'].includes(c.st);
                  const fallido = ['fallida', 'rechazado', 'cancelado', 'ausente', 'no-contesta'].includes(c.st);
                  // ⚡ F3.47: lo que cobra la EMPRESA se pinta AZUL 🔵 — igual que el
                  // rojito de las fallidas, para distinguir lo mío 🟢 de lo de la empresa
                  const deEmpresa = esPagoEmpresa(c.st);
                  const verif = c.webReg === true;
                  return (
                    <div
                      key={String(c.id)}
                      onClick={() => toggleVerificado(c)}
                      className={`flex items-center justify-between gap-2 px-2.5 py-1.5 cursor-pointer transition-colors border-l-2 ${
                        deEmpresa
                          ? 'bg-blue-500/10 border-l-blue-500'
                          : verif
                          ? 'bg-emerald-500/10 border-l-transparent'
                          : 'hover:bg-slate-700/30 border-l-transparent'
                      }`}
                    >
                      <div className="min-w-0 flex-1 flex items-center gap-2">
                        {/* Check (como v1: ⬜ → ✅) */}
                        <span
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-all ${
                            verif
                              ? 'bg-emerald-500 border-emerald-500 text-white'
                              : 'border-slate-600 text-transparent'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5" strokeWidth={3} />
                        </span>
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${deEmpresa ? 'bg-blue-500' : entregado ? 'bg-emerald-500' : fallido ? 'bg-red-500' : 'bg-amber-500'}`} />
                        <span className={`text-[11px] font-bold truncate ${verif ? 'text-emerald-400' : 'text-white'}`}>
                          {c.num ? `${c.num}. ` : ''}{c.nombre || 'Cliente'}
                        </span>
                        {/* 🏪 FASE AF: chip en la propia fila — la bolita azul
                            de 3px no se veía en la calle; esto sí. */}
                        {deEmpresa && (
                          <span
                            data-testid={`chip-empresa-${c.id}`}
                            className="px-1 py-0.5 rounded bg-blue-500/30 border border-blue-400 text-blue-300 text-[8px] font-black shrink-0 leading-none"
                            title="Ya pagado a la empresa — NO lo cobres ni lo pases por tu pos"
                          >
                            🏪 EMPRESA
                          </span>
                        )}
                        {c.hora && <span className="text-[9px] text-slate-500 shrink-0">{c.hora}</span>}
                      </div>
                      <div className="text-right shrink-0">
                        <span className={`text-[11px] font-black ${deEmpresa ? 'text-blue-300' : verif ? 'text-emerald-300' : 'text-slate-200'}`}>S/ {parseFloat(String(c.cobrar || 0)).toFixed(2)}</span>
                        <span className={`ml-1.5 text-[9px] font-bold ${deEmpresa ? 'text-blue-400' : entregado ? 'text-emerald-400' : fallido ? 'text-red-400' : 'text-amber-400'}`}>
                          {getEstadoTexto(c.st).replace(/^\S+\s/, '')}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* ⚡ F3.47: leyenda de los colores — para leer el listado de un vistazo */}
            {clientesFiltrados.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 px-2.5 py-1.5 border-t border-slate-700/50 text-[8px] text-slate-500">
                <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />cobrado por mí</span>
                <span className="flex items-center gap-1 font-bold text-blue-400"><span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0" />🏪 ya pagado a la empresa — NO cobrar</span>
                <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-red-500 shrink-0" />fallido</span>
                <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />pendiente</span>
              </div>
            )}

            {/* Marcar / limpiar (como v1) */}
            {clientesFiltrados.length > 0 && (
              <div className="flex gap-1.5 px-2.5 py-2 border-t border-slate-700/50">
                <button
                  onClick={() => marcarTodosVerificados(true)}
                  className="flex-1 flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[10px] font-bold bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/25 transition-all active:scale-95"
                >
                  <Check className="w-3 h-3" /> Marcar todos
                </button>
                <button
                  onClick={() => marcarTodosVerificados(false)}
                  className="flex-1 flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[10px] font-bold bg-red-500/10 border border-red-500/25 text-red-400 hover:bg-red-500/20 transition-all active:scale-95"
                >
                  <X className="w-3 h-3" /> Limpiar
                </button>
              </div>
            )}
          </div>
          );
        })()}

        {/* 📝 FASE W: PANEL DE OBSERVACIONES — todas las obs de la
            ruta de una (sigue los filtros activos). Tocá una fila y
            el cliente se abre abajo con sus botones de pago. */}
        {panelAbierto === 'obs' && (() => {
          const lista = clientesConObs(clientesFiltrados);
          return (
          <div className="rounded-xl bg-slate-800 border border-amber-500/30 overflow-hidden" data-testid="panel-obs">
            <div className="flex items-center justify-between gap-2 px-3 py-2 bg-amber-500/10 border-b border-amber-500/20">
              <div className="flex items-center gap-2 min-w-0">
                <StickyNote className="w-4 h-4 text-amber-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[11px] font-bold text-white">Observaciones de la ruta</div>
                  <div className="text-[9px] text-slate-400 truncate">
                    {lista.length === 0
                      ? 'nadie tiene observación'
                      : `${lista.length} ${lista.length === 1 ? 'cliente' : 'clientes'} · tocá una fila para abrirlo abajo`}
                  </div>
                </div>
              </div>
              {lista.length > 0 && (
                <button
                  onClick={copiarObservaciones}
                  className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10px] font-bold transition-all active:scale-95 border shrink-0 ${
                    obsCopiado
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                      : 'bg-amber-600 hover:bg-amber-500 border-amber-500 text-white'
                  }`}
                >
                  {obsCopiado ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {obsCopiado ? 'Copiado' : 'Copiar'}
                </button>
              )}
            </div>

            <div className="max-h-72 overflow-y-auto custom-scrollbar divide-y divide-slate-700/40" data-testid="panel-obs-lista">
              {lista.length === 0 ? (
                <p className="text-[11px] text-slate-400 text-center py-4">🎉 Nadie tiene observaciones</p>
              ) : (
                lista.map((c) => {
                  const entregado = ['efectivo', 'yape-rudy', 'yape-efectivo', 'mixto', 'pos', 'transferencia', 'yape-plin', 'pago-link', 'jose-smith', 'empresa', 'cambio'].includes(c.st || '');
                  const fallido = ['fallida', 'rechazado', 'cancelado', 'ausente', 'no-contesta'].includes(c.st || '');
                  return (
                    <div
                      key={String(c.id)}
                      data-testid="fila-obs"
                      onClick={() => saltarACliente(c.id)}
                      className="px-2.5 py-2 cursor-pointer hover:bg-slate-700/30 transition-colors"
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-5 rounded-md bg-slate-700 flex items-center justify-center text-[10px] font-bold text-slate-300 shrink-0">
                          {c.num || '·'}
                        </span>
                        <span className="text-xs font-bold text-white truncate flex-1">{c.nombre || 'Cliente'}</span>
                        <span className={`text-[9px] font-bold shrink-0 ${entregado ? 'text-emerald-400' : fallido ? 'text-red-400' : 'text-amber-400'}`}>
                          {getEstadoTexto(c.st || '').replace(/^\S+\s/, '')}
                        </span>
                        <button
                          onClick={(e) => { e.stopPropagation(); llamarCliente(c as Cliente); }}
                          className="p-1 rounded-md text-slate-500 hover:text-emerald-400 hover:bg-slate-700/50 transition-colors shrink-0"
                          title="Llamar"
                        >
                          <Phone className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); abrirWhatsApp(c as Cliente); }}
                          className="p-1 rounded-md text-slate-500 hover:text-emerald-400 hover:bg-slate-700/50 transition-colors shrink-0"
                          title="WhatsApp"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {/* la observación ENTERA, sin recorte — leerla es el punto */}
                      <div className="mt-1 text-[11px] text-amber-300 leading-snug break-words whitespace-pre-wrap">
                        📝 {c.obs}
                      </div>
                      {(c.dist || '').trim() && (
                        <div className="text-[9px] text-slate-500 mt-0.5">📍 {(c.dist || '').trim()}</div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
          );
        })()}

        {/* Filtros por distrito y producto */}
        {clientes.length > 0 && (
          <div className="grid grid-cols-2 gap-1.5">
            <select
              value={filtroDistrito}
              onChange={e => setFiltroDistrito(e.target.value)}
              className="bg-slate-800 text-white text-[11px] rounded-lg px-2 py-1.5 border border-slate-700 focus:border-emerald-500 outline-none appearance-none cursor-pointer"
            >
              <option value="">📍 Todos los distritos</option>
              {distritosUnicos.map(d => (
                <option key={d} value={d}>📍 {d}</option>
              ))}
            </select>
            <select
              value={filtroProducto}
              onChange={e => setFiltroProducto(e.target.value)}
              className="bg-slate-800 text-white text-[11px] rounded-lg px-2 py-1.5 border border-slate-700 focus:border-emerald-500 outline-none appearance-none cursor-pointer"
            >
              <option value="">📦 Todos los productos</option>
              {productosUnicos.map(p => (
                <option key={p} value={p}>📦 {p.length > 25 ? p.substring(0, 25) + '...' : p}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Lista de clientes */}
      {clientesFiltrados.length === 0 ? (
        <div className="rounded-2xl bg-slate-800 border border-slate-700 p-8 text-center">
          <FileSpreadsheet className="w-12 h-12 text-slate-600 mx-auto mb-3" />
          <p className="text-sm text-slate-400 font-medium">
            {clientes.length === 0
              ? 'No hay clientes. Importá tu Excel para empezar.'
              : 'No se encontraron clientes con ese filtro.'}
          </p>
          {clientes.length === 0 && (
            <button
              onClick={() => fileInputRef.current?.click()}
              className="mt-4 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold"
            >
              📂 Importar Excel
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {clientesFiltrados.map((c, idx) => {
            const expandido = clienteExpandido === c.id;
            return (
              <div
                key={c.id}
                id={`cliente-${c.id}`}
                className={`rounded-lg border-l-4 ${getEstadoClase(c.st)} bg-slate-800 border-y border-r border-slate-700 overflow-hidden`}
              >
                {/* Fila principal - Mobile optimized */}
                <div
                  className="flex items-center gap-2 p-2 cursor-pointer"
                  onClick={() => setClienteExpandido(expandido ? null : c.id)}
                >
                  {/* Número de posición (editable cuando está expandido) */}
                  {expandido ? (
                    <input
                      type="number"
                      value={editandoNumId === c.id ? numTemporal : String(c.num || idx + 1)}
                      min="1"
                      max={clientes.length}
                      onClick={e => e.stopPropagation()}
                      onFocus={e => {
                        setEditandoNumId(c.id);
                        setNumTemporal(String(c.num || idx + 1));
                        e.target.select();
                      }}
                      onChange={e => setNumTemporal(e.target.value)}
                      onBlur={() => {
                        const nuevoNum = parseInt(numTemporal);
                        if (nuevoNum > 0 && nuevoNum <= clientes.length && nuevoNum !== (c.num || idx + 1)) {
                          editarNumeroOrden(c.id, nuevoNum);
                          onShowToast?.('🔢 Orden cambiado', `${c.nombre} ahora es #${nuevoNum}`, 'info');
                        }
                        setEditandoNumId(null);
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      }}
                      className="w-12 h-7 rounded-md bg-purple-500/20 border border-purple-500/40 text-purple-300 text-[11px] font-bold text-center outline-none focus:bg-purple-500/30 focus:border-purple-500 shrink-0"
                      title="Editar número de orden"
                    />
                  ) : (
                    <div className="w-7 h-7 rounded-md bg-slate-700 flex items-center justify-center text-[11px] font-bold text-slate-300 shrink-0">
                      {c.num || idx + 1}
                    </div>
                  )}

                  {/* Info del cliente */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-white truncate">{c.nombre || 'Cliente'}</span>
                      {/* ✅ Fase 2.6: ya pasó a la página de la empresa (verificado) */}
                      {c.webReg && (
                        <span
                          className="px-1 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[8px] font-bold shrink-0 leading-none"
                          title="Ya pasó a la página de la empresa"
                        >
                          ✓ web
                        </span>
                      )}
                      {/* ⚠️ Fase 2.5: badge de dirección incompleta (manzana / sin número) */}
                      {tipoDireccion(c.dir, c.obs) !== 'ok' && (
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[8px] font-bold shrink-0 ${claseBadgeDireccion(tipoDireccion(c.dir, c.obs))}`}
                          title={`Dirección por ${tipoDireccion(c.dir, c.obs) === 'mz' ? 'manzana' : tipoDireccion(c.dir, c.obs) === 'sn' ? 'SIN NÚMERO' : 'referencia'} — pídele su ubicación`}
                        >
                          {etiquetaDireccion(tipoDireccion(c.dir, c.obs))}
                        </span>
                      )}
                      {/* 📝 FASE W: este cliente TIENE observación — visto
                          de un vistazo al deslizar (tocá la fila y se lee
                          completa abajo, o abrí el panel 📝 de arriba) */}
                      {(c.obs || '').trim() && (
                        <span
                          data-testid="badge-obs"
                          className="px-1 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-400 text-[8px] font-bold shrink-0 leading-none"
                          title={c.obs}
                        >
                          📝
                        </span>
                      )}
                      {/* 📅 FASE AD: reprogramado — el pedido ya estuvo en una
                          ruta anterior (fallido) y volvió: lo agendaste con 🔄 o
                          lo trajo el Excel nuevo. De un vistazo al deslizar. */}
                      {(c.reprog || reincidentes.has(c.id)) && (
                        <span
                          data-testid="badge-reprog"
                          className="px-1 py-0.5 rounded bg-violet-500/15 border border-violet-500/30 text-violet-300 text-[8px] font-bold shrink-0 leading-none"
                          title={
                            c.reprogDesde || ultimaCerrada?.fecha
                              ? `Reprogramado — venía de la ruta del ${new Date((c.reprogDesde || ultimaCerrada?.fecha || hoyLima) + 'T12:00:00').toLocaleDateString('es-PE', { day: 'numeric', month: 'short' })}`
                              : 'Reprogramado de una ruta anterior'
                          }
                        >
                          🔁
                        </span>
                      )}
                      {/* 📅 FASE AD: agendado para una fecha — visible en la
                          tarjeta mientras espera su día (st = reprogramar) */}
                      {(c.st || '') === 'reprogramar' && c.reprogramadoPara && (
                        <span
                          data-testid="badge-reprog-para"
                          className="px-1.5 py-0.5 rounded bg-violet-500/15 border border-violet-500/30 text-violet-300 text-[8px] font-bold shrink-0 leading-none"
                        >
                          📅 {new Date(c.reprogramadoPara + 'T12:00:00').toLocaleDateString('es-PE', { day: 'numeric', month: 'short' })}
                        </span>
                      )}
                      {/* 🏪 FASE AF: YA PAGADO A LA EMPRESA — bien visible para
                          que NUNCA más se te escape a la hora del pos: este
                          pedido ya lo cobró la empresa, NO es plata tuya. */}
                      {esPagoEmpresa(c.st) && (
                        <span
                          data-testid={`badge-empresa-${c.id}`}
                          className="px-1.5 py-0.5 rounded bg-blue-500/30 border border-blue-400 text-blue-300 text-[8px] font-black shrink-0 leading-none tracking-wide"
                          title={`Ya pagado a la empresa (${getEstadoTexto(c.st)}) — NO lo cobres de nuevo ni lo pases por tu POS`}
                        >
                          🏪 EMPRESA
                        </span>
                      )}
                      {c.hora && <span className="text-[9px] text-slate-500">{c.hora}</span>}
                    </div>
                    {/* 📦 FASE AX: pedidos COMPLETOS — antes el producto venía
                        con truncate y cuando un cliente pedía varias cosas la
                        lista se cortaba con «…» y no podías leer qué llevaba.
                        Ahora fluye en las líneas que haga falta; el tooltip
                        trae el texto completo por si querés copiarlo. */}
                    <div className="mt-0.5 leading-snug" data-testid={`prod-fila-${c.id}`}>
                      {c.prod && <span className="text-[10px] text-slate-400 break-words" title={c.prod}>{c.prod}</span>}
                      {c.prod && c.dist && <span className="text-[10px] text-slate-500"> · </span>}
                      {c.dist && <span className="text-[10px] text-slate-500">{c.dist}</span>}
                    </div>
                  </div>

                  {/* Monto */}
                  <div className="text-right shrink-0">
                    {/* 💰 FASE Z: respaldo cobrar→precio — si la carga dejó
                        cobrar vacío pero precio llegó, la fila muestra la
                        plata igual (antes: S/ 0.00 mentiroso) */}
                    {/* 🏪 FASE AF: el monto de la empresa va AZUL — verde
                        significa "plata que cobro yo"; azul es "ya está
                        cobrada por la empresa, ni la toques". */}
                    <div className={`text-xs font-black ${esPagoEmpresa(c.st) ? 'text-blue-400' : 'text-emerald-400'}`}>S/ {parseFloat(String(c.cobrar || c.precio || 0)).toFixed(2)}</div>
                    <div className={`text-[9px] ${esPagoEmpresa(c.st) ? 'text-blue-300 font-black' : 'text-slate-500'}`}>{getEstadoTexto(c.st)}</div>
                  </div>

                  {/* 💜 FASE Y: botoncito QR — abre tu QR de cobro con el
                      MONTO de ESTE cliente a la vista (para mostrarle la
                      pantalla y que escanee/pague sin ir a la sección QR) */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      // 🏪 FASE AF: si el cliente YA pagó a la empresa, el QR
                      // de cobro NI se abre — te avisa. Es la trampa del doble
                      // cobro: no hay nada que cobrarle a este cliente.
                      if (esPagoEmpresa(c.st)) {
                        try { navigator.vibrate?.([70, 40, 70]); } catch { /* web: no-op */ }
                        onShowToast?.('🏪 Ya pagó a la empresa', `${c.nombre || 'Este cliente'} ya le pagó directo a la empresa — no hace falta cobrarle`, 'warning');
                        return;
                      }
                      setQrCliente(c);
                      // 🏪 FASE AG: default inteligente — la primera billetera
                      // con algo (yape → plin → empresa)
                      setQrWallet(walletDefault);
                      // 💰 FASE Z: editor de monto siempre arranca limpio
                      setQrMontoEdit('');
                    }}
                    data-testid={`btn-qr-${c.id}`}
                    title={esPagoEmpresa(c.st)
                      ? '🏪 Ya pagado a la empresa — no hace falta cobrarle'
                      : `Mostrar mi QR de cobro — ${c.nombre || 'cliente'} debe S/ ${parseFloat(String(c.cobrar || c.precio || 0)).toFixed(2)}`}
                    className={`shrink-0 w-7 h-7 flex items-center justify-center rounded-md border transition-all active:scale-90 ${
                      esPagoEmpresa(c.st)
                        ? 'bg-blue-500/15 border-blue-500/50 text-blue-400 hover:bg-blue-500/25'
                        : hayYape || hayPlin
                        ? 'bg-purple-500/15 border-purple-500/40 text-purple-400 hover:bg-purple-500/25'
                        : 'bg-slate-700/50 border-slate-600 text-slate-500 hover:bg-slate-700'
                    }`}
                  >
                    <QrCode className="w-4 h-4" />
                  </button>

                  {/* 🛵 FASE D: botón S/9⇄S/12 (solo con temporada activa) */}
                  {cfgPago.activo && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        const actual = esLejos(c, cfgPago);
                        toggleLejos(c.id, actual);
                        // 💰 FASE BF: si el pedido está RECHAZADO, el toggle
                        // mueve el MEDIO (la mitad de la tarifa)
                        onShowToast?.(
                          actual ? '🛵 Pago normal' : '🛵 Pago LEJOS',
                          c.st === 'rechazado'
                            ? actual
                              ? `${c.nombre || 'Cliente'} rechazado: te pagan el medio S/${(cfgPago.tarifaNormal / 2).toFixed(2)}`
                              : `${c.nombre || 'Cliente'} rechazado y LEJOS: te pagan el medio S/${(cfgPago.tarifaLejos / 2).toFixed(2)}`
                            : actual
                              ? `${c.nombre || 'Cliente'} vuelve a S/${cfgPago.tarifaNormal}`
                              : `${c.nombre || 'Cliente'} ahora cobra S/${cfgPago.tarifaLejos}`,
                          'info'
                        );
                      }}
                      data-testid={`btn-lejos-${c.id}`}
                      title={
                        c.st === 'rechazado'
                          ? esLejos(c, cfgPago)
                            ? `Rechazado en puerta: paga el MEDIO S/${(cfgPago.tarifaLejos / 2).toFixed(2)} (lejano) — tocá para volver al medio de S/${(cfgPago.tarifaNormal / 2).toFixed(2)}`
                            : `Rechazado en puerta: paga el MEDIO S/${(cfgPago.tarifaNormal / 2).toFixed(2)} — tocá si era lejano (medio S/${(cfgPago.tarifaLejos / 2).toFixed(2)})`
                          : esLejos(c, cfgPago)
                            ? `Cobra S/${cfgPago.tarifaLejos} (lejos) — tocá para volver a S/${cfgPago.tarifaNormal}`
                            : `Cobra S/${cfgPago.tarifaNormal} — tocá si es distrito lejano (S/${cfgPago.tarifaLejos})`
                      }
                      className={`shrink-0 px-2 py-1.5 rounded-lg border text-[11px] font-black transition-all active:scale-90 ${
                        esLejos(c, cfgPago)
                          ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                          : 'bg-slate-900/60 border-slate-600 text-slate-400'
                      }`}
                    >
                      {c.st === 'rechazado'
                        ? <>S/{((esLejos(c, cfgPago) ? cfgPago.tarifaLejos : cfgPago.tarifaNormal) / 2).toFixed(2)} <span className="text-[8px] font-bold opacity-70">medio</span></>
                        : <>S/{esLejos(c, cfgPago) ? cfgPago.tarifaLejos : cfgPago.tarifaNormal}</>}
                    </button>
                  )}

                  {/* Botón expandir */}
                  <div className="text-slate-400 shrink-0">
                    {expandido ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </div>
                </div>

                {/* Panel expandido */}
                {expandido && (
                  <div className="px-2 pb-2 space-y-2 border-t border-slate-700/50 pt-2">
                    {/* 🏪 FASE AF: el grito grande — cuando abrís al cliente
                        (a la hora de cuadrar el pos) es IMPOSIBLE no ver
                        que ya pagó a la empresa. */}
                    {esPagoEmpresa(c.st) && (
                      <div
                        data-testid={`banner-empresa-${c.id}`}
                        className="px-2 py-2 rounded-md bg-blue-500/20 border border-blue-400 text-blue-300 text-[10px] font-black leading-snug text-center"
                      >
                        🏪 ESTE PEDIDO YA ESTÁ PAGADO A LA EMPRESA — NO lo cobres de nuevo ni lo pases por tu pos
                      </div>
                    )}
                    {/* Datos del cliente */}
                    <div className="grid grid-cols-1 gap-1 text-[11px]">
                      {c.dir && (
                        <div className="text-slate-400">
                          <span className="text-slate-500">📍</span> <span className="text-slate-300">{c.dir}</span>
                          {typeof c.lat === 'number' && typeof c.lng === 'number' ? (
                            c.latSrc === 'aprox' ? (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-400 text-[9px] font-bold">≈ aprox. (distrito)</span>
                            ) : (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[9px] font-bold">✓ ubicado</span>
                            )
                          ) : (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-700/60 border border-slate-600 text-slate-400 text-[9px] font-bold">sin ubicar</span>
                          )}
                        </div>
                      )}
                      {c.cel && (
                        <div className="text-slate-400">
                          <span className="text-slate-500">📱</span> <span className="text-slate-300">{c.cel}</span>
                        </div>
                      )}
                      {c.obs && (
                        <div className="text-amber-400">
                          <span className="text-slate-500">📝</span> {c.obs}
                        </div>
                      )}
                    </div>

                    {/* Botones de pago - SIEMPRE visibles */}
                    <div>
                        <div className="text-[9px] text-slate-500 uppercase mb-1">Pago</div>
                        <div className="grid grid-cols-3 gap-1">
                          {/* ⚡ F3.47: el botón del pago ACTIVO queda RESALTADO con anillo +
                            brillo + ✓ — así ves de un vistazo cómo quedó cobrado el cliente */}
                        {pagosList.map(([id, emoji, label]) => {
                          const activo = (c.st || '') === id;
                          return (
                            <button
                              key={id}
                              onClick={() => {
                                cambiarEstado(c.id, id);
                                sonarPago(); // 🔔 Fase 3.14
                                // 🏪 FASE AF: marcar "de la empresa" suena y
                                // avisa DISTINTO — doble vibración + cartel:
                                // este pedido NO entra a tu caja ni a tu pos.
                                if (esPagoEmpresa(id)) {
                                  try { navigator.vibrate?.([70, 40, 70]); } catch { /* web: no-op */ }
                                  onShowToast?.('🏪 Pago de la EMPRESA', `${c.nombre}: ya le pagaron directo a la empresa — NO lo cobres de nuevo`, 'warning');
                                } else {
                                  onShowToast?.('Pago registrado', `${c.nombre}: ${label}`, 'success');
                                }
                              }}
                              className={`px-1.5 py-1.5 rounded-md text-[10px] font-bold transition-all active:scale-95 ${
                                activo
                                  ? id === 'efectivo' ? 'bg-emerald-500/40 text-emerald-200 ring-2 ring-emerald-400 shadow-[0_0_10px_rgba(16,185,129,0.45)]'
                                  : id === 'yape-rudy' || id === 'yape-efectivo' || id === 'yape-plin' ? 'bg-purple-500/40 text-purple-200 ring-2 ring-purple-400 shadow-[0_0_10px_rgba(168,85,247,0.45)]'
                                  : esPagoEmpresa(id) ? 'bg-blue-500/40 text-blue-200 ring-2 ring-blue-400 shadow-[0_0_10px_rgba(59,130,246,0.45)]'
                                  : 'bg-slate-600/60 text-white ring-2 ring-slate-300 shadow-[0_0_10px_rgba(203,213,225,0.35)]'
                                  : id === 'efectivo' ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                                  : id === 'yape-rudy' || id === 'yape-efectivo' || id === 'yape-plin' ? 'bg-purple-500/15 text-purple-400 border border-purple-500/30'
                                  : 'bg-slate-700/50 text-slate-300 border border-slate-600'
                              }`}
                            >
                              {activo ? '✓ ' : ''}{emoji} {label}
                            </button>
                          );
                        })}
                        </div>

                        {/* Estados fallidos */}
                        <div className="text-[9px] text-slate-500 uppercase mt-1.5 mb-1">No entregado</div>
                        <div className="grid grid-cols-3 gap-1">
                          {/* ⚡ F3.47: el fallido ACTIVO también queda resaltado (anillo rojo + ✓) */}
                          {/* 📅 FASE AD: el botón 🔄 Reprog. ya NO solo pinta el estado —
                              AGENDA el pedido para que vuelva a tu ruta ese día (banner
                              de arriba). Los demás estados quedan igual (un tap). */}
                        {estadosFallidos.map(([id, emoji, label]) => {
                          const activo = (c.st || '') === id;
                          return (
                            <button
                              key={id}
                              onClick={() => {
                                if (id === 'reprogramar') {
                                  setReprogModalId(c.id);
                                  setReprogFecha(sumaDiasISO(hoyLima, 1));
                                  setReprogOtra('');
                                  return;
                                }
                                cambiarEstado(c.id, id);
                                onShowToast?.('Estado actualizado', `${c.nombre}: ${label}`, 'warning');
                              }}
                              data-testid={`btn-estado-${id}-${c.id}`}
                              className={`px-1.5 py-1.5 rounded-md text-[10px] font-bold transition-all active:scale-95 ${
                                id === 'reprogramar'
                                  ? activo
                                    ? 'bg-violet-500/35 text-violet-200 ring-2 ring-violet-400 shadow-[0_0_10px_rgba(139,92,246,0.45)]'
                                    : 'bg-violet-500/15 text-violet-300 border border-violet-500/40 hover:bg-violet-500/25'
                                  : activo
                                    ? 'bg-red-500/35 text-red-200 ring-2 ring-red-400 shadow-[0_0_10px_rgba(239,68,68,0.45)]'
                                    : 'bg-red-500/10 text-red-400 border border-red-500/20'
                              }`}
                            >
                              {activo ? '✓ ' : ''}{emoji} {label}
                            </button>
                          );
                        })}
                        </div>
                      </div>

                    {/* Botón Foto de entrega */}
                    <button
                      onClick={() => setFotoEntregaCliente(c)}
                      className="w-full mt-1 flex items-center justify-center gap-1.5 py-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 rounded-md text-[10px] font-bold transition-all active:scale-95"
                    >
                      <Camera className="w-3 h-3" />
                      {c.fotoUrl ? '📷 Ver/Cambiar foto de entrega' : '📷 Foto de entrega'}
                    </button>

                    {/* Botón 📍 Ubicar en el mapa (Fase 1.4) */}
                    <button
                      onClick={() => setUbicarClienteId(c.id)}
                      className={`w-full flex items-center justify-center gap-1.5 py-1.5 rounded-md text-[10px] font-bold transition-all active:scale-95 border ${
                        typeof c.lat === 'number' && c.latSrc !== 'aprox'
                          ? 'bg-slate-700/40 hover:bg-slate-700/70 border-slate-600 text-slate-300'
                          : 'bg-indigo-500/15 hover:bg-indigo-500/25 border-indigo-500/40 text-indigo-300'
                      }`}
                      title="Buscar la dirección exacta y guardarla (autocompletado con distritos)"
                    >
                      <MapPinned className="w-3 h-3" />
                      {typeof c.lat === 'number'
                        ? c.latSrc === 'aprox'
                          ? '📍 Precisar ubicación (está aprox.)'
                          : '📍 Cambiar ubicación en el mapa'
                        : '📍 Ubicar en el mapa'}
                    </button>

                    {/* Botón ✏️ Editar datos (Fase 2.4 — precio, dirección, teléfono, observaciones) */}
                    <button
                      onClick={() => abrirEdicion(c)}
                      className="w-full flex items-center justify-center gap-1.5 py-1.5 bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/40 text-blue-300 rounded-md text-[10px] font-bold transition-all active:scale-95"
                      title="Editar precio, dirección, teléfono, distrito y observaciones"
                    >
                      <Pencil className="w-3 h-3" />
                      Editar datos
                    </button>

                    {/* 📲 Pedir ubicación exacta (Fase 2.5) — SOLO para direcciones
                        por manzana o sin número, estilo v1: abre WhatsApp con el
                        mensaje pidiendo la dirección o la 📍 ubicación */}
                    {tipoDireccion(c.dir, c.obs) !== 'ok' && (
                      <button
                        onClick={() => pedirUbicacionDirecta(c)}
                        className="w-full flex items-center justify-center gap-1.5 py-1.5 bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/40 text-orange-300 rounded-md text-[10px] font-bold transition-all active:scale-95"
                        title="Su dirección es por manzana o no tiene número — pídele la ubicación exacta por WhatsApp"
                      >
                        <span className="text-[11px]">📲</span>
                        Pedir ubicación exacta ({tipoDireccion(c.dir, c.obs) === 'mz' ? 'manzana' : tipoDireccion(c.dir, c.obs) === 'sn' ? 'sin número' : 'referencia'})
                      </button>
                    )}

                    {/* Botones de acción */}
                    <div className="flex gap-1 pt-1">
                      {/* Botones de mover (arriba/abajo) */}
                      <div className="flex gap-0.5 mr-1">
                        <button
                          onClick={() => moverCliente(c.id, 'arriba')}
                          disabled={clientesFiltrados.findIndex(cc => cc.id === c.id) === 0}
                          className="flex items-center px-1.5 py-1.5 bg-purple-500/10 hover:bg-purple-500/20 text-purple-400 rounded-md border border-purple-500/20 transition-all active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed"
                          title="Mover arriba"
                        >
                          <ChevronUp className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() => moverCliente(c.id, 'abajo')}
                          disabled={clientesFiltrados.findIndex(cc => cc.id === c.id) === clientesFiltrados.length - 1}
                          className="flex items-center px-1.5 py-1.5 bg-purple-500/10 hover:bg-purple-500/20 text-purple-400 rounded-md border border-purple-500/20 transition-all active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed"
                          title="Mover abajo"
                        >
                          <ChevronDown className="w-3 h-3" />
                        </button>
                      </div>
                      {c.cel && (
                        <>
                          <button
                            onClick={() => setBotModalId(botModalId === c.id ? null : c.id)}
                            className="flex items-center gap-1 px-2 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-[10px] font-bold transition-all active:scale-95"
                          >
                            <Bot className="w-3 h-3" />
                            Bot
                          </button>
                          <button
                            onClick={() => abrirWhatsApp(c)}
                            className="flex items-center gap-1 px-2 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-[10px] font-bold transition-all active:scale-95"
                          >
                            <MessageSquare className="w-3 h-3" />
                            WA
                          </button>
                          <button
                            onClick={() => llamarCliente(c)}
                            className="flex items-center gap-1 px-2 py-1.5 bg-sky-600 hover:bg-sky-700 text-white rounded-md text-[10px] font-bold transition-all active:scale-95"
                            title={`Llamar a ${c.nombre || 'el cliente'}`}
                          >
                            <Phone className="w-3 h-3" />
                            Llamar
                          </button>
                          <button
                            onClick={() => setControlModalId(controlModalId === c.id ? null : c.id)}
                            className="flex items-center gap-1 px-2 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-md text-[10px] font-bold transition-all active:scale-95"
                          >
                            <Target className="w-3 h-3" />
                            Control
                          </button>
                        </>
                      )}
                      <button
                        onClick={() => {
                          if (confirm('¿Eliminar?')) {
                            eliminarCliente(c.id);
                            onShowToast?.('Eliminado', c.nombre, 'info');
                          }
                        }}
                        className="flex items-center px-2 py-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-400 rounded-md border border-red-500/20 transition-all active:scale-95 ml-auto"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>

                    {/* ═══ Modal 🤖 Bot (12 botones translúcidos) ═══ */}
                    {botModalId === c.id && (
                      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => setBotModalId(null)}>
                        <div className="bg-slate-900 border border-slate-700 rounded-2xl p-4 w-full max-w-sm max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                          <div className="flex items-center justify-between mb-3">
                            <h3 className="text-base font-bold text-white">🤖 Bot WhatsApp</h3>
                            <button onClick={() => setBotModalId(null)} className="text-slate-400 hover:text-white">
                              <X className="w-5 h-5" />
                            </button>
                          </div>
                          <div className="text-[11px] text-slate-400 mb-2">
                            Cliente: <span className="text-white font-bold">{c.nombre}</span> · 📱 {c.cel}
                          </div>

                          <div className="grid grid-cols-2 gap-1.5">
                            <button onClick={async () => { onShowToast?.('📲 Yape', 'Enviando QR...', 'info'); await enviarAccionBot(c, 'enviar_yape'); setBotModalId(null); }} className="flex flex-col items-center gap-1 p-2.5 rounded-lg bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/30 text-purple-400 text-[11px] font-bold transition-all active:scale-95">
                              <span className="text-lg">📲</span> Enviar Yape
                            </button>
                            <button onClick={async () => { onShowToast?.('💚 Plin', 'Enviando QR...', 'info'); await enviarAccionBot(c, 'enviar_plin'); setBotModalId(null); }} className="flex flex-col items-center gap-1 p-2.5 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-400 text-[11px] font-bold transition-all active:scale-95" title="Fase 3.20 — el bot envía tu QR de Plin con plantilla (parche extras_chat.js)">
                              <span className="text-lg">💚</span> Enviar Plin
                            </button>
                            <button onClick={() => abrirNavegacionGpsCliente(c)} className="flex flex-col items-center gap-1 p-2.5 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 text-sky-400 text-[11px] font-bold transition-all active:scale-95" title="Fase 3.20 — navegación GPS con voz directo a este cliente">
                              <span className="text-lg">🧭</span> Navegar GPS
                            </button>
                            <button onClick={() => { setBotModalId(null); setLlegadaModalId(c.id); }} className="flex flex-col items-center gap-1 p-2.5 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-400 text-[11px] font-bold transition-all active:scale-95">
                              <span className="text-lg">🚀</span> Voy en camino
                            </button>
                            <button onClick={async () => { onShowToast?.('⏰ Posición', 'Enviando...', 'info'); await enviarAccionBot(c, 'avisar_posicion'); setBotModalId(null); }} className="flex flex-col items-center gap-1 p-2.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-400 text-[11px] font-bold transition-all active:scale-95">
                              <span className="text-lg">⏰</span> Posición ruta
                            </button>
                            <button onClick={async () => { onShowToast?.('📍 Ubicación', 'Enviando...', 'info'); await enviarAccionBot(c, 'solicitar_ubicacion'); setBotModalId(null); }} className="flex flex-col items-center gap-1 p-2.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold transition-all active:scale-95">
                              <span className="text-lg">📍</span> Pedir ubicación
                            </button>
                            <button onClick={async () => { onShowToast?.('✅ Entrega', 'Enviando...', 'info'); await enviarAccionBot(c, 'avisar_entrega', { enviar_imagen: true, modo_entrega: 'auto_imagen' }); setBotModalId(null); }} className="flex flex-col items-center gap-1 p-2.5 rounded-lg bg-green-500/10 hover:bg-green-500/20 border border-green-500/30 text-green-400 text-[11px] font-bold transition-all active:scale-95">
                              <span className="text-lg">✅</span> Entrega forzado
                            </button>
                            <button onClick={() => { const cel = String(c.cel || '').replace(/\D/g, ''); const t = cel.length === 9 ? `51${cel}` : cel; window.open(`tel:+${t}`, '_self'); setBotModalId(null); }} className="flex flex-col items-center gap-1 p-2.5 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/30 text-blue-400 text-[11px] font-bold transition-all active:scale-95">
                              <span className="text-lg">📞</span> Llamar directo
                            </button>
                            <button onClick={() => { abrirWhatsApp(c); setBotModalId(null); }} className="flex flex-col items-center gap-1 p-2.5 rounded-lg bg-teal-500/10 hover:bg-teal-500/20 border border-teal-500/30 text-teal-400 text-[11px] font-bold transition-all active:scale-95">
                              <span className="text-lg">💬</span> Abrir WhatsApp
                            </button>
                            <button onClick={() => { setBotModalId(null); setPagoFotoMonto(String(parseFloat(String(c.cobrar || 0)) || '')); setPagoFotoArchivo(null); setPagoFotoPreview(null); setPagoFotoMetodo('yape'); setPagoFotoTipo('comprobante'); const dBD = leerDestinosPago('comprobante'); if (dBD.guardado) setPagoFotoAMate(dBD.mate); setPagoFotoAlCliente(dBD.cliente); setPagoFotoModalId(c.id); }} className="flex flex-col items-center gap-1 p-2.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 text-[11px] font-bold transition-all active:scale-95">
                              <span className="text-lg">📸</span> Pago con foto
                            </button>
                            <button onClick={() => { setBotModalId(null); setMateTab('estado'); setMateEstadoSel(''); setMateReprogramar(''); setMateMinutos(null); setMateMinutosCustom(''); setMatePlantillaSel(''); setMateMensaje(''); setMateMotivo(''); setMateMostrarAgregarFrase(false); setMateMostrarGuardarPlantilla(false); setMateNuevaFrase(''); setMateNuevoNombrePlantilla(''); setReporteMateModalId(c.id); }} className="flex flex-col items-center gap-1 p-2.5 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 text-indigo-400 text-[11px] font-bold transition-all active:scale-95">
                              <span className="text-lg">📤</span> Reporte a MATE
                            </button>
                            <button onClick={() => { setBotModalId(null); setVentaModalId(c.id); }} className="flex flex-col items-center gap-1 p-2.5 rounded-lg bg-pink-500/10 hover:bg-pink-500/20 border border-pink-500/30 text-pink-400 text-[11px] font-bold transition-all active:scale-95">
                              <span className="text-lg">🩷</span> Chicos de venta
                            </button>
                            <button onClick={() => { setBotModalId(null); setCuentasModalId(c.id); }} className="flex flex-col items-center gap-1 p-2.5 rounded-lg bg-yellow-500/10 hover:bg-yellow-500/20 border border-yellow-500/30 text-yellow-400 text-[11px] font-bold transition-all active:scale-95">
                              <span className="text-lg">🏦</span> Cuentas empresa
                            </button>
                            <button onClick={() => { setBotModalId(null); setOtrosMateModalId(c.id); setOtrosMateTexto(''); }} className="flex flex-col items-center gap-1 p-2.5 rounded-lg bg-fuchsia-500/10 hover:bg-fuchsia-500/20 border border-fuchsia-500/30 text-fuchsia-400 text-[11px] font-bold transition-all active:scale-95">
                              <span className="text-lg">💬</span> Otros a MATE
                            </button>
                          </div>

                          <button onClick={() => setBotModalId(null)} className="w-full mt-2 py-2 bg-slate-700/50 hover:bg-slate-700 border border-slate-600 text-slate-300 rounded-lg text-xs font-bold transition-all">
                            Cerrar
                          </button>
                        </div>
                      </div>
                    )}

                    {/* ═══ Modal ✏️ Editar datos del cliente (Fase 2.4 — como el Rider modular v1) ═══ */}
                    {editarId === c.id && (
                      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => setEditarId(null)}>
                        <div className="bg-slate-900 border border-slate-700 rounded-2xl p-4 w-full max-w-sm max-h-[90vh] overflow-y-auto custom-scrollbar" onClick={e => e.stopPropagation()}>
                          <div className="flex items-center justify-between mb-1">
                            <h3 className="text-base font-bold text-white">✏️ Editar cliente</h3>
                            <button onClick={() => setEditarId(null)} className="text-slate-400 hover:text-white">
                              <X className="w-5 h-5" />
                            </button>
                          </div>
                          <div className="text-[11px] text-slate-400 mb-3">
                            <span className="text-white font-bold">{c.nombre}</span> · los cambios se sincronizan con la ruta y el bot
                          </div>

                          <div className="space-y-3">
                            {/* Precio */}
                            <div>
                              <label className="text-[10px] uppercase font-bold text-slate-500 mb-1 block">💰 Precio / por cobrar (S/)</label>
                              <input
                                type="number"
                                inputMode="decimal"
                                step="0.5"
                                min="0"
                                value={editPrecio}
                                onChange={(e) => setEditPrecio(e.target.value)}
                                placeholder="0.00"
                                className="w-full px-3 py-2.5 rounded-xl bg-slate-800 border border-slate-600 text-white text-sm font-bold outline-none focus:border-blue-500 transition-colors"
                              />
                            </div>

                            {/* Dirección */}
                            <div>
                              <label className="text-[10px] uppercase font-bold text-slate-500 mb-1 block">📍 Dirección</label>
                              <input
                                type="text"
                                value={editDir}
                                onChange={(e) => setEditDir(e.target.value)}
                                placeholder="Av / Jr / Calle y número"
                                className="w-full px-3 py-2.5 rounded-xl bg-slate-800 border border-slate-600 text-white text-sm outline-none focus:border-blue-500 transition-colors"
                              />
                              <p className="text-[9px] text-amber-400 mt-1">
                                Si cambias la dirección, el cliente se re-ubica en el mapa al optimizar la ruta.
                              </p>
                            </div>

                            {/* Distrito */}
                            <div>
                              <label className="text-[10px] uppercase font-bold text-slate-500 mb-1 block">🏙️ Distrito</label>
                              <input
                                type="text"
                                value={editDist}
                                onChange={(e) => setEditDist(e.target.value)}
                                placeholder="Ej: San Miguel"
                                className="w-full px-3 py-2.5 rounded-xl bg-slate-800 border border-slate-600 text-white text-sm outline-none focus:border-blue-500 transition-colors"
                              />
                            </div>

                            {/* Teléfono */}
                            <div>
                              <label className="text-[10px] uppercase font-bold text-slate-500 mb-1 block">📱 Teléfono</label>
                              <input
                                type="tel"
                                inputMode="tel"
                                value={editCel}
                                onChange={(e) => setEditCel(e.target.value)}
                                placeholder="9 dígitos"
                                className="w-full px-3 py-2.5 rounded-xl bg-slate-800 border border-slate-600 text-white text-sm outline-none focus:border-blue-500 transition-colors"
                              />
                            </div>

                            {/* Observaciones */}
                            <div>
                              <label className="text-[10px] uppercase font-bold text-slate-500 mb-1 block">📝 Observaciones</label>
                              <textarea
                                rows={3}
                                value={editObs}
                                onChange={(e) => setEditObs(e.target.value)}
                                placeholder="Ej: dejar en recepción, llamar al llegar…"
                                className="w-full px-3 py-2.5 rounded-xl bg-slate-800 border border-slate-600 text-white text-sm outline-none focus:border-blue-500 transition-colors resize-none custom-scrollbar"
                              />
                            </div>
                          </div>

                          <div className="flex gap-2 mt-4">
                            <button
                              onClick={() => setEditarId(null)}
                              className="flex-1 py-2.5 rounded-xl bg-slate-700 hover:bg-slate-600 text-slate-300 text-xs font-bold transition-all active:scale-95"
                            >
                              Cancelar
                            </button>
                            <button
                              onClick={guardarEdicion}
                              className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-all active:scale-95 shadow-lg shadow-blue-600/20"
                            >
                              💾 Guardar cambios
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* ═══ Modal 🎯 Control (3 botones translúcidos) ═══ */}
                    {controlModalId === c.id && (
                      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => setControlModalId(null)}>
                        <div className="bg-slate-900 border border-slate-700 rounded-2xl p-5 w-full max-w-sm space-y-3" onClick={e => e.stopPropagation()}>
                          <div className="flex items-center justify-between mb-2">
                            <h3 className="text-base font-bold text-white">🎯 Control de mensajes</h3>
                            <button onClick={() => setControlModalId(null)} className="text-slate-400 hover:text-white">
                              <X className="w-5 h-5" />
                            </button>
                          </div>

                          <div className="text-xs text-slate-400 mb-3">
                            Cliente: <span className="text-white font-bold">{c.nombre}</span>
                          </div>

                          {/* 🙏 F3.44 — MODO de aviso de este cliente:
                              automático con imagen / solo texto / manual.
                              Se guarda en su ficha (como la v1). */}
                          <div className="text-[10px] uppercase font-bold text-slate-500 mb-1.5">
                            Al marcar entregado (cualquier método)
                          </div>
                          <div className="grid grid-cols-3 gap-1.5 mb-3">
                            {(['auto_imagen', 'auto_texto', 'manual'] as ModoAvisoEntrega[]).map((m) => {
                              const activo = modoAvisoDe(c.aviso) === m;
                              return (
                                <button
                                  key={m}
                                  onClick={() => {
                                    actualizarCliente(c.id, { aviso: m });
                                    onShowToast?.('🙏 Aviso de entrega', `${c.nombre}: ${ETIQUETA_MODO[m].largo}`, 'success');
                                  }}
                                  className={`py-2 px-1 rounded-lg text-[10px] font-bold border transition-all active:scale-95 ${
                                    activo
                                      ? m === 'auto_imagen'
                                        ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                                        : m === 'auto_texto'
                                        ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                                        : 'bg-slate-600/40 border-slate-400 text-slate-200'
                                      : 'bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700'
                                  }`}
                                  title={ETIQUETA_MODO[m].largo}
                                >
                                  {ETIQUETA_MODO[m].icono} {ETIQUETA_MODO[m].corto}
                                </button>
                              );
                            })}
                          </div>

                          <div className="space-y-2">
                            <button
                              onClick={async () => {
                                onShowToast?.('📷 Imagen', 'Enviando entrega con imagen...', 'info');
                                await enviarAccionBot(c, 'avisar_entrega', { enviar_imagen: true, modo_entrega: 'auto_imagen' });
                                setControlModalId(null);
                              }}
                              className="w-full flex items-center gap-3 p-3 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 text-sm font-bold transition-all"
                            >
                              <span className="text-lg">📷</span>
                              <div className="text-left">
                                <div>Con imagen</div>
                                <div className="text-[10px] text-slate-500">Manda "gracias por tu compra" con imagen</div>
                              </div>
                            </button>

                            <button
                              onClick={async () => {
                                onShowToast?.('📝 Texto', 'Enviando entrega (solo texto)...', 'info');
                                await enviarAccionBot(c, 'avisar_entrega', { enviar_imagen: false, modo_entrega: 'auto_texto' });
                                setControlModalId(null);
                              }}
                              className="w-full flex items-center gap-3 p-3 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-400 text-sm font-bold transition-all"
                            >
                              <span className="text-lg">📝</span>
                              <div className="text-left">
                                <div>Solo texto</div>
                                <div className="text-[10px] text-slate-500">Manda "gracias por tu compra" sin imagen</div>
                              </div>
                            </button>

                            <button
                              onClick={() => { setControlModalId(null); setLlegadaModalId(c.id); }}
                              className="w-full flex items-center gap-3 p-3 rounded-xl bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/30 text-blue-400 text-sm font-bold transition-all"
                            >
                              <span className="text-lg">⏱️</span>
                              <div className="text-left">
                                <div>Voy en camino</div>
                                <div className="text-[10px] text-slate-500">Avisa en cuántos minutos llegás</div>
                              </div>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* ═══ Modal 🚀 Voy en camino (minutos) ═══ */}
                    {llegadaModalId === c.id && (
                      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => setLlegadaModalId(null)}>
                        <div className="bg-slate-900 border border-slate-700 rounded-2xl p-5 w-full max-w-sm" onClick={e => e.stopPropagation()}>
                          <div className="flex items-center justify-between mb-3">
                            <div>
                              <h3 className="text-base font-bold text-white">🚀 Voy a: {c.nombre}</h3>
                              <p className="text-[11px] text-slate-400 mt-0.5">El bot le va a avisar que vas en camino</p>
                            </div>
                            <button onClick={() => setLlegadaModalId(null)} className="text-slate-400 hover:text-white">
                              <X className="w-5 h-5" />
                            </button>
                          </div>

                          {/* Botones de tiempo rápido */}
                          <div className="grid grid-cols-3 gap-2 mb-3">
                            {['5', '10', '15', '20', '30', '45'].map(m => (
                              <button
                                key={m}
                                onClick={async () => {
                                  onShowToast?.('⏱️ En camino', `Avisando a ${c.nombre}: ${m} minutos`, 'info');
                                  await enviarAccionBot(c, 'avisar_siguiente', { minutos: parseInt(m) });
                                  setLlegadaModalId(null);
                                }}
                                className="py-3 rounded-xl border-2 border-blue-500/30 bg-blue-500/10 text-blue-400 font-black text-lg hover:bg-blue-500/20 transition-all active:scale-95"
                              >
                                {m} <span className="text-xs">min</span>
                              </button>
                            ))}
                          </div>

                          {/* Input personalizado */}
                          <div className="flex gap-2 mb-3">
                            <input
                              type="number"
                              id={`min-input-${c.id}`}
                              placeholder="Otro..."
                              min="1"
                              max="120"
                              className="flex-1 bg-slate-800 text-white text-sm rounded-lg px-3 py-2 border border-slate-700 focus:border-blue-500 outline-none text-center"
                            />
                            <button
                              onClick={async () => {
                                const input = document.getElementById(`min-input-${c.id}`) as HTMLInputElement;
                                const val = input?.value;
                                if (val && parseInt(val) > 0) {
                                  onShowToast?.('⏱️ En camino', `Avisando: ${val} minutos`, 'info');
                                  await enviarAccionBot(c, 'avisar_siguiente', { minutos: parseInt(val) });
                                  setLlegadaModalId(null);
                                } else {
                                  onShowToast?.('⚠️ Error', 'Ingresa un número válido', 'warning');
                                }
                              }}
                              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold"
                            >
                              Enviar
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* ═══ Modal 🩷 Chicos de Venta — FASE BB: mensaje
                        editable + biblioteca + el número a la vista ═══ */}
                    {ventaModalId === c.id && (
                      <VentaModal
                        clienteNombre={c.nombre || 'Cliente'}
                        ventas={config?.ventas}
                        mensajesGuardados={bibliotecaVentas}
                        empresa={config?.empresa?.nombre || 'MATE'}
                        onGuardarMensajes={list => guardarConfig({ ...config, ventasMensajes: list })}
                        onEnviar={async (persona, texto) => {
                          await enviarAccionBot(c, 'chicos_venta', {
                            ventas_persona: persona.clave,
                            ventas_nombre: persona.nombre,
                            ventas_celular: persona.celular,
                            mensaje: texto, // ya resuelto — viaja PEGADO en la acción
                          });
                        }}
                        onCerrar={() => setVentaModalId(null)}
                        onToast={onShowToast}
                      />
                    )}

                    {/* ═══ Modal 🏦 Cuentas de la Empresa ═══ */}
                    {cuentasModalId === c.id && (
                      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => setCuentasModalId(null)}>
                        <div className="bg-slate-900 border border-slate-700 rounded-2xl p-4 w-full max-w-sm" onClick={e => e.stopPropagation()}>
                          <div className="flex items-center justify-between mb-1">
                            <h3 className="text-base font-bold text-white">🏦 Cuentas Bancarias</h3>
                            <button onClick={() => setCuentasModalId(null)} className="text-slate-400 hover:text-white">
                              <X className="w-5 h-5" />
                            </button>
                          </div>
                          <p className="text-[11px] text-slate-400 mb-3">El bot le enviará los datos de la cuenta que elijas — mensaje bonito estilo QR de Yape</p>

                          {/* 🏦 FASE AV: ¿le llega la cuenta MÍA o la de la EMPRESA? */}
                          <div className="grid grid-cols-2 gap-2 mb-3">
                            <button onClick={() => setCuentasCategoria('mia')} className={`py-2 rounded-xl text-xs font-bold border transition-all ${cuentasCategoria === 'mia' ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300' : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'}`}>👤 Mi cuenta</button>
                            <button onClick={() => setCuentasCategoria('empresa')} className={`py-2 rounded-xl text-xs font-bold border transition-all ${cuentasCategoria === 'empresa' ? 'bg-amber-500/20 border-amber-500 text-amber-300' : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'}`}>🏢 De la empresa</button>
                          </div>

                          <div className="space-y-2">
                            {(['bcp', 'bbva', 'interbank'] as const).map(bancoId => {
                              const datos = cuentaDeCategoria(config, bancoId, cuentasCategoria);
                              const hay = !!String(datos.numero || '').trim();
                              const nombre = bancoId === 'bcp' ? 'BCP' : bancoId === 'bbva' ? 'BBVA' : 'Interbank';
                              const icono = bancoId === 'bcp' ? '🔵' : bancoId === 'bbva' ? '🔷' : '🟢';
                              const cls = bancoId === 'bcp'
                                ? 'bg-blue-500/10 hover:bg-blue-500/20 border-blue-500/30 text-blue-400'
                                : bancoId === 'bbva'
                                  ? 'bg-sky-500/10 hover:bg-sky-500/20 border-sky-500/30 text-sky-400'
                                  : 'bg-green-500/10 hover:bg-green-500/20 border-green-500/30 text-green-400';
                              return (
                                <button key={bancoId} disabled={!hay} onClick={async () => { onShowToast?.(`${icono} ${nombre}`, 'Enviando tu cuenta de ' + nombre + '...', 'info'); await enviarAccionBot(c, 'cuentas_banco', { banco: bancoId, categoria: cuentasCategoria, texto: construirTextoCuenta(config, { nombre: c.nombre, producto: c.prod, monto: c.cobrar || (c as any).precio }, bancoId, cuentasCategoria), cuentas: construirCuentasAccion(config, bancoId, cuentasCategoria) }); setCuentasModalId(null); }} className={`w-full flex items-center gap-3 p-3 rounded-xl border text-sm font-bold transition-all active:scale-95 ${cls} ${!hay ? 'opacity-40 cursor-not-allowed' : ''}`}>
                                  <span className="text-lg">{icono}</span>
                                  <div className="text-left flex-1">
                                    <div>{nombre}</div>
                                    <div className="text-[10px] text-slate-500">{hay ? ('Titular: ' + (String(datos.titular || '').trim() || '—')) : 'Sin configurar — ponela en Configuración'}</div>
                                  </div>
                                </button>
                              );
                            })}
                            <button disabled={!hayCuentasCategoria(config, cuentasCategoria)} onClick={async () => { onShowToast?.('📋 Todas', 'Enviando todas las cuentas...', 'info'); await enviarAccionBot(c, 'cuentas_banco', { banco: 'todas', categoria: cuentasCategoria, texto: construirTextoCuenta(config, { nombre: c.nombre, producto: c.prod, monto: c.cobrar || (c as any).precio }, 'todas', cuentasCategoria), cuentas: construirCuentasAccion(config, 'todas', cuentasCategoria) }); setCuentasModalId(null); }} className={`w-full flex items-center gap-3 p-3 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-400 text-sm font-bold transition-all active:scale-95 ${!hayCuentasCategoria(config, cuentasCategoria) ? 'opacity-40 cursor-not-allowed' : ''}`}>
                              <span className="text-lg">📋</span>
                              <div className="text-left">
                                <div>Todas las cuentas</div>
                                <div className="text-[10px] text-slate-500">Envía todos los bancos configurados de la categoría</div>
                              </div>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* ═══ Modal 💬 Otros temas a MATE ═══ */}
                    {otrosMateModalId === c.id && (
                      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => setOtrosMateModalId(null)}>
                        <div className="bg-slate-900 border border-slate-700 rounded-2xl p-4 w-full max-w-sm" onClick={e => e.stopPropagation()}>
                          <div className="flex items-center justify-between mb-3">
                            <h3 className="text-base font-bold text-white">💬 Otros temas a MATE</h3>
                            <button onClick={() => setOtrosMateModalId(null)} className="text-slate-400 hover:text-white">
                              <X className="w-5 h-5" />
                            </button>
                          </div>
                          <p className="text-[11px] text-slate-400 mb-3">Este mensaje se enviará al grupo MATE</p>

                          <div className="bg-slate-800 rounded-lg p-3 mb-3 text-[11px]">
                            <div className="font-bold text-white">{c.nombre}</div>
                            <div className="text-slate-400">{c.prod} · S/ {parseFloat(String(c.cobrar || 0)).toFixed(2)}</div>
                          </div>

                          <textarea
                            value={otrosMateTexto}
                            onChange={e => setOtrosMateTexto(e.target.value)}
                            placeholder="Escribe el mensaje para MATE..."
                            rows={4}
                            className="w-full bg-slate-800 text-white text-sm rounded-lg px-3 py-2 border border-slate-700 focus:border-purple-500 outline-none resize-none mb-3"
                          />

                          {otrosMateTexto.trim() && (
                            <div className="bg-purple-500/5 border border-purple-500/20 rounded-lg p-2 mb-3">
                              <div className="text-[9px] text-purple-400/70 uppercase mb-1">Vista previa</div>
                              <div className="text-[11px] text-slate-300 whitespace-pre-wrap">
                                📢 Reporte de {c.nombre}{'\n'}{'\n'}{otrosMateTexto}
                              </div>
                            </div>
                          )}

                          <div className="flex flex-wrap gap-1.5 mb-3">
                            {[
                              'Cliente no sabe la dirección exacta',
                              'Producto en mal estado',
                              'Cliente pide cambio de producto',
                              'Dirección incorrecta en el sistema',
                              'Cliente quiere hablar con ventas',
                            ].map(frase => (
                              <button
                                key={frase}
                                onClick={() => setOtrosMateTexto(frase)}
                                className="px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-400 border border-slate-700"
                              >
                                {frase}
                              </button>
                            ))}
                          </div>

                          <div className="flex gap-2">
                            <button onClick={() => setOtrosMateModalId(null)} className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-400 rounded-lg text-xs font-bold">
                              Cancelar
                            </button>
                            <button
                              onClick={async () => {
                                if (!otrosMateTexto.trim()) {
                                  onShowToast?.('⚠️ Vacío', 'Escribe un mensaje', 'warning');
                                  return;
                                }
                                onShowToast?.('💬 MATE', 'Enviando mensaje al grupo MATE...', 'info');
                                await enviarAccionBot(c, 'otros_temas_mate', { mensaje: otrosMateTexto });
                                setOtrosMateModalId(null);
                                setOtrosMateTexto('');
                              }}
                              className="flex-1 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs font-bold"
                            >
                              📤 Enviar
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* ═══ Modal 📸 Reportar pago con foto ═══ */}
                    {pagoFotoModalId === c.id && (() => {
                      // Construir mensaje según tipo seleccionado
                      // 📌 IMPORTANTE: Esta función genera el caption EXACTAMENTE igual
                      // a como lo construye el bot Baileys en enviarFotoGrupoMATE().
                      // Así la vista previa coincide con lo que llega al grupo MATE.
                      const construirMensajeFoto = () => {
                        const precio = parseFloat(String(c.cobrar || 0)).toFixed(2);
                        const nombre = c.nombre || '—';
                        const producto = c.prod || '—';
                        const direccion = c.dir || '—';
                        const distrito = c.dist || '—';
                        const montoRecibido = parseFloat(pagoFotoMonto || '0').toFixed(2);

                        // Título según tipo (igual que el bot)
                        let titulo = '';
                        if (pagoFotoTipo === 'comprobante') {
                          titulo = '📸 COMPROBANTE DE PAGO';
                        } else if (pagoFotoTipo === 'entregado') {
                          titulo = '✅ ENTREGA CONFIRMADA';
                        } else {
                          titulo = '📦 REPORTE FOTO';
                        }

                        // Caption IGUAL al del bot
                        const partes: string[] = [];
                        partes.push(`*${titulo}*`);
                        if (nombre) partes.push(`👤 Cliente: ${nombre}`);
                        if (producto) partes.push(`📦 Producto: ${producto}`);
                        if (precio && precio !== '0.00') partes.push(`💵 Monto: S/ ${precio}`);
                        if (direccion) partes.push(`📍 Dirección: ${direccion}`);
                        if (distrito) partes.push(`🏘️ Distrito: ${distrito}`);

                        // Comentario (igual al que mandamos al bot)
                        let comentario = '';
                        if (pagoFotoTipo === 'comprobante') {
                          comentario = `Método: ${METODO_COMPROBANTE_LABEL[pagoFotoMetodo] || pagoFotoMetodo.toUpperCase()} · Monto recibido: S/ ${montoRecibido}`;
                        }
                        if (comentario) partes.push(`📝 ${comentario}`);

                        return partes.join('\n');
                      };

                      const mensajeFoto = construirMensajeFoto();

                      // 📱 FASE AX: el mensaje que recibirá el CLIENTE si la
                      // palanca está prendida. NADA de datos internos (ni
                      // dirección ni «comprobante») — un mensajito amigable,
                      // como el de inDrive cuando manda la foto de la entrega.
                      const celClienteValido = _botCel(c.cel || '');
                      const construirMensajeCliente = () => {
                        const partes: string[] = [];
                        if (c.nombre) partes.push(`👋 Hola ${c.nombre}`);
                        if (pagoFotoTipo === 'entregado') partes.push('✅ Tu pedido fue entregado');
                        else if (pagoFotoTipo === 'comprobante') partes.push('💵 Ya registré tu pago');
                        else partes.push('📦 Reporte de tu pedido');
                        if (c.prod && c.prod !== '—') partes.push(`📦 ${c.prod}`);
                        partes.push('📸 Te adjunto la foto.');
                        partes.push('¡Gracias por tu compra! 🙏');
                        return partes.join('\n');
                      };
                      const mensajeCliente = construirMensajeCliente();

                      return (
                      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => !pagoFotoSubiendo && setPagoFotoModalId(null)}>
                        <div className="bg-slate-900 border border-slate-700 rounded-2xl p-4 w-full max-w-sm max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                          <div className="flex items-center justify-between mb-3">
                            <h3 className="text-base font-bold text-white">📸 Reporte con foto</h3>
                            <button onClick={() => !pagoFotoSubiendo && setPagoFotoModalId(null)} disabled={pagoFotoSubiendo} className="text-slate-400 hover:text-white disabled:opacity-30">
                              <X className="w-5 h-5" />
                            </button>
                          </div>

                          {/* Card del cliente */}
                          <div className="bg-slate-800 rounded-lg p-3 mb-3 text-xs">
                            <div className="font-bold text-white text-sm">{c.nombre}</div>
                            <div className="text-slate-400 mt-0.5">{c.prod || 'Sin producto'} · 📱 {c.cel || '—'}</div>
                            <div className="mt-1 text-emerald-400 font-bold">S/ {parseFloat(String(c.cobrar || 0)).toFixed(2)}</div>
                          </div>

                          {/* Tipo de reporte (Comprobante / Entregado / Otro) */}
                          <div className="mb-3">
                            <label className="text-[10px] text-slate-400 uppercase font-bold mb-1 block">Tipo de reporte</label>
                            <div className="grid grid-cols-3 gap-1.5">
                              <button onClick={() => alCambiarTipoFoto('comprobante')} disabled={pagoFotoSubiendo} className={`flex flex-col items-center gap-0.5 p-2 rounded-lg text-[10px] font-bold transition-all active:scale-95 disabled:opacity-50 ${pagoFotoTipo === 'comprobante' ? 'bg-rose-500/20 border-2 border-rose-500 text-rose-300' : 'bg-slate-800 border border-slate-700 text-slate-400'}`}>
                                <span className="text-base">📸</span>
                                Comprobante
                              </button>
                              <button onClick={() => alCambiarTipoFoto('entregado')} disabled={pagoFotoSubiendo} className={`flex flex-col items-center gap-0.5 p-2 rounded-lg text-[10px] font-bold transition-all active:scale-95 disabled:opacity-50 ${pagoFotoTipo === 'entregado' ? 'bg-emerald-500/20 border-2 border-emerald-500 text-emerald-300' : 'bg-slate-800 border border-slate-700 text-slate-400'}`}>
                                <span className="text-base">✅</span>
                                Entregado
                              </button>
                              <button onClick={() => alCambiarTipoFoto('otro')} disabled={pagoFotoSubiendo} className={`flex flex-col items-center gap-0.5 p-2 rounded-lg text-[10px] font-bold transition-all active:scale-95 disabled:opacity-50 ${pagoFotoTipo === 'otro' ? 'bg-blue-500/20 border-2 border-blue-500 text-blue-300' : 'bg-slate-800 border border-slate-700 text-slate-400'}`}>
                                <span className="text-base">📦</span>
                                Otro
                              </button>
                            </div>
                          </div>

                          {/* Input de cámara (oculto) */}
                          <input
                            type="file"
                            accept="image/*"
                            capture="environment"
                            ref={pagoFotoInputRef}
                            onChange={e => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              setPagoFotoArchivo(file);
                              const reader = new FileReader();
                              reader.onload = ev => setPagoFotoPreview(ev.target?.result as string);
                              reader.readAsDataURL(file);
                            }}
                            className="hidden"
                          />
                          {/* Input de galería (oculto) - SIN capture para que abra la galería */}
                          <input
                            type="file"
                            accept="image/*"
                            ref={pagoFotoGaleriaRef}
                            onChange={e => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              setPagoFotoArchivo(file);
                              const reader = new FileReader();
                              reader.onload = ev => setPagoFotoPreview(ev.target?.result as string);
                              reader.readAsDataURL(file);
                            }}
                            className="hidden"
                          />

                          {/* Preview de la foto */}
                          {pagoFotoPreview ? (
                            <div className="relative mb-3">
                              <img src={pagoFotoPreview} alt="Comprobante" className="w-full max-h-64 object-contain rounded-lg border border-slate-700" />
                              <button onClick={() => { setPagoFotoArchivo(null); setPagoFotoPreview(null); if (pagoFotoInputRef.current) pagoFotoInputRef.current.value = ''; if (pagoFotoGaleriaRef.current) pagoFotoGaleriaRef.current.value = ''; }} disabled={pagoFotoSubiendo} className="absolute top-2 right-2 bg-red-600 hover:bg-red-700 text-white rounded-full p-1.5 transition-all disabled:opacity-50">
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          ) : (
                            <div className="grid grid-cols-2 gap-2 mb-3">
                              <button onClick={() => pagoFotoInputRef.current?.click()} className="flex flex-col items-center gap-1 p-4 rounded-xl border-2 border-dashed border-rose-500/30 bg-rose-500/5 hover:bg-rose-500/10 text-rose-400 transition-all active:scale-95">
                                <Camera className="w-6 h-6" />
                                <div className="text-[11px] font-bold">📷 Tomar foto</div>
                                <div className="text-[9px] text-slate-500">Abre la cámara</div>
                              </button>
                              <button onClick={() => pagoFotoGaleriaRef.current?.click()} className="flex flex-col items-center gap-1 p-4 rounded-xl border-2 border-dashed border-blue-500/30 bg-blue-500/5 hover:bg-blue-500/10 text-blue-400 transition-all active:scale-95">
                                <Upload className="w-6 h-6" />
                                <div className="text-[11px] font-bold">🖼️ Subir imagen</div>
                                <div className="text-[9px] text-slate-500">De la galería</div>
                              </button>
                            </div>
                          )}

                          {/* Monto y método (solo si es comprobante) */}
                          {pagoFotoTipo === 'comprobante' && (
                            <>
                              <div className="mb-3">
                                <label className="text-[10px] text-slate-400 uppercase font-bold mb-1 block">Monto recibido (S/)</label>
                                <input type="number" value={pagoFotoMonto} onChange={e => setPagoFotoMonto(e.target.value)} placeholder="0.00" step="0.01" min="0" disabled={pagoFotoSubiendo} className="w-full bg-slate-800 text-white text-sm rounded-lg px-3 py-2 border border-slate-700 focus:border-rose-500 outline-none disabled:opacity-50" />
                              </div>

                              <div className="mb-3">
                                <label className="text-[10px] text-slate-400 uppercase font-bold mb-1 block">Método de pago</label>
                                <div className="grid grid-cols-3 gap-1.5">
                                  {([
                                    ['yape-rudy', '💜', 'Yape Rudy'],
                                    ['yape', '📲', 'Yape'],
                                    ['plin', '🔵', 'Plin'],
                                    ['efectivo', '💵', 'Efectivo'],
                                    ['transferencia', '🏦', 'Transf.'],
                                    ['pos', '💳', 'POS'],
                                    ['mixto', '🔀', 'Mixto'],
                                  ] as const).map(([id, emoji, label]) => (
                                    <button key={id} onClick={() => setPagoFotoMetodo(id)} disabled={pagoFotoSubiendo} title={id === 'yape-rudy' ? 'Te pagó a TU Yape de cobros — se anota SOLO en el Yape de la EMPRESA de la sección Yape' : id === 'yape' || id === 'plin' ? 'Le pagó a las CUENTAS de la empresa — NO se anota en tus Yapes (la plata no pasó por tus manos)' : undefined} className={`flex flex-col items-center gap-0.5 p-2 rounded-lg text-[10px] font-bold transition-all active:scale-95 disabled:opacity-50 ${pagoFotoMetodo === id ? 'bg-rose-500/20 border-2 border-rose-500 text-rose-300' : 'bg-slate-800 border border-slate-700 text-slate-400'}`}>
                                      <span className="text-base">{emoji}</span>
                                      {label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </>
                          )}

                          {/* 🎯 v0.11.24: DOS palancas — a quién le mandás
                              la foto. MATE (grupo interno) y el CLIENTE son
                              destinos INDEPENDIENTES: elegí uno, los dos…
                              (si apagás los dos, el botón se bloquea abajo). */}
                          <div className="mb-3">
                            <label className="text-[10px] text-slate-400 uppercase font-bold mb-1 block">Enviar a</label>
                            <div className="space-y-1.5">
                            <button
                              type="button"
                              data-testid="toggle-foto-mate"
                              onClick={() => { if (!pagoFotoSubiendo) setPagoFotoAMate(v => !v); }}
                              disabled={pagoFotoSubiendo}
                              className={`w-full flex items-center gap-2.5 p-2.5 rounded-lg border-2 text-left transition-all active:scale-[0.98] disabled:opacity-40 ${pagoFotoAMate ? 'bg-sky-500/15 border-sky-500/60' : 'bg-slate-800 border-slate-700'}`}
                            >
                              <span className={`w-8 h-8 rounded-lg flex items-center justify-center text-base shrink-0 ${pagoFotoAMate ? 'bg-sky-500/25' : 'bg-slate-700'}`}>👥</span>
                              <span className="flex-1 min-w-0">
                                <span className={`block text-xs font-bold ${pagoFotoAMate ? 'text-sky-300' : 'text-slate-300'}`}>Grupo MATE</span>
                                <span className="block text-[10px] text-slate-500 truncate">El reporte de siempre, con monto y datos</span>
                              </span>
                              <span className={`w-10 h-6 rounded-full p-0.5 flex shrink-0 transition-all ${pagoFotoAMate ? 'bg-sky-500' : 'bg-slate-600'}`}>
                                <span className={`w-5 h-5 rounded-full bg-white transition-all ${pagoFotoAMate ? 'translate-x-4' : ''}`} />
                              </span>
                            </button>
                            <button
                              type="button"
                              data-testid="toggle-foto-cliente"
                              onClick={() => { if (celClienteValido && !pagoFotoSubiendo) setPagoFotoAlCliente(v => !v); }}
                              disabled={!celClienteValido || pagoFotoSubiendo}
                              className={`w-full flex items-center gap-2.5 p-2.5 rounded-lg border-2 text-left transition-all active:scale-[0.98] disabled:opacity-40 ${pagoFotoAlCliente && celClienteValido ? 'bg-emerald-500/15 border-emerald-500/60' : 'bg-slate-800 border-slate-700'}`}
                            >
                              <span className={`w-8 h-8 rounded-lg flex items-center justify-center text-base shrink-0 ${pagoFotoAlCliente && celClienteValido ? 'bg-emerald-500/25' : 'bg-slate-700'}`}>📱</span>
                              <span className="flex-1 min-w-0">
                                <span className={`block text-xs font-bold ${pagoFotoAlCliente && celClienteValido ? 'text-emerald-300' : 'text-slate-300'}`}>Cliente</span>
                                <span className="block text-[10px] text-slate-500 truncate">
                                  {celClienteValido ? `Mensajito amigable con la foto (${celClienteValido})` : 'Este cliente no tiene celular guardado'}
                                </span>
                              </span>
                              <span className={`w-10 h-6 rounded-full p-0.5 flex shrink-0 transition-all ${pagoFotoAlCliente && celClienteValido ? 'bg-emerald-500' : 'bg-slate-600'}`}>
                                <span className={`w-5 h-5 rounded-full bg-white transition-all ${pagoFotoAlCliente && celClienteValido ? 'translate-x-4' : ''}`} />
                              </span>
                            </button>
                            </div>
                          </div>

                          {/* Vista previa del mensaje (solo si MATE va prendido) */}
                          {pagoFotoAMate && (
                          <div className="mb-3">
                            <label className="text-[10px] text-emerald-400 uppercase font-bold mb-1 block">👁️ Vista previa (lo que recibirá MATE)</label>
                            <div className="bg-emerald-500/5 border border-emerald-500/30 rounded-lg p-3 max-h-40 overflow-y-auto">
                              <pre className="text-[10px] text-slate-200 whitespace-pre-wrap font-sans leading-relaxed">{mensajeFoto}</pre>
                            </div>
                          </div>
                          )}

                          {/* 📱 FASE AX: preview de lo que recibirá el cliente */}
                          {pagoFotoAlCliente && celClienteValido && (
                            <div className="mb-3">
                              <label className="text-[10px] text-emerald-300 uppercase font-bold mb-1 block">📱 Lo que recibirá el CLIENTE</label>
                              <div className="bg-emerald-500/5 border border-emerald-500/30 rounded-lg p-3 max-h-40 overflow-y-auto">
                                <pre className="text-[10px] text-slate-200 whitespace-pre-wrap font-sans leading-relaxed" data-testid="preview-msg-cliente">{mensajeCliente}</pre>
                              </div>
                            </div>
                          )}

                          {/* Botones */}
                          {(() => {
                            // 🎯 v0.11.24: tiene que haber AL MENOS un destino
                            const aMate = pagoFotoAMate;
                            const aCliente = pagoFotoAlCliente && !!celClienteValido;
                            const destinosTxt = aMate && aCliente ? 'a MATE y al cliente 📱' : aMate ? 'al grupo MATE' : aCliente ? 'al cliente 📱' : '';
                            return (
                          <>
                          <div className="flex gap-2">
                            <button onClick={() => !pagoFotoSubiendo && setPagoFotoModalId(null)} disabled={pagoFotoSubiendo} className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-400 rounded-lg text-xs font-bold transition-all disabled:opacity-50">
                              Cancelar
                            </button>
                            <button
                              onClick={async () => {
                                if (!pagoFotoArchivo) { onShowToast?.('⚠️ Falta foto', 'Toma una foto primero', 'warning'); return; }
                                if (!aMate && !aCliente) { onShowToast?.('⚠️ Sin destino', 'Prendé al menos uno: MATE o el cliente', 'warning'); return; }
                                if (pagoFotoTipo === 'comprobante' && (!pagoFotoMonto || parseFloat(pagoFotoMonto) <= 0)) { onShowToast?.('⚠️ Monto', 'Ingresa el monto recibido', 'warning'); return; }
                                if (!user) { onShowToast?.('Error', 'No hay sesión activa', 'error'); return; }
                                setPagoFotoSubiendo(true);
                                onShowToast?.('📸 Subiendo', 'Subiendo foto comprimida a la nube...', 'info');
                                try {
                                  const fotoUrl = await subirFotoPago(user.uid, c.id, pagoFotoArchivo);
                                  onShowToast?.('📤 Enviando', aMate ? 'Enviando el reporte...' : 'Enviando al cliente...', 'info');
                                  // 📌 Usamos el tipo 'enviar_foto_grupo_mate' que el bot YA conoce
                                  // El bot construye el caption con: titulo, nombre, prod, cobrar, dir, distrito, comentario
                                  // Por eso NO pasamos el mensaje completo en comentario (se duplicaría)
                                  const fuenteAccion = await enviarAccionBot(c, 'enviar_foto_grupo_mate', {
                                    imagenUrl: fotoUrl,
                                    nombre: c.nombre,
                                    prod: c.prod,
                                    cobrar: parseFloat(String(c.cobrar || 0)),
                                    dir: c.dir,
                                    distrito: c.dist,
                                    titulo: pagoFotoTipo === 'comprobante' ? '📸 Comprobante de pago'
                                      : pagoFotoTipo === 'entregado' ? '✅ Entrega confirmada'
                                      : '📦 Reporte foto',
                                    // Comentario breve (NO el mensaje completo, sino se duplica)
                                    comentario: pagoFotoTipo === 'comprobante'
                                      ? `Método: ${METODO_COMPROBANTE_LABEL[pagoFotoMetodo] || pagoFotoMetodo.toUpperCase()} · Monto recibido: S/ ${parseFloat(pagoFotoMonto || '0').toFixed(2)}`
                                      : '',
                                    // 📱 FASE AX: la misma foto al cliente con su
                                    // mensajito amigable — la manda el bot v3.11
                                    // justo después del grupo. Con un bot viejo
                                    // los campos extra se ignoran y el reporte
                                    // al grupo sale igual que siempre.
                                    enviarCliente: aCliente,
                                    mensajeCliente: aCliente ? mensajeCliente : '',
                                    // 🎯 v0.11.24: MATE también es opcional — el bot
                                    // v3.11 respeta enviarMate:false y manda SOLO al
                                    // cliente. Con un bot viejo el flag se ignora y
                                    // el reporte sale al grupo como siempre.
                                    enviarMate: aMate,
                                  });
                                  // Cambiar estado del cliente según tipo
                                  // 🙏 FASE AZ: sinGracias — el cliente ya
                                  // recibió la foto con su mensajito; la
                                  // tarjeta "gracias por tu compra" NO
                                  // tiene que salir acá (sale cuando Rudy
                                  // marca el pago con los botones de siempre).
                                  if (pagoFotoTipo === 'entregado') {
                                    cambiarEstado(c.id, 'efectivo', { sinGracias: true });
                                  } else if (pagoFotoTipo === 'comprobante') {
                                    // 💜 FASE BK (aclaración de Rudy 29-nov):
                                    // YAPE RUDY = le pagó a TU Yape de cobros
                                    // (el otro Yape a tu nombre, el de la plata
                                    // de los clientes) → se anota SOLO en el
                                    // Yape de la EMPRESA de la sección Yape.
                                    // Yape/Plin/POS/transf. genéricos = le
                                    // pagó a las CUENTAS de la empresa (plata
                                    // que NO es tuya → yape-plin NO se anota
                                    // en ningún Yape — la plata nunca pasó
                                    // por tus manos).
                                    const estadoMap: Record<string, string> = { 'yape-rudy': 'yape-rudy', yape: 'yape-plin', plin: 'yape-plin', efectivo: 'efectivo', transferencia: 'transferencia', pos: 'pos', mixto: 'mixto' };
                                    cambiarEstado(c.id, estadoMap[pagoFotoMetodo] || 'efectivo', { sinGracias: true });
                                  }
                                  // ⏱️ FASE AZ: si la acción quedó pendiente
                                  // (red trabada) se toastea la verdad — no
                                  // "✅ Enviado" mintiendo.
                                  if (fuenteAccion === 'local') {
                                    onShowToast?.('⏳ Quedó pendiente', `La foto subió, pero el envío a ${destinosTxt || 'MATE'} espera la señal — saldrá sola al reconectar`, 'warning');
                                  } else {
                                    onShowToast?.('✅ Enviado', `Reporte de ${pagoFotoTipo} enviado ${destinosTxt}`, 'success');
                                  }
                                  setPagoFotoModalId(null);
                                  setPagoFotoArchivo(null);
                                  setPagoFotoPreview(null);
                                  setPagoFotoMonto('');
                                  setPagoFotoMetodo('yape');
                                  setPagoFotoTipo('comprobante');
                                  // 🎯 FASE BD: la elección de destinos se
                                  // GUARDA — el próximo modal abre con estas
                                  // palancas (se guarda la intención cruda,
                                  // no la efectiva: un cliente sin celular no
                                  // te apaga el cliente para los demás).
                                  guardarDestinosPago(pagoFotoTipo, aMate, pagoFotoAlCliente);
                                } catch (e: any) {
                                  console.error('❌ Error subiendo foto:', e);
                                  onShowToast?.('❌ Error', e.message || 'No se pudo subir la foto', 'error');
                                } finally {
                                  setPagoFotoSubiendo(false);
                                }
                              }}
                              disabled={pagoFotoSubiendo || !pagoFotoArchivo || (!aMate && !aCliente)}
                              className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                            >
                              {pagoFotoSubiendo ? (<><Loader2 className="w-3 h-3 animate-spin" /> Subiendo...</>) : (<>📤 Enviar{aMate && aCliente ? ' a MATE + cliente' : aMate ? ' a MATE' : aCliente ? ' al cliente 📱' : ''}</>)}
                            </button>
                          </div>

                          <div className="mt-2 text-[10px] text-slate-500 text-center">
                            {aMate || aCliente
                              ? <>La foto se enviará {destinosTxt}</>
                              : <span className="text-amber-400">⚠️ Prendé al menos un destino: MATE o el cliente</span>}
                          </div>
                          </>
                          );
                        })()}
                        </div>
                      </div>
                      );
                    })()}

                    {/* ═══ Modal 📤 Enviar reporte a MATE (completo tipo Modular) ═══ */}
                    {reporteMateModalId === c.id && (() => {
                      const estadosModular = [
                        ['pendiente', '⏳', 'Pendiente'],
                        ['entregado', '✅', 'Entregado'],
                        ['fallido', '❌', 'Fallido'],
                        ['reprogramar', '📅', 'Reprogramar'],
                        ['ausente', '👤', 'Ausente'],
                        ['rechazo', '🚫', 'Rechazó'],
                        ['no_contesta', '📵', 'No contesta'],
                        ['en_camino', '🚀', 'En camino'],
                        ['devolucion', '📦', 'Devolución'],
                        ['cancelado', '⛔', 'Cancelado'],
                      ] as const;
                      const minutosOpciones = [5, 10, 15, 20, 25, 30, 45, 60];

                      const construirMensajeFinal = () => {
                        const ahora = new Date();
                        const fechaStr = ahora.toLocaleDateString('es-PE', { day: 'numeric', month: 'long', year: 'numeric' });
                        const horaStr = ahora.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
                        const precio = parseFloat(String(c.cobrar || 0)).toFixed(2);
                        const producto = c.prod || '—';
                        const nombre = c.nombre || '—';
                        const direccion = c.dir || '—';
                        const distrito = c.dist || '—';
                        const telefono = c.cel || '—';

                        // Título según estado
                        let titulo = '📦 *REPORTE DE PEDIDO*';
                        let emojiEstado = '⏳';
                        let labelEstado = 'Pendiente';

                        if (mateEstadoSel) {
                          const est = estadosModular.find(e => e[0] === mateEstadoSel);
                          if (est) { emojiEstado = est[1]; labelEstado = est[2]; }
                          if (mateEstadoSel === 'entregado') titulo = '✅ *PEDIDO ENTREGADO*';
                          else if (['fallido', 'rechazo', 'devolucion', 'cancelado'].includes(mateEstadoSel)) titulo = '❌ *PEDIDO NO ENTREGADO*';
                          else if (mateEstadoSel === 'en_camino') titulo = '🚀 *PEDIDO EN CAMINO*';
                          else if (mateEstadoSel === 'reprogramar') titulo = '📅 *PEDIDO REPROGRAMADO*';
                          else if (mateEstadoSel === 'ausente') titulo = '👤 *CLIENTE AUSENTE*';
                          else if (mateEstadoSel === 'no_contesta') titulo = '📵 *CLIENTE NO CONTESTA*';
                        }

                        const partes: string[] = [];
                        partes.push(titulo);
                        partes.push('');
                        partes.push(`📅 _${fechaStr} · ${horaStr}_`);
                        partes.push(`⚠️ *Estado:* ${emojiEstado} ${labelEstado}`);
                        partes.push('');
                        partes.push(`👤 *Cliente:* ${nombre}`);
                        partes.push(`📦 *Producto:* ${producto}`);
                        partes.push(`💰 *Precio:* S/ ${precio}`);
                        partes.push(`💵 *A cobrar:* S/ ${precio}`);
                        partes.push(`📍 *Dirección:* ${direccion}`);
                        partes.push(`🏘️ *Distrito:* ${distrito}`);
                        partes.push(`📞 *Teléfono:* ${telefono}`);

                        if (mateReprogramar) {
                          try {
                            const fecha = new Date(mateReprogramar);
                            const fechaRep = fecha.toLocaleDateString('es-PE', { day: 'numeric', month: 'long', year: 'numeric' });
                            const horaRep = fecha.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
                            partes.push(`📅 *Reprogramado para:* ${fechaRep} · ${horaRep}`);
                          } catch { partes.push(`📅 *Reprogramado:* ${mateReprogramar}`); }
                        }

                        if (mateMinutos || (mateMinutosCustom && parseInt(mateMinutosCustom) > 0)) {
                          const min = mateMinutos || parseInt(mateMinutosCustom);
                          partes.push(`⏱️ *Llego en:* ~${min} minutos~`);
                        }

                        // Motivo (textarea) - siempre se incluye
                        const motivoTexto = mateMotivo.trim() || mateMensaje.trim();
                        if (motivoTexto) {
                          partes.push('');
                          partes.push(`📝 *Motivo:* \`${motivoTexto}\``);
                        }

                        partes.push('');
                        partes.push('— _Reporte automático desde RiderTrack_');
                        return partes.join('\n');
                      };

                      const mensajeFinal = construirMensajeFinal();
                      const tieneContenido = mateEstadoSel || mateReprogramar || mateMinutos || mateMinutosCustom || mateMensaje.trim() || mateMotivo.trim();

                      return (
                      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => setReporteMateModalId(null)}>
                        <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md max-h-[95vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                          <div className="sticky top-0 bg-slate-900 border-b border-slate-700 px-4 py-3 flex items-center justify-between z-10">
                            <div>
                              <h3 className="text-base font-bold text-white">📦 MENSAJE PARA EMPRESA</h3>
                              <p className="text-[10px] text-slate-400">Envía directo al grupo MATE — sin abrir WhatsApp</p>
                            </div>
                            <button onClick={() => setReporteMateModalId(null)} className="text-slate-400 hover:text-white p-1">
                              <X className="w-5 h-5" />
                            </button>
                          </div>

                          <div className="p-4 space-y-4">
                            <div className="bg-slate-800 rounded-lg p-3 text-xs">
                              <div className="flex items-center justify-between mb-1">
                                <div className="font-bold text-white text-sm">{c.nombre}</div>
                                <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${c.st === 'pendiente' ? 'bg-amber-500/20 text-amber-400' : esPagoEmpresa(c.st) ? 'bg-blue-500/20 text-blue-400' : ['efectivo', 'yape-rudy', 'yape-efectivo', 'mixto', 'pos', 'transferencia', 'yape-plin', 'pago-link', 'jose-smith', 'empresa', 'cambio'].includes(c.st || '') ? 'bg-emerald-500/20 text-emerald-400' : 'bg-red-500/20 text-red-400'}`}>{c.st || 'pendiente'}</span>
                              </div>
                              {c.prod && <div className="text-slate-400">📦 {c.prod}</div>}
                              <div className="mt-1 text-emerald-400 font-bold">💰 S/ {parseFloat(String(c.cobrar || 0)).toFixed(2)}</div>
                              {c.dir && <div className="text-slate-500 mt-1 text-[10px]">📍 {c.dir} · {c.dist}</div>}
                            </div>

                            <div className="flex gap-1 bg-slate-800 p-1 rounded-lg">
                              <button onClick={() => setMateTab('estado')} className={`flex-1 py-1.5 rounded-md text-xs font-bold transition-all ${mateTab === 'estado' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}>⚡ Estado rápido</button>
                              <button onClick={() => setMateTab('mensaje')} className={`flex-1 py-1.5 rounded-md text-xs font-bold transition-all ${mateTab === 'mensaje' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}>✏️ Mensaje</button>
                            </div>

                            {mateTab === 'estado' && (
                              <div className="space-y-3">
                                <div>
                                  <label className="text-[10px] text-slate-400 uppercase font-bold mb-1.5 block">⚡ ESTADO RÁPIDO</label>
                                  {/* Fase 3.26 — el estado del reporte ya NO toca la ruta:
                                      solo arma el mensaje. La aclaración va a la vista
                                      para que nadie espere que el cliente se mueva solo. */}
                                  <div className="mb-2 -mt-1 px-2 py-1.5 rounded-lg bg-sky-500/10 border border-sky-500/30 text-[10px] text-sky-300 leading-relaxed">
                                    ℹ️ El estado que elijas va SOLO en el mensaje para el grupo (para que ventas llame). <b>No cambia el estado del cliente en tu ruta</b> — ese lo marcas tú en Mi ruta.
                                  </div>
                                  <div className="grid grid-cols-2 gap-1.5">
                                    {estadosModular.map(([id, emoji, label]) => (
                                      <button key={id} onClick={() => setMateEstadoSel(mateEstadoSel === id ? '' : id)} className={`flex items-center gap-1.5 p-2 rounded-lg text-[10px] font-bold transition-all active:scale-95 border ${mateEstadoSel === id ? 'bg-indigo-500/20 border-indigo-500 text-indigo-300' : 'bg-slate-800 border-slate-700 text-slate-400'}`}>
                                        <span className="text-sm">{emoji}</span>
                                        {label}
                                      </button>
                                    ))}
                                  </div>
                                </div>

                                <div>
                                  <label className="text-[10px] text-slate-400 uppercase font-bold mb-1 block flex items-center gap-1">📅 Reprogramar para <span className="text-slate-500 normal-case font-normal">(opcional)</span></label>
                                  <input type="datetime-local" value={mateReprogramar} onChange={e => setMateReprogramar(e.target.value)} className="w-full bg-slate-800 text-white text-xs rounded-lg px-3 py-2 border border-slate-700 focus:border-orange-500 outline-none" />
                                  {mateReprogramar && (<button onClick={() => setMateReprogramar('')} className="mt-1 text-[10px] text-red-400 hover:text-red-300">✕ Quitar fecha</button>)}
                                  {/* 📅 FASE AD: el MISMO reporte agenda el pedido en la
                                      cola (aprobado por Rudy) — solo visible con estado
                                      Reprogramar. No toca el st de la ruta (Fase 3.26):
                                      solo lo anota para que vuelva ese día. */}
                                  {mateEstadoSel === 'reprogramar' && (
                                    <label className="mt-2 flex items-start gap-2 px-2 py-1.5 rounded-lg bg-violet-500/10 border border-violet-500/30 cursor-pointer" data-testid="mate-agendar">
                                      <input
                                        type="checkbox"
                                        checked={mateAgendar}
                                        onChange={e => setMateAgendar(e.target.checked)}
                                        className="mt-0.5 accent-violet-500 w-3.5 h-3.5"
                                      />
                                      <span className="text-[10px] text-violet-300 leading-relaxed">
                                        <b>➕ Agendar en mi ruta</b> — el pedido entra a la cola de reprogramados y ese día aparece arriba en Mi Ruta con botón ➕ (sin bajar el Excel). <span className="text-slate-400">No cambia su estado en la ruta de hoy.</span>
                                      </span>
                                    </label>
                                  )}
                                </div>

                                <div>
                                  <label className="text-[10px] text-slate-400 uppercase font-bold mb-1 block flex items-center gap-1">🕐 Minutos para llegar <span className="text-slate-500 normal-case font-normal">(opcional)</span></label>
                                  <div className="grid grid-cols-4 gap-1.5 mb-2">
                                    {minutosOpciones.map(m => (
                                      <button key={m} onClick={() => { setMateMinutos(mateMinutos === m ? null : m); setMateMinutosCustom(''); }} className={`py-2 rounded-lg text-xs font-bold transition-all active:scale-95 border ${mateMinutos === m && !mateMinutosCustom ? 'bg-blue-500/20 border-blue-500 text-blue-300' : 'bg-slate-800 border-slate-700 text-slate-400'}`}>{m}</button>
                                    ))}
                                  </div>
                                  <input type="number" value={mateMinutosCustom} onChange={e => { setMateMinutosCustom(e.target.value); setMateMinutos(null); }} placeholder="Ej: 15" min="1" max="180" className="w-full bg-slate-800 text-white text-xs rounded-lg px-3 py-2 border border-slate-700 focus:border-blue-500 outline-none text-center" />
                                </div>
                              </div>
                            )}

                            {mateTab === 'mensaje' && (
                              <div className="space-y-3">
                                <div>
                                  <label className="text-[10px] text-slate-400 uppercase font-bold mb-1 block">📄 Plantillas predefinidas</label>
                                  <select
                                    value={matePlantillaSel}
                                    onChange={e => {
                                      setMatePlantillaSel(e.target.value);
                                      // Buscar en predefinidas primero
                                      const plPre = PLANTILLAS_PREDEF.find(p => p.nombre === e.target.value);
                                      if (plPre) {
                                        setMateMensaje(plPre.texto);
                                        return;
                                      }
                                      // Si no, buscar en plantillas guardadas del usuario
                                      const plUser = matePlantillas.find(p => p.nombre === e.target.value);
                                      if (plUser) setMateMensaje(plUser.texto);
                                    }}
                                    className="w-full bg-slate-800 text-white text-xs rounded-lg px-3 py-2 border border-slate-700 focus:border-indigo-500 outline-none"
                                  >
                                    <option value="">-- Selecciona una plantilla --</option>
                                    <optgroup label="📋 Predefinidas">
                                      {PLANTILLAS_PREDEF.map(p => (
                                        <option key={p.nombre} value={p.nombre}>{p.nombre}</option>
                                      ))}
                                    </optgroup>
                                    {matePlantillas.length > 0 && (
                                      <optgroup label="💾 Mis plantillas guardadas">
                                        {matePlantillas.map(p => (
                                          <option key={p.nombre} value={p.nombre}>{p.nombre}</option>
                                        ))}
                                      </optgroup>
                                    )}
                                  </select>
                                  <div className="text-[9px] text-slate-500 mt-1">
                                    💡 Las predefinidas usan [motivo] que se reemplaza con el campo de abajo
                                  </div>
                                </div>

                                <div>
                                  <label className="text-[10px] text-slate-400 uppercase font-bold mb-1 block">✏️ Mensaje</label>
                                  <textarea value={mateMensaje} onChange={e => { setMateMensaje(e.target.value); setMatePlantillaSel(''); }} placeholder="Escribe tu mensaje o selecciona una plantilla... Usa [motivo] donde quieras que aparezca el motivo." rows={5} className="w-full bg-slate-800 text-white text-xs rounded-lg px-3 py-2 border border-slate-700 focus:border-indigo-500 outline-none resize-none" />
                                </div>

                                <div>
                                  <label className="text-[10px] text-slate-400 uppercase font-bold mb-1 block">📝 Motivo / Nota <span className="text-slate-500 normal-case font-normal">(se reemplaza en [motivo])</span></label>
                                  <input type="text" value={mateMotivo} onChange={e => setMateMotivo(e.target.value)} placeholder="Ej: Falta poner la direccion exacta / Cliente no estaba / etc..." className="w-full bg-slate-800 text-white text-xs rounded-lg px-3 py-2 border border-slate-700 focus:border-indigo-500 outline-none" />
                                </div>

                                <div>
                                  <label className="text-[10px] text-slate-400 uppercase font-bold mb-1 block">💬 Frases predefinidas</label>
                                  {mateFrases.length === 0 ? (<div className="text-[10px] text-slate-500 mb-2">Aún no tienes frases. Toca ➕ para crear la primera.</div>) : (
                                    <div className="flex flex-wrap gap-1.5 mb-2">
                                      {mateFrases.map((frase, i) => (
                                        <div key={i} className="flex items-center gap-1 bg-slate-800 border border-slate-700 rounded-md overflow-hidden">
                                          <button onClick={() => { const nuevoMsg = mateMensaje ? `${mateMensaje}\n${frase}` : frase; setMateMensaje(nuevoMsg); }} className="px-2 py-1 text-[10px] text-slate-300 hover:bg-slate-700">{frase.length > 30 ? frase.substring(0, 30) + '...' : frase}</button>
                                          <button onClick={() => { const nuevas = mateFrases.filter((_, idx) => idx !== i); setMateFrases(nuevas); if (user) localStorage.setItem(`mate_frases_${user.uid}`, JSON.stringify(nuevas)); }} className="px-1 py-1 text-red-400 hover:bg-red-500/10"><X className="w-3 h-3" /></button>
                                        </div>
                                      ))}
                                    </div>
                                  )}

                                  {mateMostrarAgregarFrase ? (
                                    <div className="flex gap-1.5">
                                      <input type="text" value={mateNuevaFrase} onChange={e => setMateNuevaFrase(e.target.value)} placeholder="Nueva frase..." className="flex-1 bg-slate-800 text-white text-xs rounded-lg px-3 py-1.5 border border-slate-700 focus:border-emerald-500 outline-none" autoFocus />
                                      <button onClick={() => { if (!mateNuevaFrase.trim()) return; const nuevas = [...mateFrases, mateNuevaFrase.trim()]; setMateFrases(nuevas); if (user) localStorage.setItem(`mate_frases_${user.uid}`, JSON.stringify(nuevas)); setMateNuevaFrase(''); setMateMostrarAgregarFrase(false); }} className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold">✓</button>
                                      <button onClick={() => { setMateMostrarAgregarFrase(false); setMateNuevaFrase(''); }} className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-slate-300 rounded-lg text-xs font-bold">✕</button>
                                    </div>
                                  ) : (
                                    <button onClick={() => setMateMostrarAgregarFrase(true)} className="px-2 py-1 rounded-md border border-emerald-500/30 text-emerald-400 text-[10px] font-bold hover:bg-emerald-500/10">➕ Agregar</button>
                                  )}
                                </div>

                                {mateMostrarGuardarPlantilla ? (
                                  <div className="flex gap-1.5">
                                    <input type="text" value={mateNuevoNombrePlantilla} onChange={e => setMateNuevoNombrePlantilla(e.target.value)} placeholder="Nombre de la plantilla..." className="flex-1 bg-slate-800 text-white text-xs rounded-lg px-3 py-1.5 border border-slate-700 focus:border-blue-500 outline-none" autoFocus />
                                    <button onClick={() => { if (!mateNuevoNombrePlantilla.trim() || !mateMensaje.trim()) return; const nuevas = [...matePlantillas, { nombre: mateNuevoNombrePlantilla.trim(), texto: mateMensaje }]; setMatePlantillas(nuevas); if (user) localStorage.setItem(`mate_plantillas_${user.uid}`, JSON.stringify(nuevas)); setMateNuevoNombrePlantilla(''); setMateMostrarGuardarPlantilla(false); onShowToast?.('💾 Plantilla', 'Guardada correctamente', 'success'); }} className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold">✓</button>
                                    <button onClick={() => { setMateMostrarGuardarPlantilla(false); setMateNuevoNombrePlantilla(''); }} className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-slate-300 rounded-lg text-xs font-bold">✕</button>
                                  </div>
                                ) : (
                                  <button onClick={() => setMateMostrarGuardarPlantilla(true)} disabled={!mateMensaje.trim()} className="w-full py-2 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/30 text-blue-400 rounded-lg text-xs font-bold transition-all disabled:opacity-30">💾 Guardar mensaje actual como plantilla</button>
                                )}
                              </div>
                            )}

                            {tieneContenido && (
                              <div>
                                <label className="text-[10px] text-emerald-400 uppercase font-bold mb-1 block">👁️ Vista previa (lo que recibirá MATE)</label>
                                <div className="bg-emerald-500/5 border border-emerald-500/30 rounded-lg p-3 max-h-48 overflow-y-auto">
                                  <pre className="text-[11px] text-slate-200 whitespace-pre-wrap font-sans leading-relaxed">{mensajeFinal}</pre>
                                </div>
                              </div>
                            )}

                            <div className="space-y-2">
                              <button
                                onClick={async () => {
                                  onShowToast?.('📤 MATE', 'Enviando reporte al grupo MATE...', 'info');
                                  // 📌 Usamos 'enviar_grupo_mate' que el bot YA conoce
                                  // Fase 3.8: con grupoId + estado (payload idéntico a la
                                  // v1) — sin grupoId el bot marcaba el doc como procesado
                                  // pero NO enviaba nada al grupo de WhatsApp.
                                  await enviarAccionBot(c, 'enviar_grupo_mate', {
                                    texto: mensajeFinal,
                                    grupoId: GRUPO_MATE_JID,
                                    estado: mateEstadoSel || 'otros',
                                    // 🖼️ F3.62 — mismo fix que ya tienen los botones
                                    // ⚡ del chat (F3.59): el reporte del modal va
                                    // CON imagen; los mensajes del chat siguen
                                    // limpios. El bot v1.6 (f3.60) ya lo respeta.
                                    conImagen: true,
                                  });
                                  // ═══ 📅 FASE AD: agendar en la cola (tilde
                                  // aprobado por Rudy) — SOLO cuando el reporte
                                  // dice Reprogramar. No toca el st de la ruta
                                  // (Fase 3.26 intacta): únicamente anota el
                                  // pedido para que ese día vuelva solo arriba. ═══
                                  let agendadoPara = '';
                                  if (mateEstadoSel === 'reprogramar' && mateAgendar) {
                                    const crudo = (mateReprogramar || '').slice(0, 10);
                                    agendadoPara = /^\d{4}-\d{2}-\d{2}$/.test(crudo)
                                      ? crudo
                                      : sumaDiasISO(hoyLima, 1);
                                    agendarReprogramado(c, agendadoPara);
                                  }
                                  // ═══ FASE 3.26 — REPORTE DESACOPLADO ═══
                                  // ANTES: al elegir "No contesta/Ausente/etc." en el
                                  // reporte, el cliente cambiaba de estado solo y se iba
                                  // al casillero de FALLIDOS → si después contestaba y
                                  // le entregabas, ya estaba marcado fallido y NO
                                  // contaba como entregado (conteo corrupto).
                                  //
                                  // AHORA: el reporte SOLO avisa al grupo MATE para que
                                  // los chicos de venta llamen y confirmen. El cliente
                                  // se queda ACTIVO en la ruta con su estado actual.
                                  // El único camino a fallidos es la decisión MANUAL
                                  // del rider en Mi ruta (botones ausente/fallida/etc.).
                                  // (Se eliminó el mapeoEstado + cambiarEstado de aquí.)
                                  setReporteMateModalId(null);
                                  onShowToast?.(
                                    '✅ Reporte enviado',
                                    agendadoPara
                                      ? `El cliente NO cambió de estado — y quedó agendado para el ${new Date(agendadoPara + 'T12:00:00').toLocaleDateString('es-PE', { day: 'numeric', month: 'long' })} (aparecerá arriba en Mi Ruta ese día).`
                                      : 'El cliente NO cambió de estado — sigue activo en tu ruta. Si de verdad no se entrega, márcalo tú como fallido en Mi ruta.',
                                    'success'
                                  );
                                }}
                                disabled={!tieneContenido}
                                className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-black transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
                              >📦 ENVIAR AL GRUPO MATE</button>

                              <div className="flex gap-2">
                                <button
                                  onClick={() => {
                                    navigator.clipboard?.writeText(mensajeFinal).then(() => {
                                      onShowToast?.('📋 Copiado', 'Mensaje copiado al portapapeles', 'success');
                                    }).catch(() => { onShowToast?.('⚠️ Error', 'No se pudo copiar', 'warning'); });
                                  }}
                                  disabled={!tieneContenido}
                                  className="flex-1 py-2 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/30 text-blue-400 rounded-lg text-xs font-bold transition-all disabled:opacity-30"
                                >📋 Copiar</button>
                                <button onClick={() => setReporteMateModalId(null)} className="flex-1 py-2 bg-slate-800 hover:bg-slate-700 text-slate-400 rounded-lg text-xs font-bold transition-all">Cancelar</button>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                      );
                    })()}

                    {/* NOTE: El modal de Control viejo fue eliminado (duplicado).
                        El modal correcto está arriba, línea ~646, y usa enviarAccionBot. */}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 🏁 BOTONES DE GESTIÓN DE RUTA — como la v1: cerrar (guarda
          TODO y limpia) + limpiar sin guardar */}
      {clientes.length > 0 && (
        <div className="rounded-xl bg-slate-800 border border-slate-700 p-3 space-y-2">
          <div className="text-[10px] text-slate-500 uppercase font-bold mb-1">🏁 Gestión de ruta</div>

          {/* 📂 Importar Excel (Fase 2.10 — mudado del header aquí, junto
              a Exportar a Circuit: los 2 Excel de la ruta viven juntos y
              el header de Mi Ruta queda limpio: Sync | Ruta | +) */}
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={importando}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-lg text-sm font-bold transition-all active:scale-95 disabled:opacity-50 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-400"
            title="Cargar los clientes del día desde un Excel (.xlsx / .xls)"
          >
            {importando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            IMPORTAR EXCEL
            <span className="text-[10px] font-medium text-emerald-400/70">· clientes del día</span>
          </button>

          {/* 🛵 Exportar a Circuit (Fase 2.8, movido aquí en la 2.9 para
              no saturar el header) — Excel con el formato exacto de
              importación de la app Circuit */}
          <button
            onClick={handleExportarCircuit}
            disabled={clientes.length === 0}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-lg text-sm font-bold transition-all active:scale-95 disabled:opacity-50 bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 text-indigo-300"
            title="Genera el Excel con el formato exacto de importación de la app Circuit (direcciones, teléfonos y notas)"
          >
            <Bike className="w-4 h-4" />
            EXPORTAR A CIRCUIT
            <span className="text-[10px] font-medium text-indigo-400/70">· Excel de importación</span>
          </button>

          {/* Finalizar y Guardar Ruta (= cerrar de la v1) */}
          <button
            onClick={async () => {
              if (!confirm(
                '¿Finalizar y guardar la ruta?\n\n' +
                'Como la versión 1:\n' +
                '✅ Se guarda en el Historial (con tu plata y la de la empresa)\n' +
                '☁️ Respaldo automático en la nube\n' +
                '🧹 La lista queda LIMPIA para el día siguiente\n\n' +
                '¿Continuar?'
              )) return;
              try {
                // ⚡ F3.48: el toast ahora avisa si el backup de la nube
                // se guardó — antes fallaba en silencio y nunca te enterabas
                const res = await finalizarRutaActual();
                if (res?.backupNube) {
                  onShowToast?.('🏁 Ruta finalizada', 'Guardada en el historial + ☁️ backup automático en la nube — manda tu resumen (☰ → Resumen WhatsApp)', 'success');
                } else {
                  onShowToast?.('🏁 Ruta finalizada', 'Guardada en el historial — ⚠️ el backup de la nube NO se pudo guardar, avísame para revisarlo', 'warning');
                }
              } catch (e: any) {
                onShowToast?.('❌ Error', e.message || 'No se pudo finalizar', 'error');
              }
            }}
            disabled={sincronizando}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-lg text-sm font-bold transition-all active:scale-95 disabled:opacity-50 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-400"
          >
            {sincronizando ? <Loader2 className="w-4 h-4 animate-spin" /> : '🏁'}
            FINALIZAR Y GUARDAR RUTA
          </button>

          {/* Limpiar sin Guardar */}
          <button
            onClick={async () => {
              if (!confirm('⚠️ ¿Limpiar ruta SIN GUARDAR?\n\nSe borrarán TODOS los clientes de ruta_activa y del panel.\nNo se guardará nada en historial.\n\nEsta acción NO se puede deshacer.')) return;
              if (!confirm('Última confirmación: ¿Estás SEGURO de borrar todo?')) return;
              try {
                await limpiarRuta();
                onShowToast?.('🗑️ Ruta limpiada', 'Todos los clientes eliminados', 'info');
              } catch (e: any) {
                onShowToast?.('❌ Error', e.message || 'No se pudo limpiar', 'error');
              }
            }}
            disabled={sincronizando}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-lg text-sm font-bold transition-all active:scale-95 disabled:opacity-50 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-400"
          >
            {sincronizando ? <Loader2 className="w-4 h-4 animate-spin" /> : '🗑️'}
            LIMPIAR SIN GUARDAR
          </button>
        </div>
      )}

      {/* Resumen del día */}
      {clientes.length > 0 && (
        <div className="rounded-xl bg-slate-800 border border-slate-700 p-3">
          <div className="grid grid-cols-4 gap-2 text-center">
            <div>
              <div className="text-[9px] text-slate-500 uppercase">Total</div>
              <div className="text-sm font-black text-white">S/ {stats.totalDia.toFixed(0)}</div>
            </div>
            <div>
              <div className="text-[9px] text-emerald-400/70 uppercase">Cobrado</div>
              <div className="text-sm font-black text-emerald-400">S/ {stats.cobrado.toFixed(0)}</div>
            </div>
            <div>
              <div className="text-[9px] text-amber-400/70 uppercase">Por Cobrar</div>
              <div className="text-sm font-black text-amber-400">S/ {stats.porCobrar.toFixed(0)}</div>
            </div>
            <div>
              <div className="text-[9px] text-slate-500 uppercase">Progreso</div>
              <div className="text-sm font-black text-white">
                {stats.total > 0 ? Math.round((stats.entregados / stats.total) * 100) : 0}%
              </div>
            </div>
          </div>
        </div>
      )}
      {/* 📷 Modal de foto de entrega */}
      {fotoEntregaCliente && (
        <FotoEntregaModal
          cliente={fotoEntregaCliente}
          onClose={() => setFotoEntregaCliente(null)}
          onShowToast={onShowToast}
        />
      )}

      {/* 💜 FASE Y: QR de cobro por cliente — tu QR + el MONTO que
          tiene que pagar, en la misma pantalla (para mostrarle el
          celular al cliente sin ir a la sección QR ni perder el
          monto de vista). Mismo patrón del "Ampliar" de Mi QR.
          💰 FASE Z: (1) el cliente se resuelve VIVO de la lista
          (si el bot/sync actualizó el monto detrás, el modal
          muestra lo ÚLTIMO — nunca más un objeto congelado);
          (2) el monto tiene RESPALDO cobrar→precio; (3) si aún
          así está vacío, lo anotás ahí mismo y queda guardado;
          (4) mandarlo por WhatsApp y marcar cobrado SIN salir. */}
      {qrCliente && (() => {
        const esYape = qrWallet === 'yape';
        // 🏪 FASE AG: tercera billetera — el QR de la EMPRESA (el cliente
        // le paga directo a la empresa; marcar "Pagó con el QR" lo
        // deja azul de empresa, FASE AF)
        const esEmpresa = qrWallet === 'empresa';
        // 💰 FASE Z — cliente VIVO: buscado por id en la lista
        // ACTUAL (si el doc del bot se reescribió mientras el
        // modal estaba abierto, el monto se actualiza solo).
        const live = clientes.find((c) => String(c.id) === String(qrCliente.id)) || qrCliente;
        const walletQR = esEmpresa ? empresaQR : esYape ? yapeQR : plinQR;
        const walletNum = esEmpresa ? empresaNum : esYape ? yapeNum : plinNum;
        const walletTit = esEmpresa ? empresaTit : esYape ? yapeTit : plinTit;
        // 💰 FASE Z — doble respaldo: cobrar → precio
        const monto = parseFloat(String(live.cobrar || live.precio || 0)) || 0;
        const numBonito = walletNum ? walletNum.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3') : '';
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 backdrop-blur-sm p-4"
            onClick={() => setQrCliente(null)}
          >
            <div className="relative max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
              <button
                onClick={() => setQrCliente(null)}
                data-testid="qr-modal-cerrar"
                className="absolute -top-11 right-0 p-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-white transition-colors"
                title="Cerrar"
              >
                <X className="w-5 h-5" />
              </button>

              {/* Chips de billetera — con DOS o más con algo (FASE AG:
                  ahora también 🏪 Empresa, la tercera del trabajo) */}
              {nWalletsQR >= 2 && (
                <div className="flex justify-center gap-2 mb-2.5">
                  {hayYape && (
                  <button
                    onClick={() => setQrWallet('yape')}
                    data-testid="qr-chip-yape"
                    className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition-all active:scale-95 ${
                      esYape
                        ? 'bg-purple-600 border-purple-400 text-white'
                        : 'bg-slate-800/80 border-slate-600 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    💜 Yape
                  </button>
                  )}
                  {hayPlin && (
                  <button
                    onClick={() => setQrWallet('plin')}
                    data-testid="qr-chip-plin"
                    className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition-all active:scale-95 ${
                      !esYape && !esEmpresa
                        ? 'bg-cyan-600 border-cyan-400 text-white'
                        : 'bg-slate-800/80 border-slate-600 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    🔷 Plin
                  </button>
                  )}
                  {hayEmpresa && (
                  <button
                    onClick={() => setQrWallet('empresa')}
                    data-testid="qr-chip-empresa"
                    title="El QR de tu EMPRESA — lo que paguen por acá va directo a la empresa"
                    className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition-all active:scale-95 ${
                      esEmpresa
                        ? 'bg-blue-600 border-blue-400 text-white'
                        : 'bg-slate-800/80 border-slate-600 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    🏪 Empresa
                  </button>
                  )}
                </div>
              )}

              {/* Tarjeta blanca (fondo claro = el QR se escanea mejor).
                  FASE Z-2: shadow para que se despegue del fondo claro
                  (en modo claro el overlay ya no es negro). */}
              <div className="bg-white rounded-2xl p-4 shadow-2xl" data-testid="qr-modal-card">
                {/* Cliente + MONTO — el motivo de esta pantalla */}
                <div className="text-center border-b border-slate-200 pb-2.5 mb-3">
                  <p className="text-[11px] text-slate-500 font-medium truncate">
                    📦 {live.nombre || 'Cliente'}{live.prod ? ` · ${live.prod}` : ''}
                  </p>
                  {monto > 0 ? (
                    <p className="text-3xl font-black text-zinc-900 leading-tight mt-0.5" data-testid="qr-monto">
                      S/ {monto.toFixed(2)}
                    </p>
                  ) : (
                    <div className="mt-1" data-testid="qr-sin-monto">
                      <p className="text-sm font-bold text-slate-400">sin monto cargado</p>
                      {/* 💰 FASE Z: anotalo ACÁ — queda guardado en la fila,
                          la ruta y el cierre (nunca más un QR sin monto
                          por una carga rara). */}
                      <div className="flex gap-1.5 mt-1.5 justify-center">
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="S/ 0.00"
                          value={qrMontoEdit}
                          onChange={(e) => setQrMontoEdit(e.target.value)}
                          data-testid="qr-monto-input"
                          className="w-28 px-2.5 py-1.5 rounded-lg border-2 border-zinc-300 text-center text-lg font-black text-zinc-900 placeholder:text-slate-300 placeholder:text-sm focus:border-zinc-900 outline-none"
                        />
                        <button
                          onClick={() => { setQrMontoGuardando(true); guardarQrMonto(); }}
                          disabled={qrMontoGuardando || !qrMontoEdit.trim()}
                          data-testid="qr-monto-guardar"
                          className="px-3 py-1.5 rounded-lg bg-zinc-900 text-zinc-100 font-bold text-xs hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all active:scale-95 flex items-center gap-1.5"
                          title="Guardar este monto para este cliente (queda en la fila y en el cierre)"
                        >
                          {qrMontoGuardando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : '💾'}
                          Guardar
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* La imagen del QR (o el aviso si no la subiste) */}
                {walletQR ? (
                  <img
                    src={walletQR}
                    alt={`QR ${esEmpresa ? 'de la Empresa' : esYape ? 'Yape' : 'Plin'}`}
                    data-testid="qr-imagen"
                    className={`w-full max-w-[280px] mx-auto block rounded-lg border-2 ${esEmpresa ? 'border-blue-300' : esYape ? 'border-purple-300' : 'border-cyan-300'}`}
                  />
                ) : (
                  <div className="rounded-xl border-2 border-dashed border-zinc-300 bg-zinc-50 p-6 text-center max-w-[280px] mx-auto">
                    <QrCode className="w-9 h-9 text-zinc-400 mx-auto mb-1.5" />
                    <p className="text-xs text-zinc-600 font-bold">{esEmpresa ? 'Sin QR de la Empresa' : `Sin QR de ${esYape ? 'Yape' : 'Plin'} cargado`}</p>
                    <p className="text-[10px] text-slate-500 mt-1 leading-relaxed">
                      {esEmpresa ? 'Subilo en Mi QR Yape/Plin → pestaña 🏪 Empresa y va a aparecer acá' : <>Subilo en <b>Mi QR {esYape ? 'Yape' : 'Plin'}</b> → pestaña {esYape ? '💜 Yape' : '🔷 Plin'} y va a aparecer acá</>}
                    </p>
                  </div>
                )}

                {/* Titular + número — por si prefiere mandar la plata al número */}
                <div className="text-center mt-3 pb-0.5">
                  {walletTit && <p className="text-sm font-black text-zinc-900">{walletTit}</p>}
                  {numBonito && (
                    <p className={`text-xl font-black font-mono tracking-wider ${esEmpresa ? 'text-blue-700' : esYape ? 'text-purple-700' : 'text-cyan-700'}`}>
                      {numBonito}
                    </p>
                  )}
                  {walletQR && (
                    <p className="text-[10px] text-slate-500 mt-1">
                      {esEmpresa ? 'Escaneá con tu app del banco — le paga DIRECTO a la empresa' : `Escaneá con ${esYape ? 'Yape' : 'tu app de banco con Plin'} para pagar`}
                    </p>
                  )}
                </div>
              </div>

              {/* 💜 FASE Z — la propuesta aplicada: TODO el cobro en la
                  puerta SIN salir del QR. (1) 📲 mandarle el QR + el
                  monto por WhatsApp (el bot se lo manda al chat del
                  cliente, con la plata en el mensaje); (2) marcar
                  COBRADO ahí mismo — efectivo o pagó escaneando el
                  QR — y el modal cierra solo (dispara el "gracias
                  por su compra" y la caja como siempre). */}
              <div className="mt-3 space-y-2">
                {/* 🏪 FASE AG: el QR de la EMPRESA va por wa.me DIRECTO (texto
                    con el número de la empresa) — no encola acción al bot
                    porque el bot manda TU Yape/Plin del trabajo. */}
                {esEmpresa ? (
                  <button
                    onClick={() => {
                      const tel = _botCel(live.cel || '');
                      const msg = `Hola ${live.nombre || ''} 👋 Para pagar tu pedido${monto > 0 ? ` de S/ ${monto.toFixed(2)}` : ''} podes transferirle directo a la empresa${empresaTit ? ` ${empresaTit}` : ''} al número ${walletNum}. ¡Gracias!`;
                      if (tel) window.open(`https://wa.me/${tel}?text=${encodeURIComponent(msg)}`, '_blank');
                      else window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
                      onShowToast?.('📲 Mensaje listo', `Número de la empresa enviado${live.nombre ? ` a ${live.nombre}` : ''}`, 'info');
                    }}
                    data-testid="qr-btn-wsp-empresa"
                    className="w-full py-2.5 rounded-xl font-bold text-sm border flex items-center justify-center gap-2 transition-all active:scale-95 bg-blue-600 border-blue-400 text-white hover:bg-blue-700"
                    title={`Le llega por WhatsApp el número de la empresa${empresaTit ? ` (${empresaTit})` : ''} con el monto — la plata va directo a la empresa`}
                  >
                    <MessageSquare className="w-4 h-4" />
                    Mandar por WhatsApp{monto > 0 ? ` — S/ ${monto.toFixed(2)}` : ''}
                  </button>
                ) : (
                <button
                  onClick={() => { void enviarAccionBot(live, esYape ? 'enviar_yape' : 'enviar_plin'); }}
                  data-testid="qr-btn-wsp"
                  className={`w-full py-2.5 rounded-xl font-bold text-sm border flex items-center justify-center gap-2 transition-all active:scale-95 ${
                    esYape
                      ? 'bg-purple-600 border-purple-400 text-white hover:bg-purple-700'
                      : 'bg-cyan-600 border-cyan-400 text-white hover:bg-cyan-700'
                  }`}
                  title={`El bot le manda tu QR de ${esYape ? 'Yape' : 'Plin'} con el monto al WhatsApp de ${live.nombre || 'el cliente'}`}
                >
                  <Bot className="w-4 h-4" />
                  Mandar por WhatsApp{monto > 0 ? ` — S/ ${monto.toFixed(2)}` : ''}
                </button>
                )}
                {live.st === 'pendiente' || !live.st ? (
                  <div className="flex gap-2">
                    <button
                      onClick={() => { cambiarEstado(live.id, 'efectivo'); setQrCliente(null); }}
                      data-testid="qr-marcar-efectivo"
                      className="flex-1 py-2 rounded-xl font-bold text-xs border bg-emerald-600/20 border-emerald-500/50 text-emerald-300 hover:bg-emerald-600/30 transition-all active:scale-95"
                      title="La plata te queda a vos (caja 💵) — cierra el QR y sigue la ruta"
                    >
                      💵 Cobró efectivo
                    </button>
                    <button
                      // 💜 FASE BK (aclaración de Rudy 29-nov): el QR 💜 Yape /
                      // 🔷 Plin del modal es TU QR DE COBROS (el bot lo manda
                      // como «tu Yape del trabajo») → si el cliente pagó
                      // escaneándolo, la plata entró a TU Yape de cobros →
                      // marca YAPE RUDY (se anota en el Yape de la EMPRESA de
                      // la sección Yape). El QR 🏪 Empresa → yape-plin: la
                      // plata fue directo a la empresa, NO se anota en tus
                      // Yapes.
                      onClick={() => { cambiarEstado(live.id, esEmpresa ? 'yape-plin' : 'yape-rudy'); setQrCliente(null); }}
                      data-testid="qr-marcar-qr"
                      className={`flex-1 py-2 rounded-xl font-bold text-xs border transition-all active:scale-95 ${
                        esEmpresa
                          ? 'bg-blue-600/20 border-blue-500/50 text-blue-300 hover:bg-blue-600/30'
                          : esYape
                          ? 'bg-purple-600/20 border-purple-500/50 text-purple-300 hover:bg-purple-600/30'
                          : 'bg-cyan-600/20 border-cyan-500/50 text-cyan-300 hover:bg-cyan-600/30'
                      }`}
                      title={esEmpresa ? 'Pagó escaneando el QR DE LA EMPRESA — la plata fue directo a la empresa (NO se anota en tus Yapes) — cierra el QR y sigue la ruta' : 'Pagó escaneando TU QR de cobros (Yape Rudy) — se anota en el Yape de la EMPRESA de la sección Yape (la plata de los clientes) — cierra el QR y sigue la ruta'}
                    >
                      📲 Pagó con el QR
                    </button>
                  </div>
                ) : (
                  <p className="text-center text-[11px] text-emerald-400 font-bold" data-testid="qr-ya-marcado">
                    ✓ ya marcado: {getEstadoTexto(live.st)}
                  </p>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* 📍 Ubicar cliente en el mapa (Fase 1.4) */}
      {ubicarCliente && (
        <UbicarClienteModal
          cliente={ubicarCliente}
          onClose={() => setUbicarClienteId(null)}
          onGuardar={guardarUbicacion}
          onShowToast={onShowToast}
        />
      )}

      {/* 🧭 Navegación GPS propia con voz (Fase 3.12): flechita,
          giros anunciados en español, recálculo y escape Waze/Google */}
      {navGpsAbierto && (
        <NavegacionGpsModal
          paradas={navGpsParadas}
          onClose={() => {
            setNavGpsAbierto(false);
            setNavGpsParadas([]);
          }}
          onShowToast={onShowToast}
        />
      )}

      {/* ═══ 📅 FASE AD: Modal "¿Para cuándo?" — al tocar 🔄 Reprog. de
          una tarjeta. Agenda el pedido para ese día (aparecerá en el
          banner de Reprogramados ese día, sin bajar el Excel) y marca
          el cliente como reprogramado en la ruta de HOY. ═══ */}
      {reprogModalId !== null && clienteReprog && (() => {
        const c = clienteReprog;
        const fechaValida = /^\d{4}-\d{2}-\d{2}$/.test(fechaParaModal || '');
        const fechaBonita = fechaValida
          ? new Date(fechaParaModal + 'T12:00:00').toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' })
          : '';
        return (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
            onClick={() => setReprogModalId(null)}
            data-testid="reprog-modal"
          >
            <div
              className="bg-slate-900 border border-violet-500/40 rounded-2xl w-full max-w-sm max-h-[95vh] overflow-y-auto shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="sticky top-0 bg-slate-900 border-b border-slate-700 px-4 py-3 flex items-center justify-between z-10">
                <div>
                  <h3 className="text-base font-bold text-white">📅 ¿Para cuándo?</h3>
                  <p className="text-[10px] text-slate-400">El pedido volverá a tu ruta ese día</p>
                </div>
                <button onClick={() => setReprogModalId(null)} className="text-slate-400 hover:text-white p-1">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-4 space-y-3">
                <div className="bg-slate-800 rounded-lg p-3 text-xs">
                  <div className="font-bold text-white text-sm">{c.nombre}</div>
                  {c.prod && <div className="text-slate-400">📦 {c.prod}</div>}
                  <div className="mt-1 text-emerald-400 font-bold">💰 S/ {parseFloat(String(c.cobrar || c.precio || 0)).toFixed(2)}</div>
                  {c.dir && <div className="text-slate-500 mt-1 text-[10px]">📍 {c.dir} · {c.dist}</div>}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => { setReprogFecha(sumaDiasISO(hoyLima, 1)); setReprogOtra(''); }}
                    className={`py-2.5 rounded-lg text-xs font-bold transition-all active:scale-95 border ${reprogFecha === sumaDiasISO(hoyLima, 1) && !reprogOtra ? 'bg-violet-500/25 border-violet-500 text-violet-200 ring-2 ring-violet-400' : 'bg-slate-800 border-slate-700 text-slate-300'}`}
                    data-testid="reprog-manana"
                  >
                    🌅 Mañana
                  </button>
                  <button
                    onClick={() => { setReprogFecha(sumaDiasISO(hoyLima, 2)); setReprogOtra(''); }}
                    className={`py-2.5 rounded-lg text-xs font-bold transition-all active:scale-95 border ${reprogFecha === sumaDiasISO(hoyLima, 2) && !reprogOtra ? 'bg-violet-500/25 border-violet-500 text-violet-200 ring-2 ring-violet-400' : 'bg-slate-800 border-slate-700 text-slate-300'}`}
                  >
                    ⏭️ Pasado mañana
                  </button>
                </div>

                <div>
                  <label className="text-[10px] text-slate-400 uppercase font-bold mb-1 block">🗓️ Otra fecha</label>
                  <input
                    type="date"
                    value={reprogOtra}
                    min={hoyLima}
                    onChange={(e) => { setReprogOtra(e.target.value); if (e.target.value) setReprogFecha('otra'); }}
                    className="w-full bg-slate-800 text-white text-xs rounded-lg px-3 py-2 border border-slate-700 focus:border-violet-500 outline-none"
                  />
                </div>

                {fechaValida && (
                  <div className="px-2 py-1.5 rounded-lg bg-violet-500/10 border border-violet-500/30 text-[10px] text-violet-300 leading-relaxed">
                    📅 Queda <b>reprogramado para {fechaBonita}</b> — ese día aparece en el banner de arriba con botón ➕ para pasarlo a tu ruta. Hoy se marca como 🔄 Reprogramado (NO cuenta como entregado).
                  </div>
                )}

                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => {
                      if (!fechaValida || !fechaParaModal) {
                        onShowToast?.('📅 Falta la fecha', 'Elige mañana, pasado mañana o una fecha', 'warning');
                        return;
                      }
                      // 1) marcar el pedido como reprogramado con su fecha
                      //    (un solo guardado: st + reprogramadoPara juntos)
                      actualizarCliente(c.id, { st: 'reprogramar', hora: '', reprogramadoPara: fechaParaModal });
                      // 2) agendarlo en la cola (banner de ese día)
                      agendarReprogramado(c, fechaParaModal);
                      setReprogModalId(null);
                      onShowToast?.(
                        '📅 Reprogramado',
                        `${c.nombre} — aparecerá en tu ruta el ${fechaBonita}`,
                        'success'
                      );
                    }}
                    disabled={!fechaValida}
                    data-testid="reprog-confirmar"
                    className="flex-1 py-3 bg-violet-600 hover:bg-violet-500 text-white rounded-xl text-sm font-black transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    📅 Agendar
                  </button>
                  <button
                    onClick={() => setReprogModalId(null)}
                    className="px-4 py-3 bg-slate-800 hover:bg-slate-700 text-slate-400 rounded-xl text-sm font-bold transition-all"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
