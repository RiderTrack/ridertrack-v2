// ═══════════════════════════════════════════════════════════
// 🔄 BANNER + PANTALLITA DE ACTUALIZACIÓN (FASE BN + BO + BP).
// FASE BN: chequeo silencioso al abrir la app; si hay versión
// nueva, banner arriba de todo con botón «Descargar».
// FASE BO: LA PANTALLITA — salta SOLA al centro «¡Hay una nueva
// versión! — Actualizar ahora». «Más tarde» (o tocar afuera) la
// cierra y queda el banner verde arriba como recordatorio. La ✖
// del banner la pospone hasta el PRÓXIMO release.
// FASE BP: LA DESCARGA SE VE — «Actualizar ahora» ya no tira el
// link al navegador y listo: la app baja el APK ELLA MISMA con
// barra de progreso EN VIVO (porcentaje + cuántos MB van), y al
// terminar lo guarda en la carpeta Documentos del teléfono con
// los pasos para instalar ENCIMA. Si algo falla → «Reintentar»
// o descargar por el navegador como siempre (respaldo).
// ═══════════════════════════════════════════════════════════
import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FolderOpen, RefreshCw, X } from 'lucide-react';
import {
  buscarUltimaVersion,
  descargarApkConProgreso,
  esMasNueva,
  ignorarVersion,
  versionIgnorada,
  abrirDescargaApk,
  type InfoActualizacion,
  type ProgresoDescarga,
} from '../services/actualizacion';
import { descargarArchivo } from '../utils/descargaArchivo';

/** Bytes → "4.2 MB" legible para el ojo del rider. */
const aMb = (bytes: number): string => `${(bytes / 1048576).toFixed(1)} MB`;

type EstadoPantallita = 'info' | 'descargando' | 'listo' | 'error';

export const BannerActualizacion: React.FC = () => {
  const [info, setInfo] = useState<InfoActualizacion | null>(null);
  // 🔄 FASE BO: la pantallita salta SOLA apenas abre la app
  const [pantallitaAbierta, setPantallitaAbierta] = useState(false);
  // 🔄 FASE BP: la descarga se VE — estados de la pantallita
  const [estado, setEstado] = useState<EstadoPantallita>('info');
  const [progreso, setProgreso] = useState<ProgresoDescarga>({ recibidos: 0, total: 0, porcentaje: 0 });
  const [dondeQuedo, setDondeQuedo] = useState<'documentos' | 'compartido' | 'web' | null>(null);
  const [errorDescarga, setErrorDescarga] = useState('');
  const controlDescarga = useRef<AbortController | null>(null);

  // chequeo silencioso al montar (una sola vez por apertura de app)
  useEffect(() => {
    let vivo = true;
    void buscarUltimaVersion().then((i) => {
      if (vivo && i && esMasNueva(i) && versionIgnorada() !== i.tag) {
        setInfo(i);
        // 🔄 FASE BO: versión nueva sin posponer → pantallita al centro,
        // automática, sin que la tengas que ir a buscar
        setPantallitaAbierta(true);
      }
    });
    return () => {
      vivo = false;
    };
  }, []);

  // ⬇️ FASE BP: Ajustes («Buscar actualización ahora») también abre
  // esta pantallita — así hay UNA sola experiencia de descarga.
  useEffect(() => {
    const abrir = (ev: Event) => {
      const detalle = (ev as CustomEvent<InfoActualizacion | undefined>).detail;
      if (detalle) {
        setInfo(detalle);
        setEstado('info');
        setPantallitaAbierta(true);
      }
    };
    window.addEventListener('rt-abrir-actualizacion', abrir);
    return () => window.removeEventListener('rt-abrir-actualizacion', abrir);
  }, []);

  // al desmontar: si quedó una descarga viva, cortala (limpieza)
  useEffect(() => () => controlDescarga.current?.abort(), []);

  if (!info) return null;

  // ═══════════════════════════════════════════════════════
  // ⬇️ FASE BP: descargar el APK DENTRO de la app, con la
  // barra avanzando en vivo. Al terminar, guardarArchivo en
  // Documentos (el descargarArchivo de toda la vida).
  // ═══════════════════════════════════════════════════════
  const iniciarDescarga = async (): Promise<void> => {
    setEstado('descargando');
    setErrorDescarga('');
    setProgreso({ recibidos: 0, total: 0, porcentaje: 0 });
    const control = new AbortController();
    controlDescarga.current = control;
    try {
      const blob = await descargarApkConProgreso(
        info.urlApk,
        (p) => setProgreso(p),
        control.signal,
      );
      // APK: Documentos del teléfono (visible en el explorador);
      // web: descarga clásica del navegador. Sin toasts: la
      // pantallita misma cuenta cómo siguió.
      const res = await descargarArchivo(blob, `RiderTrackV2-v${info.version}.apk`, undefined);
      if (res === 'cancelado' || res === null) {
        setErrorDescarga('No se pudo guardar el APK en tu teléfono');
        setEstado('error');
        return;
      }
      setDondeQuedo(res);
      setEstado('listo');
    } catch (e: unknown) {
      // canceló el usuario → volver tranquilo a la pantallita inicial
      if (control.signal.aborted) {
        setEstado('info');
        return;
      }
      setErrorDescarga(e instanceof Error ? e.message : 'falló la descarga');
      setEstado('error');
    }
  };

  // ═══════════════════════════════════════════════════════
  // 🔄 FASE BO+BP: LA PANTALLITA — modal al centro, se aparece
  // sola. Ahora con LA DESCARGA VISIBLE: barra, porcentaje y MB.
  // ═══════════════════════════════════════════════════════
  if (pantallitaAbierta) {
    const notas = (info.notas || '').trim();
    // ¿el servidor no dijo el tamaño? → barra indeterminada (rayitas en movimiento)
    const indeterminada = estado === 'descargando' && progreso.porcentaje === 0;

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-label="Nueva versión disponible"
        data-testid="modal-actualizacion"
        // 🔄 tocar afuera cierra… salvo mientras descarga (no se
        // pierde una descarga de 10 MB por un toque de más)
        onClick={() => {
          if (estado !== 'descargando') setPantallitaAbierta(false);
        }}
      >
        {/* ✨ FASE BP: brillo de la barra (keyframes locales, sin tocar config) */}
        <style>{`
          @keyframes bp-brillo { 0% { transform: translateX(-120%); } 100% { transform: translateX(320%); } }
          @keyframes bp-rayas { 0% { background-position: 0 0; } 100% { background-position: 32px 0; } }
        `}</style>
        <div
          className="w-full max-w-sm rounded-2xl border border-emerald-500/40 bg-slate-900 p-5 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >

          {/* ══ ESTADO 1: info — como siempre, con el botón grande ══ */}
          {estado === 'info' && (
            <>
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl border border-emerald-500/40 bg-emerald-500/20">
                  <RefreshCw className="h-6 w-6 text-emerald-400" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-black leading-tight text-emerald-300">🔄 ¡Hay una nueva versión!</p>
                  <p className="mt-0.5 text-lg font-black leading-tight text-white">RiderTrack v{info.version}</p>
                </div>
              </div>

              <p className="mt-3 text-[12px] leading-relaxed text-slate-300">
                Se instala <b className="text-emerald-300">encima</b> de la que tenés:{' '}
                tu sesión, tu caja y tus datos quedan igual.
              </p>

              {notas && (
                <p className="mt-2 max-h-24 overflow-y-auto rounded-xl border border-slate-700 bg-slate-800/70 p-2.5 text-[11px] leading-snug text-slate-400">
                  {notas.slice(0, 400)}
                  {notas.length > 400 ? '…' : ''}
                </p>
              )}

              <button
                onClick={() => void iniciarDescarga()}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white transition-all hover:bg-emerald-500 active:scale-[0.98]"
                data-testid="boton-actualizar-ahora"
              >
                <Download className="h-4 w-4" /> Actualizar ahora
              </button>

              <button
                onClick={() => setPantallitaAbierta(false)}
                className="mt-2 w-full rounded-xl py-2 text-xs font-semibold text-slate-400 hover:text-slate-200"
                data-testid="boton-mas-tarde"
              >
                Más tarde — seguir usando la app
              </button>
            </>
          )}

          {/* ══ ESTADO 2: descargando — LA DESCARGA SE VE (FASE BP) ══ */}
          {estado === 'descargando' && (
            <div data-testid="estado-descargando">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl border border-emerald-500/40 bg-emerald-500/20">
                  <Download className="h-6 w-6 animate-bounce text-emerald-400" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-black leading-tight text-emerald-300">⬇️ Descargando la actualización…</p>
                  <p className="mt-0.5 text-[11px] font-semibold text-slate-400">
                    {indeterminada
                      ? `ya van ${aMb(progreso.recibidos)}…`
                      : `${aMb(progreso.recibidos)} de ${aMb(progreso.total)}`}
                  </p>
                </div>
                {/* porcentaje grande y claro */}
                <p
                  className="ml-auto flex-shrink-0 text-2xl font-black tabular-nums text-emerald-300"
                  data-testid="porcentaje-actualizacion"
                >
                  {progreso.porcentaje}%
                </p>
              </div>

              {/* la barra de progreso: ancho real = % descargado */}
              <div
                className="mt-4 h-4 w-full overflow-hidden rounded-full border border-emerald-500/30 bg-slate-800"
                role="progressbar"
                aria-valuenow={progreso.porcentaje}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="relative h-full overflow-hidden rounded-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all duration-300"
                  style={
                    indeterminada
                      ? { width: '40%', animation: 'bp-rayas 1.1s linear infinite', backgroundImage: 'repeating-linear-gradient(45deg, #10b981 0 8px, #22d3ee 8px 16px)' }
                      : { width: `${Math.max(progreso.porcentaje, 3)}%` }
                  }
                  data-testid="barra-progreso-actualizacion"
                >
                  {/* brillo que pasa por encima mientras avanza */}
                  {!indeterminada && (
                    <span
                      className="absolute inset-y-0 w-1/3 bg-white/40 blur-sm"
                      style={{ animation: 'bp-brillo 1.6s ease-in-out infinite' }}
                    />
                  )}
                </div>
              </div>
              <p
                className="mt-1.5 text-center text-[10px] font-semibold tabular-nums text-slate-500"
                data-testid="texto-progreso-actualizacion"
              >
                {indeterminada
                  ? 'calculando tamaño…'
                  : `RiderTrackV2-v${info.version}.apk · ${aMb(progreso.total)} en total`}
              </p>

              <button
                onClick={() => controlDescarga.current?.abort()}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 py-2.5 text-xs font-bold text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-200"
                data-testid="boton-cancelar-descarga"
              >
                <X className="h-3.5 w-3.5" /> Cancelar descarga
              </button>
            </div>
          )}

          {/* ══ ESTADO 3: listo — el APK quedó en el teléfono ══ */}
          {estado === 'listo' && (
            <div data-testid="estado-listo">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl border border-emerald-500/40 bg-emerald-500/20">
                  <CheckCircle2 className="h-6 w-6 text-emerald-400" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-black leading-tight text-emerald-300">✅ ¡APK descargado!</p>
                  <p className="mt-0.5 text-[11px] font-semibold leading-snug text-slate-300">
                    {dondeQuedo === 'documentos' && 'Quedó en la carpeta Documentos de tu teléfono'}
                    {dondeQuedo === 'compartido' && 'Quedó guardado en tu teléfono'}
                    {dondeQuedo === 'web' && 'Quedó en las descargas de tu navegador'}
                  </p>
                </div>
              </div>

              <div className="mt-3 rounded-xl border border-slate-700 bg-slate-800/70 p-3">
                <p className="text-[11px] font-black uppercase tracking-wide text-slate-400">Para instalar:</p>
                <ol className="mt-1.5 space-y-1.5 text-[11px] leading-snug text-slate-300">
                  <li className="flex gap-2">
                    <span className="font-black text-emerald-400">1.</span>
                    <span>Abrí <b>Archivos</b> en tu teléfono → carpeta <b>Documentos</b></span>
                  </li>
                  <li className="flex gap-2">
                    <span className="font-black text-emerald-400">2.</span>
                    <span>Tocá <b className="text-emerald-300">RiderTrackV2-v{info.version}.apk</b></span>
                  </li>
                  <li className="flex gap-2">
                    <span className="font-black text-emerald-400">3.</span>
                    <span>Instalá <b>ENCIMA</b>: tu sesión, tu caja y tus datos quedan igual</span>
                  </li>
                </ol>
              </div>

              <button
                onClick={() => setPantallitaAbierta(false)}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white transition-all hover:bg-emerald-500 active:scale-[0.98]"
                data-testid="boton-volver-app"
              >
                <FolderOpen className="h-4 w-4" /> Listo — volver a la app
              </button>
              <button
                onClick={() => abrirDescargaApk(info.urlApk)}
                className="mt-2 w-full rounded-xl py-2 text-xs font-semibold text-slate-400 hover:text-slate-200"
                data-testid="boton-descargar-navegador"
              >
                ¿No encontrás el archivo? Descargar de nuevo por el navegador
              </button>
            </div>
          )}

          {/* ══ ESTADO 4: error — reintentar o ir al navegador ══ */}
          {estado === 'error' && (
            <div data-testid="estado-error">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl border border-amber-500/40 bg-amber-500/20">
                  <AlertTriangle className="h-6 w-6 text-amber-400" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-black leading-tight text-amber-300">😕 No se pudo descargar</p>
                  <p className="mt-0.5 text-[11px] font-semibold leading-snug text-slate-400">{errorDescarga}</p>
                </div>
              </div>

              <button
                onClick={() => void iniciarDescarga()}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white transition-all hover:bg-emerald-500 active:scale-[0.98]"
                data-testid="boton-reintentar-descarga"
              >
                <RefreshCw className="h-4 w-4" /> Reintentar
              </button>
              <button
                onClick={() => abrirDescargaApk(info.urlApk)}
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 py-2.5 text-xs font-bold text-slate-300 hover:bg-slate-800"
                data-testid="boton-descargar-navegador-error"
              >
                <Download className="h-3.5 w-3.5" /> Descargar por el navegador (como siempre)
              </button>
              <button
                onClick={() => setPantallitaAbierta(false)}
                className="mt-2 w-full rounded-xl py-2 text-xs font-semibold text-slate-400 hover:text-slate-200"
              >
                Más tarde — seguir usando la app
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════
  // Banner (FASE BN) — queda arriba de todo como recordatorio
  // después de cerrar la pantallita. ✖ = posponer este release.
  // FASE BP: el botón abre LA PANTALLITA con la descarga visible
  // (misma experiencia, no más link directo al vacío).
  // ═══════════════════════════════════════════════════════
  return (
    <div
      className="mb-3 rounded-2xl border border-emerald-500/40 bg-gradient-to-br from-emerald-500/10 via-slate-900/80 to-slate-900/80 p-3"
      role="status"
      aria-label="Nueva versión disponible"
      data-testid="banner-actualizacion"
    >
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/20">
          <Download className="h-4 w-4 text-emerald-400" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-black leading-tight text-emerald-300">🔄 Nueva versión disponible — v{info.version}</p>
          <p className="text-[11px] leading-snug text-emerald-200/70">
            Descargala e instalala encima: tu sesión, tu caja y tus datos quedan igual.
          </p>
        </div>
        <button
          onClick={() => {
            ignorarVersion(info.tag);
            setInfo(null);
          }}
          className="flex-shrink-0 rounded-lg p-1.5 text-emerald-400/70 transition-colors hover:bg-emerald-500/10 hover:text-emerald-300"
          title="Posponer — no molestar hasta la próxima versión"
          aria-label="Posponer esta versión"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <button
        onClick={() => setPantallitaAbierta(true)}
        className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white transition-all hover:bg-emerald-500 active:scale-[0.98]"
        data-testid="boton-descargar-actualizacion"
      >
        <Download className="h-4 w-4" /> Descargar v{info.version}
      </button>
    </div>
  );
};
