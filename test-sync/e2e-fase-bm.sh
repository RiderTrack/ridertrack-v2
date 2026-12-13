#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════
# 🔒 E2E FASE BM + 🔄 BN+BO — v0.11.40 (contra el DIST compilado)
# LA CAJA CORREGIDA CIERRA CON SU RUTA (no con la de hoy).
# Reporte de Rudy (14-dic): reabría la caja del día anterior para
# corregirla y, con la ruta de HOY ya asignada, el re-cierre
# contaba los pedidos de HOY (o de los dos días juntos).
#
# E2E SEGURO (cuenta de PRUEBA, cero toques a producción ni al
# doc del bot):
#   S1. login
#   S2. 🔄 BO: fetch de GitHub stubeado (v0.11.41) → LA PANTALLITA
#       salta SOLA al centro «¡Hay una nueva versión! — Actualizar
#       ahora» → «Más tarde» la cierra y queda el banner → posponer
#       queda recordado en el teléfono
#   S3. cerrar la caja de AYER (fecha elegida) → congelar C1
#   S4. EL FLUJO DE RUDY: reabrir AYER → el pendiente trae el
#       CIERRE CONGELADO → salir/entrar del modal (preset intacto)
#   S5. LA TRAMPA: fondo de HOY = 999 (con el código viejo el
#       re-cierre quedaba con fondo 999 y descuadraba para
#       siempre) → gasto 20 → cerrar con contado exacto
#   CHECKS: el re-cierre mantiene los pedidos/fondo/esperado del
#   DÍA (C1) y CUADRA (diferencia 0) · el aviso de ruta no
#   encontrada aparece con un día sin ruta · sobrevive al reload.
# Corre con: bash test-sync/e2e-fase-bm.sh
# ═══════════════════════════════════════════════════════════════
set -u
REPO=/home/z/my-project/repos/ridertrack-fresh
PORT=5217
BASE="http://localhost:$PORT"
EMAIL="test-fasec2@trackverse.cloud"
PASS="PruebaFaseC2-2026"
PASS_N=0; FAIL_N=0

ok()   { PASS_N=$((PASS_N+1)); echo "  ✓ $1"; }
fail() { FAIL_N=$((FAIL_N+1)); echo "  ✗ $1"; }

esperar_texto() {
  local TXT="$1" INTENTOS="${2:-25}"
  for i in $(seq 1 $INTENTOS); do
    if agent-browser eval "((() => { try { return document.body.innerText.includes('$TXT') ? 'SI' : 'NO'; } catch { return 'NO'; } })())" 2>/dev/null | grep -q "SI"; then
      return 0
    fi
    sleep 0.4
  done
  return 1
}

esperar_selector() {
  local SEL="$1" INTENTOS="${2:-25}"
  for i in $(seq 1 $INTENTOS); do
    if agent-browser eval "((() => { try { return document.querySelector('$SEL') ? 'SI' : 'NO'; } catch { return 'NO'; } })())" 2>/dev/null | grep -q "SI"; then
      return 0
    fi
    sleep 0.4
  done
  return 1
}

cd "$REPO"

echo "── 0. Servir el dist compilado en :$PORT"
pkill -f "vite preview" 2>/dev/null; sleep 1
nohup npx vite preview --port $PORT --strictPort --host > /tmp/preview-bm.log 2>&1 &
sleep 4
if ! curl -s "$BASE" | grep -q "html"; then echo "✗ no arrancó el preview"; cat /tmp/preview-bm.log; exit 1; fi
echo "  ✓ preview arriba"

echo "── 1. Abrir la app, stubear GitHub y loguear (cuenta de prueba)"
agent-browser set viewport 1280 900 >/dev/null
agent-browser open "$BASE" >/dev/null
sleep 5
# 🔄 BN: arrancar SIEMPRE desde el login — la sesión abierta de una
# corrida anterior montaría el layout ANTES del stub de GitHub y el
# banner consultaría a GitHub de verdad (sin releases → no aparece)
agent-browser eval "(() => { localStorage.clear(); try { indexedDB.deleteDatabase('firebaseLocalStorageDb'); } catch(e) {} return 'sesion-limpiada'; })()" >/dev/null
agent-browser reload >/dev/null
sleep 7
# 🔄 BN+BO: stub de api.github.com ANTES de que monte el banner (que
# monta al loguearse) — devuelve un release v0.11.41 con APK (la app
# instalada es v0.11.40 → el chequeo ve una MÁS NUEVA → pantallita)
agent-browser eval "(() => { const f = window.fetch.bind(window); window.fetch = (u, o) => String(u).includes('api.github.com') ? Promise.resolve({ ok: true, json: async () => ({ tag_name: 'v0.11.41', body: 'e2e bo', published_at: '2026-12-14T12:00:00Z', assets: [{ name: 'RiderTrackV2.apk', browser_download_url: 'https://github.com/RiderTrack/ridertrack-v2/releases/download/v0.11.41/RiderTrackV2.apk' }] }) }) : f(u, o); return 'stub-listo'; })()" >/dev/null
# 🔄 BN: limpiar el "posponer" de corridas anteriores (si no, el banner no debe aparecer)
agent-browser eval "(() => { localStorage.removeItem('rt_actualizacion_ignorada'); return 'ok' })()" >/dev/null
if esperar_selector "input[type=email]" 8; then
  agent-browser fill "input[type=email]" "$EMAIL" >/dev/null
  agent-browser fill "input[type=password]" "$PASS" >/dev/null
  agent-browser eval "(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim().toLowerCase().includes('entrar')); if(b){b.click();return 'clicked'} return 'no' })()" >/dev/null
fi
if esperar_texto "NAVEGACIÓN" 25; then ok "login OK"; else fail "login"; agent-browser screenshot /tmp/bm-login.png; exit 1; fi
sleep 4
agent-browser eval "(() => { window.confirm = () => true; return 'confirm-auto' })()" >/dev/null

AYER=$(agent-browser eval "((() => { const d = new Date(Date.now() - 24*3600*1000); const p = n => String(n).padStart(2,'0'); return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate()); })())" 2>/dev/null | tr -d '\r\n' | sed 's/^"//;s/"$//')
HACE5=$(agent-browser eval "((() => { const d = new Date(Date.now() - 5*24*3600*1000); const p = n => String(n).padStart(2,'0'); return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate()); })())" 2>/dev/null | tr -d '\r\n' | sed 's/^"//;s/"$//')
echo "  · AYER = $AYER · HACE5 = $HACE5"

abrir_caja() {
  agent-browser eval "(() => { const b=[...document.querySelectorAll('button')].find(x => x.title && (/^Caja/.test(x.title) || /^En caja/.test(x.title))); if(b){b.click();return 'ok'} return 'no' })()" >/dev/null
  sleep 2.5
  esperar_selector "[data-testid=caja-dias]" 12 || esperar_selector "[data-testid=input-fecha-cierre]" 12
}
cerrar_modal() {
  agent-browser eval "(() => { document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); return 'esc' })()" >/dev/null
  sleep 1.5
}
set_fecha_cierre() {
  agent-browser eval "((() => { const i=document.querySelector('[data-testid=input-fecha-cierre]'); if(!i) return 'no-input'; const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set; s.call(i,'$1'); i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); return 'fecha='+i.value; })())" >/dev/null
  sleep 1.5
}
set_input_soles() { # $1 = "gasto" | "ultimo" (contado), $2 = valor
  if [ "$1" = "gasto" ]; then
    agent-browser eval "((() => { const btn=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='anotar'); if(!btn) return 'no-btn'; const fila=btn.parentElement; const i=fila.querySelector('input[placeholder=\"S/\"]'); if(!i) return 'no-input'; const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set; s.call(i,'$2'); i.dispatchEvent(new InputEvent('input',{bubbles:true,data:'$2'})); i.dispatchEvent(new Event('change',{bubbles:true})); return 'ok'; })())" >/dev/null
  else
    agent-browser eval "((() => { const ins=[...document.querySelectorAll('input[placeholder=\"S/\"]')]; const i=ins[ins.length-1]; if(!i) return 'no-input'; const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set; s.call(i,'$2'); i.dispatchEvent(new InputEvent('input',{bubbles:true,data:'$2'})); i.dispatchEvent(new Event('change',{bubbles:true})); return 'ok'; })())" >/dev/null
  fi
  sleep 0.8
}

echo "── 2. 🔄 BO — LA PANTALLITA salta sola (GitHub stubeado con v0.11.41)"
if esperar_selector "[data-testid=modal-actualizacion]" 20; then ok "la pantallita aparece SOLA al centro"; else fail "pantallita de actualización"; agent-browser screenshot /tmp/bo-s2-modal.png; fi
if esperar_texto "Hay una nueva versión" 6; then ok "dice «¡Hay una nueva versión!»"; else fail "título de la pantallita"; fi
if esperar_texto "RiderTrack v0.11.41" 6; then ok "muestra la versión nueva (v0.11.41)"; else fail "versión en la pantallita"; fi
BOTON_YA=$(agent-browser eval "((() => { const b=document.querySelector('[data-testid=boton-actualizar-ahora]'); return b && b.textContent.includes('Actualizar ahora') ? 'con-boton' : 'sin-boton'; })())" 2>/dev/null | tr -d '\r\n" ')
if [ "$BOTON_YA" = "con-boton" ]; then ok "el botón «Actualizar ahora» está"; else fail "botón actualizar ahora"; fi
# «Más tarde» → la pantallita se cierra y queda el banner de recordatorio
agent-browser eval "((() => { const b=document.querySelector('[data-testid=boton-mas-tarde]'); if(b){b.click();return 'mas-tarde'} return 'no' })())" >/dev/null
sleep 1.5
if esperar_selector "[data-testid=banner-actualizacion]" 12; then ok "«Más tarde» cierra la pantallita y queda el banner verde"; else fail "banner tras cerrar la pantallita"; agent-browser screenshot /tmp/bo-s2-banner.png; fi
if esperar_texto "Descargar v0.11.41" 8; then ok "el banner dice v0.11.41 con botón Descargar"; else fail "texto del banner"; fi
# posponer (la ✖) → el teléfono lo recuerda
agent-browser eval "((() => { const b=[...document.querySelectorAll('button')].find(x => (x.getAttribute('aria-label')||'').indexOf('Posponer') >= 0); if(b){b.click(); return 'pospuesto'} return 'sin-x' })())" >/dev/null
sleep 1.5
POS_OK=$(agent-browser eval "((() => { return localStorage.getItem('rt_actualizacion_ignorada') === 'v0.11.41' ? 'recordado' : 'NO'; })())" 2>/dev/null | tr -d '\r\n" ')
if [ "$POS_OK" = "recordado" ]; then ok "pospuesta v0.11.41 → no vuelve a molestar"; else fail "posponer no quedó recordado"; fi
if esperar_selector "[data-testid=modal-actualizacion]" 4; then fail "la pantallita no debía volver"; else ok "la pantallita se fue al posponer"; fi
if esperar_selector "[data-testid=banner-actualizacion]" 4; then fail "el banner no debía volver a aparecer"; else ok "el banner se fue al posponer"; fi

echo "── 3. Normalizar la caja de la cuenta de prueba"
if abrir_caja; then ok "modal caja abierto"; else fail "modal caja"; exit 1; fi
agent-browser eval "((() => { const c=document.querySelector('[data-testid=chip-dia-$AYER]'); if(c){c.click(); return 'chip'} return 'sin-chip' })())" >/dev/null
sleep 2
agent-browser eval "((() => { const b=document.querySelector('[data-testid=boton-reabrir-dia]'); if(b){b.click(); return 'reabrir-dia'} return 'sin-boton' })())" >/dev/null
sleep 4
agent-browser eval "((() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Reabrir'); if(b){b.click(); return 'reabrir-hoy'} return 'sin-cierre-hoy' })())" >/dev/null
sleep 4
agent-browser eval "((() => { const borr=[...document.querySelectorAll('button[title=\"Borrar gasto\"]')]; borr.forEach(b=>b.click()); return 'borrados '+borr.length; })())" >/dev/null
sleep 3
agent-browser eval "((() => { const ks=Object.keys(localStorage).filter(k=>k.includes('rt_caja_pendiente')); ks.forEach(k=>localStorage.removeItem(k)); return 'limpio'; })())" >/dev/null
sleep 1
# 🔒 BM: fondo de HOY en 50 (chip) — así el día cierra con fondo 50 y la
# trampa de la sección 6 (fondo 100) SIEMPRE discrimina al código viejo
agent-browser eval "((() => { const b=[...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'S/ 50'); if(b){b.click(); return 'fondo-50'} return 'sin-chip-50' })())" >/dev/null
sleep 3
FONDO_INI=$(agent-browser eval "((() => { const k=Object.keys(localStorage).find(x=>x.startsWith('rt_caja_') && !x.includes('guardo') && !x.includes('pendiente')); const v=JSON.parse(localStorage.getItem(k)||'{}'); return String(v.fondo); })())" 2>/dev/null | tr -d '\r\n" ')
if [ "$FONDO_INI" = "50" ]; then ok "fondo de hoy normalizado en 50"; else fail "fondo de hoy quedó $FONDO_INI (quería 50)"; fi
cerrar_modal

echo "── 4. Cerrar la caja de AYER → congelar C1 (los números de ese día)"
if abrir_caja; then ok "modal abierto"; else fail "modal S4"; exit 1; fi
set_fecha_cierre "$AYER"
if esperar_selector "[data-testid=banner-otro-dia]" 10; then ok "banner «cerrando la caja del ayer»"; else fail "banner otro día"; fi
set_input_soles ultimo 100
agent-browser eval "(() => { const b=document.querySelector('[data-testid=boton-cerrar-caja]'); if(b){b.click(); return 'ok'} return 'no' })()" >/dev/null
sleep 4
if esperar_selector "[data-testid=chip-dia-$AYER]" 12; then ok "chip del AYER creado"; else fail "chip del ayer"; agent-browser screenshot /tmp/bm-s4.png; fi
cerrar_modal
C1=$(agent-browser eval "((() => { const k=Object.keys(localStorage).find(x=>x.startsWith('rt_caja_') && !x.includes('guardo') && !x.includes('pendiente')); const v=JSON.parse(localStorage.getItem(k)||'{}'); const c=(v.cierres||[]).find(x=>x.fecha==='$AYER'); return c ? c.entregas+'|'+c.efectivoCobrado+'|'+c.fondoInicial+'|'+c.esperado : 'sin-cierre'; })())" 2>/dev/null | tr -d '\r\n" ')
C1_E=$(echo "$C1" | cut -d'|' -f1); C1_F=$(echo "$C1" | cut -d'|' -f2); C1_FONDO=$(echo "$C1" | cut -d'|' -f3); C1_ESP=$(echo "$C1" | cut -d'|' -f4)
if [ "$C1" != "sin-cierre" ] && [ -n "$C1_E" ]; then ok "C1 congelado: entregas=$C1_E efectivo=$C1_F fondo=$C1_FONDO esperado=$C1_ESP"; else fail "no pude leer C1 ($C1)"; exit 1; fi

echo "── 5. EL FLUJO DE RUDY: reabrir AYER → el pendiente trae el CIERRE"
if abrir_caja; then ok "modal abierto"; else fail "modal S5"; exit 1; fi
agent-browser eval "((() => { const c=document.querySelector('[data-testid=chip-dia-$AYER]'); if(c){c.click(); return 'chip'} return 'sin-chip' })())" >/dev/null
sleep 2
agent-browser eval "((() => { const b=document.querySelector('[data-testid=boton-reabrir-dia]'); if(b){b.click(); return 'reabrir'} return 'sin-reabrir' })())" >/dev/null
sleep 4
if esperar_texto "Caja reabierta" 12; then ok "toast «Caja reabierta»"; else fail "toast reabrir"; fi
PEND_C=$(agent-browser eval "((() => { const k=Object.keys(localStorage).find(x=>x.includes('rt_caja_pendiente')); if(!k) return 'sin-pendiente'; const p=JSON.parse(localStorage.getItem(k)||'{}'); const c=p.cierre; return c && c.fecha==='$AYER' ? c.entregas+'|'+c.efectivoCobrado+'|'+c.fondoInicial : 'sin-cierre-en-pendiente'; })())" 2>/dev/null | tr -d '\r\n" ')
P_E=$(echo "$PEND_C" | cut -d'|' -f1); P_F=$(echo "$PEND_C" | cut -d'|' -f2); P_FONDO=$(echo "$PEND_C" | cut -d'|' -f3)
if [ "$PEND_C" != "sin-cierre-en-pendiente" ] && [ "$P_E" = "$C1_E" ] && [ "$P_F" = "$C1_F" ] && [ "$P_FONDO" = "$C1_FONDO" ]; then
  ok "🔒 el pendiente trae el CIERRE CONGELADO (entregas=$P_E efectivo=$P_F fondo=$P_FONDO)"
else
  fail "el pendiente no trae el cierre congelado ($PEND_C)"; agent-browser screenshot /tmp/bm-s5-pend.png
fi
# Rudy sale del modal y vuelve a entrar (regresión BL: el form vuelve armado)
cerrar_modal
if abrir_caja; then ok "modal reabierto"; else fail "modal reabierto"; exit 1; fi
if esperar_selector "[data-testid=banner-pendiente]" 10; then ok "banner violeta «caja reabierta — falta volverla a cerrar»"; else fail "banner pendiente"; agent-browser screenshot /tmp/bm-s5-banner.png; fi
FECHA_FORM=$(agent-browser eval "((() => { const i=document.querySelector('[data-testid=input-fecha-cierre]'); return i ? i.value : 'sin-input' })())" 2>/dev/null | tr -d '\r\n" ')
if [ "$FECHA_FORM" = "$AYER" ]; then ok "el form VOLVIÓ ARMADO con $AYER"; else fail "el form arrancó con: $FECHA_FORM"; fi
# 🔒 BM: la sección muestra el DÍA que se cierra, congelada
if esperar_selector "[data-testid=titulo-ruta-cierre]" 10; then ok "sección de resumen presente"; else fail "sección de resumen"; fi
TIT_OK=$(agent-browser eval "((() => { const p=document.querySelector('[data-testid=titulo-ruta-cierre]'); return p && p.textContent.indexOf('Ruta del') >= 0 ? 'si' : 'no'; })())" 2>/dev/null | tr -d '\r\n" ')
if [ "$TIT_OK" = "si" ]; then ok "título: Ruta del AYER (la caja que estás cerrando)"; else fail "el título no muestra la ruta del día"; fi
if esperar_texto "Congelada del cierre original" 10; then ok "nota violeta «congelada del cierre original»"; else fail "nota congelada"; agent-browser screenshot /tmp/bm-s5-congelada.png; fi

echo "── 6. LA TRAMPA: fondo de HOY = 100 (chip) → gasto 20 → cerrar exacto"
# (con el código VIEJO el re-cierre congelaba el fondo de HOY → descuadre eterno)
agent-browser eval "((() => { const b=[...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'S/ 100'); if(b){b.click(); return 'fondo-100'} return 'sin-chip-fondo' })())" >/dev/null
sleep 3
FONDO_TRAMPA=$(agent-browser eval "((() => { const k=Object.keys(localStorage).find(x=>x.startsWith('rt_caja_') && !x.includes('guardo') && !x.includes('pendiente')); const v=JSON.parse(localStorage.getItem(k)||'{}'); return String(v.fondo); })())" 2>/dev/null | tr -d '\r\n" ')
if [ "$FONDO_TRAMPA" = "100" ]; then ok "trampa lista: el fondo VIVO de hoy quedó en 100"; else fail "no pude poner el fondo 100 (quedó $FONDO_TRAMPA)"; agent-browser screenshot /tmp/bm-s6-fondo.png; fi
set_input_soles gasto 20
agent-browser eval "(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='anotar'); if(b){b.click(); return 'ok'} return 'no' })()" >/dev/null
sleep 4
CONTADO=$(python3 -c "print(max(0, round(($C1_ESP - 20), 2)))")
echo "  · contado exacto = $CONTADO (esperado del DÍA $C1_ESP − gasto 20)"
set_input_soles ultimo "$CONTADO"
agent-browser eval "(() => { const b=document.querySelector('[data-testid=boton-cerrar-caja]'); if(b){b.click(); return 'ok'} return 'no' })()" >/dev/null
sleep 5

echo "── 7. CHECKS — ¿el re-cierre mantiene los números del DÍA y cuadra?"
C2=$(agent-browser eval "((() => { const k=Object.keys(localStorage).find(x=>x.startsWith('rt_caja_') && !x.includes('guardo') && !x.includes('pendiente')); const v=JSON.parse(localStorage.getItem(k)||'{}'); const c=(v.cierres||[]).find(x=>x.fecha==='$AYER'); return c ? c.entregas+'|'+c.efectivoCobrado+'|'+c.fondoInicial+'|'+c.esperado+'|'+(Math.round(c.diferencia*100)/100) : 'sin-cierre'; })())" 2>/dev/null | tr -d '\r\n" ')
C2_E=$(echo "$C2" | cut -d'|' -f1); C2_F=$(echo "$C2" | cut -d'|' -f2); C2_FONDO=$(echo "$C2" | cut -d'|' -f3); C2_ESP=$(echo "$C2" | cut -d'|' -f4); C2_DIF=$(echo "$C2" | cut -d'|' -f5)
if [ "$C2" != "sin-cierre" ] && [ "$C2_E" = "$C1_E" ] && [ "$C2_F" = "$C1_F" ]; then
  ok "CHECK 1: los pedidos del re-cierre son los del DÍA ($C2_E entregas / S/ $C2_F — NO los de hoy)"
else
  fail "CHECK 1: los pedidos cambiaron ($C2 vs C1 $C1)"; agent-browser screenshot /tmp/bm-s7-pedidos.png
fi
if [ "$C2_FONDO" = "$C1_FONDO" ] && [ "$C2_FONDO" != "100" ]; then
  ok "CHECK 2: el fondo sigue siendo el DEL DÍA ($C2_FONDO) — el 100 nuevo de hoy NO contaminó"
else
  fail "CHECK 2: el fondo quedó $C2_FONDO (debería ser $C1_FONDO)"; agent-browser screenshot /tmp/bm-s7-fondo.png
fi
ESP_OK=$(python3 -c "print('OK' if abs(float('$C2_ESP' or 0) - (float('$C1_ESP' or 0) - 20)) < 0.005 else 'NO')")
if [ "$ESP_OK" = "OK" ]; then ok "CHECK 3: esperado = $C2_ESP (los $C1_ESP del día − gasto 20)"; else fail "CHECK 3: esperado quedó $C2_ESP (esperaba cerca de $(python3 -c "print(round(float('$C1_ESP' or 0) - 20, 2))"))"; fi
if [ "$C2_DIF" = "0" ] || [ "$C2_DIF" = "-0" ] || [ "$C2_DIF" = "0.0" ]; then ok "CHECK 4: CUADRA EXACTO (diferencia 0)"; else fail "CHECK 4: diferencia $C2_DIF (no cuadra)"; fi
PEND2=$(agent-browser eval "((() => { const ks=Object.keys(localStorage).filter(k=>k.includes('rt_caja_pendiente')); return ks.length ? 'si' : 'no'; })())" 2>/dev/null | tr -d '\r\n" ')
if [ "$PEND2" = "no" ]; then ok "el pendiente se limpió"; else fail "pendiente sigue"; fi

echo "── 8. El aviso de ruta no encontrada (día sin ruta, sin cierre)"
if abrir_caja; then ok "modal abierto"; else fail "modal S8"; exit 1; fi
set_fecha_cierre "$HACE5"
sleep 3
if esperar_selector "[data-testid=banner-ruta-no-encontrada]" 15; then ok "aviso ámbar «no encontré la ruta finalizada del día»"; else fail "aviso ruta no encontrada"; agent-browser screenshot /tmp/bm-s8.png; fi
set_fecha_cierre "$AYER"
sleep 1.5
cerrar_modal

echo "── 9. Reload — el día sigue ahí (regresión BL)"
agent-browser reload >/dev/null; sleep 7
agent-browser eval "(() => { window.confirm = () => true; return 'ok' })()" >/dev/null
if abrir_caja; then ok "modal tras reload"; else fail "modal tras reload"; fi
if esperar_selector "[data-testid=chip-dia-$AYER]" 15; then ok "el chip del AYER sobrevive al reload"; else fail "se perdió tras reload"; agent-browser screenshot /tmp/bm-s9.png; fi
# el banner de actualización NO vuelve tras el reload (fetch real: sin releases + además pospuesta)
if esperar_selector "[data-testid=banner-actualizacion]" 4; then fail "el banner volvió sin razón"; else ok "tras reload el banner no molesta (fetch real)"; fi

echo "── 10. Limpieza (cuenta de prueba)"
agent-browser eval "((() => { const c=document.querySelector('[data-testid=chip-dia-$AYER]'); if(c){c.click(); return 'chip'} return 'sin' })())" >/dev/null
sleep 2
agent-browser eval "((() => { const b=document.querySelector('[data-testid=boton-reabrir-dia]'); if(b){b.click(); return 'reabrir'} return 'sin' })())" >/dev/null
sleep 4
agent-browser eval "((() => { const i=document.querySelector('[data-testid=input-fecha-cierre]'); if(i){ const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set; s.call(i, i.max); i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); return 'hoy' } return 'no' })())" >/dev/null
sleep 1.5
set_input_soles ultimo 0
agent-browser eval "(() => { const b=document.querySelector('[data-testid=boton-cerrar-caja]'); if(b){b.click(); return 'ok'} return 'no' })()" >/dev/null
sleep 4
agent-browser eval "((() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Reabrir'); if(b){b.click(); return 'reabrir-hoy'} return 'sin' })())" >/dev/null
sleep 4
agent-browser eval "((() => { const ks=Object.keys(localStorage).filter(k=>k.includes('rt_caja_pendiente')); ks.forEach(k=>localStorage.removeItem(k)); localStorage.removeItem('rt_actualizacion_ignorada'); return 'limpio'; })())" >/dev/null
pkill -f "vite preview" 2>/dev/null
echo "  · limpieza hecha"

echo
echo "═══ E2E FASE BM+BN: $PASS_N ✓ · $FAIL_N ✗ ═══"
[ "$FAIL_N" = "0" ] || exit 1
