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

export const VERSION_APP = '0.13.0';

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
// ⬇️ FASE BP: LA DESCARGA SE VE — en vez de tirar el link al
// navegador y que la descarga pase «afuera» sin que se vea nada,
// la app baja el APK ELLA MISMA con un fetch por trozos y
// reporta cada MB en vivo (barra de progreso, porcentaje, MB de
// MB). GitHub manda CORS + content-length en los assets de
// release, así que el progreso es REAL (no simulado). Al terminar
// el blob se guarda con el descargarArchivo de siempre (APK →
// carpeta Documentos del teléfono; web → descarga del navegador).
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

/** Descarga el APK con progreso REAL: fetch por stream, cada
 *  trozo recibido avisa cuántos bytes van. El que llama muestra
 *  la barra; si algo falla (sin internet, cortado) rechaza y el
 *  error se muestra en la pantallita con botón «Reintentar» y
 *  respaldo por el navegador (abrirDescargaApk). */
export async function descargarApkConProgreso(
  url: string,
  alProgresar: (p: ProgresoDescarga) => void,
  senal?: AbortSignal,
): Promise<Blob> {
  const r = await fetch(url, { signal: senal });
  if (!r.ok) throw new Error(`GitHub respondió ${r.status} — probá en un rato`);
  // content-length es header CORS-safelisted: se lee siempre
  const total = Number(r.headers.get('content-length') || 0) || 0;

  // WebView sin ReadableStream (raro pero posible) → blob de una
  // y progreso al 100 de un golpe (mejor que romperse)
  if (!r.body) {
    const b = await r.blob();
    alProgresar({ recibidos: b.size, total: b.size || 0, porcentaje: 100 });
    return b;
  }

  const lector = r.body.getReader();
  const pedazos: BlobPart[] = [];
  let recibidos = 0;
  alProgresar({ recibidos: 0, total, porcentaje: total ? 0 : 0 });
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    if (value) {
      pedazos.push(value as unknown as BlobPart);
      recibidos += value.byteLength;
      alProgresar({
        recibidos,
        total: total || recibidos,
        porcentaje: total ? Math.min(100, Math.round((recibidos / total) * 100)) : 0,
      });
    }
  }
  if (!recibidos) throw new Error('La descarga vino vacía — revisá tu internet');
  return new Blob(pedazos, { type: 'application/vnd.android.package-archive' });
}
