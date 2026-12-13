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

export const VERSION_APP = '0.11.39';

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
