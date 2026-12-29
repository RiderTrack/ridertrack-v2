// ═══════════════════════════════════════════════════════════
// 🧭 SUPERVIVENCIA RIDER — FASE SV (v0.12.0)
// ───────────────────────────────────────────────────────────
// TU GUÍA PERSONAL DE RUTA: los lugares que te salvan el día
// recorriendo Lima — baños, comida barata, mecánicos, llanterías,
// zonas de descanso con sombra y las categorías que quieras
// agregar. Todo vive SOLO en este teléfono (localStorage
// `rt_supervivencia_{uid}`): ni Firestore ni la nube ni nadie
// más ve dónde comes ni dónde vas al baño (privacidad de oro).
//
// Funciona SIN INTERNET: la lista con distancias (Haversine) se
// calcula contra el GPS y no necesita red; solo el mapa pide
// tiles. Respaldo manual: exportar/importar JSON.
//
// Mismo patrón que refrigerio/odómetro: localStorage + evento
// 'rt-supervivencia-cambio' para que todas las vistas vean lo
// mismo al instante.
// ═══════════════════════════════════════════════════════════

import { useEffect, useState } from 'react';

// ── Modelo ────────────────────────────────────────────────

/** ¿Cuánto cuesta usar el lugar? (FASE BQ v0.14.0 — para
 *  baños: gratis/pago/clientes; aplicá a lo que quieras) */
export type CostoLugar = 'gratis' | 'pago' | 'clientes' | 'desconocido';

/** Un lugar que te salva la ruta (baño, menú, taller…) */
export interface LugarSupervivencia {
  id: string;
  nombre: string;
  categoriaId: string;
  lat: number;
  lng: number;
  /** Nota libre: "pide clave en caja", "menú criollo S/ 8"… */
  nota: string;
  /** Precio de referencia en soles (S/) — opcional */
  precio?: number;
  /** Calificación 1-5 (la tuya, no la de Google) */
  calificacion: number;
  /** Horario libre: "L-S 8-22", "solo almuerzos"… */
  horario?: string;
  /** Distrito detectado (geocodificación inversa, si hubo red) */
  distrito?: string;
  /** ¿Cuánto cuesta usarlo? (v0.14.0 — 🟢 gratis · 🔴 pago · 🟠 clientes) */
  costo?: CostoLugar;
  /** ♿ ¿Se puede entrar con silla/andadera? (v0.15.0 — solo lo
   *  que VOS marcaste al guardar/editar; undefined = sin dato) */
  accesible?: boolean;
  creadoEn: number;
  actualizadoEn: number;
}

/** Categoría de lugar (fábrica + personalizadas) */
export interface CategoriaSupervivencia {
  id: string;
  nombre: string;
  emoji: string;
  /** color hex del pin en el mapa */
  color: string;
  /** false = viene de fábrica · true = la creaste vos */
  personalizada: boolean;
}

export interface EstadoSupervivencia {
  lugares: LugarSupervivencia[];
  categorias: CategoriaSupervivencia[];
}

const EVENTO = 'rt-supervivencia-cambio';
const CLAVE_PREFIJO = 'rt_supervivencia_';

/** Categorías de fábrica — las esenciales del rider de Lima */
export const CATEGORIAS_FABRICA: CategoriaSupervivencia[] = [
  { id: 'bano', nombre: 'Baño', emoji: '🚻', color: '#38bdf8', personalizada: false },
  { id: 'comida', nombre: 'Comida barata', emoji: '🍽️', color: '#f59e0b', personalizada: false },
  { id: 'mecanico', nombre: 'Mecánico', emoji: '🔧', color: '#94a3b8', personalizada: false },
  { id: 'llanteria', nombre: 'Llantería', emoji: '🛞', color: '#a8a29e', personalizada: false },
  { id: 'descanso', nombre: 'Descanso / Sombra', emoji: '🌳', color: '#10b981', personalizada: false },
  { id: 'recarga', nombre: 'Recarga (tomacorriente)', emoji: '🔌', color: '#8b5cf6', personalizada: false },
  { id: 'agua', nombre: 'Agua / Hielo', emoji: '💧', color: '#06b6d4', personalizada: false },
];

function clave(uid?: string | null): string {
  return `${CLAVE_PREFIJO}${uid || 'anon'}`;
}

function leer(uid?: string | null): EstadoSupervivencia {
  try {
    const raw = localStorage.getItem(clave(uid));
    if (raw) {
      const p = JSON.parse(raw) as Partial<EstadoSupervivencia>;
      return {
        lugares: Array.isArray(p.lugares) ? p.lugares : [],
        // categorías de fábrica SIEMPRE presentes (fusión: si una
        // de fábrica se agregó en una versión vieja con otro color,
        // gana la guardada — el usuario pudo editarla… o borrarla:
        // la borrada NO se re-agrega al volver a cargar)
        categorias: Array.isArray(p.categorias) ? p.categorias : [...CATEGORIAS_FABRICA],
      };
    }
  } catch {
    // sin storage / JSON roto → arranco de fábrica
  }
  return { lugares: [], categorias: [...CATEGORIAS_FABRICA] };
}

function escribir(uid: string | null | undefined, e: EstadoSupervivencia) {
  try {
    localStorage.setItem(clave(uid), JSON.stringify(e));
  } catch {
    // sin storage — igual avisamos a los componentes montados
  }
  window.dispatchEvent(new CustomEvent(EVENTO, { detail: e }));
}

// ── Geometría: distancia Haversine (sin red, sin Google) ──

/** Distancia en metros entre dos coordenadas (Haversine) */
export function distanciaMetros(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number
): number {
  const R = 6371000; // radio terrestre en m
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(bLat - aLat);
  const dLng = rad(bLng - aLng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** "a 850 m" / "a 3.2 km" — para las tarjetas de la lista */
export function formatearDistancia(metros: number): string {
  if (metros < 1000) return `${Math.round(metros)} m`;
  return `${(metros / 1000).toFixed(metros < 10000 ? 1 : 0)} km`;
}

/** Lugar + distancia precalculada (para listas ordenadas) */
export interface LugarConDistancia {
  lugar: LugarSupervivencia;
  distM: number;
}

// ── Acciones puras (usables fuera de React) ──────────────

export function accionesSupervivencia(uid?: string | null) {
  const obtener = () => leer(uid);

  /** Guardar un lugar nuevo (lat/lng ya resueltos) */
  const agregarLugar = (
    datos: Pick<LugarSupervivencia, 'nombre' | 'categoriaId' | 'lat' | 'lng'> &
      Partial<Pick<LugarSupervivencia, 'nota' | 'precio' | 'calificacion' | 'horario' | 'distrito' | 'costo' | 'accesible'>>
  ): LugarSupervivencia => {
    const e = obtener();
    const ahora = Date.now();
    const lugar: LugarSupervivencia = {
      id: `SV-${ahora}-${Math.random().toString(36).slice(2, 8)}`,
      nombre: datos.nombre.trim() || 'Sin nombre',
      categoriaId: datos.categoriaId,
      lat: datos.lat,
      lng: datos.lng,
      nota: (datos.nota || '').trim(),
      precio: typeof datos.precio === 'number' && !isNaN(datos.precio) ? datos.precio : undefined,
      calificacion: Math.min(5, Math.max(0, Math.round(datos.calificacion || 0))),
      horario: (datos.horario || '').trim() || undefined,
      distrito: (datos.distrito || '').trim() || undefined,
      costo: datos.costo && datos.costo !== 'desconocido' ? datos.costo : undefined,
      accesible: typeof datos.accesible === 'boolean' ? datos.accesible : undefined,
      creadoEn: ahora,
      actualizadoEn: ahora,
    };
    escribir(uid, { ...e, lugares: [lugar, ...e.lugares] });
    return lugar;
  };

  /** Editar un lugar existente (por id) */
  const editarLugar = (id: string, cambios: Partial<LugarSupervivencia>): void => {
    const e = obtener();
    escribir(uid, {
      ...e,
      lugares: e.lugares.map((l) =>
        l.id === id
          ? {
              ...l,
              ...cambios,
              // los textos se limpian igual que al crear
              nota: (cambios.nota ?? l.nota).trim(),
              horario: ((cambios.horario ?? l.horario) || '').trim() || undefined,
              distrito: ((cambios.distrito ?? l.distrito) || '').trim() || undefined,
              actualizadoEn: Date.now(),
            }
          : l
      ),
    });
  };

  /** Borrar un lugar */
  const eliminarLugar = (id: string): void => {
    const e = obtener();
    escribir(uid, { ...e, lugares: e.lugares.filter((l) => l.id !== id) });
  };

  /** Crear una categoría propia (nombre + emoji + color) */
  const agregarCategoria = (
    nombre: string,
    emoji: string,
    color: string
  ): CategoriaSupervivencia | null => {
    const limpio = nombre.trim();
    if (!limpio) return null;
    const e = obtener();
    const id = `cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const cat: CategoriaSupervivencia = {
      id,
      nombre: limpio,
      emoji: emoji || '📍',
      color: color || '#f43f5e',
      personalizada: true,
    };
    escribir(uid, { ...e, categorias: [...e.categorias, cat] });
    return cat;
  };

  /** Borrar una categoría — SOLO si no tiene lugares
   *  (nunca dejamos lugares huérfanos). Devuelve true si borró. */
  const eliminarCategoria = (id: string): boolean => {
    const e = obtener();
    const enUso = e.lugares.filter((l) => l.categoriaId === id).length;
    if (enUso > 0) return false;
    escribir(uid, { ...e, categorias: e.categorias.filter((c) => c.id !== id) });
    return true;
  };

  /** Los lugares con su distancia a MI posición, ordenados del
   *  más cercano al más lejos (opcionalmente filtrados por
   *  categoría y por texto nombre/nota/distrito). */
  const ordenarPorCercania = (
    miLat: number,
    miLng: number,
    categoriaId?: string | null,
    texto?: string
  ): LugarConDistancia[] => {
    const e = obtener();
    const t = (texto || '').toLowerCase().trim();
    return e.lugares
      .filter((l) => (categoriaId ? l.categoriaId === categoriaId : true))
      .filter((l) =>
        t
          ? `${l.nombre} ${l.nota} ${l.distrito || ''} ${l.horario || ''}`
              .toLowerCase()
              .includes(t)
          : true
      )
      .map((l) => ({
        lugar: l,
        distM: distanciaMetros(miLat, miLng, l.lat, l.lng),
      }))
      .sort((a, b) => a.distM - b.distM);
  };

  /** El lugar MÁS CERCANO de una categoría — el corazón del
   *  botón «🚻 Baño urgente». null si no hay ninguno guardado. */
  const masCercanoPorCategoria = (
    categoriaId: string,
    miLat: number,
    miLng: number
  ): LugarConDistancia | null => {
    const todos = ordenarPorCercania(miLat, miLng, categoriaId);
    return todos.length > 0 ? todos[0] : null;
  };

  return {
    obtener,
    agregarLugar,
    editarLugar,
    eliminarLugar,
    agregarCategoria,
    eliminarCategoria,
    ordenarPorCercania,
    masCercanoPorCategoria,
  };
}

// ── Respaldo: exportar / importar (JSON) ──────────────────

export interface RespaldoSupervivencia {
  formato: 'ridertrack-supervivencia';
  version: 1;
  exportadoEn: string; // ISO
  lugares: LugarSupervivencia[];
  categorias: CategoriaSupervivencia[];
}

/** Genera el JSON de respaldo (lugares + categorías propias) */
export function generarRespaldo(uid?: string | null): RespaldoSupervivencia {
  const e = leer(uid);
  return {
    formato: 'ridertrack-supervivencia',
    version: 1,
    exportadoEn: new Date().toISOString(),
    lugares: e.lugares,
    categorias: e.categorias,
  };
}

/** Valida que un JSON parezca un respaldo nuestro */
export function esRespaldoValido(data: unknown): data is RespaldoSupervivencia {
  const d = data as Partial<RespaldoSupervivencia> | null;
  return (
    !!d &&
    d.formato === 'ridertrack-supervivencia' &&
    Array.isArray(d.lugares) &&
    Array.isArray(d.categorias) &&
    d.lugares.every(
      (l) =>
        l &&
        typeof l.id === 'string' &&
        typeof l.lat === 'number' &&
        typeof l.lng === 'number' &&
        typeof l.nombre === 'string' &&
        typeof l.categoriaId === 'string'
    )
  );
}

export interface ResultadoImportacion {
  /** lugares agregados (nuevos) */
  agregados: number;
  /** lugares actualizados (mismo id, más nuevos) */
  actualizados: number;
  /** categorías nuevas importadas */
  categoriasNuevas: number;
}

/** Importa un respaldo FUSIONANDO con lo actual: mismos id se
 *  actualizan (gana el más reciente por actualizadoEn), los
 *  nuevos se agregan. Las categorías se fusionan por id/nombre. */
export function importarRespaldo(
  uid: string | null | undefined,
  respaldo: RespaldoSupervivencia
): ResultadoImportacion {
  const e = leer(uid);
  const ahora = Date.now();
  let agregados = 0;
  let actualizados = 0;

  // ── categorías: fusión por id (las de fábrica ya están) ──
  const categoriasFinales = [...e.categorias];
  const idsCat = new Set(categoriasFinales.map((c) => c.id));
  const nombresCat = new Set(categoriasFinales.map((c) => c.nombre.toLowerCase()));
  let categoriasNuevas = 0;
  for (const c of respaldo.categorias || []) {
    if (!c || !c.id || !c.nombre) continue;
    if (!idsCat.has(c.id) && !nombresCat.has(String(c.nombre).toLowerCase())) {
      categoriasFinales.push({
        ...c,
        personalizada: c.personalizada !== false, // sin flag = propia
      });
      idsCat.add(c.id);
      nombresCat.add(String(c.nombre).toLowerCase());
      categoriasNuevas++;
    }
  }

  // ── lugares: fusión por id (gana el actualizadoEn más nuevo) ──
  const porId = new Map(e.lugares.map((l) => [l.id, l]));
  for (const l of respaldo.lugares || []) {
    const existente = porId.get(l.id);
    if (!existente) {
      porId.set(l.id, { ...l, creadoEn: l.creadoEn || ahora, actualizadoEn: l.actualizadoEn || ahora });
      agregados++;
    } else if ((l.actualizadoEn || 0) > (existente.actualizadoEn || 0)) {
      porId.set(l.id, { ...existente, ...l });
      actualizados++;
    }
  }

  escribir(uid, {
    lugares: Array.from(porId.values()),
    categorias: categoriasFinales,
  });

  return { agregados, actualizados, categoriasNuevas };
}

// ── Hook React: estado vivo + acciones ────────────────────

export function useSupervivencia(uid?: string | null) {
  const [estado, setEstado] = useState<EstadoSupervivencia>(() => leer(uid));

  // Refrescar al montar / cambiar uid
  useEffect(() => {
    setEstado(leer(uid));
  }, [uid]);

  // Sincronización entre vistas (mismo patrón de toda la app)
  useEffect(() => {
    const onCambio = () => setEstado(leer(uid));
    window.addEventListener(EVENTO, onCambio);
    return () => window.removeEventListener(EVENTO, onCambio);
  }, [uid]);

  const acciones = accionesSupervivencia(uid);

  /** Lookup rápido id → categoría */
  const categoriaPorId = (id: string): CategoriaSupervivencia =>
    estado.categorias.find((c) => c.id === id) || {
      id,
      nombre: 'Otra',
      emoji: '📍',
      color: '#f43f5e',
      personalizada: true,
    };

  return { estado, categoriaPorId, ...acciones };
}

// ── Estrellas: formato de calificación para tarjetas ──────

/** '★★★★☆' según la calificación (vacía si 0) */
export function estrellasDe(calificacion: number): string {
  const n = Math.min(5, Math.max(0, Math.round(calificacion)));
  return '★'.repeat(n) + '☆'.repeat(5 - n);
}
