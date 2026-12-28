// ═══════════════════════════════════════════════════════════
// 🔄 ACTUALIZACIÓN — actualizador DENTRO de la app (FASE BN).
// Igualito que el de MusicTrack: al abrir la app pregunta por el
// último release público del repo en GitHub (sin token, el repo
// es público y la API permite CORS) y compara con la versión
// instalada. Si hay una más nueva → banner «Descargar» que abre
// el link directo del APK en el navegador → lo bajás y lo
// instalás ENCIMA (misma firma → tus datos y tu sesión quedan).
//
// VERSION_APP = la versión de ESTE bundle (package.json → CI):
// es la única fuente de verdad para comparar. El tag del release
// sigue la convención v0.11.39 → versión 0.11.39.
// ═══════════════════════════════════════════════════════════

export const VERSION_APP = '0.14.2';

const REPO_GITHUB = 'RiderTrack/ridertrack-v2';
const CLAVE_IGNORADA = 'rt_actualizacion_ignorada';
const TIMEOUT_MS = 8000;

export interface InfoActualizacion {
  /** tag del release (v0.11.39) */
  tag: string;
  /** versión limpia (0.11.39) */
  version: string;
  /** link directo al APK firmado */
  urlApk: string;
  /** notas del release */
  notas: string;
  /** fecha de publicación (ISO) */
  fecha: string;
}

interface AssetGitHub {
  name?: string;
  browser_download_url?: string;
}

interface ReleaseGitHub {
  tag_name?: string;
  body?: unknown;
  published_at?: string;
  assets?: AssetGitHub[];
}

/** "v0.11.39-bm" → "0.11.39" (sin prefijo v ni sufijos). */
export function versionDesdeTag(tag: string): string {
  return tag.replace(/^v/i, '').split('-')[0] ?? '';
}

/** Compara semver a.b.c → -1 menor, 0 igual, 1 mayor. Basura → 0. */
export function compararVersiones(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10));
  const pb = b.split('.').map((n) => Number.parseInt(n, 10));
  if (pa.length < 3 || pb.length < 3 || pa.some(Number.isNaN) || pb.some(Number.isNaN)) return 0;
  for (let i = 0; i < 3; i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return 0;
}

/** Último release con APK del repo. null si sin internet, rate-limit o sin asset. */
export async function buscarUltimaVersion(): Promise<InfoActualizacion | null> {
  try {
    const controlador = new AbortController();
    const temporizador = setTimeout(() => controlador.abort(), TIMEOUT_MS);
    try {
      const r = await fetch(`https://api.github.com/repos/${REPO_GITHUB}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json' },
        signal: controlador.signal,
      });
      if (!r.ok) return null;
      const d = (await r.json()) as ReleaseGitHub;
      const apk = (Array.isArray(d.assets) ? d.assets : []).find((a) => a.name?.endsWith('.apk'));
      if (!d.tag_name || !apk?.browser_download_url) return null;
      return {
        tag: d.tag_name,
        version: versionDesdeTag(d.tag_name),
        urlApk: apk.browser_download_url,
        notas: typeof d.body === 'string' ? d.body : '',
        fecha: d.published_at ?? '',
      };
    } finally {
      clearTimeout(temporizador);
    }
  } catch {
    return null; // sin internet / timeout / JSON inválido → silencio
  }
}

/** ¿El release es más nuevo que la versión instalada? */
export function esMasNueva(info: InfoActualizacion): boolean {
  return compararVersiones(info.version, VERSION_APP) > 0;
}

/** El usuario pospuso este release: no molestar hasta el próximo. */
export function ignorarVersion(tag: string): void {
  try {
    localStorage.setItem(CLAVE_IGNORADA, tag);
  } catch {
    /* sin storage → solo esta sesión */
  }
}

/** Tag que el usuario pospuso ('' si nunca). */
export function versionIgnorada(): string {
  try {
    return localStorage.getItem(CLAVE_IGNORADA) || '';
  } catch {
    return '';
  }
}

/** Abre el link del APK — en el WebView de Android los dominios
 *  externos (github.com) abren en el navegador del sistema, que
 *  es quien baja el archivo; en la web abre una pestaña. */
export function abrirDescargaApk(url: string): boolean {
  try {
    window.open(url, '_blank', 'noopener');
    return true;
  } catch {
    return false;
  }
}

// ═══════════════════════════════════════════════════════════
// ⬇️ FASE BP: LA DESCARGA SE VE — v2 (v0.14.1, la que funciona).
// La primera versión bajaba el APK con un fetch() del WebView…
// y en el APK eso SIEMPRE rebotó con «Failed to fetch»: GitHub
// NO manda CORS en los assets de release (ni el 302 de
// github.com ni el balde final envían Access-Control-Allow-
// Origin — problema conocido y documentado de GitHub). El fix
// de verdad (como resolvieron en ionic-team/capacitor#5964):
// bajar NATIVO con @capacitor/filesystem — Filesystem.download
// File usa el HTTP del teléfono (OkHttp), sigue los redirects
// SIN CORS, escribe el APK DIRECTO en la carpeta Documentos y
// tira eventos «progress» con los bytes reales (bytes +
// contentLength, cada ~100ms en Android). En la web no hay
// plugin nativo → la baja el navegador (ahí no hay CORS).
// ═══════════════════════════════════════════════════════════

/** Cuánto llevamos del APK, en vivo. `total` 0 = el servidor
 *  no dijo el tamaño (barra en modo indeterminado). */
export interface ProgresoDescarga {
  /** bytes ya recibidos */
  recibidos: number;
  /** tamaño total en bytes (0 si el servidor no lo informó) */
  total: number;
  /** 0–100 (0 mientras no haya total conocido) */
  porcentaje: number;
}

/** Dónde quedó el APK al terminar la descarga. */
export type DestinoDescargaApk = 'documentos' | 'web';

/** Descarga el APK de la actualización:
 *  - APK: descarga NATIVA (Filesystem.downloadFile) — progreso
 *    REAL por eventos, guarda directo en la carpeta Documentos
 *    del teléfono, sin CORS de por medio.
 *  - Web: la baja el navegador (GitHub no da CORS para fetch).
 * Si algo falla rechaza con Error en español → la pantallita
 * muestra «Reintentar» + el respaldo por el navegador. */
export async function descargarApkConProgreso(
  info: InfoActualizacion,
  alProgresar: (p: ProgresoDescarga) => void,
  senal?: AbortSignal,
): Promise<DestinoDescargaApk> {
  // ── ¿APK (nativo) o web? (import dinámico: la web no lo tiene) ──
  let esApk = false;
  try {
    const { Capacitor } = await import('@capacitor/core');
    esApk = Capacitor.isNativePlatform();
  } catch {
    esApk = false;
  }

  // ── WEB: sin plugin, y GitHub no da CORS para el fetch → que
  // la baje el navegador (con SU barra de progreso) y avisamos
  // dónde quedó. ──
  if (!esApk) {
    abrirDescargaApk(info.urlApk);
    return 'web';
  }

  // ── APK: HTTP NATIVO del teléfono — el muro de GitHub no
  // aplica, los redirects se siguen solos y el progreso llega
  // por eventos reales. Escribe directo en Documentos (el
  // mismo lugar de siempre), pidiendo permiso él solo si hace
  // falta. ──
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const nombre = `RiderTrackV2-v${info.version}.apk`;
  let ultimos: ProgresoDescarga = { recibidos: 0, total: 0, porcentaje: 0 };
  let oyente: { remove: () => Promise<void> } | null = null;
  try {
    oyente = await Filesystem.addListener(
      'progress',
      (p: { url?: string; bytes?: number; contentLength?: number }) => {
        // si el usuario canceló, ignorar lo que siga llegando (la
        // pantallita ya volvió atrás; el archivo que quede a medias
        // se pisa solo en la próxima descarga — no se borra nada)
        if (senal?.aborted) return;
        const recibidos = p.bytes ?? ultimos.recibidos;
        const total = p.contentLength || ultimos.total || 0;
        ultimos = {
          recibidos,
          total,
          porcentaje: total ? Math.min(100, Math.round((recibidos / total) * 100)) : 0,
        };
        alProgresar(ultimos);
      },
    );
    await Filesystem.downloadFile({
      url: info.urlApk,
      path: nombre,
      directory: Directory.Documents,
      recursive: true,
      progress: true, // sin esto no llegan los eventos de progreso
    });
    // si sabemos el total, cerrar la barra al 100% (el último
    // evento puede llegar justo antes de terminar)
    if (!senal?.aborted && ultimos.total) {
      alProgresar({ recibidos: ultimos.total, total: ultimos.total, porcentaje: 100 });
    }
    return 'documentos';
  } catch (e: unknown) {
    if (senal?.aborted) throw new Error('Descarga cancelada');
    const bruto = String((e as { message?: string })?.message || '');
    throw new Error(
      /timeout|timed?\s?out/i.test(bruto)
        ? 'GitHub tardó demasiado — revisá tu internet y reintentá'
        : /failed to fetch|network/i.test(bruto)
          ? 'No se pudo conectar con GitHub — revisá tu internet'
          : 'No se pudo bajar el APK — reintentá o descargalo por el navegador',
    );
  } finally {
    try {
      await oyente?.remove();
    } catch {
      /* ya removido */
    }
  }
}
