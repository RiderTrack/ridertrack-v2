// ═══════════════════════════════════════════════════════════
// 🧭 MODO SUPERVIVENCIA RIDER — FASE SV (v0.12.0)
// ───────────────────────────────────────────────────────────
// TU GUÍA PERSONAL DE RUTA: los lugares que te salvan el día
// recorriendo Lima — baños, comida barata, mecánicos, llanterías,
// descanso con sombra y las categorías que quieras agregar.
//
//   • Mapa en vivo (Leaflet, mismo motor del respaldo sin
//     Google) con un pin por categoría (emoji + color) y tu
//     posición GPS. Tocás el mapa → guardás un lugar ahí.
//   • 🚻 BAÑO URGENTE: el baño guardado MÁS CERCANO + Cómo llegar.
//   • Lista que funciona SIN INTERNET: distancias reales
//     (Haversine contra tu GPS), orden por cercanía, filtros por
//     categoría y búsqueda.
//   • Cada lugar con calificación ★, precio (S/), horario, nota
//     y distrito (detectado solo).
//   • Categorías propias (nombre + emoji + color).
//   • Respaldo: exportar/importar JSON.
//
// PRIVACIDAD: TODO vive solo en este teléfono (localStorage
// `rt_supervivencia_{uid}`) — nada sube a Firestore ni sale del
// dispositivo. Mismo patrón de siempre: evento
// 'rt-supervivencia-cambio' sincroniza todas las vistas.
// ═══════════════════════════════════════════════════════════

import React, { useState, useEffect, useMemo, useRef } from 'react';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  MapPin,
  Crosshair,
  Loader2,
  RefreshCw,
  LocateFixed,
  Plus,
  Trash2,
  Pencil,
  Download,
  Upload,
  Tag as TagIcon,
  Star,
  Search as SearchIcon,
  X,
  ArrowUpDown,
  Toilet as ToiletIcon,
} from 'lucide-react';
import {
  Coordenadas,
  vigilarPosicion,
  obtenerPosicionActual,
  geocodificarInversa,
  buscarDirecciones,
  resolverDireccionElegida,
  DireccionSugerida,
} from '../services/geocoding';
import { getEstiloMapa, tilesDeEstilo, EstiloMapa } from '../services/mapStyle';
import { getAppNavegacion, urlNavegacionGoogle, urlNavegacionWaze } from '../services/navegacion';
import { descargarArchivo } from '../utils/descargaArchivo';
import { NavegarButton } from './NavegarButton';
import { Modal } from './ui';
import {
  useSupervivencia,
  generarRespaldo,
  esRespaldoValido,
  importarRespaldo,
  distanciaMetros,
  formatearDistancia,
  estrellasDe,
  LugarSupervivencia,
  CategoriaSupervivencia,
  LugarConDistancia,
  CostoLugar,
} from '../utils/supervivenciaCore';
import {
  BANOS_PUBLICOS_OSM,
  BanoPublicoOSM,
  CONTEO_COSTO,
  ATRIBUCION_OSM,
  banoPublicoMasCercano,
  CostoBano,
} from '../data/banosPublicos';

interface SupervivenciaViewProps {
  uid?: string | null;
  onShowToast?: (title: string, desc?: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

/** Resultado de «🚻 Baño urgente»: tu baño guardado o uno
 *  público de la base OSM — el más cercano de los dos gana. */
type Urgente =
  | { tipo: 'mio'; ld: LugarConDistancia }
  | { tipo: 'publico'; bano: BanoPublicoOSM; distM: number };

type ToastFn = NonNullable<SupervivenciaViewProps['onShowToast']>;

/** Escapa texto para el HTML del popup (seguridad, como LeafletLiveMap) */
function esc(texto: string | undefined | null): string {
  return String(texto ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Paleta de colores para categorías propias */
const PALETA_COLORES = [
  '#f43f5e', '#fb923c', '#f59e0b', '#84cc16', '#10b981',
  '#06b6d4', '#3b82f6', '#6366f1', '#8b5cf6', '#d946ef',
];

/** Emojis sugeridos para categorías propias */
const EMOJIS_SUGERIDOS = [
  '🚻', '🍽️', '🔧', '🛞', '🌳', '🔌', '💧', '⛽', '⛽', '☕',
  '⛽', '🏪', '🏥', '💊', '🛡️', '⚠️', '📱', '🏦', '🅿️', '🚿',
  '🧰', '🧽', '🧺', '🍖', '🍜', '🍚', '🥤', '🍺', '🎵', '⚽',
];

// ── FASE BQ (v0.14.0): la tarifa del baño, estilo Flush ──

/** Color del puntito en el mapa según la tarifa */
const COLOR_COSTO: Record<CostoBano | CostoLugar, string> = {
  gratis: '#22c55e', // 🟢 verde — entra gratis
  pago: '#ef4444', // 🔴 rojo — se paga
  clientes: '#f59e0b', // 🟠 naranja — clientes de un local
  desconocido: '#94a3b8', // ⚪ gris — sin dato
};

/** Chip corto de tarifa */
const ETIQUETA_COSTO: Record<CostoBano | CostoLugar, string> = {
  gratis: 'Gratis',
  pago: 'Con pago',
  clientes: 'Para clientes',
  desconocido: 'Sin dato',
};

/** Color clarito para el BRILLO de la burbujita (arriba-izquierda) */
const COLOR_COSTO_CLARO: Record<CostoBano, string> = {
  gratis: '#86efac', // 🟢 brillo verde claro
  pago: '#fca5a5', // 🔴 brillo rojo claro
  clientes: '#fcd34d', // 🟠 brillo naranja claro
  desconocido: '#cbd5e1', // ⚪ brillo gris claro
};

/**
 * 🫧 (v0.14.2) Burbujita estilo Flush para cada baño público del
 * mapa: degradado radial con brillo arriba-izquierda, anillo
 * blanco y sombrita de «flotando». Con `conIcono` (zoom cerca)
 * lleva el 🚻 adentro; alejado baja a un puntito liviano para
 * que el mapa siga volando con los 1.117 baños en pantalla.
 */
const iconoBurbujaBano = (costo: CostoBano, conIcono: boolean): L.DivIcon => {
  const color = COLOR_COSTO[costo];
  if (!conIcono) {
    return L.divIcon({
      className: '',
      html: `<div style="width:12px;height:12px;border-radius:50%;background:${color};border:1.5px solid #fff;box-shadow:0 1px 3px rgba(15,23,42,.45)"></div>`,
      iconSize: [12, 12],
      iconAnchor: [6, 6],
      popupAnchor: [0, -8],
    });
  }
  const tam = 30;
  return L.divIcon({
    className: '',
    html:
      `<div style="position:relative;width:${tam}px;height:${tam}px;border-radius:50%;` +
      `background:radial-gradient(circle at 32% 26%, ${COLOR_COSTO_CLARO[costo]} 0%, ${color} 58%);` +
      `border:2.5px solid #fff;box-shadow:0 3px 9px rgba(15,23,42,.45), inset 0 -3px 5px rgba(0,0,0,.16);` +
      `display:flex;align-items:center;justify-content:center;font-size:15px;line-height:1;user-select:none">` +
      `<span style="position:absolute;top:3.5px;left:5.5px;width:7px;height:4.5px;border-radius:50%;` +
      `background:rgba(255,255,255,.8);transform:rotate(-24deg);filter:blur(.4px)"></span>` +
      `<span style="position:relative">🚻</span></div>`,
    iconSize: [tam, tam],
    iconAnchor: [tam / 2, tam / 2],
    popupAnchor: [0, -(tam / 2 + 6)],
  });
};

/**
 * ⚡ (v0.14.3) Una burbujita de baño público LISTA para el mapa:
 * icono + tooltip + popup con Google/Waze y «Guardar en mi guía».
 * Se crea SOLO cuando el baño entra en la vista (culling) — ya
 * no se crean las 1.117 de una sola vez.
 */
const crearMarkerBano = (
  b: BanoPublicoOSM,
  conBurbuja: boolean,
  prefNav: ReturnType<typeof getAppNavegacion>
): L.Marker => {
  const m = L.marker([b.lat, b.lng], {
    icon: iconoBurbujaBano(b.costo, conBurbuja),
    zIndexOffset: -400, // debajo de TUS lugares y de tu posición
    keyboard: false, // 1.117 burbujas: que no roben el foco del teclado
  }).bindTooltip(
    `🚻 ${b.nombre || 'Baño público'} · ${ETIQUETA_COSTO[b.costo]}`,
    { className: 'rtmap-tooltip', direction: 'top', offset: [0, conBurbuja ? -17 : -9] }
  );

  const btnGoogle = `<a href="${urlNavegacionGoogle(b.lat, b.lng)}" target="_blank" rel="noopener" style="text-decoration:none;background:#2563eb;color:#fff;padding:5px 9px;border-radius:8px;font-size:11px;font-weight:700">🛵 Google</a>`;
  const btnWaze = `<a href="${urlNavegacionWaze(b.lat, b.lng)}" target="_blank" rel="noopener" style="text-decoration:none;background:#06b6d4;color:#fff;padding:5px 9px;border-radius:8px;font-size:11px;font-weight:700">🚗 Waze</a>`;
  const navLinks = prefNav === 'google' ? btnGoogle : prefNav === 'waze' ? btnWaze : btnGoogle + btnWaze;

  const popup =
    `<div style="min-width:200px">` +
    `<div style="font-weight:800;font-size:13px;margin-bottom:2px">🚻 ${esc(b.nombre || 'Baño público')}</div>` +
    `<div style="opacity:0.8;font-size:11px;margin-bottom:6px">` +
    `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${COLOR_COSTO[b.costo]};border:1px solid #fff6;margin-right:4px;vertical-align:middle"></span>` +
    `${ETIQUETA_COSTO[b.costo]}${b.horario ? ` · 🕒 ${esc(b.horario)}` : ''}` +
    `</div>` +
    `<div style="opacity:0.7;font-size:11px;margin-bottom:6px">Baño de la base pública — confirmá al llegar 📍</div>` +
    `<div style="display:flex;flex-wrap:wrap;gap:6px">${navLinks}</div>` +
    `<button data-rt-guardar-seed="${b.idx}" style="margin-top:8px;width:100%;background:#059669;color:#fff;border:none;padding:6px 10px;border-radius:8px;font-size:11.5px;font-weight:700;cursor:pointer">💾 Guardar en mi guía (le ponés tu nota)</button>` +
    `<div style="opacity:0.45;font-size:8.5px;margin-top:7px">${ATRIBUCION_OSM}</div>` +
    `</div>`;
  m.bindPopup(popup, { className: 'rtmap-popup', closeButton: true });
  return m;
};

/** Clave del toggle «ver baños públicos» (preferencia local, no sensible) */
const CLAVE_BANOS_PUBLICOS = 'rt_sv_banos_publicos_v1';

// ═══════════════════════════════════════════════════════════
// MODAL GUARDAR / EDITAR LUGAR
// ═══════════════════════════════════════════════════════════

interface DatosModalLugar {
  /** posición INICIAL del pin (toque del mapa, GPS o lugar a editar) — adentro se puede mover buscando la dirección */
  lat: number;
  lng: number;
  /** lugar a editar (null = crear uno nuevo) */
  lugar?: LugarSupervivencia;
}

interface ModalLugarProps {
  datos: DatosModalLugar;
  categorias: CategoriaSupervivencia[];
  miPosicion: Coordenadas | null;
  onClose: () => void;
  onGuardar: (l: {
    /** pin FINAL del modal — el que se movió si buscaste la dirección (🩹 28-dic: antes se guardaba el de apertura) */
    lat: number;
    lng: number;
    nombre: string;
    categoriaId: string;
    nota: string;
    precio?: number;
    calificacion: number;
    horario: string;
    distrito?: string;
    costo?: CostoLugar;
  }) => void;
  onShowToast?: ToastFn;
}

const ModalLugar: React.FC<ModalLugarProps> = ({
  datos,
  categorias,
  miPosicion,
  onClose,
  onGuardar,
  onShowToast,
}) => {
  const editando = !!datos.lugar;
  const [nombre, setNombre] = useState(datos.lugar?.nombre || '');
  const [categoriaId, setCategoriaId] = useState(datos.lugar?.categoriaId || categorias[0]?.id || 'bano');
  const [nota, setNota] = useState(datos.lugar?.nota || '');
  const [precio, setPrecio] = useState<string>(datos.lugar?.precio != null ? String(datos.lugar.precio) : '');
  const [horario, setHorario] = useState(datos.lugar?.horario || '');
  const [calificacion, setCalificacion] = useState(datos.lugar?.calificacion || 0);
  const [distrito, setDistrito] = useState(datos.lugar?.distrito || '');
  // 🚻 FASE BQ: tarifa del lugar (gratis / con pago / para clientes)
  const [costo, setCosto] = useState<CostoLugar>(datos.lugar?.costo || 'desconocido');

  // ── pin ACTUAL del modal (se mueve buscando la dirección o con
  //    «Mi ubicación GPS»). 🩹 ARREGLO 28-dic: antes este pin movido
  //    se PERDÍA al guardar — el lugar quedaba en la posición de
  //    apertura (la del GPS) aunque buscaras la dirección real.
  //    Ahora el pin final es el que se guarda. ──
  const [coords, setCoords] = useState({ lat: datos.lat, lng: datos.lng });

  // ── dirección legible del pin (inversa, no bloquea). Sigue al
  //    pin: si lo movés, cambia la dirección. La dirección que
  //    ELEGISTE al buscar gana — el GPS ya no la pisa. ──
  const [dirResuelta, setDirResuelta] = useState<string>('');
  const [dirConocida, setDirConocida] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    if (dirConocida) {
      setDirResuelta(dirConocida);
      return () => {
        vivo = false;
      };
    }
    setDirResuelta('Resolviendo dirección…');
    geocodificarInversa(coords.lat, coords.lng).then((r) => {
      if (!vivo) return;
      if (r?.distrito && !distrito) setDistrito(r.distrito);
      setDirResuelta(r?.direccion || `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`);
    });
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coords.lat, coords.lng, dirConocida]);

  // ── buscar por dirección (para mover el pin a otro lado) ──
  const [buscando, setBuscando] = useState(false);
  const [busquedaDir, setBusquedaDir] = useState('');
  const [sugerencias, setSugerencias] = useState<DireccionSugerida[]>([]);

  useEffect(() => {
    let vivo = true;
    const t = setTimeout(async () => {
      const texto = busquedaDir.trim();
      if (texto.length < 3) {
        setSugerencias([]);
        return;
      }
      setBuscando(true);
      const res = await buscarDirecciones(texto, 5);
      if (!vivo) return;
      setSugerencias(res);
      setBuscando(false);
    }, 450);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [busquedaDir]);

  const elegirSugerencia = async (s: DireccionSugerida) => {
    onShowToast?.('Ubicando…', s.etiqueta, 'info');
    const d = await resolverDireccionElegida(s);
    if (d) {
      setCoords({ lat: d.lat, lng: d.lng });
      setDirConocida(d.direccion); // 🩹 la dirección que elegiste se queda — el GPS no la pisa
      if (d.distrito) setDistrito(d.distrito);
      setBusquedaDir('');
      setSugerencias([]);
      onShowToast?.('📍 Pín movido', d.direccion, 'success');
    } else {
      onShowToast?.('No se pudo ubicar', 'Probá escribir la dirección de otra forma', 'warning');
    }
  };

  const usarMiUbicacion = () => {
    if (miPosicion) {
      setCoords({ lat: miPosicion.lat, lng: miPosicion.lng });
      setDirConocida(null); // vuelve a resolver la dirección del punto GPS
      onShowToast?.('📍 Usando tu ubicación GPS', 'Moví el pin a donde estás', 'success');
      return;
    }
    onShowToast?.('Sin GPS todavía', 'Esperá el puntito azul o buscá por dirección', 'warning');
  };

  const guardar = () => {
    if (!nombre.trim()) {
      onShowToast?.('Falta el nombre', 'Ponéle algo tipo «Grifo Los Hermanos»', 'warning');
      return;
    }
    const precioNum = parseFloat(precio.replace(',', '.'));
    onGuardar({
      // 🩹 el pin FINAL (buscado o GPS), no la posición de apertura
      lat: coords.lat,
      lng: coords.lng,
      nombre: nombre.trim(),
      categoriaId,
      nota: nota.trim(),
      precio: precio.trim() !== '' && !isNaN(precioNum) ? precioNum : undefined,
      calificacion,
      horario: horario.trim(),
      distrito: distrito.trim() || undefined,
      costo: costo === 'desconocido' ? undefined : costo,
    });
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={editando ? '✏️ Editar lugar' : '📍 Guardar lugar de supervivencia'}
      subtitle={
        editando
          ? 'Cambiá lo que quieras — se guarda al instante'
          : 'Baño, menú barato, mecánico… tu guía de ruta'
      }
      maxWidth="lg"
      footer={
        <>
          <button
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-700/60 text-xs font-bold transition-colors"
          >
            Cancelar
          </button>
          <button
            onClick={guardar}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg transition-all active:scale-95"
          >
            {editando ? '💾 Guardar cambios' : '✅ Guardar lugar'}
          </button>
        </>
      }
    >
      {/* Categoría — chips grandes con emoji */}
      <div>
        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-2">Categoría</p>
        <div className="flex flex-wrap gap-2">
          {categorias.map((c) => {
            const activa = c.id === categoriaId;
            return (
              <button
                key={c.id}
                onClick={() => setCategoriaId(c.id)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-all active:scale-95 ${
                  activa
                    ? 'text-white border-transparent shadow-lg'
                    : 'bg-slate-900/60 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
                style={activa ? { backgroundColor: c.color } : undefined}
              >
                <span className="text-sm">{c.emoji}</span> {c.nombre}
              </button>
            );
          })}
        </div>
      </div>

      {/* Nombre */}
      <div>
        <label className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1.5 block">
          Nombre del lugar
        </label>
        <input
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          placeholder="Ej: Grifo Los Hermanos · Menú de la Doña"
          autoFocus={!editando}
          className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/70 border border-slate-700 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500/60"
        />
      </div>

      {/* Ubicación del pin */}
      <div className="rounded-xl border border-slate-700 bg-slate-900/50 p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Ubicación del pin</p>
          <button
            onClick={usarMiUbicacion}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-600/20 border border-blue-500/40 text-blue-300 text-[11px] font-bold hover:bg-blue-600/30 transition-colors"
          >
            <Crosshair className="w-3 h-3" /> Mi ubicación GPS
          </button>
        </div>
        <p className="text-[11px] text-slate-400 leading-snug">{dirResuelta || '…'}</p>
        <p className="text-[10px] text-slate-500 font-mono">
          {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
        </p>

        {/* Buscar por dirección */}
        <div className="relative">
          <div className="flex items-center gap-2">
            <SearchIcon className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <input
              value={busquedaDir}
              onChange={(e) => setBusquedaDir(e.target.value)}
              placeholder="¿No estás ahí ahora? Buscá la dirección y muevo el pin…"
              className="w-full px-3 py-2 rounded-lg bg-slate-900/70 border border-slate-700 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500/60"
            />
            {buscando && <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin shrink-0" />}
          </div>
          {sugerencias.length > 0 && (
            <div className="absolute z-20 mt-1.5 w-full rounded-xl bg-slate-800 border border-slate-700 shadow-2xl overflow-hidden">
              {sugerencias.map((s, i) => (
                <button
                  key={`${s.lat}-${s.lng}-${i}`}
                  onClick={() => elegirSugerencia(s)}
                  className="w-full text-left px-3 py-2.5 hover:bg-emerald-600/20 transition-colors border-b border-slate-700/50 last:border-0"
                >
                  <p className="text-xs font-bold text-white truncate">{s.etiqueta}</p>
                  <p className="text-[10px] text-slate-400 truncate">{s.detalle}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Detalles: precio + horario */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1.5 block">
            Precio (S/)
          </label>
          <input
            value={precio}
            onChange={(e) => setPrecio(e.target.value)}
            inputMode="decimal"
            placeholder="0.50 (opcional)"
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/70 border border-slate-700 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500/60"
          />
        </div>
        <div>
          <label className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1.5 block">
            Horario
          </label>
          <input
            value={horario}
            onChange={(e) => setHorario(e.target.value)}
            placeholder="L-S 8am-10pm (opcional)"
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/70 border border-slate-700 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500/60"
          />
        </div>
      </div>

      {/* 🚻 FASE BQ: ¿cuánto cuesta? — chips de tarifa */}
      <div>
        <label className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1.5 block">
          ¿Cuánto cuesta usarlo? (baños y más)
        </label>
        <div className="flex flex-wrap gap-2">
          {(['gratis', 'pago', 'clientes', 'desconocido'] as CostoLugar[]).map((c) => {
            const activa = costo === c;
            return (
              <button
                key={c}
                onClick={() => setCosto(c)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-all active:scale-95 ${
                  activa
                    ? 'text-white border-transparent shadow-lg'
                    : 'bg-slate-900/60 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
                style={activa ? { backgroundColor: COLOR_COSTO[c] } : undefined}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full border border-white/60"
                  style={{ backgroundColor: COLOR_COSTO[c], opacity: activa ? 1 : 0.6 }}
                />
                {ETIQUETA_COSTO[c]}
              </button>
            );
          })}
        </div>
      </div>

      {/* Calificación */}
      <div>
        <label className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1.5 block">
          Tu calificación
        </label>
        <div className="flex items-center gap-1.5">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              onClick={() => setCalificacion(calificacion === n ? 0 : n)}
              className={`text-2xl transition-transform active:scale-90 ${
                n <= calificacion ? 'text-amber-400' : 'text-slate-700 hover:text-slate-500'
              }`}
              title={n <= calificacion ? `${n} estrellas` : `Dar ${n} estrellas`}
            >
              ★
            </button>
          ))}
          <span className="ml-2 text-xs text-slate-500">
            {calificacion > 0 ? estrellasDe(calificacion) : 'tocá las estrellas (opcional)'}
          </span>
        </div>
      </div>

      {/* Nota */}
      <div>
        <label className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1.5 block">
          Nota
        </label>
        <textarea
          value={nota}
          onChange={(e) => setNota(e.target.value)}
          rows={2}
          placeholder="Ej: pide clave en caja · menú criocio S/ 8 · cierra temprano sábados"
          className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/70 border border-slate-700 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500/60 resize-none"
        />
      </div>
    </Modal>
  );
};

// ═══════════════════════════════════════════════════════════
// MODAL GESTIÓN DE CATEGORÍAS
// ═══════════════════════════════════════════════════════════

interface ModalCategoriasProps {
  categorias: CategoriaSupervivencia[];
  lugares: LugarSupervivencia[];
  onAgregar: (nombre: string, emoji: string, color: string) => boolean;
  onEliminar: (id: string) => boolean;
  onClose: () => void;
  onShowToast?: ToastFn;
}

const ModalCategorias: React.FC<ModalCategoriasProps> = ({
  categorias,
  lugares,
  onAgregar,
  onEliminar,
  onClose,
  onShowToast,
}) => {
  const [nuevoNombre, setNuevoNombre] = useState('');
  const [nuevoEmoji, setNuevoEmoji] = useState('📍');
  const [nuevoColor, setNuevoColor] = useState(PALETA_COLORES[0]);

  const usos = (id: string) => lugares.filter((l) => l.categoriaId === id).length;

  const crear = () => {
    if (!nuevoNombre.trim()) {
      onShowToast?.('Falta el nombre', 'Ej: «Zona de riesgo», «Cajero», «Estación de servicio»…', 'warning');
      return;
    }
    const okc = onAgregar(nuevoNombre.trim(), nuevoEmoji, nuevoColor);
    if (okc) {
      setNuevoNombre('');
      onShowToast?.('🏷️ Categoría creada', 'Ya la ves al guardar lugares', 'success');
    }
  };

  const quitar = (c: CategoriaSupervivencia) => {
    const enUso = usos(c.id);
    if (enUso > 0) {
      onShowToast?.(
        'No se puede borrar',
        `Tiene ${enUso} ${enUso === 1 ? 'lugar guardado' : 'lugares guardados'} — borralos o cambialos de categoría primero`,
        'warning'
      );
      return;
    }
    if (onEliminar(c.id)) {
      onShowToast?.('Categoría borrada', c.nombre, 'info');
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="🏷️ Mis categorías"
      subtitle="Borrá las que no uses · creá las tuyas (nombre + emoji + color)"
      maxWidth="lg"
    >
      {/* Lista */}
      <div className="space-y-2">
        {categorias.map((c) => {
          const n = usos(c.id);
          return (
            <div
              key={c.id}
              className="flex items-center gap-3 px-3 py-2.5 rounded-xl bg-slate-900/60 border border-slate-700"
            >
              <span
                className="w-9 h-9 rounded-xl flex items-center justify-center text-lg shrink-0"
                style={{ backgroundColor: `${c.color}33`, border: `1.5px solid ${c.color}` }}
              >
                {c.emoji}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-white truncate">{c.nombre}</p>
                <p className="text-[10px] text-slate-500">
                  {n} {n === 1 ? 'lugar' : 'lugares'} · {c.personalizada ? 'tuya' : 'de fábrica'}
                </p>
              </div>
              <button
                onClick={() => quitar(c)}
                disabled={n > 0}
                className={`p-2 rounded-xl transition-colors ${
                  n > 0
                    ? 'text-slate-700 cursor-not-allowed'
                    : 'text-red-400 hover:text-red-300 hover:bg-red-500/10'
                }`}
                title={n > 0 ? `Tiene ${n} lugares — no se puede borrar` : 'Borrar categoría'}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Nueva categoría */}
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-3">
        <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-300">
          + Crear categoría propia
        </p>
        <input
          value={nuevoNombre}
          onChange={(e) => setNuevoNombre(e.target.value)}
          placeholder="Nombre: «Zona de riesgo», «Cajero», «Estación»…"
          className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/70 border border-slate-700 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500/60"
        />
        <div>
          <p className="text-[10px] text-slate-500 mb-1.5 font-bold uppercase tracking-wide">Emoji</p>
          <div className="flex flex-wrap gap-1.5">
            {EMOJIS_SUGERIDOS.map((e, i) => (
              <button
                key={`${e}-${i}`}
                onClick={() => setNuevoEmoji(e)}
                className={`w-9 h-9 rounded-lg text-base flex items-center justify-center border transition-all ${
                  nuevoEmoji === e
                    ? 'border-emerald-400 bg-emerald-500/20 scale-110'
                    : 'border-slate-700 bg-slate-900/60 hover:border-slate-500'
                }`}
              >
                {e}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="text-[10px] text-slate-500 mb-1.5 font-bold uppercase tracking-wide">Color del pin</p>
          <div className="flex flex-wrap gap-2">
            {PALETA_COLORES.map((c) => (
              <button
                key={c}
                onClick={() => setNuevoColor(c)}
                className={`w-8 h-8 rounded-full border-2 transition-all ${
                  nuevoColor === c ? 'border-white scale-110' : 'border-transparent'
                }`}
                style={{ backgroundColor: c }}
                title={c}
              />
            ))}
          </div>
        </div>
        <button
          onClick={crear}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg transition-all active:scale-95"
        >
          <Plus className="w-4 h-4" /> Crear categoría
        </button>
      </div>
    </Modal>
  );
};

// ═══════════════════════════════════════════════════════════
// VISTA PRINCIPAL
// ═══════════════════════════════════════════════════════════

export const SupervivenciaView: React.FC<SupervivenciaViewProps> = ({ uid, onShowToast }) => {
  const {
    estado,
    categoriaPorId,
    agregarLugar,
    editarLugar,
    eliminarLugar,
    agregarCategoria,
    eliminarCategoria,
    masCercanoPorCategoria,
  } = useSupervivencia(uid);

  // ── Filtros / orden / búsqueda ───────────────────────────
  const [filtroCategoria, setFiltroCategoria] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const [orden, setOrden] = useState<'cercania' | 'nombre' | 'reciente'>('cercania');

  // ── GPS en vivo (para distancias + mapa + «guardar aquí») ─
  const [miPosicion, setMiPosicion] = useState<Coordenadas | null>(null);
  const [gpsEstado, setGpsEstado] = useState<'buscando' | 'ok' | 'no'>('buscando');
  const [reintentosGPS, setReintentosGPS] = useState(0);

  // ── Modales ──────────────────────────────────────────────
  const [modalLugar, setModalLugar] = useState<DatosModalLugar | null>(null);
  const [catsAbierto, setCatsAbierto] = useState(false);
  const [confirmandoBorrar, setConfirmandoBorrar] = useState<string | null>(null);

  // ── Baño urgente ─────────────────────────────────────────
  const [urgente, setUrgente] = useState<Urgente | null>(null);

  // ── FASE BQ: base de baños públicos (OSM) ──────────────
  /** ver/ocultar los puntitos de la base en el mapa y la lista */
  const [verBanosPublicos, setVerBanosPublicos] = useState<boolean>(() => {
    try {
      return localStorage.getItem(CLAVE_BANOS_PUBLICOS) !== 'off';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(CLAVE_BANOS_PUBLICOS, verBanosPublicos ? 'on' : 'off');
    } catch {
      /* sin storage — solo no persiste */
    }
  }, [verBanosPublicos]);
  /** chips de tarifa: qué puntitos mostrar (verde/rojo/naranja/gris) */
  const [verCosto, setVerCosto] = useState<Record<CostoBano, boolean>>({
    gratis: true,
    pago: true,
    clientes: true,
    desconocido: true,
  });
  const alternarCosto = (c: CostoBano) => setVerCosto((v) => ({ ...v, [c]: !v[c] }));
  /** 🫧 v0.14.2: zoom cerca (≥14) = burbujita con 🚻 · lejos = puntito liviano */
  const [modoBurbuja, setModoBurbuja] = useState(false);

  // ── Mapa Leaflet ─────────────────────────────────────────
  const [estilo, setEstilo] = useState<EstiloMapa>(() => getEstiloMapa());
  const mapDivRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.LayerGroup | null>(null);
  const lugaresLayerRef = useRef<L.LayerGroup | null>(null);
  const banosSeedLayerRef = useRef<L.LayerGroup | null>(null);
  const miPosMarkerRef = useRef<L.Marker | null>(null);
  const claveVistaRef = useRef('');
  const markerRefs = useRef<Record<string, L.Marker>>({});
  /** refs de las burbujitas públicas (para abrir su popup desde la lista) */
  const banosMarkerRefs = useRef<Record<number, L.Marker>>({});
  /** ⚡ v0.14.3: culling — refresca las burbujitas visibles al
   * terminar cada movimiento del mapa (lo llama el moveend) */
  const cullBanosRef = useRef<() => void>(() => undefined);
  /** ⚡ v0.14.3: tarjetita de baño PEDIDA que espera a que el
   * culling dibuje su burbujita (baño fuera de la vista actual) */
  const popupPendienteBanoRef = useRef<number | null>(null);

  // ── Import (input file oculto) ───────────────────────────
  const importInputRef = useRef<HTMLInputElement>(null);

  // ── Lista filtrada + ordenada ────────────────────────────
  const lugaresOrdenados: LugarConDistancia[] = useMemo(() => {
    const t = busqueda.toLowerCase().trim();
    let lista = estado.lugares
      .filter((l) => (filtroCategoria ? l.categoriaId === filtroCategoria : true))
      .filter((l) =>
        t ? `${l.nombre} ${l.nota} ${l.distrito || ''} ${l.horario || ''}`.toLowerCase().includes(t) : true
      );

    if (orden === 'cercania' && miPosicion) {
      lista = [...lista].sort(
        (a, b) =>
          distanciaMetros(miPosicion.lat, miPosicion.lng, a.lat, a.lng) -
          distanciaMetros(miPosicion.lat, miPosicion.lng, b.lat, b.lng)
      );
    } else if (orden === 'nombre') {
      lista = [...lista].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    } else {
      lista = [...lista].sort((a, b) => (b.creadoEn || 0) - (a.creadoEn || 0));
    }
    return lista.map((l) => ({
      lugar: l,
      distM: miPosicion ? distanciaMetros(miPosicion.lat, miPosicion.lng, l.lat, l.lng) : -1,
    }));
  }, [estado.lugares, filtroCategoria, busqueda, orden, miPosicion]);

  const distritos = useMemo(
    () => new Set(estado.lugares.map((l) => l.distrito).filter(Boolean)).size,
    [estado.lugares]
  );

  /** 🚻 FASE BQ: los baños públicos más cercanos (top 8, con GPS) */
  const banosCercanos = useMemo(() => {
    if (!miPosicion) return [];
    return BANOS_PUBLICOS_OSM.filter((b) => verCosto[b.costo])
      .map((b) => ({ bano: b, distM: distanciaMetros(miPosicion.lat, miPosicion.lng, b.lat, b.lng) }))
      .sort((a, b) => a.distM - b.distM)
      .slice(0, 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [miPosicion, verCosto]);

  // ── GPS en vivo (mismo patrón resistente del mapa) ──────
  useEffect(() => {
    setGpsEstado('buscando');
    const detener = vigilarPosicion(
      (c) => {
        setMiPosicion(c);
        setGpsEstado('ok');
      },
      () => setGpsEstado((prev) => (prev === 'ok' ? 'ok' : 'no'))
    );
    return detener;
  }, [reintentosGPS]);

  // ── Inicializar mapa (una sola vez) ─────────────────────
  useEffect(() => {
    if (!mapDivRef.current || mapRef.current) return;
    const map = L.map(mapDivRef.current, {
      center: [-12.046374, -77.042793], // Lima centro
      zoom: 12,
      zoomControl: true,
      attributionControl: true,
    });
    tileRef.current = L.layerGroup();
    const t = tilesDeEstilo(getEstiloMapa());
    L.tileLayer(t.url, { maxZoom: 19, subdomains: (t.subdomains as string) || 'abc', attribution: t.attribution }).addTo(
      tileRef.current
    );
    if (t.refUrl) {
      L.tileLayer(t.refUrl, { maxZoom: 19, subdomains: (t.subdomains as string) || 'abc' }).addTo(tileRef.current);
    }
    tileRef.current.addTo(map);
    lugaresLayerRef.current = L.layerGroup().addTo(map);
    banosSeedLayerRef.current = L.layerGroup().addTo(map); // FASE BQ: burbujitas de baños públicos
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      lugaresLayerRef.current = null;
      banosSeedLayerRef.current = null;
      miPosMarkerRef.current = null;
      markerRefs.current = {};
    };
  }, []);

  // ── Cambiar tiles con el estilo ─────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !tileRef.current) return;
    map.removeLayer(tileRef.current);
    tileRef.current = L.layerGroup();
    const t = tilesDeEstilo(estilo);
    L.tileLayer(t.url, { maxZoom: 19, subdomains: (t.subdomains as string) || 'abc', attribution: t.attribution }).addTo(
      tileRef.current
    );
    if (t.refUrl) {
      L.tileLayer(t.refUrl, { maxZoom: 19, subdomains: (t.subdomains as string) || 'abc' }).addTo(tileRef.current);
    }
    tileRef.current.addTo(map);
    (tileRef.current as unknown as { eachLayer?: (cb: (l: L.Layer) => void) => void }).eachLayer?.((l) =>
      (l as unknown as { bringToBack?: () => void }).bringToBack?.()
    );
  }, [estilo]);

  // ── 🫧 (v0.14.2) Zoom adaptativo: cerca = burbujita, lejos = puntito ──
  // Los baños solo se reconstruyen al CRUZAR el umbral (zoomend),
  // no en cada tic del zoom — así el mapa sigue fluido.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const alZoom = () => setModoBurbuja(map.getZoom() >= 14);
    alZoom();
    map.addEventListener('zoomend', alZoom);
    return () => {
      map.removeEventListener('zoomend', alZoom);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── ⚡ (v0.14.3) Culling: al terminar cada movimiento del mapa
  // (drag, zoom, flyTo) se refrescan las burbujitas visibles —
  // entra lo que se ve, sale lo que no. Diferencial: nada se
  // reconstruye de más.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const alMover = () => cullBanosRef.current();
    map.addEventListener('moveend', alMover);
    return () => {
      map.removeEventListener('moveend', alMover);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── El mapa sigue al TEMA de la app (mismo patrón) ──────
  useEffect(() => {
    const onTema = () => setEstilo(getEstiloMapa());
    window.addEventListener('rt_theme', onTema);
    return () => window.removeEventListener('rt_theme', onTema);
  }, []);

  // ── Tocar el mapa = guardar un lugar AHÍ ────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const onClick = (e: L.LeafletMouseEvent) => {
      setModalLugar({ lat: e.latlng.lat, lng: e.latlng.lng });
    };
    map.on('click', onClick);
    return () => {
      map.off('click', onClick);
    };
  }, []);

  // ── Marcadores de lugares ───────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    const layer = lugaresLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    markerRefs.current = {};

    const visibles = lugaresOrdenados.map((x) => x.lugar);

    for (const l of visibles) {
      const cat = categoriaPorId(l.categoriaId);
      const distTxt = miPosicion ? ` · a ${formatearDistancia(distanciaMetros(miPosicion.lat, miPosicion.lng, l.lat, l.lng))}` : '';
      const html =
        `<div style="position:relative;width:32px;height:32px;">` +
        `<div style="width:32px;height:32px;border-radius:50%;background:${cat.color};` +
        `border:2px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.5);display:flex;align-items:center;` +
        `justify-content:center;font-size:16px;">${cat.emoji}</div></div>`;
      const icon = L.divIcon({ className: '', html, iconSize: [32, 32], iconAnchor: [16, 16], popupAnchor: [0, -14] });

      const prefNav = getAppNavegacion();
      const btnGoogle = `<a href="${urlNavegacionGoogle(l.lat, l.lng)}" target="_blank" rel="noopener" style="text-decoration:none;background:#2563eb;color:#fff;padding:5px 9px;border-radius:8px;font-size:11px;font-weight:700">🛵 Google</a>`;
      const btnWaze = `<a href="${urlNavegacionWaze(l.lat, l.lng)}" target="_blank" rel="noopener" style="text-decoration:none;background:#06b6d4;color:#fff;padding:5px 9px;border-radius:8px;font-size:11px;font-weight:700">🚗 Waze</a>`;
      const navLinks = prefNav === 'google' ? btnGoogle : prefNav === 'waze' ? btnWaze : btnGoogle + btnWaze;

      const popup =
        `<div style="min-width:200px">` +
        `<div style="font-weight:800;font-size:13px;margin-bottom:2px">${cat.emoji} ${esc(l.nombre)}</div>` +
        `<div style="opacity:0.75;font-size:11px;margin-bottom:6px">${esc(cat.nombre)}${l.distrito ? ` · ${esc(l.distrito)}` : ''}${distTxt}</div>` +
        `<div style="font-size:11.5px;line-height:1.6">` +
        (l.calificacion > 0 ? `<div><b>Tu nota:</b> <span style="color:#fbbf24">${estrellasDe(l.calificacion)}</span></div>` : '') +
        (l.precio != null ? `<div><b>Precio:</b> S/ ${l.precio.toFixed(2)}</div>` : '') +
        (l.costo ? `<div><b>Tarifa:</b> <span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${COLOR_COSTO[l.costo]};border:1px solid #fff6;margin-right:4px;vertical-align:middle"></span>${ETIQUETA_COSTO[l.costo]}</div>` : '') +
        (l.horario ? `<div><b>Horario:</b> ${esc(l.horario)}</div>` : '') +
        (l.nota ? `<div style="opacity:0.85">${esc(l.nota)}</div>` : '') +
        `</div>` +
        `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">${navLinks}</div>` +
        `</div>`;

      const m = L.marker([l.lat, l.lng], { icon }).bindPopup(popup, { className: 'rtmap-popup', closeButton: true });
      markerRefs.current[l.id] = m;
      m.addTo(layer);
    }

    // Ajustar vista SOLO cuando cambia el conjunto filtrado (no
    // roba el zoom mientras te movés) — mismo patrón del LiveMap
    const clave = `${visibles.length}-${filtroCategoria || 'todos'}`;
    if (clave !== claveVistaRef.current) {
      claveVistaRef.current = clave;
      if (visibles.length > 0) {
        const bounds = L.latLngBounds(visibles.map((l) => [l.lat, l.lng] as [number, number]));
        if (miPosicion) bounds.extend([miPosicion.lat, miPosicion.lng]);
        map.fitBounds(bounds, { padding: [40, 40] });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lugaresOrdenados, miPosicion, filtroCategoria]);

  // ── FASE BQ (v0.14.0): burbujitas de BAÑOS PÚBLICOS en el mapa ──
  // La base OSM es solo lectura: burbujitas de color según tarifa
  // (🟢 gratis · 🔴 con pago · 🟠 clientes · ⚪ sin dato), con popup
  // para navegar o guardar en TU guía. No depende de la lista
  // del usuario ni de fitBounds: siempre a la vista.
  useEffect(() => {
    const layer = banosSeedLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    banosMarkerRefs.current = {};
    if (!verBanosPublicos) {
      cullBanosRef.current = () => undefined;
      return;
    }

    const prefNav = getAppNavegacion();
    /** burbujitas dibujadas ahora (idx → marker) — solo la vista */
    const dibujadas = new Map<number, L.Marker>();

    /** ⚡ (v0.14.3) SOLO LO VISIBLE: dibuja las burbujitas que caen
     * dentro de la vista (más un margen) y saca las que salieron.
     * Diferencial — las 1.117 de la base NUNCA viven todas juntas
     * en el DOM: el mapa queda liviano aunque la base crezca. */
    const cull = () => {
      const map = mapRef.current;
      if (!map) return;
      // vista actual + 35% de margen: lo que está por entrar ya
      // queda dibujado → sin titileo al arrastrar el mapa
      const enVista = map.getBounds().pad(0.35);
      // 1) sacar las que salieron de la vista
      for (const [idx, m] of dibujadas) {
        if (!enVista.contains(m.getLatLng())) {
          layer.removeLayer(m);
          dibujadas.delete(idx);
          if (banosMarkerRefs.current[idx] === m) delete banosMarkerRefs.current[idx];
        }
      }
      // 2) dibujar las que entraron (y pasan el filtro de tarifa)
      for (const b of BANOS_PUBLICOS_OSM) {
        if (!verCosto[b.costo] || dibujadas.has(b.idx)) continue;
        if (!enVista.contains([b.lat, b.lng])) continue;
        const m = crearMarkerBano(b, modoBurbuja, prefNav);
        dibujadas.set(b.idx, m);
        banosMarkerRefs.current[b.idx] = m;
        m.addTo(layer);
      }
      // 3) si pidieron la tarjetita de un baño que recién se
      //    dibuja (Baño urgente / lista), abrirla ahora
      const pend = popupPendienteBanoRef.current;
      if (pend != null) {
        popupPendienteBanoRef.current = null;
        banosMarkerRefs.current[pend]?.openPopup();
      }
    };

    cullBanosRef.current = cull;
    cull(); // dibujar lo visible YA, sin esperar al primer moveend
    // NOTA: sin depender de miPosicion a propósito — así NO se
    // reconstruyen las burbujitas con cada tic del GPS (la
    // distancia vive en la lista y en la tarjeta de urgente).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verBanosPublicos, verCosto, modoBurbuja]);

  // ── Guardar baño público desde el popup (clicks delegados) ──
  // El botón vive en el HTML del popup de Leaflet — un solo
  // listener en el contenedor del mapa lo atiende.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const cont = map.getContainer();
    const onClick = (ev: Event) => {
      const btn = (ev.target as HTMLElement).closest('[data-rt-guardar-seed]');
      if (!btn) return;
      const idx = Number(btn.getAttribute('data-rt-guardar-seed'));
      const bano = BANOS_PUBLICOS_OSM[idx];
      if (bano) {
        guardarBanoPublico(bano);
        map.closePopup();
      }
    };
    cont.addEventListener('click', onClick);
    return () => cont.removeEventListener('click', onClick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Mi posición en el mapa (puntito azul pulsante) ───────
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !miPosicion) return;
    const html =
      `<div style="position:relative;width:22px;height:22px;">` +
      `<span style="position:absolute;inset:0;border-radius:50%;background:#3b82f6;opacity:0.35;animation:rtmapPing 1.8s ease-out infinite"></span>` +
      `<div style="position:absolute;inset:4px;border-radius:50%;background:#2563eb;border:2.5px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.55)"></div>` +
      `</div>`;
    const icon = L.divIcon({ className: '', html, iconSize: [22, 22], iconAnchor: [11, 11] });
    if (miPosMarkerRef.current) {
      miPosMarkerRef.current.setLatLng([miPosicion.lat, miPosicion.lng]);
      miPosMarkerRef.current.setIcon(icon);
    } else {
      miPosMarkerRef.current = L.marker([miPosicion.lat, miPosicion.lng], { icon, zIndexOffset: 1000 })
        .bindTooltip('Tú', { className: 'rtmap-tooltip', direction: 'top', offset: [0, -12] })
        .addTo(map);
    }
  }, [miPosicion]);

  // ── Acciones ─────────────────────────────────────────────

  const toast = onShowToast || (() => undefined);

  const centrarEnMi = () => {
    if (miPosicion && mapRef.current) {
      mapRef.current.setView([miPosicion.lat, miPosicion.lng], 16, { animate: true });
    } else {
      toast('Sin GPS todavía', 'Activá la ubicación y esperá el puntito azul', 'warning');
    }
  };

  const cambiarEstilo = () => {
    const ord: EstiloMapa[] = ['oscuro', 'claro', 'estandar'];
    const siguiente = ord[(ord.indexOf(estilo) + 1) % ord.length];
    setEstilo(siguiente);
    import('../services/mapStyle').then(({ setEstiloMapa }) => setEstiloMapa(siguiente));
  };

  /** 🚻 Centrar el mapa en un baño público y abrir su tarjetita —
   * con el culling (v0.14.3) su burbujita puede no estar dibujada
   * todavía (solo se dibujan los baños de la vista): el mapa vuela
   * hasta él, el culling la dibuja y la tarjetita se abre sola. */
  const abrirPopupBanoPublico = (b: BanoPublicoOSM) => {
    const map = mapRef.current;
    if (!map) return;
    const ya = banosMarkerRefs.current[b.idx];
    if (ya) {
      map.setView([b.lat, b.lng], 17, { animate: true });
      ya.openPopup();
      return;
    }
    // primero el pedido, DESPUÉS el vuelo: el moveend del setView
    // dispara el culling, que dibuja la burbujita y abre su tarjetita
    popupPendienteBanoRef.current = b.idx;
    map.setView([b.lat, b.lng], 17, { animate: true });
  };

  /** 🚻 BAÑO URGENTE — FASE BQ: ahora mira TU guía Y la base
   *  pública: gana el más cercano de los dos. Sin GPS vivo →
   * fix puntual; sin ninguno → aviso honesto. */
  const buscarBanoUrgente = async () => {
    let pos = miPosicion;
    if (!pos) {
      toast('🚻 Buscando tu GPS…', 'Un segundo, ubicándote', 'info');
      pos = await obtenerPosicionActual(8000);
    }
    if (!pos) {
      toast('Sin GPS', 'No pude ubicarte — activá la ubicación e intentá de nuevo', 'error');
      return;
    }
    // el más cercano de TU guía…
    const mio = masCercanoPorCategoria('bano', pos.lat, pos.lng);
    // …y el más cercano de la base pública (Lima y todo el Perú)
    const publico = banoPublicoMasCercano(pos.lat, pos.lng);

    if (!mio && !publico) {
      toast(
        'No encontré baños cerca',
        'Guardá uno con 📍 Guardar aquí la próxima vez que veas uno bueno — este botón es ORO en ruta',
        'warning'
      );
      return;
    }

    // gana el más cercano de los dos
    const ganaPublico = !mio || (publico && publico.distM < mio.distM);
    if (ganaPublico && publico) {
      setUrgente({ tipo: 'publico', bano: publico.bano, distM: publico.distM });
      abrirPopupBanoPublico(publico.bano);
      toast(
        '🚻 Baño público más cercano',
        `${publico.bano.nombre || 'Baño público'} · a ${formatearDistancia(publico.distM)} · ${ETIQUETA_COSTO[publico.bano.costo]}`,
        'success'
      );
      return;
    }
    if (mio) {
      setUrgente({ tipo: 'mio', ld: mio });
      // centrar el mapa en él y abrir su popup
      if (mapRef.current) {
        mapRef.current.setView([mio.lugar.lat, mio.lugar.lng], 16, { animate: true });
        markerRefs.current[mio.lugar.id]?.openPopup();
      }
      toast('🚻 Baño más cercano', `${mio.lugar.nombre} · a ${formatearDistancia(mio.distM)}`, 'success');
    }
  };

  /** 💾 Guardar un baño de la base pública en TU guía (le ponés
   *  tu nota y calificación) — desde el popup del mapa o la lista */
  const guardarBanoPublico = (b: BanoPublicoOSM) => {
    agregarLugar({
      nombre: b.nombre || 'Baño público',
      categoriaId: 'bano',
      lat: b.lat,
      lng: b.lng,
      nota: 'De la base pública OpenStreetMap',
      costo: b.costo === 'desconocido' ? undefined : b.costo,
      horario: b.horario,
    });
    toast('💾 Guardado en tu guía', `${b.nombre || 'Baño público'} — ahora ponéle tu nota desde la lista`, 'success');
  };

  /** 📍 Guardar aquí (desde mi ubicación GPS actual) */
  const guardarAqui = async () => {
    let pos = miPosicion;
    if (!pos) {
      pos = await obtenerPosicionActual(8000);
    }
    if (!pos) {
      toast('Sin GPS', 'No pude ubicarte — podés tocar el mapa o buscar por dirección', 'error');
      return;
    }
    setUrgente(null);
    setModalLugar({ lat: pos.lat, lng: pos.lng });
  };

  const guardarDesdeModal = (datos: {
    lat: number; // 🩹 28-dic: pin FINAL del modal (antes se guardaba el de apertura = GPS)
    lng: number;
    nombre: string;
    categoriaId: string;
    nota: string;
    precio?: number;
    calificacion: number;
    horario: string;
    distrito?: string;
    costo?: CostoLugar;
  }) => {
    if (!modalLugar) return;
    if (modalLugar.lugar) {
      // incluye lat/lng → editar TAMBIÉN mueve el lugar si buscaste otra dirección
      editarLugar(modalLugar.lugar.id, datos);
      toast('✏️ Lugar actualizado', datos.nombre, 'success');
    } else {
      agregarLugar(datos);
      toast('📍 Lugar guardado', `${datos.nombre} — ya está en tu guía`, 'success');
    }
    setModalLugar(null);
  };

  const borrarLugar = (l: LugarSupervivencia) => {
    eliminarLugar(l.id);
    setConfirmandoBorrar(null);
    if (urgente?.tipo === 'mio' && urgente.ld.lugar.id === l.id) setUrgente(null);
    toast('🗑️ Lugar borrado', l.nombre, 'info');
  };

  const verEnMapa = (l: LugarSupervivencia) => {
    if (mapRef.current) {
      mapRef.current.setView([l.lat, l.lng], 16, { animate: true });
      markerRefs.current[l.id]?.openPopup();
    }
  };

  /** 🚻 Ver un baño público de la base en el mapa (zoom + popup —
   * la tarjetita se abre sola aunque el baño esté lejos) */
  const verBanoSeedEnMapa = (b: BanoPublicoOSM) => abrirPopupBanoPublico(b);

  /** 💾 Exportar respaldo JSON */
  const exportar = async () => {
    if (estado.lugares.length === 0) {
      toast('Nada que respaldar', 'Guardá lugares primero', 'warning');
      return;
    }
    const resp = generarRespaldo(uid);
    const blob = new Blob([JSON.stringify(resp, null, 2)], { type: 'application/json' });
    const fecha = new Date().toISOString().slice(0, 10);
    await descargarArchivo(
      blob,
      `RiderTrack_Supervivencia_${fecha}.json`,
      onShowToast,
      '💾 Respaldo listo',
      `${resp.lugares.length} lugares — guardalo o mandatelo por WhatsApp`
    );
  };

  /** 📥 Importar respaldo JSON */
  const importar = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const archivo = ev.target.files?.[0];
    ev.target.value = ''; // permitir re-elegir el mismo archivo
    if (!archivo) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result || ''));
        if (!esRespaldoValido(data)) {
          toast('Archivo inválido', 'No parece un respaldo de Supervivencia (RiderTrack)', 'error');
          return;
        }
        const res = importarRespaldo(uid, data);
        toast(
          '📥 Respaldo importado',
          `${res.agregados} nuevos · ${res.actualizados} actualizados · ${res.categoriasNuevas} categorías nuevas`,
          'success'
        );
      } catch (e) {
        toast('No se pudo leer', 'El archivo no es un JSON válido', 'error');
      }
    };
    reader.readAsText(archivo);
  };

  const nombreEstilo = estilo === 'oscuro' ? 'Oscuro' : estilo === 'claro' ? 'Claro' : 'Estándar';

  // ── RENDER ──────────────────────────────────────────────

  return (
    <div className="space-y-4 pb-12">
      {/* styles de popups (mismo look del resto de los mapas) */}
      <style>{`
        @keyframes rtmapPing { 0% { transform: scale(1); opacity: 0.6 } 100% { transform: scale(2.6); opacity: 0 } }
        .rtmap-popup .leaflet-popup-content-wrapper { background: #1e293b; color: #f1f5f9; border-radius: 12px; border: 1px solid #334155; box-shadow: 0 8px 24px rgba(0,0,0,.5); }
        .rtmap-popup .leaflet-popup-tip { background: #1e293b; border: 1px solid #334155; }
        .rtmap-popup .leaflet-popup-content { margin: 12px 14px; font-size: 12px; line-height: 1.5; }
        .rtmap-tooltip.leaflet-tooltip { background: #1e293b; color: #f1f5f9; border: 1px solid #334155; font-size: 11px; font-weight: 700; }
        .rtmap-tooltip.leaflet-tooltip::before { border-top-color: #1e293b; }
        .leaflet-container { background: ${estilo === 'claro' ? '#e8eef6' : '#0f172a'}; font-family: inherit; }
        .leaflet-bar a { background: #1e293b; color: #e2e8f0; border-color: #334155; }
        .leaflet-bar a:hover { background: #334155; }
        .leaflet-control-attribution { background: rgba(15,23,42,.75) !important; color: #94a3b8 !important; font-size: 9px !important; }
        .leaflet-control-attribution a { color: #cbd5e1 !important; }
        .light .rtmap-popup .leaflet-popup-content-wrapper { background: #ffffff; color: #0f1a2e; border-color: #dbe3ee; box-shadow: 0 8px 24px rgba(15,23,42,.18); }
        .light .rtmap-popup .leaflet-popup-tip { background: #ffffff; border-color: #dbe3ee; }
        .light .rtmap-tooltip.leaflet-tooltip { background: #ffffff; color: #0f1a2e; border-color: #dbe3ee; }
        .light .rtmap-tooltip.leaflet-tooltip::before { border-top-color: #ffffff; }
        .light .leaflet-bar a { background: #ffffff; color: #334155; border-color: #dbe3ee; }
        .light .leaflet-bar a:hover { background: #f1f5f9; }
        .light .leaflet-control-attribution { background: rgba(255,255,255,.82) !important; color: #51617b !important; }
        .light .leaflet-control-attribution a { color: #2563eb !important; }
      `}</style>

      {/* ═══ HEADER ═══ */}
      <div className="p-5 rounded-2xl bg-slate-800 border border-slate-700 shadow-xl">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 rounded-xl bg-sky-500/10 text-sky-400 border border-sky-500/20">
              <MapPin className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-white">🧭 Modo Supervivencia</h1>
              <p className="text-xs text-slate-400">
                Tu guía de ruta: baños, comida barata, mecánicos y más — solo en este teléfono 🔒
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] font-bold">
            <span className="px-2.5 py-1.5 rounded-xl bg-slate-900/70 border border-slate-700 text-slate-300">
              {estado.lugares.length} lugares
            </span>
            {distritos > 0 && (
              <span className="px-2.5 py-1.5 rounded-xl bg-slate-900/70 border border-slate-700 text-slate-300">
                {distritos} {distritos === 1 ? 'distrito' : 'distritos'}
              </span>
            )}
            {gpsEstado === 'ok' ? (
              <span className="flex h-2 w-2 relative ml-1">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
            ) : gpsEstado === 'buscando' ? (
              <span className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
                <Loader2 className="w-3 h-3 animate-spin" /> GPS…
              </span>
            ) : (
              <button
                onClick={() => setReintentosGPS((n) => n + 1)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-red-500/30 bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-all"
              >
                <RefreshCw className="w-3 h-3" /> Sin GPS
              </button>
            )}
          </div>
        </div>

        {/* Botones de acción principales */}
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            onClick={buscarBanoUrgente}
            className="flex items-center justify-center gap-2 px-4 py-3.5 rounded-2xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-black shadow-lg shadow-sky-600/20 transition-all active:scale-[0.98]"
          >
            <ToiletIcon className="w-5 h-5" /> 🚻 Baño urgente — el más cercano
          </button>
          <button
            onClick={guardarAqui}
            className="flex items-center justify-center gap-2 px-4 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-black shadow-lg shadow-emerald-600/20 transition-all active:scale-[0.98]"
          >
            <Plus className="w-5 h-5" /> 📍 Guardar aquí (donde estoy)
          </button>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <button
            onClick={() => setCatsAbierto(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900/70 border border-slate-700 text-slate-300 text-xs font-bold hover:bg-slate-800 transition-all"
          >
            <TagIcon className="w-3.5 h-3.5" /> Categorías ({estado.categorias.length})
          </button>
          {/* 🚻 FASE BQ: toggle de la base pública de baños */}
          <button
            onClick={() => setVerBanosPublicos((v) => !v)}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-all ${
              verBanosPublicos
                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300 hover:bg-emerald-500/25'
                : 'bg-slate-900/70 border-slate-700 text-slate-300 hover:bg-slate-800'
            }`}
            title="Mostrar u ocultar los baños públicos de la base OpenStreetMap (Lima y todo el Perú)"
          >
            <span
              className="w-2.5 h-2.5 rounded-full border border-white/60"
              style={{ backgroundColor: verBanosPublicos ? COLOR_COSTO.gratis : '#64748b' }}
            />
            🚻 Baños públicos ({BANOS_PUBLICOS_OSM.length}) {verBanosPublicos ? '· a la vista' : '· ocultos'}
          </button>
          <button
            onClick={exportar}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900/70 border border-slate-700 text-slate-300 text-xs font-bold hover:bg-slate-800 transition-all"
          >
            <Download className="w-3.5 h-3.5" /> Exportar respaldo
          </button>
          <button
            onClick={() => importInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900/70 border border-slate-700 text-slate-300 text-xs font-bold hover:bg-slate-800 transition-all"
          >
            <Upload className="w-3.5 h-3.5" /> Importar respaldo
          </button>
          <input ref={importInputRef} type="file" accept=".json,application/json" onChange={importar} className="hidden" />
        </div>
      </div>

      {/* ═══ BAÑO URGENTE: RESULTADO ═══ */}
      {urgente && urgente.tipo === 'mio' && (
        <div className="p-4 rounded-2xl bg-gradient-to-br from-sky-500/15 via-slate-800 to-slate-800 border border-sky-500/40 shadow-xl">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-12 h-12 rounded-2xl bg-sky-500/20 border border-sky-500/40 flex items-center justify-center text-2xl shrink-0">
                🚻
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-wide text-sky-300">Baño más cercano — tu guía</p>
                <p className="text-lg font-black text-white leading-tight truncate">{urgente.ld.lugar.nombre}</p>
                <p className="text-xs text-slate-300">
                  a {formatearDistancia(urgente.ld.distM)}
                  {urgente.ld.lugar.precio != null ? ` · S/ ${urgente.ld.lugar.precio.toFixed(2)}` : ''}
                  {urgente.ld.lugar.costo ? ` · ${ETIQUETA_COSTO[urgente.ld.lugar.costo]}` : ''}
                  {urgente.ld.lugar.calificacion > 0 ? ` · ${estrellasDe(urgente.ld.lugar.calificacion)}` : ''}
                </p>
                {urgente.ld.lugar.nota && (
                  <p className="text-[11px] text-slate-400 truncate mt-0.5">{urgente.ld.lugar.nota}</p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <NavegarButton lat={urgente.ld.lugar.lat} lng={urgente.ld.lugar.lng} size="md" label="Ir ya" />
              <button
                onClick={() => setUrgente(null)}
                className="p-2 rounded-xl text-slate-500 hover:text-white hover:bg-slate-700/60 transition-colors"
                title="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
      {urgente && urgente.tipo === 'publico' && (
        <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-500/15 via-slate-800 to-slate-800 border border-emerald-500/40 shadow-xl">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-2xl shrink-0">
                🚻
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-wide text-emerald-300">Baño público más cercano · base OpenStreetMap</p>
                <p className="text-lg font-black text-white leading-tight truncate">{urgente.bano.nombre || 'Baño público'}</p>
                <p className="text-xs text-slate-300">
                  a {formatearDistancia(urgente.distM)} ·
                  <span
                    className="inline-block w-2 h-2 rounded-full mx-1 border border-white/50 align-middle"
                    style={{ backgroundColor: COLOR_COSTO[urgente.bano.costo] }}
                  />
                  {ETIQUETA_COSTO[urgente.bano.costo]}
                  {urgente.bano.horario ? ` · 🕒 ${urgente.bano.horario}` : ''}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">Base pública — confirmá al llegar 📍</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <NavegarButton lat={urgente.bano.lat} lng={urgente.bano.lng} size="md" label="Ir ya" />
              <button
                onClick={() => guardarBanoPublico(urgente.bano)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg transition-all active:scale-95"
                title="Guardar este baño en tu guía, con tu nota y calificación"
              >
                💾 Guardar
              </button>
              <button
                onClick={() => setUrgente(null)}
                className="p-2 rounded-xl text-slate-500 hover:text-white hover:bg-slate-700/60 transition-colors"
                title="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══ FILTROS + BÚSQUEDA ═══ */}
      <div className="p-4 rounded-2xl bg-slate-800 border border-slate-700 shadow-xl space-y-3">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-slate-900/70 border border-slate-700">
            <SearchIcon className="w-4 h-4 text-slate-500 shrink-0" />
            <input
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por nombre, nota o distrito…"
              className="w-full bg-transparent text-sm text-white placeholder:text-slate-600 focus:outline-none"
            />
            {busqueda && (
              <button onClick={() => setBusqueda('')} className="text-slate-500 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="relative">
            <select
              value={orden}
              onChange={(e) => setOrden(e.target.value as 'cercania' | 'nombre' | 'reciente')}
              className="appearance-none flex items-center gap-1.5 pl-3 pr-8 py-2.5 rounded-xl bg-slate-900/70 border border-slate-700 text-xs font-bold text-slate-300 focus:outline-none focus:border-emerald-500/60 cursor-pointer"
            >
              <option value="cercania">Por cercanía</option>
              <option value="nombre">Por nombre</option>
              <option value="reciente">Por recientes</option>
            </select>
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>

        {/* Chips de categoría */}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setFiltroCategoria(null)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
              !filtroCategoria
                ? 'bg-blue-600 border-blue-500 text-white'
                : 'bg-slate-900/60 border-slate-700 text-slate-300 hover:bg-slate-800'
            }`}
          >
            Todos ({estado.lugares.length})
          </button>
          {estado.categorias.map((c) => {
            const n = estado.lugares.filter((l) => l.categoriaId === c.id).length;
            if (n === 0 && filtroCategoria !== c.id) return null; // chips solo con lugares
            const activa = filtroCategoria === c.id;
            return (
              <button
                key={c.id}
                onClick={() => setFiltroCategoria(activa ? null : c.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                  activa ? 'text-white border-transparent' : 'bg-slate-900/60 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
                style={activa ? { backgroundColor: c.color } : undefined}
              >
                <span>{c.emoji}</span> {c.nombre} ({n})
              </button>
            );
          })}
        </div>

        <p className="text-[10px] text-slate-500">
          💡 La lista funciona sin internet — solo el mapa gasta datos. Tocá el mapa para guardar un lugar ahí.
        </p>
      </div>

      {/* ═══ MAPA ═══ */}
      <div className="relative rounded-2xl bg-slate-800 border border-slate-700 shadow-xl overflow-hidden isolate">
        <div className="h-[380px] sm:h-[460px] relative">
          <div ref={mapDivRef} className="absolute inset-0 z-0" />

          {/* Botón centrar en mí */}
          <button
            onClick={centrarEnMi}
            className="absolute bottom-4 right-3 z-10 p-2.5 rounded-xl bg-slate-900/90 text-white hover:bg-slate-800 border border-slate-700 shadow-lg transition-all"
            title="Centrar en mi posición"
          >
            <LocateFixed className="w-4 h-4" />
          </button>

          {/* Botón estilo */}
          <button
            onClick={cambiarEstilo}
            className="absolute top-3 right-3 z-10 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-600 bg-slate-900/90 hover:bg-slate-800 text-slate-300 text-xs font-semibold transition-all"
            title="Cambiar el estilo del mapa (oscuro / claro / estándar)"
          >
            🎨 {nombreEstilo}
          </button>

          {/* Leyenda */}
          <div className="absolute top-3 left-3 z-10 flex flex-col gap-1 px-2.5 py-2 rounded-xl bg-slate-900/80 backdrop-blur-md border border-slate-700 text-[10px] font-bold text-slate-300 max-h-[42vh] overflow-y-auto custom-scrollbar">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-600 border border-white/60" /> Tú (GPS)
            </span>
            {estado.categorias
              .filter((c) => estado.lugares.some((l) => l.categoriaId === c.id))
              .map((c) => (
                <span key={c.id} className="flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-white/60"
                    style={{ backgroundColor: c.color }}
                  />
                  {c.emoji} {c.nombre}
                </span>
              ))}
            {/* 🚻 FASE BQ: leyenda de la base pública */}
            {verBanosPublicos && (
              <>
                <span className="border-t border-slate-700/70 my-1" />
                <span className="text-slate-400">🚻 Baños públicos:</span>
                {(['gratis', 'pago', 'clientes', 'desconocido'] as CostoBano[])
                  .filter((c) => verCosto[c])
                  .map((c) => (
                    <span key={c} className="flex items-center gap-1.5">
                      <span
                        className="w-3.5 h-3.5 rounded-full border-2 border-white/80 shadow-sm"
                        style={{ background: `radial-gradient(circle at 32% 26%, ${COLOR_COSTO_CLARO[c]} 0%, ${COLOR_COSTO[c]} 60%)` }}
                      />
                      {ETIQUETA_COSTO[c]} ({CONTEO_COSTO[c]})
                    </span>
                  ))}
              </>
            )}
          </div>
        </div>
      </div>

      {/* ═══ LISTA (offline-friendly) ═══ */}
      {lugaresOrdenados.length === 0 ? (
        <div className="p-6 rounded-2xl border border-dashed border-slate-700 bg-slate-800/50 text-center">
          <p className="text-4xl mb-3">🧭</p>
          <p className="text-sm font-bold text-white">
            {estado.lugares.length === 0 ? 'Tu guía está vacía' : 'Nada con ese filtro'}
          </p>
          <p className="text-xs text-slate-400 mt-1.5 max-w-md mx-auto leading-relaxed">
            {estado.lugares.length === 0
              ? 'Mirá las burbujitas 🚻 del mapa: son baños públicos de la base — tocá una y «Guardar en mi guía». O guardá tu primer lugar con «📍 Guardar aquí», tocando el mapa o buscando su dirección.'
              : 'Probá otro filtro o limpiá la búsqueda.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {lugaresOrdenados.map(({ lugar, distM }) => {
            const cat = categoriaPorId(lugar.categoriaId);
            return (
              <div
                key={lugar.id}
                className="p-3.5 rounded-2xl bg-slate-800 border border-slate-700 shadow-lg hover:border-slate-600 transition-colors"
              >
                <div className="flex items-start gap-3">
                  {/* emoji de categoría */}
                  <button
                    onClick={() => verEnMapa(lugar)}
                    className="w-11 h-11 rounded-2xl flex items-center justify-center text-xl shrink-0 transition-transform active:scale-90"
                    style={{ backgroundColor: `${cat.color}33`, border: `1.5px solid ${cat.color}` }}
                    title="Ver en el mapa"
                  >
                    {cat.emoji}
                  </button>

                  {/* info */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-black text-white truncate">{lugar.nombre}</p>
                      {distM >= 0 && (
                        <span className="px-2 py-0.5 rounded-lg bg-blue-500/15 border border-blue-500/30 text-blue-300 text-[10px] font-black">
                          {formatearDistancia(distM)}
                        </span>
                      )}
                      {lugar.costo && lugar.costo !== 'desconocido' && (
                        <span
                          className="px-2 py-0.5 rounded-lg border text-[10px] font-black"
                          style={{
                            borderColor: `${COLOR_COSTO[lugar.costo]}55`,
                            background: `${COLOR_COSTO[lugar.costo]}22`,
                            color: COLOR_COSTO[lugar.costo],
                          }}
                        >
                          {ETIQUETA_COSTO[lugar.costo]}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400">
                      {cat.nombre}
                      {lugar.distrito ? ` · ${lugar.distrito}` : ''}
                      {lugar.horario ? ` · 🕒 ${lugar.horario}` : ''}
                    </p>
                    <div className="flex items-center gap-2.5 mt-1 flex-wrap text-[11px]">
                      {lugar.calificacion > 0 && (
                        <span className="text-amber-400 font-bold">{estrellasDe(lugar.calificacion)}</span>
                      )}
                      {lugar.precio != null && (
                        <span className="text-emerald-300 font-bold">S/ {lugar.precio.toFixed(2)}</span>
                      )}
                      {lugar.nota && (
                        <span className="text-slate-400 truncate max-w-full">📝 {lugar.nota}</span>
                      )}
                    </div>
                  </div>

                  {/* acciones */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <NavegarButton lat={lugar.lat} lng={lugar.lng} size="sm" />
                    <button
                      onClick={() => setModalLugar({ lat: lugar.lat, lng: lugar.lng, lugar })}
                      className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-700/60 transition-colors"
                      title="Editar"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    {confirmandoBorrar === lugar.id ? (
                      <button
                        onClick={() => borrarLugar(lugar)}
                        className="px-2.5 py-1.5 rounded-xl bg-red-600 text-white text-[10px] font-black hover:bg-red-500 transition-all animate-pulse"
                      >
                        ¿Borrar?
                      </button>
                    ) : (
                      <button
                        onClick={() => {
                          setConfirmandoBorrar(lugar.id);
                          setTimeout(() => setConfirmandoBorrar((c) => (c === lugar.id ? null : c)), 2600);
                        }}
                        className="p-2 rounded-xl text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                        title="Borrar"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ═══ FASE BQ: BAÑOS PÚBLICOS CERCA (base OpenStreetMap) ═══ */}
      {verBanosPublicos && (!filtroCategoria || filtroCategoria === 'bano') && (
        <div className="p-4 rounded-2xl bg-slate-800 border border-slate-700 shadow-xl space-y-3">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                <ToiletIcon className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-black text-white">🚻 Baños públicos cerca</h2>
                <p className="text-[11px] text-slate-400">
                  Base OpenStreetMap · {BANOS_PUBLICOS_OSM.length} en el Perú — tocá «Guardar» para tenerlo en tu guía con tu nota
                </p>
              </div>
            </div>
          </div>

          {/* chips de tarifa — filtran el mapa Y esta lista */}
          <div className="flex flex-wrap gap-2">
            {(['gratis', 'pago', 'clientes', 'desconocido'] as CostoBano[]).map((c) => {
              const activa = verCosto[c];
              return (
                <button
                  key={c}
                  onClick={() => alternarCosto(c)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all active:scale-95 ${
                    activa
                      ? 'text-white border-transparent shadow'
                      : 'bg-slate-900/60 border-slate-700 text-slate-500 hover:bg-slate-800'
                  }`}
                  style={activa ? { backgroundColor: COLOR_COSTO[c] } : undefined}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-white/60"
                    style={{ backgroundColor: COLOR_COSTO[c], opacity: activa ? 1 : 0.5 }}
                  />
                  {ETIQUETA_COSTO[c] === 'Sin dato' ? 'Sin dato de tarifa' : ETIQUETA_COSTO[c]} ({CONTEO_COSTO[c]})
                </button>
              );
            })}
          </div>

          {/* lista de los 8 más cercanos (ordenada por tu GPS) */}
          {banosCercanos.length === 0 ? (
            <div className="p-3 rounded-xl border border-dashed border-slate-700 bg-slate-900/40 text-center">
              <p className="text-xs text-slate-400">
                Esperando tu GPS 📡 para ordenarte los más cercanos… los puntitos ya se ven en el mapa de arriba.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {banosCercanos.map(({ bano: b, distM }) => (
                <div
                  key={`seed-${b.idx}`}
                  className="p-3 rounded-xl bg-slate-900/50 border border-slate-700 hover:border-slate-600 transition-colors"
                >
                  <div className="flex items-start gap-3">
                    <button
                      onClick={() => verBanoSeedEnMapa(b)}
                      className="w-9 h-9 rounded-xl flex items-center justify-center text-base shrink-0 transition-transform active:scale-90"
                      style={{
                        backgroundColor: `${COLOR_COSTO[b.costo]}22`,
                        border: `1.5px solid ${COLOR_COSTO[b.costo]}`,
                      }}
                      title="Ver en el mapa"
                    >
                      🚻
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-black text-white truncate">{b.nombre || 'Baño público'}</p>
                        <span className="px-2 py-0.5 rounded-lg bg-blue-500/15 border border-blue-500/30 text-blue-300 text-[10px] font-black">
                          {formatearDistancia(distM)}
                        </span>
                        <span
                          className="px-2 py-0.5 rounded-lg border text-[10px] font-black"
                          style={{
                            borderColor: `${COLOR_COSTO[b.costo]}55`,
                            background: `${COLOR_COSTO[b.costo]}22`,
                            color: COLOR_COSTO[b.costo],
                          }}
                        >
                          {ETIQUETA_COSTO[b.costo]}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Base pública OSM{b.horario ? ` · 🕒 ${b.horario}` : ''} — confirmá al llegar
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <NavegarButton lat={b.lat} lng={b.lng} size="sm" />
                      <button
                        onClick={() => guardarBanoPublico(b)}
                        className="px-2.5 py-1.5 rounded-xl bg-emerald-600/90 hover:bg-emerald-500 text-white text-[10px] font-black transition-all active:scale-95"
                        title="Guardar en mi guía"
                      >
                        💾 Guardar
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <p className="text-[10px] text-slate-500">
            🗺️ Datos de baños públicos: {ATRIBUCION_OSM} — base de solo lectura; tu guía sigue siendo tuya y privada.
          </p>
        </div>
      )}

      {/* ═══ MODALES ═══ */}
      {modalLugar && (
        <ModalLugar
          datos={modalLugar}
          categorias={estado.categorias}
          miPosicion={miPosicion}
          onClose={() => setModalLugar(null)}
          onGuardar={guardarDesdeModal}
          onShowToast={onShowToast}
        />
      )}
      {catsAbierto && (
        <ModalCategorias
          categorias={estado.categorias}
          lugares={estado.lugares}
          onAgregar={(n, e, c) => !!agregarCategoria(n, e, c)}
          onEliminar={(id) => eliminarCategoria(id)}
          onClose={() => setCatsAbierto(false)}
          onShowToast={onShowToast}
        />
      )}
    </div>
  );
};

export default SupervivenciaView;
