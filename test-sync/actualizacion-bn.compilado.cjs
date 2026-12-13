var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/services/actualizacion.ts
var actualizacion_exports = {};
__export(actualizacion_exports, {
  VERSION_APP: () => VERSION_APP,
  abrirDescargaApk: () => abrirDescargaApk,
  buscarUltimaVersion: () => buscarUltimaVersion,
  compararVersiones: () => compararVersiones,
  esMasNueva: () => esMasNueva,
  ignorarVersion: () => ignorarVersion,
  versionDesdeTag: () => versionDesdeTag,
  versionIgnorada: () => versionIgnorada
});
module.exports = __toCommonJS(actualizacion_exports);
var VERSION_APP = "0.11.39";
var REPO_GITHUB = "RiderTrack/ridertrack-v2";
var CLAVE_IGNORADA = "rt_actualizacion_ignorada";
var TIMEOUT_MS = 8e3;
function versionDesdeTag(tag) {
  return tag.replace(/^v/i, "").split("-")[0] ?? "";
}
function compararVersiones(a, b) {
  const pa = a.split(".").map((n) => Number.parseInt(n, 10));
  const pb = b.split(".").map((n) => Number.parseInt(n, 10));
  if (pa.length < 3 || pb.length < 3 || pa.some(Number.isNaN) || pb.some(Number.isNaN)) return 0;
  for (let i = 0; i < 3; i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return 0;
}
async function buscarUltimaVersion() {
  try {
    const controlador = new AbortController();
    const temporizador = setTimeout(() => controlador.abort(), TIMEOUT_MS);
    try {
      const r = await fetch(`https://api.github.com/repos/${REPO_GITHUB}/releases/latest`, {
        headers: { Accept: "application/vnd.github+json" },
        signal: controlador.signal
      });
      if (!r.ok) return null;
      const d = await r.json();
      const apk = (Array.isArray(d.assets) ? d.assets : []).find((a) => a.name?.endsWith(".apk"));
      if (!d.tag_name || !apk?.browser_download_url) return null;
      return {
        tag: d.tag_name,
        version: versionDesdeTag(d.tag_name),
        urlApk: apk.browser_download_url,
        notas: typeof d.body === "string" ? d.body : "",
        fecha: d.published_at ?? ""
      };
    } finally {
      clearTimeout(temporizador);
    }
  } catch {
    return null;
  }
}
function esMasNueva(info) {
  return compararVersiones(info.version, VERSION_APP) > 0;
}
function ignorarVersion(tag) {
  try {
    localStorage.setItem(CLAVE_IGNORADA, tag);
  } catch {
  }
}
function versionIgnorada() {
  try {
    return localStorage.getItem(CLAVE_IGNORADA) || "";
  } catch {
    return "";
  }
}
function abrirDescargaApk(url) {
  try {
    window.open(url, "_blank", "noopener");
    return true;
  } catch {
    return false;
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  VERSION_APP,
  abrirDescargaApk,
  buscarUltimaVersion,
  compararVersiones,
  esMasNueva,
  ignorarVersion,
  versionDesdeTag,
  versionIgnorada
});
