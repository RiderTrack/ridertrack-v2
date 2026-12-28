// ═══════════════════════════════════════════════════════════
// 🧪 Stub de '@capacitor/filesystem' para tests (FASE BP v2).
// Simula la descarga NATIVA de downloadFile con eventos
// «progress» reales (bytes + contentLength), como el plugin de
// verdad en Android (OkHttp → carpeta Documentos, un evento por
// chunk, ~cada 100ms).
//
// Manejo desde el test (todo vía globalThis.__CAP_FS__):
//   FS.pasos   = [bytes del chunk 1, del 2, …]  (default: [])
//   FS.total   = contentLength en bytes          (default: 0)
//   FS.tirar   = 'mensaje' → downloadFile rechaza con ese error
//   FS.ultima  = la última opción que llegó a downloadFile
//   FS.removidos = cuántas veces se removió el oyente
// ═══════════════════════════════════════════════════════════
const T = globalThis.__CAP_FS__ || (globalThis.__CAP_FS__ = {});
module.exports = {
  Directory: { Documents: 'DOCUMENTS', Cache: 'CACHE', Data: 'DATA' },
  Filesystem: {
    addListener: async (evento, cb) => {
      T.oyente = { evento, cb };
      return {
        remove: async () => {
          T.removidos = (T.removidos || 0) + 1;
        },
      };
    },
    downloadFile: async (opc) => {
      T.ultima = opc;
      if (T.tirar) {
        const e = new Error(T.tirar);
        T.tirar = null;
        throw e;
      }
      const pasos = T.pasos || [];
      const total = T.total || 0;
      for (const bytes of pasos) {
        if (T.oyente && T.oyente.evento === 'progress') {
          T.oyente.cb({ url: opc.url, bytes, contentLength: total });
        }
      }
      return { path: `/storage/emulated/0/Documents/${opc.path}` };
    },
  },
};
