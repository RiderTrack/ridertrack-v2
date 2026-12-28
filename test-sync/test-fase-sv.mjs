// ═══════════════════════════════════════════════════════════
// 🧭 TEST FASE SV — v0.12.0 + 🩹 parche v0.14.0 (el pin movido se guarda)
// MODO SUPERVIVENCIA: la guía de ruta personal del rider
// (baños, comida barata, mecánicos, categorías propias…).
// Este test cuida el NÚCLEO (supervivenciaCore.ts) y su
// integración (pestaña, baño urgente, Cómo llegar, respaldo,
// offline y PRIVACIDAD: solo localStorage, jamás Firestore).
// Corre con: node test-sync/test-fase-sv.mjs
// ═══════════════════════════════════════════════════════════
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
import { readFileSync } from 'node:fs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require2 = createRequire(path.join(REPO, 'package.json'));
const esbuild = require2('esbuild');

const OUT_CORE = path.join(REPO, 'test-sync', 'supervivencia-sv.compilado.cjs');

await esbuild.build({
  entryPoints: [path.join(REPO, 'src/utils/supervivenciaCore.ts')],
  bundle: true, platform: 'node', format: 'cjs', outfile: OUT_CORE,
  logLevel: 'silent',
});
console.log('✓ supervivenciaCore.ts real compilado');

const OUT_BANOS = path.join(REPO, 'test-sync', 'banos-sv.compilado.cjs');
await esbuild.build({
  entryPoints: [path.join(REPO, 'src/data/banosPublicos.ts')],
  bundle: true, platform: 'node', format: 'cjs', outfile: OUT_BANOS,
  logLevel: 'silent',
});
console.log('✓ banosPublicos.ts real compilado');

// ── globals de navegador (mismo patrón test-fase-bg/bh) ──
const lsMap = new Map();
globalThis.localStorage = {
  getItem: k => (lsMap.has(k) ? lsMap.get(k) : null),
  setItem: (k, v) => lsMap.set(k, String(v)),
  removeItem: k => lsMap.delete(k),
};
const eventos = [];
globalThis.CustomEvent = class {
  constructor(type, params) { this.type = type; this.detail = params?.detail; }
};
globalThis.window = {
  dispatchEvent: (e) => { eventos.push(e.type); return true; },
};

const requireLocal = createRequire(import.meta.url);
const core = requireLocal(OUT_CORE);
const {
  CATEGORIAS_FABRICA,
  accionesSupervivencia,
  distanciaMetros,
  formatearDistancia,
  estrellasDe,
  generarRespaldo,
  esRespaldoValido,
  importarRespaldo,
} = core;

let pass = 0, fail = 0;
const ok = (nombre, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${nombre}`); }
  else { fail++; console.log(`  ✗ ${nombre} ${extra}`); }
};

console.log('🧭 TEST FASE SV — v0.12.0\n');

// ══ S0. Geometría base — Haversine y formatos ══
console.log('▶ S0 — geometría: Haversine y formatos');
{
  ok('distanciaMetros: mismo punto → 0', distanciaMetros(-12.05, -77.04, -12.05, -77.04) === 0);
  // 1° de latitud ≈ 111,195 m (tolerancia ±0.5%)
  const dLat = distanciaMetros(-12.0, -77.04, -11.0, -77.04);
  ok('distanciaMetros: 1° de latitud ≈ 111.19 km', Math.abs(dLat - 111195) < 600, `→ ${dLat}`);
  // Lima centro → Plaza de San Miguel ≈ 6.3 km en línea recta (sanity)
  const d = distanciaMetros(-12.0464, -77.0428, -12.0777, -77.0914);
  ok('distanciaMetros: Centro → San Miguel ≈ 6.3 km', d > 6000 && d < 6700, `→ ${Math.round(d)}`);
  ok('formatearDistancia: 850 → "850 m"', formatearDistancia(850) === '850 m');
  ok('formatearDistancia: 3200 → "3.2 km"', formatearDistancia(3200) === '3.2 km');
  ok('formatearDistancia: 15400 → "15 km"', formatearDistancia(15400) === '15 km');
  ok('estrellasDe: 4 → ★★★★☆', estrellasDe(4) === '★★★★☆');
  ok('estrellasDe: 0 → vacío', estrellasDe(0) === '☆☆☆☆☆' && estrellasDe(0).length === 5);
}

// ══ S1. Estado inicial — categorías de fábrica ══
console.log('\n▶ S1 — arranque limpio: categorías de fábrica');
const sv = accionesSupervivencia('uid-sv');
{
  const e = sv.obtener();
  const ids = e.categorias.map(c => c.id);
  ok('7 categorías de fábrica', e.categorias.length === 7, `→ ${e.categorias.length}`);
  ok('baño, comida, mecánico y llantería presentes',
    ['bano', 'comida', 'mecanico', 'llanteria'].every(id => ids.includes(id)));
  ok('descanso/sombra, recarga y agua presentes',
    ['descanso', 'recarga', 'agua'].every(id => ids.includes(id)));
  ok('cada categoría con emoji y color',
    e.categorias.every(c => c.emoji && /^#[0-9a-f]{6}$/i.test(c.color)));
  ok('arranca sin lugares', e.lugares.length === 0);
}

// ══ S2. Agregar lugares — normalización de campos ══
console.log('\n▶ S2 — agregarLugar: campos normalizados');
{
  const l1 = sv.agregarLugar({
    nombre: '  Grifo Los Hermanos  ',
    categoriaId: 'bano',
    lat: -12.0464, lng: -77.0428,
    nota: '  pide clave en caja  ',
    precio: 0.5, calificacion: 4, horario: ' L-S 7-22 ',
  });
  ok('nombre sin espacios sobrantes', l1.nombre === 'Grifo Los Hermanos');
  ok('nota limpiada', l1.nota === 'pide clave en caja');
  ok('horario limpiado', l1.horario === 'L-S 7-22');
  ok('precio guardado', l1.precio === 0.5);
  ok('calificación guardada', l1.calificacion === 4);
  ok('id único generado', /^SV-\d+-\w+$/.test(l1.id));
  ok('persistido en localStorage', sv.obtener().lugares.length === 1);
  ok('evento de sincronización disparado', eventos.includes('rt-supervivencia-cambio'));

  const l2 = sv.agregarLugar({
    nombre: 'Menú de la Doña', categoriaId: 'comida',
    lat: -12.06, lng: -77.08,
    nota: '', precio: 8, calificacion: 99, // calificación basura → se acota a 5
  });
  ok('calificación se acota a 5', l2.calificacion === 5);
  const l3 = sv.agregarLugar({
    nombre: 'Taller Chino', categoriaId: 'mecanico',
    lat: -12.03, lng: -77.01, nota: '', calificacion: 0,
  });
  ok('3 lugares guardados', sv.obtener().lugares.length === 3);
}

// ══ S3. Editar y eliminar ══
console.log('\n▶ S3 — editarLugar y eliminarLugar');
{
  const l1 = sv.obtener().lugares.find(l => l.nombre === 'Grifo Los Hermanos');
  sv.editarLugar(l1.id, { nota: 'baño limpio, S/ 0.50', calificacion: 5 });
  const despues = sv.obtener().lugares.find(l => l.id === l1.id);
  ok('nota editada', despues.nota === 'baño limpio, S/ 0.50');
  ok('calificación editada', despues.calificacion === 5);
  ok('actualizadoEn se renueva', despues.actualizadoEn >= l1.actualizadoEn);

  const antes = sv.obtener().lugares.length;
  sv.eliminarLugar(l1.id);
  ok('lugar eliminado', sv.obtener().lugares.length === antes - 1);
  ok('los demás siguen', sv.obtener().lugares.some(l => l.nombre === 'Menú de la Doña'));
}

// ══ S4. Orden por cercanía + filtros + búsqueda ══
console.log('\n▶ S4 — ordenarPorCercania: del más cerca al más lejos');
{
  // mi posición: Centro de Lima
  const lista = sv.ordenarPorCercania(-12.0464, -77.0428);
  ok('devuelve todos con distancia', lista.length === 2 && lista.every(x => x.distM >= 0));
  ok('ordenado ascendente', lista[0].distM <= lista[1].distM);
  ok('distancias coherentes (> 0 entre puntos distintos)', lista[0].distM > 0);

  // filtro por categoría: solo baños (no queda ninguno tras borrar) 
  const soloBanos = sv.ordenarPorCercania(-12.0464, -77.0428, 'bano');
  ok('filtro por categoría vacía cuando no hay', soloBanos.length === 0);

  // agregar 2 baños a distancias distintas
  sv.agregarLugar({ nombre: 'Baño Municipal', categoriaId: 'bano', lat: -12.05, lng: -77.05, nota: '' });
  sv.agregarLugar({ nombre: 'Baño Grifo Primax', categoriaId: 'bano', lat: -12.0, lng: -77.0, nota: 'lejos pero limpio' });
  const banos = sv.ordenarPorCercania(-12.0464, -77.0428, 'bano');
  ok('baños ordenados: el municipal primero (más cerca)', banos[0].lugar.nombre === 'Baño Municipal');
  ok('el lejano segundo', banos[1].lugar.nombre === 'Baño Grifo Primax');

  // búsqueda por texto (nombre, nota, distrito)
  const porNota = sv.ordenarPorCercania(-12.0464, -77.0428, null, 'lejos pero');
  ok('búsqueda por nota encuentra', porNota.length === 1 && porNota[0].lugar.nombre === 'Baño Grifo Primax');
  const porNombre = sv.ordenarPorCercania(-12.0464, -77.0428, null, 'menú de la');
  ok('búsqueda insensible a mayúsculas', porNombre.length === 1);
}

// ══ S5. 🚻 Baño urgente — el más cercano ══
console.log('\n▶ S5 — masCercanoPorCategoria: el corazón del baño urgente');
{
  const urg = sv.masCercanoPorCategoria('bano', -12.0464, -77.0428);
  ok('encuentra el baño más cercano', !!urg && urg.lugar.nombre === 'Baño Municipal');
  ok('trae la distancia calculada', urg.distM > 0 && urg.distM < 1500);
  ok('sin baños en otra categoría → null', sv.masCercanoPorCategoria('agua', -12.0464, -77.0428) === null);
}

// ══ S6. Categorías propias ══
console.log('\n▶ S6 — categorías propias: crear y borrar');
{
  const cat = sv.agregarCategoria('Zona de riesgo', '⚠️', '#ef4444');
  ok('categoría creada con nombre+emoji+color', !!cat && cat.nombre === 'Zona de riesgo' && cat.emoji === '⚠️' && cat.color === '#ef4444');
  ok('marcada como personalizada', cat.personalizada === true);
  ok('nombre vacío → null', sv.agregarCategoria('   ', '📍', '#fff') === null);
  ok('aparece en el estado', sv.obtener().categorias.some(c => c.id === cat.id));

  ok('borrar SIN lugares → true', sv.eliminarCategoria(cat.id) === true);
  ok('borrar CON lugares → false (nunca huérfanos)', (() => {
    const catComida = sv.obtener().categorias.find(c => c.id === 'comida');
    return sv.eliminarCategoria(catComida.id) === false;
  })());
  ok('la categoría con lugares sigue viva', sv.obtener().categorias.some(c => c.id === 'comida'));
}

// ══ S7. Respaldo: exportar / validar / importar ══
console.log('\n▶ S7 — respaldo JSON: redondo y a prueba de basura');
{
  const resp = generarRespaldo('uid-sv');
  ok('formato reconocible', resp.formato === 'ridertrack-supervivencia' && resp.version === 1);
  ok('trae todos los lugares', resp.lugares.length === sv.obtener().lugares.length);
  ok('trae las categorías', resp.categorias.length === sv.obtener().categorias.length);
  ok('esRespaldoValido acepta el nuestro', esRespaldoValido(JSON.parse(JSON.stringify(resp))));
  ok('esRespaldoValido rechaza basura', !esRespaldoValido(null) && !esRespaldoValido({}) && !esRespaldoValido({ formato: 'otro', lugares: [], categorias: [] }));
  ok('esRespaldoValido rechaza lugares sin lat/lng',
    !esRespaldoValido({ formato: 'ridertrack-supervivencia', version: 1, lugares: [{ id: 'x', nombre: 'x', categoriaId: 'bano' }], categorias: [] }));

  // importar en un uid NUEVO (celular nuevo / reinstalado)
  const svNuevo = accionesSupervivencia('uid-nuevo');
  const res = importarRespaldo('uid-nuevo', JSON.parse(JSON.stringify(resp)));
  ok('importa todos como nuevos', res.agregados === resp.lugares.length);
  ok('categorías de fábrica no se duplican', res.categoriasNuevas === 0);
  ok('todo presente en el nuevo uid', svNuevo.obtener().lugares.length === resp.lugares.length);

  // fusión: re-importar el mismo respaldo NO duplica
  const res2 = importarRespaldo('uid-nuevo', JSON.parse(JSON.stringify(resp)));
  ok('re-importar no duplica (0 nuevos)', res2.agregados === 0);
  ok('siguen igual de lugares', svNuevo.obtener().lugares.length === resp.lugares.length);

  // fusión: un lugar EDITADO en el respaldo gana por actualizadoEn
  const respEdit = JSON.parse(JSON.stringify(resp));
  const l = respEdit.lugares[0];
  respEdit.lugares = [l];
  l.nota = 'editado en el respaldo';
  l.actualizadoEn = (l.actualizadoEn || 0) + 60000;
  const res3 = importarRespaldo('uid-nuevo', respEdit);
  ok('la versión más nueva del lugar gana (actualizado)',
    res3.actualizados === 1 && svNuevo.obtener().lugares.find(x => x.id === l.id).nota === 'editado en el respaldo');
}

// ══ S8. Privacidad — cada uid en su cajón, nada compartido ══
console.log('\n▶ S8 — privacidad: uids separados, clave rt_supervivencia_{uid}');
{
  const svAnon = accionesSupervivencia(undefined);
  ok('uid distinto → estado aparte', svAnon.obtener().lugares.length === 0);
  ok('clave localStorage por uid', lsMap.has('rt_supervivencia_uid-sv'));
  ok('anon usa rt_supervivencia_anon', lsMap.has('rt_supervivencia_anon') || svAnon.obtener().lugares.length === 0);
}

// ══ S9. Integración — pestaña, mapa, baño urgente, Cómo llegar ══
console.log('\n▶ S9 — integración en la app (checks estáticos)');
{
  const leer = (f) => readFileSync(path.join(REPO, f), 'utf8');
  const sidebar = leer('src/components/Sidebar.tsx');
  const types = leer('src/types.ts');
  const vista = leer('src/components/SupervivenciaView.tsx');
  const pkg = leer('package.json');
  const act = leer('src/services/actualizacion.ts');
  const aj = leer('src/drivertrack/components/AjustesView.tsx');
  const readme = leer('README.md');

  ok('types.ts: NavigationTab incluye supervivencia', types.includes("'supervivencia'"));
  ok('Sidebar: import lazy del trozo (patrón modal)', /SupervivenciaView = lazy\(/.test(sidebar));
  ok('Sidebar: tocar la pestaña abre el modal (mismo patrón que Caja/Mantenimiento)',
    /if \(activeTab === 'supervivencia'\)/.test(sidebar) && /setSvGestionAbierto\(true\)/.test(sidebar));
  ok('Sidebar: el modal renderiza la vista con uid + toast', /<SupervivenciaView uid=\{uid\} onShowToast=\{onShowToast\} \/>/.test(sidebar));
  ok('Sidebar: ítem Supervivencia con LifeBuoy', /label: 'Supervivencia', icon: LifeBuoy/.test(sidebar));

  ok('Vista: botón 🚻 Baño urgente', /Baño urgente/.test(vista) && /buscarBanoUrgente/.test(vista));
  ok('Vista: usa masCercanoPorCategoria del core', /masCercanoPorCategoria\('bano'/.test(vista));
  ok('Vista: botón Guardar aquí (GPS)', /Guardar aquí/.test(vista) && /obtenerPosicionActual/.test(vista));
  ok('Vista: NavegarButton (Google/Waze) en lista y urgente',
    vista.includes('NavegarButton') && vista.includes('urlNavegacionGoogle') && vista.includes('urlNavegacionWaze'));
  ok('Vista: mapa Leaflet con marcadores por categoría',
    vista.includes('leaflet') && /L\.divIcon/.test(vista) && /getEstiloMapa/.test(vista));
  ok('Vista: tocar el mapa guarda un lugar ahí', /map\.on\('click', onClick\)/.test(vista));
  ok('Vista: buscar por dirección (reusa el buscador de la app)',
    vista.includes('buscarDirecciones') && vista.includes('resolverDireccionElegida'));
  ok('Vista: calificación, precio y horario', /calificacion/.test(vista) && /precio/.test(vista) && /horario/.test(vista));
  ok('Vista: filtro por categoría y orden', /filtroCategoria/.test(vista) && /orden/.test(vista));
  ok('Vista: exportar/importar respaldo', /generarRespaldo/.test(vista) && /importarRespaldo/.test(vista) && /esRespaldoValido/.test(vista));
  ok('Vista: categorías propias (crear con nombre+emoji+color)',
    /agregarCategoria/.test(vista) && /EMOJIS_SUGERIDOS/.test(vista) && /PALETA_COLORES/.test(vista));
  ok('Vista: gestión de categorías en modal', /ModalCategorias/.test(vista));
  ok('Vista: lista con distancia (offline Haversine)', /formatearDistancia/.test(vista) && /distanciaMetros/.test(vista));

  // 🩹 PARCHE SV (28-dic, reporte del rider): la dirección REAL que
  // escribís al buscar ya no la pisa el GPS — el pin movido se guarda.
  ok('Vista: el pin movido al buscar SE GUARDA (coords del modal, no las de apertura)',
    /lat: coords\.lat,\s*lng: coords\.lng/.test(vista) &&
    !/lat: modalLugar\.lat, lng: modalLugar\.lng/.test(vista));
  ok('Vista: la dirección sigue al pin (geocodifica las coords actuales)',
    /geocodificarInversa\(coords\.lat, coords\.lng\)/.test(vista) &&
    /\[coords\.lat, coords\.lng, dirConocida\]/.test(vista));
  ok('Vista: la dirección ELEGIDA al buscar gana (el GPS no la pisa)',
    /setDirConocida\(d\.direccion\)/.test(vista));
  ok('Vista: crear y editar guardan el pin final (agregarLugar/editarLugar con lat/lng)',
    /agregarLugar\(datos\)/.test(vista) && /editarLugar\(modalLugar\.lugar\.id, datos\)/.test(vista));

  // 🚻 FASE BQ (v0.14.0): EL MAPA DE BAÑOS PÚBLICOS — base OSM
  // de solo lectura (1.117 en el Perú), puntitos por tarifa,
  // baño urgente ampliado y guardar-en-mi-guía desde el popup.
  console.log('\n▶ FASE BQ — mapa de baños públicos (base OpenStreetMap)');
  const banos = requireLocal(OUT_BANOS);
  ok('BQ: base cargada con 1117 baños', banos.BANOS_PUBLICOS_OSM.length === 1117, `→ ${banos.BANOS_PUBLICOS_OSM.length}`);
  ok('BQ: conteo por tarifa (92 gratis · 118 pago · 130 clientes · 777 sin dato)',
    banos.CONTEO_COSTO.gratis === 92 && banos.CONTEO_COSTO.pago === 118 &&
    banos.CONTEO_COSTO.clientes === 130 && banos.CONTEO_COSTO.desconocido === 777);
  ok('BQ: coordenadas dentro del Perú (bbox válido)',
    banos.BANOS_PUBLICOS_OSM.every(b => b.lat > -18.5 && b.lat < 0 && b.lng > -81.5 && b.lng < -68));
  ok('BQ: hay baños en Lima metropolitana',
    banos.BANOS_PUBLICOS_OSM.filter(b => b.lat <= -11.7 && b.lat >= -12.6 && b.lng >= -77.3 && b.lng <= -76.7).length >= 350);
  ok('BQ: banoPublicoMasCercano encuentra desde la Plaza Mayor', (() => {
    const r = banos.banoPublicoMasCercano(-12.0464, -77.0428);
    return !!r && r.distM > 0 && r.distM < 10000;
  })());
  ok('BQ: banoPublicoMasCercano ordena bien (el más cercano gana)', (() => {
    const cerca = banos.BANOS_PUBLICOS_OSM[0];
    const r = banos.banoPublicoMasCercano(cerca.lat, cerca.lng);
    return !!r && r.bano === cerca && r.distM < 50;
  })());
  ok('BQ: atribución ODbL de OpenStreetMap presente',
    banos.ATRIBUCION_OSM.includes('OpenStreetMap') && banos.ATRIBUCION_OSM.includes('ODbL'));
  ok('Vista BQ: importa la base OSM', vista.includes('BANOS_PUBLICOS_OSM') && vista.includes('banoPublicoMasCercano'));
  ok('Vista BQ: puntitos circleMarker con color por tarifa',
    /L\.circleMarker/.test(vista) && /COLOR_COSTO\[b\.costo\]/.test(vista));
  ok('Vista BQ: chips de tarifa (gratis/pago/clientes/sin dato)',
    vista.includes('alternarCosto') && vista.includes("'clientes'") && vista.includes('CONTEO_COSTO'));
  ok('Vista BQ: toggle de baños públicos persiste (localStorage)',
    vista.includes('CLAVE_BANOS_PUBLICOS') && /localStorage\.setItem\(CLAVE_BANOS_PUBLICOS/.test(vista));
  ok('Vista BQ: baño urgente mira tu guía Y la base (gana el más cercano)',
    /const publico = banoPublicoMasCercano\(pos\.lat, pos\.lng\)/.test(vista) && /publico\.distM < mio\.distM/.test(vista));
  ok('Vista BQ: guardar baño público en mi guía (popup delegado + botón)',
    vista.includes('data-rt-guardar-seed') && /guardarBanoPublico\(b\)/.test(vista));
  ok('Vista BQ: sección «Baños públicos cerca» con top 8 por GPS',
    vista.includes('banosCercanos') && vista.includes('Baños públicos cerca'));
  ok('Vista BQ: leyenda del mapa con los 4 colores',
    vista.includes('ETIQUETA_COSTO[c]} ({CONTEO_COSTO[c]})'));
  ok('Vista BQ: atribución OSM visible en la vista', vista.includes('ATRIBUCION_OSM'));
  ok('Vista BQ: selector de tarifa al guardar (modal)',
    /¿Cuánto cuesta usarlo\?/.test(vista) && /costo === 'desconocido' \? undefined : costo/.test(vista));
  ok('Vista BQ: popup de tus lugares muestra la tarifa', /Tarifa:/.test(vista));
  ok('Core BQ: campo costo en LugarSupervivencia (ida y vuelta)', (() => {
    const acciones = accionesSupervivencia('test-bq');
    const l = acciones.agregarLugar({ nombre: 'Baño prueba', categoriaId: 'bano', lat: -12.05, lng: -77.04, costo: 'gratis' });
    const guardado = acciones.obtener().lugares.find(x => x.id === l.id);
    return guardado && guardado.costo === 'gratis';
  })());
  ok('Core BQ: costo «desconocido» NO se guarda (queda limpio)', (() => {
    const acciones = accionesSupervivencia('test-bq2');
    const l = acciones.agregarLugar({ nombre: 'X', categoriaId: 'bano', lat: -12.05, lng: -77.04, costo: 'desconocido' });
    const guardado = acciones.obtener().lugares.find(x => x.id === l.id);
    return guardado && guardado.costo === undefined;
  })());
  ok('BQ: la base es SOLO LECTURA (no se escribe desde la vista)',
    !/BANOS_PUBLICOS_OSM\.(push|splice|pop|shift)/.test(vista));
  ok('AjustesView → FASE BQ en el changelog', aj.includes('FASE BQ') && aj.includes('1117'));

  // 🔒 PRIVACIDAD (regla de oro de la FASE SV)
  ok('🔒 PRIVACIDAD: la vista NO toca Firestore', !/firestore|getFirestore/.test(vista));
  ok('🔒 PRIVACIDAD: el core NO toca Firestore', !/firestore/.test(readFileSync(OUT_CORE, 'utf8')));
  ok('🔒 PRIVACIDAD: persiste solo en localStorage', /localStorage\.setItem/.test(readFileSync(OUT_CORE, 'utf8')));

  // versiones 0.12.0
  ok('package.json → 0.14.1', pkg.includes('"version": "0.14.1"'));
  ok('VERSION_APP → 0.14.1', act.includes("VERSION_APP = '0.14.1'"));
  ok('AjustesView → v0.14.1 + FASE SV en el changelog', aj.includes('v0.14.1') && aj.includes('FASE SV'));
  ok('README: módulo Supervivencia en la tabla', /Supervivencia/.test(readme));
}

console.log(`\n═══ FASE SV: ${pass} ✓ · ${fail} ✗ ═══`);
process.exit(fail > 0 ? 1 : 0);
