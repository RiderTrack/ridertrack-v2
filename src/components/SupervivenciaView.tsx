// ═══════════════════════════════════════════════════════════
// 🧭 MODO SUPERVIVENCIA RIDER — REDISEÑO PANTALLA COMPLETA (v0.15.0)
// ───────────────────────────────────────────────────────────
// Tu guía de ruta, ahora estilo apps de mapas (diseño del rider):
//
//   • PANTALLA COMPLETA: el mapa Leaflet ocupa TODO (antes era
//     una ventanita modal con scroll). Se sale con la flechita.
//   • Los baños se LEEN solos: etiquetas con su tarifa —
//     «Gratis» (verde) · «De pago» (negro) · «Clientes» (naranja)
//     · «WC» (sin dato) — píldoras blancas flotando en el mapa.
//   • PANEL INFERIOR que sube y baja con el dedo: buscador,
//     botón «+» (guardar donde estás), ajustes (⚙) y chips de
//     filtro: Todos · Gratis · Con pago · Clientes · Sin dato
//     + TUS categorías (conservadas).
//   • Lista por CERCANÍA: nombre, dirección (si la hay), distan-
//     cia, tarifa y accesibilidad — si falta un dato NO se
//     inventa. Sin GPS ordena por el centro del mapa.
//   • Se conserva TODO lo de antes: guardar un lugar tocando el
//     mapa, 🚻 Baño urgente (tu guía + base pública), lista SIN
//     INTERNET, categorías propias, respaldo y privacidad total.
//
// ⚡ Rendimiento (v0.14.3 + tope nuevo): solo se dibujan los
//   baños DENTRO de la vista (+35% de margen) y con un TOPE de
//   etiquetas — aunque la base crezca, el mapa sigue volando.
//
// PRIVACIDAD: TODO vive solo en este teléfono (localStorage
// `rt_supervivencia_{uid}`) — nada sube a Firestore ni sale del
// dispositivo. Evento 'rt-supervivencia-cambio' sincroniza vistas.
// ═══════════════════════════════════════════════════════════

import React, { useState, useEffect, useMemo, useRef } from 'react';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  ChevronLeft,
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
  Search as SearchIcon,
  X,
  Settings as SettingsIcon,
  Toilet as ToiletIcon,
  MoreHorizontal,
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
  /** (v0.15.0) cerrar la pantalla completa — lo llama la flechita o la tecla Esc */
  onClose?: () => void;
}

/** Resultado de «🚻 Baño urgente»: tu baño guardado o uno
 *  público de la base OSM — el más cercano de los dos gana. */
type Urgente =
  | { tipo: 'mio'; ld: LugarConDistancia }
  | { tipo: 'publico'; bano: BanoPublicoOSM; distM: number };

/** Una fila de la lista por cercanía: tuyo o de la base pública */
type FilaLista =
  | { tipo: 'mio'; ld: LugarConDistancia; distM: number }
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

// ── v0.15.0: el lenguaje visual del diseño del rider ───────

/** Color del TEXTO de la etiqueta según la tarifa (diseño):
 *  verde gratis · negro de pago · naranja clientes · negro WC */
const COLOR_PIN: Record<CostoBano, string> = {
  gratis: '#1b7a2f',
  pago: '#1d1d1f',
  clientes: '#a35200',
  desconocido: '#1d1d1f',
};

/** Lo que dice la etiqueta del baño en el mapa (diseño) */
const TEXTO_PIN: Record<CostoBano, string> = {
  gratis: 'Gratis',
  pago: 'De pago',
  clientes: 'Clientes',
  desconocido: 'WC',
};

/** Color del cuadrito-gris de los baños sin dato (tile de lista) */
const COLOR_TILE_SIN_DATO = '#64748b';

/** Etiqueta corta de tarifa (lista / popups / ajustes) */
const ETIQUETA_COSTO: Record<CostoBano | CostoLugar, string> = {
  gratis: 'Gratis',
  pago: 'Con pago',
  clientes: 'Para clientes',
  desconocido: 'Sin dato',
};

/** El teal del diseño — chip activo y botón Baño urgente */
const TEAL = '#0d7a6e';

/** Grises del diseño */
const GRIS_TXT = '#53595f';
const BORDE_CHIP = '#c9ced3';
const LINEA_FILA = '#dde1e4';
const SUAVE = '#eef0f2';

/** ⚡ Tope de baños dibujados a la vez (v0.15.0): etiquetas y
 *  puntitos — las más cercanas al centro de la vista ganan. */
const MAX_ETIQUETAS = 160;
const MAX_PUNTITOS = 260;

/** Alturas del panel inferior: asomado / media / casi todo */
type Snap = 'peek' | 'medio' | 'full';
const ALTO_PEEK = 272;
const altoMedio = () => Math.round(window.innerHeight * 0.45);
const altoFull = () => Math.round(window.innerHeight * 0.88);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/**
 * 🗺️ (v0.15.0) El pin del baño según el diseño: una PÍLDORA
 * BLANCA con la tarifa escrita adentro («Gratis» verde, «De
 * pago» negro, «Clientes» naranja, «WC» sin dato). Alejando el
 * zoom (menos de 14) baja a un puntito liviano — con 1.117
 * baños el mapa no se puede frenar.
 */
const iconoPinBano = (costo: CostoBano, conEtiqueta: boolean): L.DivIcon => {
  if (!conEtiqueta) {
    return L.divIcon({
      className: '',
      html: `<div style="width:12px;height:12px;border-radius:50%;background:${COLOR_PIN[costo]};border:1.5px solid #fff;box-shadow:0 1px 3px rgba(15,23,42,.45)"></div>`,
      iconSize: [12, 12],
      iconAnchor: [6, 6],
      popupAnchor: [0, -8],
    });
  }
  const texto = TEXTO_PIN[costo];
  const ancho = Math.round(26 + texto.length * 8.4);
  return L.divIcon({
    className: '',
    html:
      `<div style="box-sizing:border-box;width:${ancho}px;height:30px;display:flex;align-items:center;justify-content:center;">` +
      `<span style="white-space:nowrap;background:#fff;border-radius:15px;padding:6px 13px;font-weight:700;` +
      `font-size:13.5px;line-height:1;color:${COLOR_PIN[costo]};box-shadow:0 2px 6px rgba(15,23,42,.38);` +
      `user-select:none">${texto}</span></div>`,
    iconSize: [ancho, 30],
    iconAnchor: [ancho / 2, 15],
    popupAnchor: [0, -17],
  });
};

/**
 * 🗺️ (v0.15.0) Un baño público LISTO para el mapa: etiqueta-pin
 * + tooltip + popup con Google/Waze y «Guardar en mi guía».
 * Se crea SOLO cuando el baño entra en la vista (culling v0.14.3).
 */
const crearMarkerBano = (
  b: BanoPublicoOSM,
  conEtiqueta: boolean,
  prefNav: ReturnType<typeof getAppNavegacion>
): L.Marker => {
  const m = L.marker([b.lat, b.lng], {
    icon: iconoPinBano(b.costo, conEtiqueta),
    zIndexOffset: -400, // debajo de TUS lugares y de tu posición
    keyboard: false, // 1.117 baños: que no roben el foco del teclado
  }).bindTooltip(
    `🚻 ${b.nombre || 'Baño público'} · ${ETIQUETA_COSTO[b.costo]}`,
    { className: 'rtsv-tooltip', direction: 'top', offset: [0, conEtiqueta ? -20 : -10] }
  );

  const btnGoogle = `<a href="${urlNavegacionGoogle(b.lat, b.lng)}" target="_blank" rel="noopener" style="text-decoration:none;background:#2563eb;color:#fff;padding:5px 9px;border-radius:8px;font-size:11px;font-weight:700">🛵 Google</a>`;
  const btnWaze = `<a href="${urlNavegacionWaze(b.lat, b.lng)}" target="_blank" rel="noopener" style="text-decoration:none;background:#06b6d4;color:#fff;padding:5px 9px;border-radius:8px;font-size:11px;font-weight:700">🚗 Waze</a>`;
  const navLinks = prefNav === 'google' ? btnGoogle : prefNav === 'waze' ? btnWaze : btnGoogle + btnWaze;

  const popup =
    `<div style="min-width:200px">` +
    `<div style="font-weight:800;font-size:13px;margin-bottom:2px;color:#1d1d1f">🚻 ${esc(b.nombre || 'Baño público')}</div>` +
    `<div style="opacity:.75;font-size:11px;margin-bottom:6px;color:${GRIS_TXT}">` +
    `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${COLOR_PIN[b.costo]};border:1px solid #dde1e4;margin-right:4px;vertical-align:middle"></span>` +
    `${ETIQUETA_COSTO[b.costo]}${b.horario ? ` · 🕒 ${esc(b.horario)}` : ''}` +
    `</div>` +
    `<div style="opacity:.7;font-size:11px;margin-bottom:6px;color:${GRIS_TXT}">Baño de la base pública — confirmá al llegar 📍</div>` +
    `<div style="display:flex;flex-wrap:wrap;gap:6px">${navLinks}</div>` +
    `<button data-rt-guardar-seed="${b.idx}" style="margin-top:8px;width:100%;background:${TEAL};color:#fff;border:none;padding:6px 10px;border-radius:8px;font-size:11.5px;font-weight:700;cursor:pointer">💾 Guardar en mi guía (le ponés tu nota)</button>` +
    `<div style="opacity:.45;font-size:8.5px;margin-top:7px;color:${GRIS_TXT}">${ATRIBUCION_OSM}</div>` +
    `</div>`;
  m.bindPopup(popup, { className: 'rtsv-popup', closeButton: true });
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
    /** pin FINAL del modal — el que se movió si buscaste la dirección (🩹 28-dic) */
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
    /** ♿ (v0.15.0) accesibilidad marcada por vos — undefined = sin dato */
    accesible?: boolean;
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
  // 🚻 tarifa del lugar (gratis / con pago / para clientes)
  const [costo, setCosto] = useState<CostoLugar>(datos.lugar?.costo || 'desconocido');
  // ♿ (v0.15.0) accesibilidad — null = sin dato (no se inventa)
  const [accesible, setAccesible] = useState<boolean | null>(datos.lugar?.accesible ?? null);

  // ── pin ACTUAL del modal (se mueve buscando la dirección o con
  //    «Mi ubicación GPS»). 🩹 ARREGLO 28-dic: antes este pin movido
  //    se PERDÍA al guardar — el pin final es el que se guarda. ──
  const [coords, setCoords] = useState({ lat: datos.lat, lng: datos.lng });

  // ── dirección legible del pin (inversa, no bloquea) ──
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
      setDirConocida(d.direccion); // 🩹 la dirección que elegiste se queda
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
      setDirConocida(null);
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
      accesible: accesible === null ? undefined : accesible,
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

      {/* 🚻 ¿cuánto cuesta? — chips de tarifa */}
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
                style={activa ? { backgroundColor: COLOR_PIN[c] } : undefined}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full border border-white/60"
                  style={{ backgroundColor: COLOR_PIN[c], opacity: activa ? 1 : 0.6 }}
                />
                {ETIQUETA_COSTO[c]}
              </button>
            );
          })}
        </div>
      </div>

      {/* ♿ (v0.15.0) Accesibilidad — solo lo que VOS sabés */}
      <div>
        <label className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1.5 block">
          ♿ Accesibilidad (solo si lo sabés — no se inventa)
        </label>
        <div className="flex flex-wrap gap-2">
          {([
            { v: true, label: '♿ Accesible' },
            { v: false, label: 'No accesible' },
            { v: null, label: 'Sin dato' },
          ] as { v: boolean | null; label: string }[]).map((o) => {
            const activa = accesible === o.v;
            return (
              <button
                key={o.label}
                onClick={() => setAccesible(o.v)}
                className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all active:scale-95 ${
                  activa
                    ? 'text-white border-transparent shadow-lg bg-emerald-600'
                    : 'bg-slate-900/60 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {o.label}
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
// VISTA PRINCIPAL — PANTALLA COMPLETA (v0.15.0)
// ═══════════════════════════════════════════════════════════

export const SupervivenciaView: React.FC<SupervivenciaViewProps> = ({ uid, onShowToast, onClose }) => {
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

  // ── Filtros (chips del panel) ───────────────────────────
  /** chip de tarifa activo (null = Todos) */
  const [filtroCosto, setFiltroCosto] = useState<CostoBano | null>(null);
  /** chip de categoría activo (null = ninguno) */
  const [filtroCategoria, setFiltroCategoria] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState('');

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

  // ── Baños públicos: ver/ocultar la base (preferencia local) ──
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

  /** zoom cerca (≥14) = etiqueta «Gratis/De pago/…» · lejos = puntito */
  const [modoEtiqueta, setModoEtiqueta] = useState(false);

  /** centro del mapa (para ordenar por cercanía sin GPS) */
  const [centroMapa, setCentroMapa] = useState<Coordenadas | null>(null);

  // ── Mapa Leaflet ─────────────────────────────────────────
  const [estilo, setEstilo] = useState<EstiloMapa>(() => getEstiloMapa());
  const contRef = useRef<HTMLDivElement>(null);
  const mapDivRef = useRef<HTMLDivElement>(null);
  const hojaRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.LayerGroup | null>(null);
  const lugaresLayerRef = useRef<L.LayerGroup | null>(null);
  const banosSeedLayerRef = useRef<L.LayerGroup | null>(null);
  const miPosMarkerRef = useRef<L.Marker | null>(null);
  const claveVistaRef = useRef('');
  const markerRefs = useRef<Record<string, L.Marker>>({});
  /** refs de los pines de baños públicos (para abrir su popup) */
  const banosMarkerRefs = useRef<Record<number, L.Marker>>({});
  /** ⚡ culling — refresca los pines visibles al terminar cada movimiento */
  const cullBanosRef = useRef<() => void>(() => undefined);
  /** tarjetita de baño PEDIDA que espera al culling (baño lejano) */
  const popupPendienteBanoRef = useRef<number | null>(null);

  // ── Import (input file oculto) ───────────────────────────
  const importInputRef = useRef<HTMLInputElement>(null);

  // ── Panel inferior (v0.15.0) ─────────────────────────────
  const [snap, setSnap] = useState<Snap>('peek');
  const [altoHoja, setAltoHoja] = useState(ALTO_PEEK);
  const altoRef = useRef(ALTO_PEEK);
  const arrastreRef = useRef<{ y0: number; h0: number; movio: boolean } | null>(null);
  /** fila con acciones abiertas (⋯) */
  const [filaAbierta, setFilaAbierta] = useState<string | null>(null);
  /** filas de lista dibujadas (ventanita — el resto con «Mostrar más») */
  const [nFilas, setNFilas] = useState(30);
  /** el panel muestra Ajustes (⚙) en vez de la lista */
  const [panelAjustes, setPanelAjustes] = useState(false);

  useEffect(() => {
    setNFilas(30);
  }, [filtroCosto, filtroCategoria, busqueda, verBanosPublicos]);

  /** altura final del snap actual (según el tamaño de la ventana) */
  const alturaDeSnap = (s: Snap): number =>
    s === 'peek' ? ALTO_PEEK : s === 'medio' ? altoMedio() : altoFull();

  /** aplica la altura al panel: al DOM directo (para no depender
   *  del diff de React cuando el valor no cambia) + al estado */
  const aplicarAltura = (h: number) => {
    altoRef.current = h;
    setAltoHoja(h);
    if (hojaRef.current) hojaRef.current.style.height = `${h}px`;
    contRef.current?.style.setProperty('--sv-sheet-h', `${h}px`);
  };

  useEffect(() => {
    aplicarAltura(alturaDeSnap(snap));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap]);

  // ── Lista unificada por cercanía (tuya + base pública) ──
  const listaUnificada: FilaLista[] = useMemo(() => {
    const t = busqueda.toLowerCase().trim();
    const origen = miPosicion ?? centroMapa;
    const d = (lat: number, lng: number) =>
      origen ? distanciaMetros(origen.lat, origen.lng, lat, lng) : -1;

    const mios: FilaLista[] = estado.lugares
      .filter((l) => (filtroCategoria ? l.categoriaId === filtroCategoria : true))
      .filter((l) => (filtroCosto ? (l.costo ?? 'desconocido') === filtroCosto : true))
      .filter((l) =>
        t ? `${l.nombre} ${l.nota} ${l.distrito || ''} ${l.horario || ''}`.toLowerCase().includes(t) : true
      )
      .map((l) => ({ tipo: 'mio', ld: { lugar: l, distM: d(l.lat, l.lng) }, distM: d(l.lat, l.lng) }));

    let publicos: FilaLista[] = [];
    if (verBanosPublicos && !filtroCategoria) {
      publicos = BANOS_PUBLICOS_OSM.filter((b) => (filtroCosto ? b.costo === filtroCosto : true))
        .filter((b) => (t ? `${b.nombre || ''} ${b.horario || ''}`.toLowerCase().includes(t) : true))
        .map((b) => ({ tipo: 'publico' as const, bano: b, distM: d(b.lat, b.lng) }))
        .sort((a, b) => a.distM - b.distM)
        .slice(0, 80);
    }

    const todas = [...mios, ...publicos];
    if (origen) todas.sort((a, b) => a.distM - b.distM);
    return todas;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado.lugares, filtroCategoria, filtroCosto, busqueda, miPosicion, centroMapa, verBanosPublicos]);

  /** tus lugares que dibujan pin (mismos filtros de chips/búsqueda —
   *  SIN distancia: así el GPS no redibuja marcadores a cada tic) */
  const lugaresParaMapa = useMemo(
    () =>
      estado.lugares
        .filter((l) => (filtroCategoria ? l.categoriaId === filtroCategoria : true))
        .filter((l) => (filtroCosto ? (l.costo ?? 'desconocido') === filtroCosto : true))
        .filter((l) => {
          const t = busqueda.toLowerCase().trim();
          return t
            ? `${l.nombre} ${l.nota} ${l.distrito || ''} ${l.horario || ''}`.toLowerCase().includes(t)
            : true;
        }),
    [estado.lugares, filtroCategoria, filtroCosto, busqueda]
  );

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
      zoomControl: false, // el diseño no lleva botones de zoom: pellizcá o scrolleá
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
    banosSeedLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    const c = map.getCenter();
    setCentroMapa({ lat: c.lat, lng: c.lng });
    // al abrir en pantalla completa el contenedor ya tiene su
    // tamaño, pero por si acaso (animaciones/resize del SO):
    const raf = requestAnimationFrame(() => map.invalidateSize());
    return () => {
      cancelAnimationFrame(raf);
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      lugaresLayerRef.current = null;
      banosSeedLayerRef.current = null;
      miPosMarkerRef.current = null;
      markerRefs.current = {};
    };
  }, []);

  // ── Resize de la ventana: el mapa se re-mide y el panel
  //    re-calcula sus alturas ────────────────────────────────
  useEffect(() => {
    const onResize = () => {
      mapRef.current?.invalidateSize();
      aplicarAltura(alturaDeSnap(snap));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap]);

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

  // ── Zoom adaptativo: cerca = etiqueta, lejos = puntito ──
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const alZoom = () => setModoEtiqueta(map.getZoom() >= 14);
    alZoom();
    map.addEventListener('zoomend', alZoom);
    return () => {
      map.removeEventListener('zoomend', alZoom);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── ⚡ Culling + centro: al terminar cada movimiento del mapa
  //    se refrescan los pines visibles y se re-ordena la lista
  //    (si no hay GPS ordena por el centro del mapa) ──────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const alMover = () => {
      cullBanosRef.current();
      const c = map.getCenter();
      setCentroMapa({ lat: c.lat, lng: c.lng });
    };
    map.addEventListener('moveend', alMover);
    return () => {
      map.removeEventListener('moveend', alMover);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── El mapa sigue al TEMA de la app ──────────────────────
  useEffect(() => {
    const onTema = () => setEstilo(getEstiloMapa());
    window.addEventListener('rt_theme', onTema);
    return () => window.removeEventListener('rt_theme', onTema);
  }, []);

  // ── Tocar el mapa = guardar un lugar AHÍ (se conserva) ──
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

  // ── Marcadores de TUS lugares ───────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    const layer = lugaresLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    markerRefs.current = {};

    for (const l of lugaresParaMapa) {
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
        `<div style="font-weight:800;font-size:13px;margin-bottom:2px;color:#1d1d1f">${cat.emoji} ${esc(l.nombre)}</div>` +
        `<div style="opacity:.75;font-size:11px;margin-bottom:6px;color:${GRIS_TXT}">${esc(cat.nombre)}${l.distrito ? ` · ${esc(l.distrito)}` : ''}${distTxt}</div>` +
        `<div style="font-size:11.5px;line-height:1.6;color:#1d1d1f">` +
        (l.calificacion > 0 ? `<div><b>Tu nota:</b> <span style="color:#f59e0b">${estrellasDe(l.calificacion)}</span></div>` : '') +
        (l.precio != null ? `<div><b>Precio:</b> S/ ${l.precio.toFixed(2)}</div>` : '') +
        (l.costo && l.costo !== 'desconocido'
          ? `<div><b>Tarifa:</b> <span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${COLOR_PIN[l.costo]};border:1px solid #dde1e4;margin-right:4px;vertical-align:middle"></span>${ETIQUETA_COSTO[l.costo]}</div>` : '') +
        (l.accesible != null ? `<div><b>♿ Accesibilidad:</b> ${l.accesible ? 'Accesible' : 'No accesible'}</div>` : '') +
        (l.horario ? `<div><b>Horario:</b> ${esc(l.horario)}</div>` : '') +
        (l.nota ? `<div style="opacity:.85">${esc(l.nota)}</div>` : '') +
        `</div>` +
        `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">${navLinks}</div>` +
        `</div>`;

      const m = L.marker([l.lat, l.lng], { icon }).bindPopup(popup, { className: 'rtsv-popup', closeButton: true });
      markerRefs.current[l.id] = m;
      m.addTo(layer);
    }

    // Ajustar vista SOLO cuando cambia el conjunto filtrado —
    // con margen arriba (botones) y abajo (el panel asomado)
    const clave = `${lugaresParaMapa.length}-${filtroCategoria || 'todos'}-${filtroCosto || 'todos'}`;
    if (clave !== claveVistaRef.current) {
      claveVistaRef.current = clave;
      if (lugaresParaMapa.length > 0) {
        const bounds = L.latLngBounds(lugaresParaMapa.map((l) => [l.lat, l.lng] as [number, number]));
        if (miPosicion) bounds.extend([miPosicion.lat, miPosicion.lng]);
        map.fitBounds(bounds, { paddingTopLeft: [40, 72], paddingBottomRight: [40, ALTO_PEEK + 24] });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lugaresParaMapa, miPosicion, filtroCategoria, filtroCosto]);

  // ── ⚡ Baños públicos: pines SOLO LO VISIBLE + TOPE ──────
  // La base OSM es solo lectura: etiquetas «Gratis / De pago /
  // Clientes / WC» según tarifa, con popup para navegar o guardar
  // en TU guía. Solo se dibujan los que caen en la vista (más un
  // margen) y con un tope: las más cercanas al centro ganan.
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
    /** pines dibujados ahora (idx → marker) — solo la vista */
    const dibujadas = new Map<number, L.Marker>();
    /** tope según el modo: las etiquetas pesan más que los puntitos */
    const tope = modoEtiqueta ? MAX_ETIQUETAS : MAX_PUNTITOS;

    const cull = () => {
      const map = mapRef.current;
      if (!map) return;
      // vista actual + 35% de margen: sin titileo al arrastrar
      const enVista = map.getBounds().pad(0.35);
      const c = map.getCenter();

      // 1) sacar los pines que salieron de la vista
      for (const [idx, m] of dibujadas) {
        if (!enVista.contains(m.getLatLng())) {
          layer.removeLayer(m);
          dibujadas.delete(idx);
          if (banosMarkerRefs.current[idx] === m) delete banosMarkerRefs.current[idx];
        }
      }

      // 2) dibujar los que entraron (y pasan el filtro de tarifa),
      //    al tope: los más cercanos al centro de la vista ganan
      const candidatos: { b: BanoPublicoOSM; d: number }[] = [];
      for (const b of BANOS_PUBLICOS_OSM) {
        if (filtroCosto && b.costo !== filtroCosto) continue;
        if (dibujadas.has(b.idx)) continue;
        if (!enVista.contains([b.lat, b.lng])) continue;
        candidatos.push({ b, d: Math.abs(b.lat - c.lat) + Math.abs(b.lng - c.lng) });
      }
      candidatos.sort((x, y) => x.d - y.d);
      const cupo = tope - dibujadas.size;
      if (cupo > 0) {
        for (const { b } of candidatos.slice(0, cupo)) {
          const m = crearMarkerBano(b, modoEtiqueta, prefNav);
          dibujadas.set(b.idx, m);
          banosMarkerRefs.current[b.idx] = m;
          m.addTo(layer);
        }
      }

      // 3) respetar el tope: si sobran pines (zoom OUT), afuera
      //    los más lejanos al centro
      while (dibujadas.size > tope) {
        let peorIdx: number | null = null;
        let peorD = -1;
        let peorM: L.Marker | null = null;
        for (const [idx, m] of dibujadas) {
          const p = m.getLatLng();
          const dd = Math.abs(p.lat - c.lat) + Math.abs(p.lng - c.lng);
          if (dd > peorD) {
            peorD = dd;
            peorIdx = idx;
            peorM = m;
          }
        }
        if (peorIdx == null || !peorM) break;
        layer.removeLayer(peorM);
        dibujadas.delete(peorIdx);
        if (banosMarkerRefs.current[peorIdx] === peorM) delete banosMarkerRefs.current[peorIdx];
      }

      // 4) tarjetita pedida por «Baño urgente» o la lista: si el
      //    pin ya se dibujó, se abre su popup
      const pend = popupPendienteBanoRef.current;
      if (pend != null) {
        popupPendienteBanoRef.current = null;
        banosMarkerRefs.current[pend]?.openPopup();
      }
    };

    cullBanosRef.current = cull;
    cull(); // dibujar lo visible YA, sin esperar al primer moveend
    // NOTA: sin depender de miPosicion a propósito — así NO se
    // reconstruyen los pines con cada tic del GPS.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verBanosPublicos, modoEtiqueta, filtroCosto]);

  // ── Guardar baño público desde el popup (clicks delegados) ──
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
      `<span style="position:absolute;inset:0;border-radius:50%;background:#1a73e8;opacity:0.35;animation:rtmapPing 1.8s ease-out infinite"></span>` +
      `<div style="position:absolute;inset:4px;border-radius:50%;background:#1a73e8;border:2.5px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.55)"></div>` +
      `</div>`;
    const icon = L.divIcon({ className: '', html, iconSize: [22, 22], iconAnchor: [11, 11] });
    if (miPosMarkerRef.current) {
      miPosMarkerRef.current.setLatLng([miPosicion.lat, miPosicion.lng]);
      miPosMarkerRef.current.setIcon(icon);
    } else {
      miPosMarkerRef.current = L.marker([miPosicion.lat, miPosicion.lng], { icon, zIndexOffset: 1000 })
        .bindTooltip('Tú', { className: 'rtsv-tooltip', direction: 'top', offset: [0, -12] })
        .addTo(map);
    }
  }, [miPosicion]);

  // ── Esc = salir (si no hay nada abierto encima) ──────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (modalLugar || catsAbierto) return; // primero cierra el modal
      if (urgente) {
        setUrgente(null);
        return;
      }
      onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalLugar, catsAbierto, urgente, onClose]);

  // ── Arrastre del panel inferior (dedo o mouse) ──────────
  const iniciarArrastre = (e: React.PointerEvent<HTMLDivElement>) => {
    // no arrastrás desde los controles (chips/buscador/botones)
    if ((e.target as HTMLElement).closest('button, input, a, [data-no-arrastrar]')) return;
    arrastreRef.current = { y0: e.clientY, h0: altoRef.current, movio: false };
    hojaRef.current?.classList.add('rtsv-sin-transicion');
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const moverArrastre = (e: React.PointerEvent<HTMLDivElement>) => {
    const a = arrastreRef.current;
    if (!a) return;
    const dy = a.y0 - e.clientY;
    if (Math.abs(dy) > 6) a.movio = true;
    const h = clamp(a.h0 + dy, ALTO_PEEK, altoFull());
    altoRef.current = h;
    if (hojaRef.current) hojaRef.current.style.height = `${h}px`;
    contRef.current?.style.setProperty('--sv-sheet-h', `${h}px`);
  };

  const soltarArrastre = () => {
    const a = arrastreRef.current;
    if (!a) return;
    arrastreRef.current = null;
    hojaRef.current?.classList.remove('rtsv-sin-transicion');
    if (!a.movio) {
      // toque seco sobre el asa: cicla peek → medio → full
      const orden: Snap[] = ['peek', 'medio', 'full'];
      setSnap(orden[(orden.indexOf(snap) + 1) % 3]);
      return;
    }
    // soltó: imantá al snap más cercano
    const h = altoRef.current;
    const dists: [Snap, number][] = [
      ['peek', Math.abs(h - ALTO_PEEK)],
      ['medio', Math.abs(h - altoMedio())],
      ['full', Math.abs(h - altoFull())],
    ];
    dists.sort((x, y) => x[1] - y[1]);
    setSnap(dists[0][0]);
  };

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

  const nombreEstilo = estilo === 'oscuro' ? 'Oscuro' : estilo === 'claro' ? 'Claro' : 'Estándar';

  /** 🚻 Centrar el mapa en un baño público y abrir su tarjetita —
   * con el culling su pin puede no estar dibujado todavía: el
   * mapa vuela hasta él, el culling lo dibuja y se abre solo. */
  const abrirPopupBanoPublico = (b: BanoPublicoOSM) => {
    const map = mapRef.current;
    if (!map) return;
    const ya = banosMarkerRefs.current[b.idx];
    if (ya) {
      map.setView([b.lat, b.lng], 17, { animate: true });
      ya.openPopup();
      return;
    }
    // primero el pedido, DESPUÉS el vuelo: el moveend dispara el
    // culling, que dibuja el pin y abre su tarjetita
    popupPendienteBanoRef.current = b.idx;
    map.setView([b.lat, b.lng], 17, { animate: true });
  };

  /** 🚻 BAÑO URGENTE: mira TU guía Y la base pública — gana el
   *  más cercano de los dos. Sin GPS vivo → fix puntual. */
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
    const mio = masCercanoPorCategoria('bano', pos.lat, pos.lng);
    const publico = banoPublicoMasCercano(pos.lat, pos.lng);

    if (!mio && !publico) {
      toast(
        'No encontré baños cerca',
        'Guardá uno con el botón «+» la próxima vez que veas uno bueno — este botón es ORO en ruta',
        'warning'
      );
      return;
    }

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
      if (mapRef.current) {
        mapRef.current.setView([mio.lugar.lat, mio.lugar.lng], 16, { animate: true });
        markerRefs.current[mio.lugar.id]?.openPopup();
      }
      toast('🚻 Baño más cercano', `${mio.lugar.nombre} · a ${formatearDistancia(mio.distM)}`, 'success');
    }
  };

  /** 💾 Guardar un baño de la base pública en TU guía */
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

  /** ➕ Guardar aquí (desde mi ubicación GPS actual) */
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
    accesible?: boolean;
  }) => {
    if (!modalLugar) return;
    if (modalLugar.lugar) {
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
    setFilaAbierta(null);
    if (urgente?.tipo === 'mio' && urgente.ld.lugar.id === l.id) setUrgente(null);
    toast('🗑️ Lugar borrado', l.nombre, 'info');
  };

  const verEnMapa = (l: LugarSupervivencia) => {
    if (mapRef.current) {
      mapRef.current.setView([l.lat, l.lng], 16, { animate: true });
      markerRefs.current[l.id]?.openPopup();
    }
  };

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
    ev.target.value = '';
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
      } catch {
        toast('No se pudo leer', 'El archivo no es un JSON válido', 'error');
      }
    };
    reader.readAsText(archivo);
  };

    // ── RENDER ──────────────────────────────────────────────

  /** colores de los chips de tarifa tal cual el diseño */
  const chipsTarifa: { c: CostoBano; label: string }[] = [
    { c: 'gratis', label: 'Gratis' },
    { c: 'pago', label: 'Con pago' },
    { c: 'clientes', label: 'Clientes' },
    { c: 'desconocido', label: 'Sin dato' },
  ];

  const distritos = new Set(estado.lugares.map((l) => l.distrito).filter(Boolean)).size;

  return (
    <>
      {/* ═══ PANTALLA COMPLETA: el mapa vive abajo de todo ═══ */}
      <div
        ref={contRef}
        className="rtsv-pantalla fixed inset-0 z-50 overflow-hidden bg-slate-200 select-none"
        style={{ '--sv-sheet-h': `${altoHoja}px` } as React.CSSProperties}
      >
        {/* estilos de la pantalla (popups claros, chips, asa del panel) */}
        <style>{`
          @keyframes rtmapPing { 0% { transform: scale(1); opacity: .6 } 100% { transform: scale(2.6); opacity: 0 } }
          .rtsv-pantalla .leaflet-container { background: ${estilo === 'claro' ? '#e8eef6' : '#0f172a'}; font-family: inherit; }
          .rtsv-pantalla .leaflet-bottom.leaflet-right { bottom: calc(var(--sv-sheet-h, 272px) + 4px); }
          .rtsv-pantalla .leaflet-control-attribution { background: rgba(255,255,255,.74) !important; color: ${GRIS_TXT} !important; font-size: 9px !important; }
          .rtsv-pantalla .leaflet-control-attribution a { color: #1b7a2f !important; }
          .rtsv-popup .leaflet-popup-content-wrapper { background: #ffffff; color: #1d1d1f; border-radius: 16px; border: 1px solid ${LINEA_FILA}; box-shadow: 0 10px 28px rgba(15,23,42,.2); }
          .rtsv-popup .leaflet-popup-tip { background: #ffffff; border: 1px solid ${LINEA_FILA}; }
          .rtsv-popup .leaflet-popup-content { margin: 12px 14px; font-size: 12px; line-height: 1.5; }
          .rtsv-popup a.leaflet-popup-close-button { color: ${GRIS_TXT} !important; }
          .rtsv-tooltip.leaflet-tooltip { background: #ffffff; color: #1d1d1f; border: 1px solid ${LINEA_FILA}; font-size: 11px; font-weight: 700; box-shadow: 0 2px 6px rgba(15,23,42,.14); }
          .rtsv-tooltip.leaflet-tooltip::before { border-top-color: #ffffff; }
          .rtsv-chips-scroll { scrollbar-width: none; -ms-overflow-style: none; }
          .rtsv-chips-scroll::-webkit-scrollbar { display: none; }
          .rtsv-hoja { transition: height 300ms cubic-bezier(.2,.8,.2,1); }
          .rtsv-hoja.rtsv-sin-transicion { transition: none !important; }
          .rtsv-lista-scroll { overscroll-behavior: contain; }
          .rtsv-lista-scroll::-webkit-scrollbar { width: 5px; }
          .rtsv-lista-scroll::-webkit-scrollbar-thumb { background: ${BORDE_CHIP}; border-radius: 3px; }
        `}</style>

        {/* Mapa: TODO el ancho y alto (diseño) */}
        <div ref={mapDivRef} className="absolute inset-0 z-0" />

        {/* input oculto de importación de respaldo (ajustes) */}
        <input ref={importInputRef} type="file" accept=".json,application/json" onChange={importar} className="hidden" />

        {/* ═══ Barra superior: salir (izquierda) + estilo (derecha) ═══ */}
        <div className="absolute top-3 left-3 right-3 z-[600] flex items-center justify-between gap-2 pointer-events-none">
          <div className="flex items-center gap-2 pointer-events-auto">
            <button
              onClick={onClose}
              className="w-11 h-11 rounded-full bg-white text-[#1d1d1f] shadow-lg flex items-center justify-center active:scale-95 transition-transform"
              aria-label="Salir del Modo Supervivencia"
              title="Salir (Esc)"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <span className="hidden sm:flex items-center gap-1.5 h-11 px-4 rounded-full bg-white shadow-lg text-[#1d1d1f] text-[13px] font-bold">
              🧭 Supervivencia
            </span>
          </div>
          <button
            onClick={cambiarEstilo}
            className="pointer-events-auto h-11 px-4 rounded-full bg-white shadow-lg text-[#1d1d1f] text-[12px] font-bold active:scale-95 transition-transform flex items-center gap-1.5"
            title="Cambiar el estilo del mapa (oscuro / claro / estándar)"
          >
            🎨 {nombreEstilo}
          </button>
        </div>

        {/* ═══ BAÑO URGENTE: tarjetita sobre el mapa ═══ */}
        {urgente && (
          <div className="absolute top-[68px] left-1/2 -translate-x-1/2 z-[650] w-[min(92vw,430px)] rounded-3xl bg-white shadow-2xl px-4 py-3.5">
            <div className="flex items-start gap-3">
              <div
                className="w-11 h-11 rounded-2xl flex items-center justify-center text-xl shrink-0 border"
                style={{
                  backgroundColor: urgente.tipo === 'mio' ? '#38bdf822' : `${TEAL}1a`,
                  borderColor: urgente.tipo === 'mio' ? '#38bdf866' : `${TEAL}55`,
                }}
              >
                🚻
              </div>
              <div className="min-w-0 flex-1">
                <p
                  className="text-[9.5px] font-black uppercase tracking-wider"
                  style={{ color: urgente.tipo === 'mio' ? '#0284c7' : TEAL }}
                >
                  {urgente.tipo === 'mio' ? 'Baño más cercano · tu guía' : 'Baño público más cercano · base OpenStreetMap'}
                </p>
                <p className="text-[15.5px] font-black text-[#1d1d1f] leading-tight truncate">
                  {urgente.tipo === 'mio' ? urgente.ld.lugar.nombre : urgente.bano.nombre || 'Baño público'}
                </p>
                <p className="text-[12px] mt-0.5" style={{ color: GRIS_TXT }}>
                  {urgente.tipo === 'mio'
                    ? `a ${formatearDistancia(urgente.ld.distM)}` +
                      (urgente.ld.lugar.precio != null ? ` · S/ ${urgente.ld.lugar.precio.toFixed(2)}` : '') +
                      (urgente.ld.lugar.costo ? ` · ${ETIQUETA_COSTO[urgente.ld.lugar.costo]}` : '')
                    : `a ${formatearDistancia(urgente.distM)} · ${ETIQUETA_COSTO[urgente.bano.costo]}` +
                      (urgente.bano.horario ? ` · 🕒 ${urgente.bano.horario}` : '') +
                      ' — confirmá al llegar'}
                </p>
                {urgente.tipo === 'mio' && urgente.ld.lugar.nota && (
                  <p className="text-[10.5px] truncate mt-0.5" style={{ color: GRIS_TXT }}>
                    📝 {urgente.ld.lugar.nota}
                  </p>
                )}
              </div>
              <div className="flex flex-col items-end gap-1.5 shrink-0">
                <button
                  onClick={() => setUrgente(null)}
                  className="p-1.5 rounded-xl hover:bg-slate-100 transition-colors"
                  style={{ color: GRIS_TXT }}
                  title="Cerrar"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex items-center gap-2 mt-3">
              <NavegarButton
                lat={urgente.tipo === 'mio' ? urgente.ld.lugar.lat : urgente.bano.lat}
                lng={urgente.tipo === 'mio' ? urgente.ld.lugar.lng : urgente.bano.lng}
                size="md"
                label="Ir ya"
              />
              {urgente.tipo === 'mio' ? (
                <button
                  onClick={() => {
                    setModalLugar({
                      lat: urgente.ld.lugar.lat,
                      lng: urgente.ld.lugar.lng,
                      lugar: urgente.ld.lugar,
                    });
                  }}
                  className="px-3.5 h-9 rounded-xl text-[11px] font-bold active:scale-95 transition-transform"
                  style={{ color: GRIS_TXT }}
                  title="Editar tu nota y calificación"
                >
                  ✏️ Editar
                </button>
              ) : (
                <button
                  onClick={() => guardarBanoPublico(urgente.bano)}
                  className="px-3.5 h-9 rounded-xl text-[11px] font-bold active:scale-95 transition-transform"
                  style={{ color: GRIS_TXT }}
                  title="Guardar este baño en tu guía, con tu nota"
                >
                  💾 Guardar
                </button>
              )}
            </div>
          </div>
        )}

        {/* ═══ Botones flotantes que cabalgan el panel ═══ */}
        <div
          className="pointer-events-none absolute inset-x-0 z-[600] mx-auto flex max-w-2xl items-end justify-between px-4"
          style={{ bottom: 'calc(var(--sv-sheet-h, 272px) + 26px)' }}
        >
          {/* 🚻 Baño urgente — el botón ORO en ruta */}
          <button
            onClick={buscarBanoUrgente}
            className="pointer-events-auto flex items-center gap-2 h-12 pl-4 pr-5 rounded-full text-white text-[13.5px] font-bold shadow-xl active:scale-95 transition-transform"
            style={{ backgroundColor: TEAL }}
            title="El baño más cercano: tu guía + la base pública"
          >
            <ToiletIcon className="w-[18px] h-[18px]" /> Baño urgente
          </button>

          {/* ◎ Mi ubicación (con el puntito de estado del GPS) */}
          <button
            onClick={centrarEnMi}
            className="pointer-events-auto relative w-12 h-12 rounded-full bg-white text-[#1d1d1f] shadow-xl flex items-center justify-center active:scale-95 transition-transform"
            title={gpsEstado === 'ok' ? 'Ir a mi posición' : 'Sin GPS todavía'}
            aria-label="Ir a mi ubicación"
          >
            <LocateFixed className="w-[21px] h-[21px]" />
            <span
              className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full border-2 border-white"
              style={{ backgroundColor: gpsEstado === 'ok' ? '#16a34a' : gpsEstado === 'buscando' ? '#f59e0b' : '#ef4444' }}
            />
          </button>
        </div>

        {/* ═══ PANEL INFERIOR que sube y baja (diseño) ═══ */}
        <div
          ref={hojaRef}
          className="rtsv-hoja absolute bottom-0 left-0 right-0 z-[500] mx-auto max-w-2xl w-full bg-white rounded-t-[24px] shadow-[0_-3px_12px_rgba(0,0,0,.18)] flex flex-col"
          style={{ height: altoHoja }}
        >
          {/* asa: tocá para abrir más, arrastrá para subirla/bajarla */}
          <div
            className="shrink-0 cursor-grab active:cursor-grabbing touch-none py-2.5 flex justify-center"
            onPointerDown={iniciarArrastre}
            onPointerMove={moverArrastre}
            onPointerUp={soltarArrastre}
            onPointerCancel={soltarArrastre}
            title="Tocá para abrir más · arrastrá para subir o bajar"
          >
            <div className="w-10 h-[5px] rounded-full" style={{ backgroundColor: '#c9ced3' }} />
          </div>

          {/* buscador + guardar (＋) + ajustes (⚙) — diseño */}
          <div className="shrink-0 flex items-center gap-2.5 px-4 pb-2.5">
            <div className="relative flex-1 min-w-0">
              <SearchIcon
                className="absolute left-4 top-1/2 -translate-y-1/2 w-[18px] h-[18px] pointer-events-none"
                style={{ color: GRIS_TXT }}
              />
              <input
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar un lugar..."
                aria-label="Buscar un lugar"
                className="w-full h-12 rounded-full pl-11 pr-10 text-[15px] text-[#1d1d1f] placeholder:text-[#8a9099] bg-[#eef0f2] border-0 focus:outline-none focus:ring-2 focus:ring-[#0d7a6e]/40"
              />
              {busqueda && (
                <button
                  onClick={() => setBusqueda('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-slate-200 transition-colors"
                  style={{ color: GRIS_TXT }}
                  aria-label="Limpiar búsqueda"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <button
              onClick={guardarAqui}
              className="w-12 h-12 rounded-full bg-[#1d1d1f] text-white shadow-lg flex items-center justify-center active:scale-95 transition-transform shrink-0"
              title="Guardar un lugar donde estoy (GPS)"
              aria-label="Guardar lugar aquí"
            >
              <Plus className="w-[22px] h-[22px]" />
            </button>
            <button
              onClick={() => {
                setPanelAjustes((p) => !p);
                if (!panelAjustes) setSnap('full');
              }}
              className="w-12 h-12 rounded-full bg-[#eef0f2] text-[#1d1d1f] shadow-sm flex items-center justify-center active:scale-95 transition-transform shrink-0"
              title="Ajustes: baños públicos, categorías, estilo del mapa, respaldo"
              aria-label="Ajustes"
            >
              <SettingsIcon className="w-[21px] h-[21px]" />
            </button>
          </div>

          {/* chips de filtro — diseño + tus categorías (conservadas) */}
          {!panelAjustes && (
            <div className="rtsv-chips-scroll shrink-0 flex items-center gap-2 px-4 pb-2.5 overflow-x-auto">
              <button
                onClick={() => {
                  setFiltroCosto(null);
                  setFiltroCategoria(null);
                }}
                className="shrink-0 h-[42px] px-4 rounded-full text-[13px] font-semibold border transition-all active:scale-95"
                style={
                  !filtroCosto && !filtroCategoria
                    ? { backgroundColor: TEAL, color: '#fff', borderColor: TEAL }
                    : { backgroundColor: '#fff', color: '#1d1d1f', borderColor: BORDE_CHIP }
                }
              >
                Todos
              </button>
              {chipsTarifa.map(({ c, label }) => {
                const activo = filtroCosto === c && !filtroCategoria;
                return (
                  <button
                    key={c}
                    onClick={() => {
                      setFiltroCategoria(null);
                      setFiltroCosto(filtroCosto === c ? null : c);
                    }}
                    className="shrink-0 h-[42px] px-4 rounded-full text-[13px] font-semibold border transition-all active:scale-95"
                    style={
                      activo
                        ? { backgroundColor: TEAL, color: '#fff', borderColor: TEAL }
                        : { backgroundColor: '#fff', color: '#1d1d1f', borderColor: BORDE_CHIP }
                    }
                    title={`${ETIQUETA_COSTO[c]} (${CONTEO_COSTO[c]} en la base pública)`}
                  >
                    {label}
                  </button>
                );
              })}
              {/* separador + tus categorías (se conservan) */}
              {estado.categorias.some((c) => estado.lugares.some((l) => l.categoriaId === c.id) || filtroCategoria === c.id) && (
                <span className="shrink-0 w-px h-6 mx-1" style={{ backgroundColor: LINEA_FILA }} />
              )}
              {estado.categorias.map((c) => {
                const n = estado.lugares.filter((l) => l.categoriaId === c.id).length;
                if (n === 0 && filtroCategoria !== c.id) return null; // chips solo con lugares
                const activa = filtroCategoria === c.id;
                return (
                  <button
                    key={c.id}
                    onClick={() => {
                      setFiltroCosto(null);
                      setFiltroCategoria(filtroCategoria === c.id ? null : c.id);
                    }}
                    className="shrink-0 h-[42px] px-4 rounded-full text-[13px] font-semibold border transition-all active:scale-95 flex items-center gap-1.5"
                    style={
                      activa
                        ? { backgroundColor: c.color, color: '#fff', borderColor: c.color }
                        : { backgroundColor: '#fff', color: '#1d1d1f', borderColor: BORDE_CHIP }
                    }
                  >
                    <span>{c.emoji}</span> {c.nombre}
                  </button>
                );
              })}
            </div>
          )}

          {/* ═══ contenido del panel: AJUSTES (⚙) ═══ */}
          {panelAjustes ? (
            <div className="rtsv-lista-scroll flex-1 overflow-y-auto px-5 pb-6">
              <div className="flex items-center gap-3 pt-1 pb-3 border-b" style={{ borderColor: LINEA_FILA }}>
                <button
                  onClick={() => setPanelAjustes(false)}
                  className="w-10 h-10 rounded-full bg-[#eef0f2] flex items-center justify-center active:scale-95 transition-transform"
                  aria-label="Volver a la lista"
                >
                  <ChevronLeft className="w-5 h-5 text-[#1d1d1f]" />
                </button>
                <p className="text-[16px] font-bold text-[#1d1d1f]">Ajustes</p>
              </div>

              {/* 🚻 Baños públicos */}
              <button
                onClick={() => setVerBanosPublicos((v) => !v)}
                className="w-full flex items-center gap-3 py-3.5 border-b text-left"
                style={{ borderColor: LINEA_FILA }}
              >
                <span className="w-10 h-10 rounded-full flex items-center justify-center text-lg shrink-0" style={{ backgroundColor: `${TEAL}14` }}>
                  🚻
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14.5px] font-bold text-[#1d1d1f]">Baños públicos</span>
                  <span className="block text-[12px]" style={{ color: GRIS_TXT }}>
                    {BANOS_PUBLICOS_OSM.length} en el Perú · 🟢 {CONTEO_COSTO.gratis} gratis · ⚫ {CONTEO_COSTO.pago} de pago · 🟠 {CONTEO_COSTO.clientes} clientes · ⚪ {CONTEO_COSTO.desconocido} sin dato
                  </span>
                </span>
                <span
                  className="w-11 h-[26px] rounded-full p-[3px] shrink-0 transition-colors"
                  style={{ backgroundColor: verBanosPublicos ? TEAL : '#c9ced3' }}
                >
                  <span
                    className="block w-5 h-5 rounded-full bg-white shadow transition-transform"
                    style={{ transform: verBanosPublicos ? 'translateX(20px)' : 'translateX(0)' }}
                  />
                </span>
              </button>

              {/* 🏷️ Categorías */}
              <button
                onClick={() => setCatsAbierto(true)}
                className="w-full flex items-center gap-3 py-3.5 border-b text-left"
                style={{ borderColor: LINEA_FILA }}
              >
                <span className="w-10 h-10 rounded-full flex items-center justify-center text-lg shrink-0" style={{ backgroundColor: '#f59e0b18' }}>
                  <TagIcon className="w-5 h-5 text-[#a35200]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14.5px] font-bold text-[#1d1d1f]">Categorías</span>
                  <span className="block text-[12px]" style={{ color: GRIS_TXT }}>
                    {estado.categorias.length} en total — creá las tuyas (nombre + emoji + color)
                  </span>
                </span>
                <span className="shrink-0 text-[13px]" style={{ color: GRIS_TXT }}>
                  ›
                </span>
              </button>

              {/* 🎨 Estilo del mapa */}
              <div className="flex items-center gap-3 py-3.5 border-b" style={{ borderColor: LINEA_FILA }}>
                <span className="w-10 h-10 rounded-full flex items-center justify-center text-lg shrink-0" style={{ backgroundColor: '#38bdf814' }}>
                  🎨
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14.5px] font-bold text-[#1d1d1f]">Estilo del mapa</p>
                  <div className="flex gap-2 mt-1.5">
                    {(['oscuro', 'claro', 'estandar'] as EstiloMapa[]).map((e) => (
                      <button
                        key={e}
                        onClick={() => {
                          setEstilo(e);
                          import('../services/mapStyle').then(({ setEstiloMapa }) => setEstiloMapa(e));
                        }}
                        className="h-8 px-3.5 rounded-full text-[12px] font-semibold border transition-all active:scale-95"
                        style={
                          estilo === e
                            ? { backgroundColor: TEAL, color: '#fff', borderColor: TEAL }
                            : { backgroundColor: '#fff', color: '#1d1d1f', borderColor: BORDE_CHIP }
                        }
                      >
                        {e === 'oscuro' ? 'Oscuro' : e === 'claro' ? 'Claro' : 'Estándar'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 📡 GPS */}
              <div className="flex items-center gap-3 py-3.5 border-b" style={{ borderColor: LINEA_FILA }}>
                <span className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: gpsEstado === 'ok' ? '#16a34a14' : '#ef444414' }}>
                  {gpsEstado === 'ok' ? '📡' : gpsEstado === 'buscando' ? <Loader2 className="w-5 h-5 animate-spin text-[#a35200]" /> : <RefreshCw className="w-5 h-5 text-[#ef4444]" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14.5px] font-bold text-[#1d1d1f]">GPS</p>
                  <p className="text-[12px]" style={{ color: GRIS_TXT }}>
                    {gpsEstado === 'ok'
                      ? 'Activo — distancias reales desde tu posición'
                      : gpsEstado === 'buscando'
                        ? 'Buscando… la lista ordena por el centro del mapa'
                        : 'Sin señal — la lista ordena por el centro del mapa'}
                  </p>
                </div>
                {gpsEstado !== 'ok' && (
                  <button
                    onClick={() => setReintentosGPS((n) => n + 1)}
                    className="shrink-0 h-9 px-3.5 rounded-full text-[12px] font-semibold border active:scale-95 transition-transform"
                    style={{ borderColor: BORDE_CHIP, color: '#1d1d1f' }}
                  >
                    Reintentar
                  </button>
                )}
              </div>

              {/* 💾 Respaldo */}
              <div className="flex items-center gap-3 py-3.5 border-b" style={{ borderColor: LINEA_FILA }}>
                <span className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: '#0d7a6e14' }}>
                  💾
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14.5px] font-bold text-[#1d1d1f]">Respaldo de tu guía</p>
                  <p className="text-[12px]" style={{ color: GRIS_TXT }}>
                    {estado.lugares.length} lugares · {distritos} {distritos === 1 ? 'distrito' : 'distritos'} — exportalo o reponé el tuyo
                  </p>
                </div>
                <button
                  onClick={exportar}
                  className="shrink-0 h-9 px-3.5 rounded-full text-[12px] font-semibold border flex items-center gap-1.5 active:scale-95 transition-transform"
                  style={{ borderColor: BORDE_CHIP, color: '#1d1d1f' }}
                >
                  <Download className="w-3.5 h-3.5" /> Exportar
                </button>
                <button
                  onClick={() => importInputRef.current?.click()}
                  className="shrink-0 h-9 px-3.5 rounded-full text-[12px] font-semibold border flex items-center gap-1.5 active:scale-95 transition-transform"
                  style={{ borderColor: BORDE_CHIP, color: '#1d1d1f' }}
                >
                  <Upload className="w-3.5 h-3.5" /> Importar
                </button>
              </div>

              {/* privacidad + datos */}
              <div className="pt-4 space-y-1.5">
                <p className="text-[11.5px] leading-relaxed" style={{ color: GRIS_TXT }}>
                  🔒 Tu guía vive SOLO en este teléfono — nada sube a la nube. La lista anda SIN internet; solo el mapa gasta datos.
                </p>
                <p className="text-[11.5px] leading-relaxed" style={{ color: GRIS_TXT }}>
                  👆 Tocá el mapa para guardar un lugar ahí. 🗺️ Datos de baños públicos: {ATRIBUCION_OSM} — base de solo lectura.
                </p>
              </div>
            </div>
          ) : (
            /* ═══ contenido del panel: LISTA por cercanía ═══ */
            <div className="rtsv-lista-scroll flex-1 overflow-y-auto">
              {/* sin GPS: honesto — ordena por el centro del mapa */}
              {!miPosicion && listaUnificada.length > 0 && (
                <p className="px-5 pt-2 pb-1 text-[11px]" style={{ color: GRIS_TXT }}>
                  📍 Sin GPS — orden por el centro del mapa
                </p>
              )}

              {listaUnificada.length === 0 ? (
                <div className="px-6 py-10 text-center">
                  <p className="text-4xl mb-3">🧭</p>
                  <p className="text-[15px] font-bold text-[#1d1d1f]">
                    {estado.lugares.length === 0 ? 'Tu guía está vacía' : 'Nada con ese filtro'}
                  </p>
                  <p className="text-[12.5px] mt-1.5 max-w-sm mx-auto leading-relaxed" style={{ color: GRIS_TXT }}>
                    {estado.lugares.length === 0
                      ? 'Mirá las etiquetas del mapa: son baños públicos de la base — tocá una y «Guardar en mi guía». O guardá tu primer lugar con el botón «+», tocando el mapa o buscando su dirección.'
                      : 'Probá otro filtro o limpiá la búsqueda.'}
                  </p>
                </div>
              ) : (
                <>
                  {listaUnificada.slice(0, nFilas).map((f) => {
                    const esMio = f.tipo === 'mio';
                    const key = esMio ? `mio-${f.ld.lugar.id}` : `pub-${f.bano.idx}`;
                    const abierto = filaAbierta === key;
                    const lugar = esMio ? f.ld.lugar : null;
                    const bano = esMio ? null : f.bano;
                    const cat = lugar ? categoriaPorId(lugar.categoriaId) : null;
                    const colorTile = esMio
                      ? cat?.color || '#f43f5e'
                      : bano!.costo === 'desconocido'
                        ? COLOR_TILE_SIN_DATO
                        : COLOR_PIN[bano!.costo];
                    const distM = f.distM;
                    return (
                      <div key={key} className="border-t" style={{ borderColor: LINEA_FILA }}>
                        {/* fila principal (diseño): icono · nombre · dirección · tarifa · distancia */}
                        <div
                          className="flex items-start gap-3 px-5 py-3 cursor-pointer hover:bg-slate-50 transition-colors"
                          onClick={() => (esMio && lugar ? verEnMapa(lugar) : bano ? verBanoSeedEnMapa(bano) : undefined)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') (esMio && lugar ? verEnMapa(lugar) : bano ? verBanoSeedEnMapa(bano) : undefined);
                          }}
                        >
                          <span
                            className="w-10 h-10 rounded-full flex items-center justify-center text-lg shrink-0 border"
                            style={{ backgroundColor: `${colorTile}1a`, borderColor: `${colorTile}59` }}
                            title={esMio ? 'Ver en el mapa' : 'Ver en el mapa (base pública)'}
                          >
                            {esMio ? cat?.emoji : '🚻'}
                          </span>

                          <div className="min-w-0 flex-1">
                            <p className="text-[15px] font-bold text-[#1d1d1f] leading-tight truncate">
                              {esMio ? lugar!.nombre : bano!.nombre || 'Baño público'}
                            </p>
                            {/* dirección / origen — SI hay dato; si no hay, no se inventa */}
                            {esMio && lugar ? (
                              (lugar.distrito || lugar.horario || lugar.nota) && (
                                <p className="text-[12.5px] mt-0.5 truncate" style={{ color: GRIS_TXT }}>
                                  {[lugar.distrito, lugar.horario ? `🕒 ${lugar.horario}` : '', !lugar.distrito && !lugar.horario ? lugar.nota : '']
                                    .filter(Boolean)
                                    .join(' · ')}
                                </p>
                              )
                            ) : (
                              <p className="text-[12.5px] mt-0.5 truncate" style={{ color: GRIS_TXT }}>
                                {bano!.horario ? `🕒 ${bano!.horario}` : 'Base pública OpenStreetMap'}
                              </p>
                            )}
                            {/* tarifa (si se sabe) + accesibilidad (solo si la marcaste) + extras tuyos */}
                            <div className="flex items-center flex-wrap gap-x-3.5 gap-y-0.5 mt-[3px] text-[12.5px]">
                              {esMio && lugar?.costo && lugar.costo !== 'desconocido' && (
                                <b style={{ color: COLOR_PIN[lugar.costo] }}>{ETIQUETA_COSTO[lugar.costo]}</b>
                              )}
                              {!esMio && bano!.costo !== 'desconocido' && (
                                <b style={{ color: COLOR_PIN[bano!.costo] }}>{ETIQUETA_COSTO[bano!.costo]}</b>
                              )}
                              {esMio && lugar?.accesible != null && (
                                <span style={{ color: GRIS_TXT }}>♿ {lugar.accesible ? 'Accesible' : 'No accesible'}</span>
                              )}
                              {esMio && lugar?.calificacion > 0 && (
                                <span className="font-bold text-[#f59e0b]">{estrellasDe(lugar.calificacion)}</span>
                              )}
                              {esMio && lugar?.precio != null && (
                                <span className="font-bold" style={{ color: '#1b7a2f' }}>
                                  S/ {lugar.precio.toFixed(2)}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* distancia (si hay origen) */}
                          {distM >= 0 && (
                            <span className="text-[14px] font-bold text-[#1d1d1f] shrink-0 pt-1.5">{formatearDistancia(distM)}</span>
                          )}

                          {/* ⋯ acciones */}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setFilaAbierta(abierto ? null : key);
                            }}
                            className="w-8 h-8 -mr-1 mt-1 rounded-full flex items-center justify-center shrink-0 active:scale-90 transition-transform"
                            style={{ color: GRIS_TXT }}
                            aria-label="Más acciones"
                            title={esMio ? 'Navegar · editar · borrar' : 'Navegar · guardar en mi guía'}
                          >
                            <MoreHorizontal className="w-[18px] h-[18px]" />
                          </button>
                        </div>

                        {/* acciones de la fila (⋯) — nada se pierde */}
                        {abierto && (
                          <div className="flex items-center flex-wrap gap-2 px-5 pb-3 pl-[72px]">
                            <NavegarButton
                              lat={esMio ? lugar!.lat : bano!.lat}
                              lng={esMio ? lugar!.lng : bano!.lng}
                              size="sm"
                            />
                            {esMio && lugar && (
                              <>
                                <button
                                  onClick={() => setModalLugar({ lat: lugar.lat, lng: lugar.lng, lugar })}
                                  className="flex items-center gap-1.5 h-9 px-3.5 rounded-full text-[12px] font-semibold border active:scale-95 transition-transform"
                                  style={{ borderColor: BORDE_CHIP, color: '#1d1d1f' }}
                                >
                                  <Pencil className="w-3.5 h-3.5" /> Editar
                                </button>
                                {confirmandoBorrar === lugar.id ? (
                                  <button
                                    onClick={() => borrarLugar(lugar)}
                                    className="flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-red-600 text-white text-[12px] font-bold animate-pulse"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" /> ¿Borrar de verdad?
                                  </button>
                                ) : (
                                  <button
                                    onClick={() => {
                                      setConfirmandoBorrar(lugar.id);
                                      setTimeout(() => setConfirmandoBorrar((c) => (c === lugar.id ? null : c)), 2600);
                                    }}
                                    className="flex items-center gap-1.5 h-9 px-3.5 rounded-full text-[12px] font-semibold border active:scale-95 transition-transform"
                                    style={{ borderColor: '#fca5a5', color: '#dc2626' }}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" /> Borrar
                                  </button>
                                )}
                              </>
                            )}
                            {!esMio && bano && (
                              <button
                                onClick={() => guardarBanoPublico(bano)}
                                className="flex items-center gap-1.5 h-9 px-3.5 rounded-full text-[12px] font-semibold border active:scale-95 transition-transform"
                                style={{ borderColor: `${TEAL}55`, color: TEAL }}
                              >
                                💾 Guardar en mi guía
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* seguir viendo más */}
                  {listaUnificada.length > nFilas && (
                    <button
                      onClick={() => setNFilas((n) => n + 30)}
                      className="w-full py-3.5 text-[13px] font-bold active:bg-slate-50 transition-colors"
                      style={{ color: TEAL }}
                    >
                      Mostrar más ({listaUnificada.length - nFilas} restantes)
                    </button>
                  )}

                  <p className="px-5 py-3 text-[10.5px] leading-relaxed" style={{ color: '#8a9099' }}>
                    🗺️ Datos de baños públicos: {ATRIBUCION_OSM} · base de solo lectura — tu guía sigue siendo tuya y privada 🔒
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ═══ MODALES (por encima de la pantalla completa) ═══ */}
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
    </>
  );
};

export default SupervivenciaView;

