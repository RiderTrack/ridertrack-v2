// ═══════════════════════════════════════════════════════════
// 🔄 BANNER + PANTALLITA DE ACTUALIZACIÓN (FASE BN + BO).
// FASE BN: chequeo silencioso al abrir la app; si hay versión
// nueva, banner arriba de todo con botón «Descargar» (abre el
// link directo del APK en el navegador → lo instalás ENCIMA,
// misma firma → tus datos y tu sesión quedan).
// FASE BO: LA PANTALLITA — si hay versión nueva, al abrir la
// app salta SOLA una ventana al centro «¡Hay una nueva
// versión! — Actualizar ahora» (imposible de perder). Con
// «Más tarde» (o tocando afuera) se cierra y queda el banner
// verde arriba como recordatorio para cuando quieras. La ✖ del
// banner la pospone hasta el PRÓXIMO release.
// ═══════════════════════════════════════════════════════════
import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, X } from 'lucide-react';
import {
  buscarUltimaVersion,
  esMasNueva,
  ignorarVersion,
  versionIgnorada,
  abrirDescargaApk,
  type InfoActualizacion,
} from '../services/actualizacion';

export const BannerActualizacion: React.FC = () => {
  const [info, setInfo] = useState<InfoActualizacion | null>(null);
  // 🔄 FASE BO: la pantallita salta SOLA apenas abre la app
  const [pantallitaAbierta, setPantallitaAbierta] = useState(false);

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

  if (!info) return null;

  // ═══════════════════════════════════════════════════════
  // 🔄 FASE BO: LA PANTALLITA — modal al centro, se aparece
  // sola. «Actualizar ahora» descarga e instala encima;
  // «Más tarde» (o tocar afuera) la cierra y deja el banner.
  // ═══════════════════════════════════════════════════════
  if (pantallitaAbierta) {
    const notas = (info.notas || '').trim();
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-label="Nueva versión disponible"
        data-testid="modal-actualizacion"
        onClick={() => setPantallitaAbierta(false)}
      >
        <div
          className="w-full max-w-sm rounded-2xl border border-emerald-500/40 bg-slate-900 p-5 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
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
            onClick={() => {
              abrirDescargaApk(info.urlApk);
              setPantallitaAbierta(false);
            }}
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
        </div>
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════
  // Banner (FASE BN) — queda arriba de todo como recordatorio
  // después de cerrar la pantallita. ✖ = posponer este release.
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
        onClick={() => abrirDescargaApk(info.urlApk)}
        className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white transition-all hover:bg-emerald-500 active:scale-[0.98]"
        data-testid="boton-descargar-actualizacion"
      >
        <Download className="h-4 w-4" /> Descargar v{info.version}
      </button>
    </div>
  );
};
