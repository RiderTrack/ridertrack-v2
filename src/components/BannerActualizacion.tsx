// ═══════════════════════════════════════════════════════════
// 🔄 BANNER DE ACTUALIZACIÓN (FASE BN) — como el de MusicTrack:
// chequeo silencioso al abrir la app; si hay versión nueva, un
// banner arriba de todo con el botón «Descargar» (abre el link
// directo del APK en el navegador → lo instalás ENCIMA, misma
// firma → tus datos y tu sesión quedan). Se puede posponer con
// la ✖ hasta el próximo release.
// ═══════════════════════════════════════════════════════════
import React, { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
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

  // chequeo silencioso al montar (una sola vez por apertura de app)
  useEffect(() => {
    let vivo = true;
    void buscarUltimaVersion().then((i) => {
      if (vivo && i && esMasNueva(i) && versionIgnorada() !== i.tag) setInfo(i);
    });
    return () => {
      vivo = false;
    };
  }, []);

  if (!info) return null;

  return (
    <div
      className="mb-3 rounded-2xl border border-emerald-500/40 bg-gradient-to-br from-emerald-500/10 via-slate-900/80 to-slate-900/80 p-3"
      role="status"
      aria-label="Nueva versión disponible"
      data-testid="banner-actualizacion"
    >
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 border border-emerald-500/40 bg-emerald-500/20">
          <Download className="w-4 h-4 text-emerald-400" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-black text-emerald-300 leading-tight">🔄 Nueva versión disponible — v{info.version}</p>
          <p className="text-[11px] text-emerald-200/70 leading-snug">
            Descargala e instalala encima: tu sesión, tu caja y tus datos quedan igual.
          </p>
        </div>
        <button
          onClick={() => {
            ignorarVersion(info.tag);
            setInfo(null);
          }}
          className="p-1.5 rounded-lg text-emerald-400/70 hover:text-emerald-300 hover:bg-emerald-500/10 transition-colors flex-shrink-0"
          title="Posponer — no molestar hasta la próxima versión"
          aria-label="Posponer esta versión"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <button
        onClick={() => abrirDescargaApk(info.urlApk)}
        className="mt-2.5 w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold transition-all active:scale-[0.98] flex items-center justify-center gap-2"
        data-testid="boton-descargar-actualizacion"
      >
        <Download className="w-4 h-4" /> Descargar v{info.version}
      </button>
    </div>
  );
};
