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
} from '../utils/supervivenciaCore';

interface SupervivenciaViewProps {
  uid?: string | null;
  onShowToast?: (title: string, desc?: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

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
  const [urgente, setUrgente] = useState<LugarConDistancia | null>(null);

  // ── Mapa Leaflet ─────────────────────────────────────────
  const [estilo, setEstilo] = useState<EstiloMapa>(() => getEstiloMapa());
  const mapDivRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.LayerGroup | null>(null);
  const lugaresLayerRef = useRef<L.LayerGroup | null>(null);
  const miPosMarkerRef = useRef<L.Marker | null>(null);
  const claveVistaRef = useRef('');
  const markerRefs = useRef<Record<string, L.Marker>>({});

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
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      lugaresLayerRef.current = null;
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

  /** 🚻 BAÑO URGENTE: el baño guardado MÁS cercANO, listo para
   *  navegar. Sin GPS vivo → un fix puntual; sin baños guardados
   *  → aviso honesto (y el tip de guardarlos). */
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
    // el baño de fábrica; si no guardaste ninguno, aviso honesto
    if (!estado.lugares.some((l) => l.categoriaId === 'bano')) {
      toast(
        'No tenés baños guardados',
        'Guardá uno con 📍 Guardar aquí la próxima vez que veas uno bueno — este botón es ORO en ruta',
        'warning'
      );
      return;
    }
    const masCercano = masCercanoPorCategoria('bano', pos.lat, pos.lng);
    if (!masCercano) return;
    setUrgente(masCercano);
    // centrar el mapa en él y abrir su popup
    if (mapRef.current) {
      mapRef.current.setView([masCercano.lugar.lat, masCercano.lugar.lng], 16, { animate: true });
      markerRefs.current[masCercano.lugar.id]?.openPopup();
    }
    toast('🚻 Baño más cercano', `${masCercano.lugar.nombre} · a ${formatearDistancia(masCercano.distM)}`, 'success');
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
    if (urgente?.lugar.id === l.id) setUrgente(null);
    toast('🗑️ Lugar borrado', l.nombre, 'info');
  };

  const verEnMapa = (l: LugarSupervivencia) => {
    if (mapRef.current) {
      mapRef.current.setView([l.lat, l.lng], 16, { animate: true });
      markerRefs.current[l.id]?.openPopup();
    }
  };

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
      {urgente && (
        <div className="p-4 rounded-2xl bg-gradient-to-br from-sky-500/15 via-slate-800 to-slate-800 border border-sky-500/40 shadow-xl">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-12 h-12 rounded-2xl bg-sky-500/20 border border-sky-500/40 flex items-center justify-center text-2xl shrink-0">
                🚻
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-wide text-sky-300">Baño más cercano</p>
                <p className="text-lg font-black text-white leading-tight truncate">{urgente.lugar.nombre}</p>
                <p className="text-xs text-slate-300">
                  a {formatearDistancia(urgente.distM)}
                  {urgente.lugar.precio != null ? ` · S/ ${urgente.lugar.precio.toFixed(2)}` : ''}
                  {urgente.lugar.calificacion > 0 ? ` · ${estrellasDe(urgente.lugar.calificacion)}` : ''}
                </p>
                {urgente.lugar.nota && (
                  <p className="text-[11px] text-slate-400 truncate mt-0.5">{urgente.lugar.nota}</p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <NavegarButton lat={urgente.lugar.lat} lng={urgente.lugar.lng} size="md" label="Ir ya" />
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
              ? 'Guardá tu primer lugar: tocá «📍 Guardar aquí» cuando estés en un baño limpio o un menú barato, tocá el mapa donde lo viste, o buscá su dirección al guardar.'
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
