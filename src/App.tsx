import React, { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
// 🚀 FASE AB-1: Arranque rápido — el splash nativo se oculta desde JS
import { SplashScreen } from '@capacitor/splash-screen';
// F3.28: deep link de Spotify capturado a NIVEL TOP (login incluido)
import { parsearCallbackSpotify, spotifyExchangeCode } from './services/spotify';
import { NavigationTab, Order, Driver, OrderStatus, WhatsAppMessage, AppNotification, ActivityItem } from './types';
import { Cliente } from './services/firestore';
// 🙏 F3.46 — textos del toast cuando el disparo del gracias se calla
import { TEXTO_MOTIVO, type MotivoSkip } from './utils/avisoEntrega';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { DashboardView } from './components/DashboardView';
import { AvatarPicker } from './components/AvatarPicker';
// 🔄 FASE BN: actualizador in-app — banner de nueva versión arriba
// del contenido (visible en todas las vistas), como el de MusicTrack
import { BannerActualizacion } from './components/BannerActualizacion';
import { WhatsAppModal } from './components/WhatsAppModal';
// Fase 3.11: Medios — radio/Spotify/YouTube globales (siguen sonando al cambiar de pestaña)
import { MediosProvider } from './components/medios/MediosProvider';
import { MiniPlayerReproductor } from './components/medios/MiniPlayerReproductor';
import { NewOrderModal } from './components/NewOrderModal';
// FASE C: ☁️ sync de los datos de inDrive con la cuenta (multi-cel)
import { iniciarSyncDT } from './drivertrack/services/syncDT';
// FASE C: 🏍️ lo que ganás en libre — tarjeta para Dashboard/Resumen
import ResumenLibreCard from './components/ResumenLibreCard';
// 🩺 FASE AK: red viva — la conexión zombi, nunca más
import { instalarRedViva } from './services/redViva';
import { ToastContainer, ToastMessage } from './components/Toast';
// Fase 3.17: avisos globales de chat (campanita + toast flotante)
import { AvisoChatToast } from './components/AvisoChatToast';
import {
  iniciarAvisosChat,
  suscribirAvisos,
  AvisoChat,
  CanalChat,
  formatearTiempoAviso,
} from './services/avisosChat';
import { sonarMensaje } from './services/notificaciones';
import { useAuth } from './hooks/useAuth';
import { useClientes } from './hooks/useClientes';
// 🛵 FASE E: lo que gana HOY en el trabajo (cobro por pedido) — se
// calcula acá (App ya tiene los clientes de la ruta) y viaja como
// prop al header de inDrive, al Dashboard y al Resumen del día
import { cargarConfigPagoPedidos, calcularPagoPedidos, ConfigPagoPedidos } from './utils/pagoPedidosCore';
import { LoginScreen } from './components/LoginScreen';
import { guardarAvatarRider } from './services/firestore';
// Fase 3.35: 🛣️ motor del odómetro GPS — 1 solo mount a nivel App:
// cuenta km en TODAS las pestañas mientras el cronómetro de ruta corre
import { MotorOdometro } from './components/OdometroCard';
// 🎨 F3.51 — ESTUDIO DE TEMAS: hook del contexto (provee modo/tema
// a TODA la app) + el modal del estudio (se abre desde el header)
import { useTema } from './theme/useTema';
import { ThemeStudioModal } from './components/ThemeStudioModal';
// ☁️ F3.52 — respaldo del tema en la cuenta (Firestore): baja el
// tema al iniciar sesión y sube cada cambio con debounce
import { useSincronizacionTema } from './theme/useSincronizacionTema';
// F3.36: 🔧 motor de recordatorios de mantenimiento (invisible)
import { MotorMantenimiento } from './components/MantenimientoCard';
// F3.40: 🏍️ MODO MOTO — pantalla de conducción con botones
// gigantes y alto contraste (paso 4 del plan)
import { ModoMotoOverlay } from './components/ModoMoto';
import { db } from './services/firebase';
import { collection, onSnapshot, query, where, limit as fsLimit } from 'firebase/firestore';
import { getEstiloMapa, setEstiloMapa, EstiloMapa } from './services/mapStyle';
import {
  clientesAOrdenes,
  clientesACustomers,
  riderADriver,
  construirActividades,
  construirNotificaciones,
  METODO_PANEL_A_ST,
  ETIQUETAS_ESTADO,
  linkWhatsApp,
} from './utils/realData';

// ═══════════════════════════════════════════════════════════
// 🛡️ Fase 3.5: ErrorBoundary de vistas — una sección que falle
// NUNCA más deja la pantalla en blanco: muestra tarjeta con el
// error y botón Reintentar. Al cambiar de pestaña se resetea sola
// (key={activeTab}). El menú y el resto de la app siguen vivos.
// ═══════════════════════════════════════════════════════════
const NOMBRES_TAB: Partial<Record<NavigationTab, string>> = {
  dashboard: 'Dashboard',
  ruta: 'Mi Ruta',
  seguimiento: 'Seguimiento',
  yape: 'Mi QR Yape',
  pedidos: 'Pedidos',
  drivertrack: 'Viajes inDrive',
  clientes: 'Clientes',
  repartidores: 'Mi Perfil Rider',
  mapa: 'Mapa de Entregas',
  motorizados: 'GPS del Motorizado',
  whatsapp: 'Chat Baileys',
  chatapi: 'Rider Chat Oficial',
  whatsappPersonal: 'WhatsApp Personal',
  catalogo: 'Catálogo',
  plantillas: 'Centro del Bot',
  broadcast: 'Broadcast',
  historial: 'Historial',
  stats: 'Estadísticas',
  contabilidad: 'Contabilidad',
  galeria: 'Galería',
  estadisticas: 'Resumen del día',
  backups: 'Backups',
  configuracion: 'Configuración',
  medios: 'Medios',
  perfil: 'Perfil',
};

// Nota: este proyecto no usa @types/react (React se infiere desde JS),
// por eso el extends va con cast — mismo patrón runtime, sin pelear con tsc.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ReactComponentBase: any = (React as any).Component;

class VistaBoundary extends ReactComponentBase {
  // Declaraciones de forma (no se inicializan: las llena React)
  props: { children?: React.ReactNode; nombre?: string };
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    // eslint-disable-next-line no-console
    console.error('[VistaBoundary] ' + this.props.nombre + ':', error);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex flex-col items-center justify-center py-16 px-6 text-center rounded-2xl border border-red-500/30 bg-red-500/[0.06]">
          <AlertTriangle className="w-10 h-10 text-red-400 mb-3" />
          <div className="text-sm font-black text-white">
            «{this.props.nombre}» no pudo cargar
          </div>
          <p className="text-xs text-slate-400 mt-1.5 max-w-sm leading-relaxed">
            {String(this.state.error.message || 'Error desconocido').slice(0, 160)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            El resto de la app sigue funcionando — reintenta o abre otra sección del menú.
          </p>
          <button
            onClick={() => this.setState({ error: null })}
            className="mt-4 flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Reintentar
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// ═════════════════════════════════════════════════════════
// 🚀 FASE AB-2: ARRANQUE LIGERO — las secciones pesadas (chats,
// mapas, estadísticas, catálogo, inDrive, radio…) ya NO viajan en
// el paquete inicial de 4.4 MB: cada una es un TROZO aparte que se
// trae del APK JUSTO cuando la abrís (archivo local, sin red →
// casi instantáneo; solo la PRIMERA vez se ve un instante el
// placeholder). El Dashboard (pantalla inicial), el login, el
// header/sidebar y los modales del header siguen en el paquete
// base. El keep-alive de inDrive (FASE A) y el boundary por
// pestaña (Fase 3.5) quedan INTACTOS — solo cambia CÓMO se
// empaqueta, no CÓMO funciona.
// ═════════════════════════════════════════════════════════
const RutaView = lazy(() => import('./components/RutaView').then(m => ({ default: m.RutaView })));
const SeguimientoView = lazy(() => import('./components/SeguimientoView').then(m => ({ default: m.SeguimientoView })));
const YapeQRView = lazy(() => import('./components/YapeQRView').then(m => ({ default: m.YapeQRView })));
const OrdersView = lazy(() => import('./components/OrdersView').then(m => ({ default: m.OrdersView })));
const CustomersView = lazy(() => import('./components/CustomersView').then(m => ({ default: m.CustomersView })));
const DriversView = lazy(() => import('./components/DriversView').then(m => ({ default: m.DriversView })));
const LiveMap = lazy(() => import('./components/LiveMap').then(m => ({ default: m.LiveMap })));
const MotorizadosView = lazy(() => import('./components/MotorizadosView').then(m => ({ default: m.MotorizadosView })));
// Fase 3.1: Chat de Baileys estilo WhatsApp Web (mudanza ClienteTrack)
const ChatBaileysView = lazy(() => import('./components/ChatBaileysView').then(m => ({ default: m.ChatBaileysView })));
// Fase 3.15: RiderChat (WhatsApp Oficial Meta) — la app completa en la pestaña chatapi
const RiderChatView = lazy(() => import('./components/riderchat/RiderChatView').then(m => ({ default: m.RiderChatView })));
// Fase 4.1: 📱 WhatsApp PERSONAL (celular 2 · bot-personal)
const WhatsAppPersonalView = lazy(() => import('./components/WhatsAppPersonalView').then(m => ({ default: m.WhatsAppPersonalView })));
const CatalogoView = lazy(() => import('./components/CatalogoView').then(m => ({ default: m.CatalogoView })));
const BotControlView = lazy(() => import('./components/BotControlView').then(m => ({ default: m.BotControlView })));
const ResumenView = lazy(() => import('./components/ResumenView').then(m => ({ default: m.ResumenView })));
const SettingsView = lazy(() => import('./components/SettingsView').then(m => ({ default: m.SettingsView })));
const ProfileView = lazy(() => import('./components/ProfileView').then(m => ({ default: m.ProfileView })));
const MediosView = lazy(() => import('./components/MediosView').then(m => ({ default: m.MediosView })));
// FASE A: 🏍️ DriverTrack (trabajo libre inDrive) — LAZY pero con su
// keep-alive INTACTO: se monta la PRIMERA vez que entrás y queda
// vivo oculto (la grabación GPS NO se corta al cambiar de sección)
const DriverTrackView = lazy(() => import('./drivertrack/DriverTrackView'));
// FASE C: paneles de inDrive en las secciones del trabajo
const PanelMapaDT = lazy(() => import('./drivertrack/panels/PanelMapaDT'));
const PanelStatsDT = lazy(() => import('./drivertrack/panels/PanelStatsDT'));
// 💰 FASE AC: Contabilidad — ¿voy bien o voy bajo? (inDrive + empresa,
// semanas lun→dom, meta, gastos, en mano) — sección propia, trozo lazy
const PanelContabilidadDT = lazy(() => import('./drivertrack/panels/PanelContabilidadDT'));
// Fase 2.5: vistas nuevas — historial, broadcast, backups, stats y galería
const HistorialView = lazy(() => import('./components/HistorialView').then(m => ({ default: m.HistorialView })));
const BroadcastView = lazy(() => import('./components/BroadcastView').then(m => ({ default: m.BroadcastView })));
const BackupsView = lazy(() => import('./components/BackupsView').then(m => ({ default: m.BackupsView })));
const EstadisticasView = lazy(() => import('./components/EstadisticasView').then(m => ({ default: m.EstadisticasView })));
const GaleriaView = lazy(() => import('./components/GaleriaView').then(m => ({ default: m.GaleriaView })));

// 🚀 FASE AB-2: placeholder mientras llega el trozo de la sección
// (vuelta local del APK — un instante solo la primera vez; mismo
// look del "Cargando RiderTrack V2..." para que se sienta nativo)
function CargandoVista({ nombre }: { nombre?: string }) {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4">
      <div className="w-12 h-12 rounded-full border-4 border-emerald-600 border-t-transparent animate-spin" />
      <p className="text-slate-400 text-sm">Abriendo {nombre || 'la sección'}…</p>
    </div>
  );
}

export default function App() {
  // 🔐 Autenticación
  const { user, profile, loading: authLoading } = useAuth();

  // ☁️ F3.52 — Estudio de Temas: mientras haya sesión, el tema se
  // respalda en usuarios/{uid}.tema (reinstalo / otro celular →
  // el look vuelve solo). Sin sesión: todo local como en F3.51.
  useSincronizacionTema(user?.uid);

  // 🚀 FASE AB-1: Arranque rápido — antes el splash estaba FORZADO a
  // 2 s (launchShowDuration: 2000) en CADA apertura. Ahora se oculta
  // en el PRIMER paint de React (el "Cargando...", el login o la app:
  // lo primero que esté listo) con un fade corto. El launchShowDuration
  // de 8000 queda solo como RED DE SEGURIDAD nativa: si el JS nunca
  // llegara a correr, Android lo esconde igual solo — nunca queda pegado.
  // En navegador/web es un no-op inofensivo (impl. web vacía).
  useEffect(() => {
    SplashScreen.hide({ fadeOutDuration: 250 }).catch(() => {/* web o ya oculto */});
  }, []);

  // 🩺 FASE AK: RED VIVA — al reabrir la app (tras 15 s escondida) o
  // al volver la señal, se CORTA la conexión zombi que Android dejó
  // muerta-en-vida y se abre una fresca: lo pendiente sale en segundos
  // en vez de esperar el reloj interno de la red (~10-15 min). Debounce
  // de 15 s dentro del propio servicio para no sacudir la red.
  useEffect(() => {
    const limpiar = instalarRedViva();
    return limpiar;
  }, []);

  // 🚀 FASE AB-2: precarga en la sombra — 1.2 s después del primer
  // paint, mientras mirás el Dashboard, ya se están trayendo los
  // trozos de las secciones de TRABAJO (Mi Ruta, Seguimiento,
  // Pedidos e inDrive): cuando las abras ya están en memoria.
  // Fire & forget — solo calienta la caché de módulos del APK.
  useEffect(() => {
    const t = setTimeout(() => {
      import('./components/RutaView');
      import('./components/SeguimientoView');
      import('./components/OrdersView');
      import('./drivertrack/DriverTrackView');
    }, 1200);
    return () => clearTimeout(t);
  }, []);

  // 📋 Datos REALES de la ruta (Firestore: ruta_activa + clientes_registrados)
  const {
    clientes,
    loading: clientesLoading,
    sincronizando,
    stats,
    agregarCliente,
    actualizarCliente,
    eliminarCliente,
    cambiarEstado,
    guardarFotoEntrega,
  } = useClientes();

  // 🛵 FASE E: pago por pedidos del TRABAJO (temporada) — la misma
  // config de siempre (localStorage + refresco en vivo si la cambiás
  // en Configuración). Con el modo APAGADO queda null → todo lo nuevo
  // de la FASE E se oculta y la app se ve exactamente como antes.
  const [cfgPago, setCfgPago] = useState<ConfigPagoPedidos>(() => cargarConfigPagoPedidos());
  useEffect(() => {
    const refrescar = () => setCfgPago(cargarConfigPagoPedidos());
    window.addEventListener('pago-pedidos:changed', refrescar);
    return () => window.removeEventListener('pago-pedidos:changed', refrescar);
  }, []);
  const pagoTrabajoHoy = useMemo(() => calcularPagoPedidos(clientes, cfgPago), [clientes, cfgPago]);

  // 🎨 F3.51 — El tema vive en el módulo src/theme/ (contexto):
  // config completa (modo, acento, fuente, escala, fondo, radio),
  // se aplica al <html> al instante y se guarda solo. El estado
  // local `theme` de la fase 1.5 se jubila — el modo CLARO/OSCURO
  // sigue funcionando igual (misma clase .light en el CSS).
  const { modoEfectivo, actualizarConfig } = useTema();
  const [activeTab, setActiveTab] = useState<NavigationTab>('dashboard');
  // FASE A: 🏍️ inDrive — la vista se monta UNA vez (primera visita) y
  // queda VIVA oculta (keep-alive): si estás grabando un viaje con GPS
  // y saltás a otra sección, la grabación NO se corta. El div padre
  // alterna entre '' (visible) y 'hidden' (display:none) — sin key
  // que lo remonte, como sí pasa con el VistaBoundary de las demás.
  const [dtMontada, setDtMontada] = useState(false);
  // FASE C: el mapa general tiene dos modos — el del TRABAJO (entregas
  // del día) y el de tus viajes LIBRES (trazados GPS inDrive)
  const [mapaModo, setMapaModo] = useState<'trabajo' | 'libre'>('trabajo');
  useEffect(() => {
    if (activeTab === 'drivertrack') setDtMontada(true);
  }, [activeTab]);

  // ☁️ FASE C: sync de los datos de inDrive (viajes, gastos, ajustes)
  // con la CUENTA — arranca/para solo según la sesión. Con sesión:
  // todo lo que guardás sube a la nube y baja en cualquier otro cel
  // con la misma cuenta. Sin sesión: queda todo local como siempre.
  useEffect(() => {
    iniciarSyncDT(user?.uid ?? null);
  }, [user?.uid]);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // 🏍️ F3.40: Modo Moto — overlay de conducción. Persistido en
  // localStorage (rt_modo_moto): si la app se cierra/reinicia en
  // plena ruta, vuelve directo en Modo Moto (como el rider lo
  // dejó montado en el manubrio).
  const [modoMoto, setModoMoto] = useState<boolean>(() => {
    try {
      return localStorage.getItem('rt_modo_moto') === '1';
    } catch {
      return false;
    }
  });
  const toggleModoMoto = () => {
    setModoMoto((v) => {
      const nv = !v;
      try {
        if (nv) localStorage.setItem('rt_modo_moto', '1');
        else localStorage.removeItem('rt_modo_moto');
      } catch {}
      return nv;
    });
  };

  // Picker de avatar (se abre desde header y sidebar) — Fase 1.5
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);

  // 🎨 F3.51 — Estudio de Temas (modal de personalización)
  const [estudioAbierto, setEstudioAbierto] = useState(false);

  // Log de mensajes WhatsApp despachados desde la app (sesión actual)
  const [whatsAppMessages, setWhatsAppMessages] = useState<WhatsAppMessage[]>([]);

  // Fase 3.1: contador de chats sin leer del bot (badge del Sidebar)
  const [chatNoLeidos, setChatNoLeidos] = useState(0);
  useEffect(() => {
    if (!db) return;
    const q = query(collection(db, 'mensajes_clientes'), where('leido', '==', false), fsLimit(200));
    const unsub = onSnapshot(
      q,
      (snap) => setChatNoLeidos(snap.size),
      (err) => console.warn('[ChatBaileys] badge no leídos:', err.message)
    );
    return () => unsub();
  }, []);

  // Fase 3.15: no leídos del Rider Chat (WhatsApp Oficial) → badge del menú
  const [riderChatNoLeidos, setRiderChatNoLeidos] = useState(0);

  // Fase 4.1: no leídos del WhatsApp PERSONAL → badge del menú
  const [whatsappPersonalNoLeidos, setWhatsappPersonalNoLeidos] = useState(0);
  useEffect(() => {
    if (!db) return;
    const q = query(collection(db, 'mensajes_personal'), where('leido', '==', false), where('origen', '==', 'personal'), fsLimit(200));
    const unsub = onSnapshot(
      q,
      (snap) => setWhatsappPersonalNoLeidos(snap.size),
      (err) => console.warn('[WhatsAppPersonal] badge no leídos:', err.message)
    );
    return () => unsub();
  }, []);

  // ═════════════════════════════════════════
  // 🔔 Fase 3.17: AVISOS GLOBALES DE CHAT — aunque estés en Mi Ruta,
  // Pedidos o donde sea, si un cliente te escribe al Chat Baileys
  // o al Rider Chat (Meta) aparece: toast flotante con "Ver chat",
  // notificación en la campanita del header y sonido.
  // ═════════════════════════════════════════
  const [avisosFlotantes, setAvisosFlotantes] = useState<AvisoChat[]>([]);
  const [notifsChat, setNotifsChat] = useState<AppNotification[]>([]);
  // chat que la app debe abrir en cuanto se monte la vista del canal
  const [chatPendiente, setChatPendiente] = useState<{ canal: CanalChat; tel: string } | null>(null);
  // qué chat está abierto en cada vista (para NO avisar lo que ya ves)
  const [chatActivoPorCanal, setChatActivoPorCanal] = useState<Partial<Record<CanalChat, string | null>>>({});

  // Refs de activeTab/chatActivo para leerlos dentro del handler
  // del aviso sin re-arrancar la suscripción en cada cambio
  const activeTabRef = useRef<NavigationTab>(activeTab);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);
  const chatActivoPorCanalRef = useRef(chatActivoPorCanal);
  useEffect(() => {
    chatActivoPorCanalRef.current = chatActivoPorCanal;
  }, [chatActivoPorCanal]);

  useEffect(() => {
    if (!user) return;
    iniciarAvisosChat();
    return suscribirAvisos((aviso) => {
      // 1) Notificación de la campanita (arriba de la lista)
      setNotifsChat((prev) =>
        [
          {
            id: 'NCHAT-' + aviso.id,
            titulo: `💬 ${aviso.nombre}`,
            mensaje: aviso.texto,
            tiempo: formatearTiempoAviso(aviso.timestamp),
            leido: false,
            tipo: 'whatsapp' as const,
            canalChat: aviso.canal,
            telChat: aviso.tel,
          },
          ...prev,
        ].slice(0, 8)
      );
      setNotificacionesLeidas(false);

      // 2) ¿Está viendo ESTE chat ahora? → ni toast ni sonido
      const tabDelCanal: NavigationTab = aviso.canal === 'baileys' ? 'whatsapp' : 'chatapi';
      const viendoEsteChat =
        activeTabRef.current === tabDelCanal && chatActivoPorCanalRef.current[aviso.canal] === aviso.tel;
      if (viendoEsteChat) return;

      // 3) Toast flotante con "Ver chat" (máx 3, los más recientes)
      setAvisosFlotantes((prev) => [...prev, aviso].slice(-3));
      const idAviso = aviso.id;
      setTimeout(() => {
        setAvisosFlotantes((prev) => prev.filter((a) => a.id !== idAviso));
      }, 9000);

      // 4) Sonido solo si NO estás en la pestaña del chat (la vista
      //    ya suena por su lado cuando está abierta — sin doble beep)
      if (activeTabRef.current !== tabDelCanal) {
        sonarMensaje();
      }
    });
  }, [user]);

  /** Ver un aviso (toast o campanita): pestaña del canal + abrir el chat */
  const handleVerAvisoChat = (canal: CanalChat, tel: string) => {
    setChatPendiente({ canal, tel });
    setActiveTab(canal === 'baileys' ? 'whatsapp' : 'chatapi');
    setIsMobileMenuOpen(false);
  };

  // Actividades en vivo (eventos de esta sesión, se fusionan con las derivadas)
  const [liveActivities, setLiveActivities] = useState<ActivityItem[]>([]);
  const [notificacionesLeidas, setNotificacionesLeidas] = useState(false);

  // Toasts system
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Search & Modals
  const [searchQuery, setSearchQuery] = useState('');
  const [whatsAppModalOpen, setWhatsAppModalOpen] = useState(false);
  const [whatsAppModalDefault, setWhatsAppModalDefault] = useState<{ phone?: string; name?: string }>({});
  const [newOrderModalOpen, setNewOrderModalOpen] = useState(false);

  const showToast = (title: string, description?: string, type: 'success' | 'info' | 'warning' | 'error' = 'success') => {
    const id = `toast-${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, title, description, type }]);
  };

  // ═════════════════════════════════════════
  // 🎵 FASE 3.28 — DEEP LINK DE SPOTIFY A NIVEL TOP
  // El listener vivía dentro de MediosProvider, que solo se monta
  // cuando Firebase YA restauró la sesión. Al volver de Spotify:
  //   • App viva (warm) → a veces andaba
  //   • App re-abierta en FRÍO (Android la mató mientras estabas en
  //     el navegador de Spotify — lo normal con "no mantener
  //     actividades" o falta de RAM) → el evento appUrlOpen llegaba
  //     ANTES de que existiera el listener → el código se perdía en
  //     silencio → "acepto en Spotify y no pasa nada".
  // Ahora App (siempre montado, también en el LoginScreen) captura
  // por DOS vías, con dedupe por código (algunos Androids disparan
  // ambas):
  //   1) getLaunchUrl() — la URL que LANZÓ la app (arranque en frío)
  //   2) appUrlOpen — la app ya estaba viva y vuelve del navegador
  // El intercambio lo hace el servicio directo (no necesita sesión
  // ni al Medios montado); cuando entras, MediosProvider encuentra
  // el token y arranca el reproductor.
  // ═════════════════════════════════════════
  const showToastRef = useRef(showToast);
  useEffect(() => { showToastRef.current = showToast; });

  const ultimoCodigoSpotifyRef = useRef<string | null>(null);
  useEffect(() => {
    async function procesarDeepLink(url: string) {
      const cb = parsearCallbackSpotify(url);
      if (!cb) return; // no era nuestro callback (maps, wa.me, etc.)
      if (cb.error) {
        showToastRef.current('⚠️ Spotify', 'No aceptaste el permiso de conexión', 'warning');
        return;
      }
      if (!cb.code || cb.code === ultimoCodigoSpotifyRef.current) return; // dedupe
      ultimoCodigoSpotifyRef.current = cb.code;
      const res = await spotifyExchangeCode(cb.code);
      if (res.ok) {
        showToastRef.current('🎵 Spotify conectado', 'Elige una playlist y dale play', 'success');
      } else if (res.motivo === 'redirect-uri') {
        showToastRef.current(
          '⚠️ Spotify',
          'Falta registrar com.ridertrack.v2://callback en el dashboard de Spotify (1 sola vez) — mira la guía en Medios → Spotify',
          'warning'
        );
      } else if (res.motivo === 'sin-verifier') {
        // Código repetido o login viejo — silencio, no es error del usuario
        ultimoCodigoSpotifyRef.current = null; // permite reintentar con un código nuevo
      } else {
        showToastRef.current('⚠️ Spotify', 'No se pudo completar la conexión — revisa tu internet y vuelve a conectar', 'warning');
      }
    }

    let sub: { remove: () => void } | null = null;
    (async () => {
      try {
        if (!Capacitor.isNativePlatform?.()) return; // solo APK
        sub = await CapApp.addListener('appUrlOpen', (data: any) => {
          procesarDeepLink(String(data?.url || ''));
        });
        // Arranque en frío: la app se ABRÓ por el deep link (no estaba
        // viva) → appUrlOpen puede no llegar → preguntar por la URL
        // que la lanzó.
        const lanzamiento = await CapApp.getLaunchUrl().catch(() => null);
        if (lanzamiento?.url) procesarDeepLink(String(lanzamiento.url));
      } catch { /* plugin no disponible — web/dev */ }
    })();
    return () => { try { sub?.remove?.(); } catch { /* ya removido */ } };
  }, []);

  // ═════════════════════════════════════════
  // 🙏 FASE 3.44/3.46 — TOASTS DEL AVISO AUTOMÁTICO
  // useClientes.cambiarEstado dispara "rt-aviso-entrega" cuando
  // marcás un método de pago (desde cualquier vista) y le toca el
  // gracias a ese cliente → toast verde de confirmación. Si el
  // disparo se CALLA (modo manual / ya le llegó / sin celular /
  // anti doble), dispara "rt-aviso-skip" con el MOTIVO → toast
  // informativo: nunca más un silencio que nadie entiende.
  // ═════════════════════════════════════════
  // 💜 FASE BJ — TOASTS DEL YAPE DEL TRABAJO: igual que el
  // «💜 anotado en tu Yape» de inDrive, cuando un pago del
  // trabajo se anota solo en un Yape, el toast te dice a CUÁL
  // fue (🏪 empresa o 💜 tuyo) — nunca más adivinar por qué el
  // saldo no cuadra (reporte de Rudy 28-nov: los pedidos de la
  // empresa le caían al Yape personal y no se veía por qué).
  // ═════════════════════════════════════════
  useEffect(() => {
    const alAvisar = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      const detalle = d.modo === 'auto_texto' ? 'solo texto 📝' : 'con imagen 📷';
      showToastRef.current(
        '🙏 Gracias enviado',
        `${d.nombre || 'El cliente'} recibirá su "gracias por tu compra" (${detalle})`,
        'success'
      );
    };
    const alCallar = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      const t = TEXTO_MOTIVO[d.motivo as MotivoSkip];
      if (!t || !t.titulo) return;
      showToastRef.current(t.titulo, t.detalle(d.nombre || 'El cliente'), 'info');
    };
    const alYape = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      const monto = Number(d.monto) || 0;
      if (!monto) return;
      const nombre = String(d.nombre || '').trim();
      // 💜 FASE BK: los pagos del trabajo con YAPE RUDY entran al
      // Yape de la EMPRESA (tu Yape de cobros, la plata de los
      // clientes que vos separás); POS/Yape-Plin/transf./J.Smith se
      // pagan directo a la empresa y NO se anotan → este toast solo
      // muestra chapes del Yape de la empresa.
      if (d.cuenta === 'empresa') {
        showToastRef.current(
          '🏪 Anotado en el Yape de la empresa',
          `S/ ${monto.toFixed(2)}${nombre ? ` — ${nombre} pagó con Yape Rudy` : ' — pagó con Yape Rudy'}`,
          'success'
        );
      } else {
        showToastRef.current(
          '💜 Anotado en tu Yape personal',
          `S/ ${monto.toFixed(2)}${nombre ? ` — ${nombre} te yapeó directo (tu trabajo)` : ''}`,
          'success'
        );
      }
    };
    window.addEventListener('rt-aviso-entrega', alAvisar);
    window.addEventListener('rt-aviso-skip', alCallar);
    window.addEventListener('rt-yape-trabajo', alYape);
    return () => {
      window.removeEventListener('rt-aviso-entrega', alAvisar);
      window.removeEventListener('rt-aviso-skip', alCallar);
      window.removeEventListener('rt-yape-trabajo', alYape);
    };
  }, []);

  const handleDismissToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const registrarActividad = (titulo: string, descripcion: string, tipo: ActivityItem['tipo'], tipoColor: ActivityItem['tipoColor'], icono: string) => {
    setLiveActivities((prev) => [
      {
        id: `ACT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tipo,
        titulo,
        descripcion,
        tiempo: 'Hace un instante',
        icono,
        tipoColor,
      },
      ...prev,
    ]);
  };

  // Theme Toggler effect — Fase 1.5 + F3.51: el botón ☀️/🌙 del header
  // ahora escribe en el contexto del Estudio de Temas (mismo .light
  // en el CSS, misma persistencia + la nueva rt2_tema completa) y
  // el mapa sigue al tema como siempre.
  const handleToggleTheme = () => {
    const nextTheme: 'dark' | 'light' = modoEfectivo === 'dark' ? 'light' : 'dark';
    actualizarConfig({ modo: nextTheme });

    // El mapa acompaña al tema (si usas un skin auto: oscuro/claro)
    const estiloActual = getEstiloMapa();
    if (estiloActual === 'oscuro' || estiloActual === 'claro') {
      const nuevoEstilo: EstiloMapa = nextTheme === 'light' ? 'claro' : 'oscuro';
      if (nuevoEstilo !== estiloActual) {
        setEstiloMapa(nuevoEstilo);
        window.dispatchEvent(new Event('rt_theme'));
      }
    }

    showToast(
      `Modo ${nextTheme === 'dark' ? 'Oscuro' : 'Claro'} Activado`,
      nextTheme === 'light'
        ? 'Ideal para el sol: todo se convierte (letras, botones y mapa)'
        : 'Tema oscuro de siempre',
      'info'
    );
  };

  // F3.51: si el modo cambia DESDE EL ESTUDIO (preset, modo Auto o
  // el sistema del teléfono), el mapa también acompaña — mismo
  // criterio del toggle del header, sin toast (el cambio se ve
  // en vivo). Se omite la primera pasada (arranque).
  const primerModoRef = useRef(true);
  useEffect(() => {
    if (primerModoRef.current) {
      primerModoRef.current = false;
      return;
    }
    const estiloActual = getEstiloMapa();
    if (estiloActual === 'oscuro' || estiloActual === 'claro') {
      const nuevoEstilo: EstiloMapa = modoEfectivo === 'light' ? 'claro' : 'oscuro';
      if (nuevoEstilo !== estiloActual) {
        setEstiloMapa(nuevoEstilo);
        window.dispatchEvent(new Event('rt_theme'));
      }
    }
  }, [modoEfectivo]);

  // 🔐 Inicializar GoogleAuth plugin (solo en APK)
  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      import('@codetrix-studio/capacitor-google-auth').then(({ GoogleAuth }) => {
        GoogleAuth.initialize();
      }).catch(err => {
        console.error('Error inicializando GoogleAuth:', err);
      });
    }
  }, []);

  // ═════════════════════════════════════════════════════════
  // 🔄 DERIVADOS: datos reales → formato de la UI
  // ═════════════════════════════════════════════════════════

  const riderName = profile?.nombre || 'Rider';

  const orders = useMemo(
    () => clientesAOrdenes(clientes, riderName),
    [clientes, riderName]
  );

  const customers = useMemo(() => clientesACustomers(clientes), [clientes]);

  const drivers = useMemo<Driver[]>(
    () => [riderADriver(user?.uid || 'rider', riderName, profile?.foto, stats.entregados)],
    [user, riderName, profile, stats.entregados]
  );

  const derivedActivities = useMemo(() => construirActividades(clientes), [clientes]);
  const activities = useMemo(
    () => [...liveActivities, ...derivedActivities].slice(0, 12),
    [liveActivities, derivedActivities]
  );

  const notifications = useMemo<AppNotification[]>(() => {
    const base = construirNotificaciones(clientes, stats);
    const baseFinal = notificacionesLeidas ? base.map((n) => ({ ...n, leido: true })) : base;
    // Fase 3.17: los mensajes de chat van PRIMERO (lo más fresco)
    const chatFinal = notificacionesLeidas
      ? notifsChat.map((n) => ({ ...n, leido: true }))
      : notifsChat;
    return [...chatFinal, ...baseFinal];
  }, [clientes, stats, notificacionesLeidas, notifsChat]);

  const pendientesCount = stats.pendientes;

  // ═════════════════════════════════════════════════════════
  // 🔎 HELPERS: buscar el Cliente real detrás de una Orden
  // ═════════════════════════════════════════════════════════

  const clientePorOrdenId = (orderId: string): Cliente | undefined =>
    clientes.find((c) => String(c.id) === orderId);

  // ═════════════════════════════════════════════════════════
  // ✅ HANDLERS: todos persisten en Firestore (ruta_activa)
  // ═════════════════════════════════════════════════════════

  // Crear pedido (= agregar cliente a la ruta actual)
  const handleCreateOrder = (draft: {
    nombre: string;
    cel: string;
    prod: string;
    monto: number;
    dir: string;
    dist: string;
    obs: string;
  }) => {
    const num = clientes.length > 0 ? Math.max(...clientes.map((c) => c.num || 0)) + 1 : 1;
    agregarCliente({
      id: Date.now(),
      num,
      nombre: draft.nombre,
      cel: draft.cel,
      prod: draft.prod,
      precio: draft.monto,
      cobrar: draft.monto,
      dir: draft.dir,
      dist: draft.dist,
      obs: draft.obs,
      st: 'pendiente',
      mEf: 0, mYp: 0, mEmp: 0, mVt: 0, mEM: '', hora: '', nota: '',
    });

    registrarActividad(
      'Pedido agregado a la ruta',
      `${draft.nombre} — S/ ${draft.monto.toFixed(2)} (${draft.dist || 'sin distrito'})`,
      'pedido',
      'blue',
      'ShoppingBag'
    );

    showToast(
      'Pedido Registrado',
      `${draft.nombre} agregado a la ruta como entrega #${num}`,
      'success'
    );
  };

  // Registrar pago: método del panel → st real + hora
  const handleRegistrarPago = (orderId: string, metodoPanel: string) => {
    const cliente = clientePorOrdenId(orderId);
    // ⚡ F3.59: antes fallaba EN SILENCIO (return mudo) y parecía
    // que el botón no hacía nada. Ahora avisa qué pasó.
    if (!cliente) {
      showToast('No se pudo registrar', 'Este pedido ya no está en la ruta actual — refresca la vista', 'warning');
      return;
    }
    const st = METODO_PANEL_A_ST[metodoPanel] || 'efectivo';
    cambiarEstado(cliente.id, st);

    registrarActividad(
      'Pago registrado',
      `${cliente.nombre} — S/ ${parseFloat(String(cliente.cobrar || 0)).toFixed(2)} vía ${ETIQUETAS_ESTADO[st] || st}`,
      'pedido',
      'green',
      'CheckCircle2'
    );

    showToast(
      'Pago Registrado',
      `${cliente.nombre}: S/ ${parseFloat(String(cliente.cobrar || 0)).toFixed(2)} vía ${ETIQUETAS_ESTADO[st] || st}`,
      'success'
    );
  };

  // Cambiar estado (resoluciones: fallida, rechazado, ausente, reabrir...)
  const handleCambiarEstado = (orderId: string, st: string) => {
    const cliente = clientePorOrdenId(orderId);
    if (!cliente) {
      showToast('No se pudo actualizar', 'Este pedido ya no está en la ruta actual — refresca la vista', 'warning');
      return;
    }
    cambiarEstado(cliente.id, st);

    const esReapertura = st === 'pendiente';
    registrarActividad(
      esReapertura ? 'Pedido reabierto' : 'Estado actualizado',
      `${cliente.nombre} → ${ETIQUETAS_ESTADO[st] || st}`,
      'pedido',
      esReapertura ? 'blue' : 'amber',
      esReapertura ? 'RotateCcw' : 'AlertTriangle'
    );

    showToast(
      esReapertura ? 'Pedido Reabierto' : 'Estado Actualizado',
      `${cliente.nombre}: ${ETIQUETAS_ESTADO[st] || st}`,
      esReapertura ? 'info' : 'warning'
    );
  };

  // Compatibilidad con vistas que usan OrderStatus genérico
  const handleUpdateOrderStatus = (orderId: string, newStatus: OrderStatus) => {
    const stMap: Record<OrderStatus, string> = {
      pendiente: 'pendiente',
      en_camino: 'pendiente',
      entregado: 'efectivo',
      cancelado: 'cancelado',
    };
    handleCambiarEstado(orderId, stMap[newStatus]);
  };

  const handleUpdatePaymentMethod = (orderId: string, method: string) => {
    handleRegistrarPago(orderId, method);
  };

  const handleDeleteOrder = (orderId: string) => {
    const cliente = clientePorOrdenId(orderId);
    if (!cliente) {
      showToast('No se pudo eliminar', 'Este pedido ya no está en la ruta actual', 'warning');
      return;
    }
    eliminarCliente(cliente.id);
    showToast('Pedido Eliminado', `${cliente.nombre} removido de la ruta`, 'warning');
  };

  const handleDuplicateOrder = (orderToDuplicate: Order) => {
    const cliente = clientePorOrdenId(orderToDuplicate.id);
    if (!cliente) {
      showToast('No se pudo duplicar', 'Este pedido ya no está en la ruta actual', 'warning');
      return;
    }
    const num = clientes.length > 0 ? Math.max(...clientes.map((c) => c.num || 0)) + 1 : 1;
    agregarCliente({
      ...cliente,
      id: Date.now(),
      num,
      st: 'pendiente',
      hora: '',
      fotoUrl: undefined,
      nota: '',
    });
    showToast('Pedido Duplicado', `Nuevo pedido de ${cliente.nombre} como entrega #${num}`, 'success');
  };

  // 📷 Foto de evidencia (real: Storage con fallback base64)
  const handleGuardarFoto = async (orderId: string, blob: Blob, dataUrl: string) => {
    const cliente = clientePorOrdenId(orderId);
    if (!cliente) {
      // ⚡ F3.59: antes esto retornaba EN SILENCIO — sacabas la foto
      // y no pasaba NADA (ni error ni confirmación). Ahora avisa.
      showToast('No se pudo guardar la foto', 'Este pedido ya no está en la ruta actual — refresca la vista de Pedidos', 'warning');
      return;
    }
    try {
      await guardarFotoEntrega(cliente.id, blob, dataUrl);
      registrarActividad(
        'Evidencia guardada',
        `Foto de entrega de ${cliente.nombre}`,
        'pedido',
        'purple',
        'Camera'
      );
      showToast('Evidencia Guardada', `Foto de entrega de ${cliente.nombre} guardada`, 'success');
    } catch (e: any) {
      showToast('Error al guardar foto', e?.message || 'Intenta de nuevo', 'error');
    }
  };

  // 📝 Nota del pedido (real: se guarda en el cliente)
  const handleGuardarNota = (orderId: string, nota: string) => {
    const cliente = clientePorOrdenId(orderId);
    if (!cliente) {
      showToast('No se pudo guardar la nota', 'Este pedido ya no está en la ruta actual', 'warning');
      return;
    }
    actualizarCliente(cliente.id, { nota });
    showToast('Nota Guardada', `Nota de ${cliente.nombre} actualizada`, 'success');
  };

  // WhatsApp Sender Handler (real: abre wa.me + registra en el log)
  const handleOpenWhatsAppModal = (phone?: string, name?: string) => {
    setWhatsAppModalDefault({ phone, name });
    setWhatsAppModalOpen(true);
  };

  const handleSendWhatsAppMessage = (
    destName: string,
    phone: string,
    text: string,
    templateName: string
  ) => {
    const digits = (phone || '').replace(/[^0-9]/g, '');
    if (!digits) {
      showToast('Falta el número', 'Ingresa un número de WhatsApp válido', 'warning');
      return;
    }

    // Abrir WhatsApp real (wa.me)
    window.open(linkWhatsApp(phone, text), '_blank');

    const newMsg: WhatsAppMessage = {
      id: `WAM-${Date.now()}`,
      destinatarioNombre: destName || 'Cliente',
      destinatarioTelefono: phone,
      mensaje: text,
      plantilla: templateName,
      estado: 'enviado',
      hora: new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    };
    setWhatsAppMessages((prev) => [newMsg, ...prev]);

    registrarActividad(
      'WhatsApp despachado',
      `Mensaje a ${destName || 'Cliente'} (${phone}) enviado vía wa.me`,
      'whatsapp',
      'emerald',
      'MessageSquare'
    );

    showToast(
      'WhatsApp Abierto',
      `Mensaje preparado para ${destName || 'Cliente'} — confírmalo en WhatsApp`,
      'success'
    );
  };

  const handleMarkNotificationsRead = () => {
    setNotificacionesLeidas(true);
    showToast('Notificaciones Leídas', 'Todas las notificaciones han sido marcadas', 'info');
  };

  // ═════════════════════════════════════════════════════
  // 🎭 AVATAR DEL RIDER (Fase 1.5)
  // ═════════════════════════════════════════════════════
  // Preferencia local instantánea + respaldo en Firestore
  // (profile.avatar llega por el listener de useAuth).
  const [avatarLocal, setAvatarLocal] = useState<string | undefined>(() => {
    try {
      return localStorage.getItem('rt_avatar') || undefined;
    } catch {
      return undefined;
    }
  });

  const avatarEfectivo = profile?.avatar || avatarLocal;

  const handleSeleccionarAvatar = async (avatarId: string) => {
    if (!user) throw new Error('Sin sesión');
    // 1. Firestore (fuente de verdad, multi-dispositivo)
    await guardarAvatarRider(user.uid, avatarId);
    // 2. Local (instantáneo, sobrevive sin red)
    setAvatarLocal(avatarId);
    try {
      localStorage.setItem('rt_avatar', avatarId);
    } catch {
      // sin storage
    }
  };

  // 🔄 Mostrar loading mientras verifica auth
  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 rounded-full border-4 border-emerald-600 border-t-transparent animate-spin" />
          <p className="text-slate-400 text-sm">Cargando RiderTrack V2...</p>
        </div>
      </div>
    );
  }

  // 🔐 Mostrar login si no hay sesión
  if (!user) {
    return <LoginScreen />;
  }

  return (
    // F3.43: uid → el servicio de podcasts guarda tus suscripciones
    // y posiciones en Firestore (usuarios/{uid}.podcasts)
    <MediosProvider onShowToast={showToast} uid={user?.uid}>
    <div
      className="min-h-screen bg-slate-950 text-slate-100 font-sans transition-colors duration-200 fondo-app"
    >
      {/* Top Bar Header */}
      <Header
        theme={modoEfectivo}
        onToggleTheme={handleToggleTheme}
        onAbrirEstudio={() => setEstudioAbierto(true)}
        onToggleMobileMenu={() => setIsMobileMenuOpen(true)}
        notifications={notifications}
        onMarkNotificationsRead={handleMarkNotificationsRead}
        onNotificationClick={(n) => {
          if (n.canalChat && n.telChat) handleVerAvisoChat(n.canalChat, n.telChat);
        }}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onShowToast={showToast}
        riderName={riderName}
        riderAvatar={avatarEfectivo}
        onAbrirAvatarPicker={() => setAvatarPickerOpen(true)}
        modoMotoActivo={modoMoto}
        onToggleModoMoto={toggleModoMoto}
      />

      {/* Main App Layout */}
      <div className="flex">
        {/* Left Navigation Sidebar */}
        <Sidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
          isMobileOpen={isMobileMenuOpen}
          onCloseMobile={() => setIsMobileMenuOpen(false)}
          activeOrdersCount={pendientesCount}
          activeDriversCount={1}
          chatNoLeidos={chatNoLeidos}
          riderChatNoLeidos={riderChatNoLeidos}
          whatsappPersonalNoLeidos={whatsappPersonalNoLeidos}
          riderName={riderName}
          riderAvatar={avatarEfectivo}
          onSeleccionarAvatar={handleSeleccionarAvatar}
          onShowToast={showToast}
          uid={user?.uid}
        />

        {/* Content Area - Mobile first: full width, no left margin on mobile */}
        <main
          className={`flex-1 min-w-0 transition-all duration-300 p-2 sm:p-4 lg:p-6 lg:max-w-7xl lg:mx-auto ${
            isSidebarCollapsed ? 'lg:ml-20' : 'lg:ml-64'
          }`}
        >
          {/* 🔄 FASE BN: banner de actualización (si hay versión
              nueva en GitHub) — se autodestruye si estás al día */}
          <BannerActualizacion />
          {/* Fase 3.5: boundary por pestaña — un crash de vista no tumba
              la app ni deja la pantalla en blanco */}
          <VistaBoundary key={activeTab} nombre={NOMBRES_TAB[activeTab] || String(activeTab)}>
          {/* 🚀 FASE AB-2: Suspense DENTRO del boundary — si un trozo
              tarda, se ve "Abriendo…" un instante; el manejo de
              errores de la Fase 3.5 queda INTACTO por encima */}
          <Suspense fallback={<CargandoVista nombre={NOMBRES_TAB[activeTab]} />}>
          {activeTab === 'dashboard' && (
            <>
              <DashboardView
                orders={orders}
                activities={activities}
                whatsAppMessages={whatsAppMessages}
                stats={stats}
                loading={clientesLoading}
                onOpenWhatsAppModal={handleOpenWhatsAppModal}
                onOpenNewOrderModal={() => setNewOrderModalOpen(true)}
                onNavigateTab={setActiveTab}
              />
              {/* FASE C: 🏍️ lo que vas ganando en LIBRE — junto a las
                  stats del trabajo, bien separado y con acceso directo.
                  FASE E: con la temporada activa suma la línea del TOTAL
                  (trabajo + inDrive) para ver de un vistazo el día entero. */}
              <div className="mt-4">
                <ResumenLibreCard
                  compacta
                  trabajoHoy={cfgPago.activo ? pagoTrabajoHoy.total : 0}
                  onIrAViajes={() => setActiveTab('drivertrack')}
                />
              </div>
            </>
          )}

          {activeTab === 'ruta' && (
            <RutaView onShowToast={showToast} />
          )}

          {activeTab === 'seguimiento' && (
            <SeguimientoView onShowToast={showToast} onActivarModoMoto={toggleModoMoto} />
          )}

          {activeTab === 'yape' && (
            <YapeQRView onShowToast={showToast} />
          )}

          {activeTab === 'pedidos' && (
            <OrdersView
              orders={orders}
              drivers={drivers}
              loading={clientesLoading}
              onOpenNewOrderModal={() => setNewOrderModalOpen(true)}
              onOpenWhatsAppModal={handleOpenWhatsAppModal}
              onRegistrarPago={handleRegistrarPago}
              onCambiarEstado={handleCambiarEstado}
              onDeleteOrder={handleDeleteOrder}
              onDuplicateOrder={handleDuplicateOrder}
              onGuardarFoto={handleGuardarFoto}
              onGuardarNota={handleGuardarNota}
              onShowToast={showToast}
            />
          )}

          {activeTab === 'clientes' && (
            <CustomersView
              customers={customers}
              onOpenWhatsAppModal={handleOpenWhatsAppModal}
            />
          )}

          {activeTab === 'repartidores' && (
            <DriversView
              profile={profile}
              stats={stats}
              onNavigateTab={setActiveTab}
            />
          )}

          {activeTab === 'mapa' && (
            <div className="space-y-4 pb-12">
              <div className="p-5 rounded-2xl bg-slate-800 border border-slate-700 shadow-xl">
                <h1 className="text-xl sm:text-2xl font-black text-white">Mapa Interactivo</h1>
                <p className="text-xs text-slate-400">
                  {mapaModo === 'trabajo' ? 'Vista de tus entregas del día' : 'Tus viajes libres de inDrive (trazados GPS y entregas)'}
                </p>
                {/* FASE C: toggle Trabajo / 🏍️ Libre — el mapa de inDrive
                    vive acá adentro, no más como pestaña propia */}
                <div className="mt-3 inline-flex rounded-xl border border-slate-700 bg-slate-900/70 p-1">
                  <button
                    onClick={() => setMapaModo('trabajo')}
                    className={`rounded-lg px-3 py-1.5 text-[11px] font-black transition-colors ${
                      mapaModo === 'trabajo' ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
                    }`}
                    data-testid="mapa-modo-trabajo"
                  >
                    📦 Trabajo
                  </button>
                  <button
                    onClick={() => setMapaModo('libre')}
                    className={`rounded-lg px-3 py-1.5 text-[11px] font-black transition-colors ${
                      mapaModo === 'libre' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
                    }`}
                    data-testid="mapa-modo-libre"
                  >
                    🏍️ inDrive (libre)
                  </button>
                </div>
              </div>
              {mapaModo === 'trabajo' ? (
                <LiveMap
                  orders={orders}
                  riderName={profile?.nombre || user?.displayName || 'Rider'}
                  onOpenWhatsApp={(phone, name) => handleOpenWhatsAppModal(phone, name)}
                  onNavigateTab={setActiveTab}
                />
              ) : (
                <PanelMapaDT />
              )}
            </div>
          )}

          {activeTab === 'motorizados' && (
            <MotorizadosView orders={orders} onShowToast={showToast} />
          )}

          {/* Fase 3.1: 🤖 Chat de Baileys estilo WhatsApp Web — todo lo que el
              robot envía y recibe (chats, broadcasts, pedidos de ubicación).
              Fase 3.3: fotos de perfil reales, notas de voz, botones rápidos,
              fijar/borrar chat, fondos y el Grupo MATE de trabajo.
              Fase 3.17: abre un chat puntual desde la campanita / aviso flotante. */}
          {activeTab === 'whatsapp' && (
            <ChatBaileysView
              onShowToast={showToast}
              abrirChatTel={chatPendiente?.canal === 'baileys' ? chatPendiente.tel : undefined}
              onAbrirChatConsumido={() => setChatPendiente(null)}
              onActiveChatChange={(tel) =>
                setChatActivoPorCanal((prev) => ({ ...prev, baileys: tel }))
              }
            />
          )}

          {/* Fase 3.15: 💬 RiderChat OFICIAL acoplado al panel — la app
              RiderChat V2 completa (lista, chat, plantillas aprobadas de
              Meta, broadcast a la ruta) corriendo con la MISMA credencial
              de ⚙️ Configuración → WhatsApp Oficial. Sin credencial arranca
              en MODO DEMO (envíos simulados).
              Fase 3.17: abre un chat puntual desde la campanita / aviso
              flotante + fotos de perfil reales de clientes_registrados. */}
          {activeTab === 'chatapi' && (
            <RiderChatView
              onShowToast={showToast}
              clientes={clientes}
              onUnreadChange={setRiderChatNoLeidos}
              abrirChatTel={chatPendiente?.canal === 'meta' ? chatPendiente.tel : undefined}
              onAbrirChatConsumido={() => setChatPendiente(null)}
              onActiveChatChange={(tel) =>
                setChatActivoPorCanal((prev) => ({ ...prev, meta: tel }))
              }
            />
          )}

          {/* Fase 4.1: 📱 WhatsApp PERSONAL — el celular 2 (bot-personal)
              en el panel: chats, grupos, llamadas, archivos, etiquetas
              (familia/amigos/pareja), archivados, restringidos, QR de
              re-vinculación y respuestas rápidas (motor AUTO apagado).
              Respuestas 100% manuales con tu número personal. */}
          {activeTab === 'whatsappPersonal' && (
            <WhatsAppPersonalView onShowToast={showToast} />
          )}

          {/* Fase 3.3: 🛍️ Catálogo (mudanza de ClienteTrack) — productos con
              foto/ofertas, identidad de tienda, envío por el bot y exportación
              del catálogo completo como imagen. */}
          {activeTab === 'catalogo' && <CatalogoView onShowToast={showToast} />}

          {/* Fase 3.2: 🧰 Centro del Bot (mudanza de ClienteTrack) —
              Plantillas del bot + Automatizaciones (maestro, IA, horario,
              silenciados, palabras de enojo, registro) en una vista con tabs.
              Fase 3.4: UN solo ítem de menú — antes había 2 entradas
              (Plantillas del Bot / Automatizaciones) que abrían esta misma
              vista y se sentían como un clon; ahora las pestañas internas
              hacen el cambio */}
          {activeTab === 'plantillas' && (
            <BotControlView onShowToast={showToast} />
          )}

          {/* Fase 2.5: 📢 Broadcast masivo con el bot (delay anti-ban) */}
          {activeTab === 'broadcast' && <BroadcastView onShowToast={showToast} />}

          {/* Fase 2.5: 📖 Historial de rutas cerradas */}
          {activeTab === 'historial' && <HistorialView onShowToast={showToast} />}

          {/* Fase 2.5: 💾 Backups en la nube */}
          {activeTab === 'backups' && <BackupsView onShowToast={showToast} />}

          {/* Fase 2.16: 📊 Estadísticas estilo Circuit (datos reales del historial) */}
          {activeTab === 'stats' && (
            <>
              <EstadisticasView onShowToast={showToast} />
              {/* FASE C: las stats de tus viajes LIBRES viven acá, al
                  final de las del trabajo — zonas, horas de oro, precio
                  piso, todo el análisis inDrive */}
              <div className="mt-6">
                <div className="mb-3 flex items-center gap-2">
                  <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-[11px] font-black text-emerald-300">
                    🏍️ inDrive (libre)
                  </span>
                  <span className="text-[11px] text-slate-500">— separado del trabajo</span>
                </div>
                <PanelStatsDT />
              </div>
            </>
          )}

          {/* 💰 FASE AC: Contabilidad — inDrive + empresa (pago por pedido),
              semanas de lunes a sábado, meta y "en mano" de verdad */}
          {activeTab === 'contabilidad' && <PanelContabilidadDT />}

          {/* Fase 2.16: 📸 Galería de evidencias (hoy + histórico) */}
          {activeTab === 'galeria' && <GaleriaView onShowToast={showToast} />}

          {activeTab === 'estadisticas' && (
            <>
              <ResumenView />
              {/* FASE C: lo que ganaste en LIBRE hoy/semana/mes, junto al
                  resumen del trabajo — pedido a gritos 🏍️ */}
              <div className="mt-4">
                <ResumenLibreCard onIrAViajes={() => setActiveTab('drivertrack')} />
              </div>
            </>
          )}

          {activeTab === 'configuracion' && <SettingsView onShowToast={showToast} onNavigateTab={(t) => setActiveTab(t as NavigationTab)} />}
          {activeTab === 'medios' && <MediosView />}

          {activeTab === 'perfil' && <ProfileView />}
          </Suspense>
          </VistaBoundary>

          {/* ═══ FASE A: 🏍️ DRIVERTRACK (inDrive) — keep-alive ═══
              Vive FUERA del VistaBoundary key={activeTab} (ese
              remonta todo al cambiar de pestaña y mataría la
              grabación GPS en curso). Boundary propio, key fija.
              Oculto con display:none al salir de la sección —
              React lo deja MONTADO (estados, watch GPS, wake lock
              y audio siguen vivos). */}
          {dtMontada && (
            <VistaBoundary key="drivertrack-keepalive" nombre="Viajes inDrive">
              <div className={activeTab === 'drivertrack' ? '' : 'hidden'}>
                {/* 🚀 FASE AB-2: Suspense dentro del keep-alive — el
                    trozo llega la primera vez y la vista queda montada
                    igual que siempre (GPS vivo, sin remount) */}
                <Suspense fallback={<CargandoVista nombre="Viajes inDrive" />}>
                <DriverTrackView
                  activa={activeTab === 'drivertrack'}
                  pagoTrabajoHoy={cfgPago.activo ? pagoTrabajoHoy : null}
                  onIrAYape={() => setActiveTab('yape')}
                  onIrAAjustes={() => setActiveTab('configuracion')}
                />
                </Suspense>
              </div>
            </VistaBoundary>
          )}
        </main>
      </div>

      {/* Toast Notifications Overlay */}
      <ToastContainer toasts={toasts} onDismiss={handleDismissToast} />

      {/* 🔔 Fase 3.17: avisos flotantes de chat — "te escribieron" con
          botón Ver chat, funciona desde CUALQUIER pestaña */}
      <AvisoChatToast
        avisos={avisosFlotantes}
        onVer={(aviso) => {
          handleVerAvisoChat(aviso.canal, aviso.tel);
          setAvisosFlotantes((prev) => prev.filter((a) => a.id !== aviso.id));
        }}
        onCerrar={(id) => setAvisosFlotantes((prev) => prev.filter((a) => a.id !== id))}
      />

      {/* ⏱️ Nota: el cronómetro de ruta vive en Mi Ruta (CronometroRuta
          Fase 2.2) — integrado arriba de la lista de clientes, con
          aviso silencioso al bot y voz al iniciar. Sin pill flotante. */}

      {/* 🛣️ Fase 3.35: motor del odómetro GPS — invisible, 1 mount:
          abre el watch de posición SOLO con el cronómetro de ruta
          activo y guarda los km en usuarios/{uid}.odometro. */}
      <MotorOdometro uid={user?.uid} />

      {/* 🔧 Fase 3.36: motor de mantenimiento — invisible, 1 mount:
          arranca el store de mantenimientos y avisa con toast
          cuando algo VENCE (1 aviso por ítem por día). */}
      <MotorMantenimiento uid={user?.uid} onShowToast={showToast} />

      {/* 🏍️ F3.40: MODO MOTO — overlay de conducción (botones
          gigantes, alto contraste). Solo se monta cuando está
          activo: sus listeners de ruta viven únicamente mientras
          conduces. Se activa/sale con el 🏍️ del header o el botón
          del hero en Seguimiento de ruta. */}
      {modoMoto && (
        <ModoMotoOverlay
          uid={user?.uid}
          riderName={riderName}
          onCerrar={toggleModoMoto}
          onShowToast={showToast}
        />
      )}

      {/* 🎭 Picker de avatar (desde el header) */}
      <AvatarPicker
        isOpen={avatarPickerOpen}
        onClose={() => setAvatarPickerOpen(false)}
        avatarActual={avatarEfectivo}
        onSeleccionar={handleSeleccionarAvatar}
        onShowToast={showToast}
      />

      {/* WhatsApp Message Modal */}
      <WhatsAppModal
        isOpen={whatsAppModalOpen}
        onClose={() => setWhatsAppModalOpen(false)}
        defaultPhone={whatsAppModalDefault.phone}
        defaultName={whatsAppModalDefault.name}
        onSendMessage={handleSendWhatsAppMessage}
      />

      {/* New Order Creation Modal */}
      <NewOrderModal
        isOpen={newOrderModalOpen}
        onClose={() => setNewOrderModalOpen(false)}
        onCreateOrder={handleCreateOrder}
      />

      {/* 🎨 F3.51 — ESTUDIO DE TEMAS: presets, modo claro/oscuro/auto,
          acento, tipografía, tamaño de letra, fondo y redondeo.
          Se abre desde el botón 🎨 del header. Todo se aplica en vivo. */}
      <ThemeStudioModal
        isOpen={estudioAbierto}
        onClose={() => setEstudioAbierto(false)}
        onShowToast={showToast}
      />

      {/* 🎵 Fase 3.11: mini-reproductor global (radio/Spotify/YouTube) —
          acompaña en todas las pestañas; grande cuando estás en Medios */}
      <MiniPlayerReproductor mediosVisible={activeTab === 'medios'} />
    </div>
    </MediosProvider>
  );
}
