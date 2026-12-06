#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════
# 🔓 E2E FASE BL — v0.11.38 (contra el DIST compilado)
# EL DÍA QUE REABRISTE NUNCA SE PIERDE.
# Reporte de Rudy (6-dic): «reabro la caja del día anterior, pongo
# la fecha, pongo lo que gasté para que me cuadre, le pongo okay y
# DESAPARECE — ni el día ni su mensajito para el jefe».
#
# E2E SEGURO (cuenta de PRUEBA, cero toques a producción):
#   S1. login → S2. cerrar la caja de AYER (fecha elegida)
#   S3. EL FLUJO DE RUDY: reabrir la caja de AYER → CERRAR el
#       modal y volverlo a abrir (acá se perdía el preset) →
#       el fix debe devolver el form ARMADO con AYER + banner
#       violeta «reabierta — falta volverla a cerrar»
#   S4. el gasto de la corrección entra a la caja de AYER (no a
#       la de hoy) → contado → «Cerrar caja del AYER»
#   CHECKS: el chip del AYER existe · el gasto viaja dentro del
#   cierre (cuadre) · sobrevive al reload · el mensajito al jefe
#   se ve · el pendiente desapareció al cerrar.
# Corre con: bash test-sync/e2e-fase-bl.sh
# ═══════════════════════════════════════════════════════════════
set -u
REPO=/home/z/my-project/repos/ridertrack-fresh
PORT=5216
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
nohup npx vite preview --port $PORT --strictPort --host > /tmp/preview-bl.log 2>&1 &
sleep 4
if ! curl -s "$BASE" | grep -q "html"; then echo "✗ no arrancó el preview"; cat /tmp/preview-bl.log; exit 1; fi
echo "  ✓ preview arriba"

echo "── 1. Abrir la app y loguear (cuenta de prueba)"
agent-browser set viewport 1280 900 >/dev/null
agent-browser open "$BASE" >/dev/null
sleep 5
if esperar_selector "input[type=email]" 8; then
  agent-browser fill "input[type=email]" "$EMAIL" >/dev/null
  agent-browser fill "input[type=password]" "$PASS" >/dev/null
  agent-browser eval "(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim().toLowerCase().includes('entrar')); if(b){b.click();return 'clicked'} return 'no' })()" >/dev/null
fi
if esperar_texto "NAVEGACIÓN" 25; then ok "login OK"; else fail "login"; agent-browser screenshot /tmp/bl-login.png; exit 1; fi
sleep 4
agent-browser eval "(() => { window.confirm = () => true; return 'confirm-auto' })()" >/dev/null

AYER=$(agent-browser eval "((() => { const d = new Date(Date.now() - 24*3600*1000); const p = n => String(n).padStart(2,'0'); return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate()); })())" 2>/dev/null | tr -d '\r\n' | sed 's/^"//;s/"$//')
echo "  · AYER = $AYER"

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
  # OJO: hay 3 inputs placeholder "S/" (el panel inDrive tiene otro) —
  # el del gasto se ubica por el botón «anotar» de la CajaCard (misma fila)
  if [ "$1" = "gasto" ]; then
    agent-browser eval "((() => { const btn=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='anotar'); if(!btn) return 'no-btn'; const fila=btn.parentElement; const i=fila.querySelector('input[placeholder=\"S/\"]'); if(!i) return 'no-input'; const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set; s.call(i,'$2'); i.dispatchEvent(new InputEvent('input',{bubbles:true,data:'$2'})); i.dispatchEvent(new Event('change',{bubbles:true})); return 'ok'; })())" >/dev/null
  else
    agent-browser eval "((() => { const ins=[...document.querySelectorAll('input[placeholder=\"S/\"]')]; const i=ins[ins.length-1]; if(!i) return 'no-input'; const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set; s.call(i,'$2'); i.dispatchEvent(new InputEvent('input',{bubbles:true,data:'$2'})); i.dispatchEvent(new Event('change',{bubbles:true})); return 'ok'; })())" >/dev/null
  fi
  sleep 0.8
}

echo "── 2. Normalizar: reabrir cierres de AYER/HOY que existan"
if abrir_caja; then ok "modal caja abierto"; else fail "modal caja"; agent-browser screenshot /tmp/bl-modal.png; exit 1; fi
# reabrir AYER si tiene cierre (chip → reabrir-dia)
agent-browser eval "((() => { const c=document.querySelector('[data-testid=chip-dia-$AYER]'); if(c){c.click(); return 'chip'} return 'sin-chip' })())" >/dev/null
sleep 2
agent-browser eval "((() => { const b=document.querySelector('[data-testid=boton-reabrir-dia]'); if(b){b.click(); return 'reabrir-dia'} return 'sin-boton' })())" >/dev/null
sleep 4
# reabrir HOY si está cerrada (botón "Reabrir" por texto — no tiene testid)
agent-browser eval "((() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Reabrir'); if(b){b.click(); return 'reabrir-hoy'} return 'sin-cierre-hoy' })())" >/dev/null
sleep 4
# borrar los gastos de pruebas anteriores (f:AYER de corridas viejas)
agent-browser eval "((() => { const borr=[...document.querySelectorAll('button[title="Borrar gasto"]')]; borr.forEach(b=>b.click()); return 'borrados '+borr.length; })())" >/dev/null
sleep 3
# limpiar el pendiente que haya quedado de corridas anteriores
agent-browser eval "((() => { const ks=Object.keys(localStorage).filter(k=>k.includes('rt_caja_pendiente')); ks.forEach(k=>localStorage.removeItem(k)); return 'pendientes limpiados: '+ks.length; })())" >/dev/null
cerrar_modal

echo "── 3. S2 — cerrar la caja de AYER (fecha elegida = ayer)"
if abrir_caja; then ok "modal abierto"; else fail "modal S2"; exit 1; fi
set_fecha_cierre "$AYER"
if esperar_selector "[data-testid=banner-otro-dia]" 10; then ok "banner «cerrando la caja del ayer»"; else fail "banner otro día"; fi
set_input_soles ultimo 100
agent-browser eval "(() => { const b=document.querySelector('[data-testid=boton-cerrar-caja]'); if(b){b.click(); return 'ok'} return 'no' })()" >/dev/null
sleep 4
if esperar_selector "[data-testid=chip-dia-$AYER]" 12; then ok "S2: chip del AYER creado"; else fail "S2: chip del ayer no aparece"; agent-browser screenshot /tmp/bl-s2.png; fi
cerrar_modal

echo "── 4. S3 — EL FLUJO DE RUDY (con el fix)"
if abrir_caja; then ok "modal abierto"; else fail "modal S3"; exit 1; fi
agent-browser eval "((() => { const c=document.querySelector('[data-testid=chip-dia-$AYER]'); if(c){c.click(); return 'chip'} return 'sin-chip' })())" >/dev/null
sleep 2
if esperar_selector "[data-testid=dia-header]" 10; then ok "vista del AYER abierta"; else fail "vista del ayer"; fi
agent-browser eval "((() => { const b=document.querySelector('[data-testid=boton-reabrir-dia]'); if(b){b.click(); return 'reabrir'} return 'sin-reabrir' })())" >/dev/null
sleep 4
if esperar_texto "Caja reabierta" 12; then ok "toast «Caja reabierta»"; else fail "toast reabrir"; fi
# el pendiente queda marcado en el teléfono
PEND=$(agent-browser eval "((() => { const ks=Object.keys(localStorage).filter(k=>k.includes('rt_caja_pendiente')); return ks.length ? 'si' : 'no'; })())" 2>/dev/null | tr -d '\r\n" ')
if [ "$PEND" = "si" ]; then ok "el teléfono recuerda el día reabierto (pendiente)"; else fail "pendiente no marcado"; fi
# RUDY SALE DEL MODAL Y VUELVE A ENTRAR (acá se perdía el preset)
cerrar_modal
echo "  · modal cerrado y reabierto — el form debe volver ARMADO con $AYER (el fix)"
if abrir_caja; then ok "modal reabierto"; else fail "modal reabierto"; exit 1; fi
if esperar_selector "[data-testid=banner-pendiente]" 10; then ok "banner violeta «caja del ayer reabierta — falta volverla a cerrar»"; else fail "banner pendiente"; agent-browser screenshot /tmp/bl-s3-banner.png; fi
FECHA_FORM=$(agent-browser eval "((() => { const i=document.querySelector('[data-testid=input-fecha-cierre]'); return i ? i.value : 'sin-input' })())" 2>/dev/null | tr -d '\r\n" ')
if [ "$FECHA_FORM" = "$AYER" ]; then ok "el form VOLVIÓ ARMADO con la fecha del AYER (antes se olvidaba)"; else fail "el form arrancó con fecha: $FECHA_FORM (debería ser $AYER)"; agent-browser screenshot /tmp/bl-s3-fecha.png; fi
# el gasto de la corrección entra a la caja del AYER
if esperar_texto "entra a la caja del" 8; then ok "la sección de gastos avisa que entra a la caja del AYER"; else fail "aviso de gastos del día"; fi
set_input_soles gasto 20
agent-browser eval "(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='anotar'); if(b){b.click(); return 'ok'} return 'no' })()" >/dev/null
sleep 4
GASTO_OK=$(agent-browser eval "((() => { const k=Object.keys(localStorage).find(x=>x.startsWith('rt_caja_') && !x.includes('guardo') && !x.includes('pendiente')); if(!k) return 'sin-clave'; const v=JSON.parse(localStorage.getItem(k)||'{}'); const g=(v.gastos||[]).find(x=>x.fecha==='$AYER' && x.monto===20); return g ? 'en-ayer' : 'NO'; })())" 2>/dev/null | tr -d '\r\n" ')
if [ "$GASTO_OK" = "en-ayer" ]; then ok "el gasto de S/20 quedó con fecha del AYER (pertenece a esa caja)"; else fail "el gasto no quedó en el día del cierre ($GASTO_OK)"; agent-browser screenshot /tmp/bl-s3-gasto.png; fi
set_input_soles ultimo 80
echo "  · Rudy presiona «Cerrar caja del $AYER» (el OK)…"
agent-browser eval "(() => { const b=document.querySelector('[data-testid=boton-cerrar-caja]'); if(b){b.click(); return 'ok'} return 'no' })()" >/dev/null
sleep 5

echo "── 5. CHECKS — ¿el día $AYER sobrevivió?"
if esperar_selector "[data-testid=chip-dia-$AYER]" 15; then ok "CHECK 1: el chip del AYER VOLVIÓ a existir (el día ya no desaparece)"; else fail "CHECK 1: el día AYER desapareció"; agent-browser screenshot /tmp/bl-check1.png; fi
PEND2=$(agent-browser eval "((() => { const ks=Object.keys(localStorage).filter(k=>k.includes('rt_caja_pendiente')); return ks.length ? 'si' : 'no'; })())" 2>/dev/null | tr -d '\r\n" ')
if [ "$PEND2" = "no" ]; then ok "el pendiente se limpió al cerrar ese día"; else fail "pendiente sigue marcado"; fi
CIERRE_OK=$(agent-browser eval "((() => { const k=Object.keys(localStorage).find(x=>x.startsWith('rt_caja_') && !x.includes('guardo') && !x.includes('pendiente')); if(!k) return 'sin-clave'; const v=JSON.parse(localStorage.getItem(k)||'{}'); const c=(v.cierres||[]).find(x=>x.fecha==='$AYER'); return c && (c.gastos||[]).some(g=>g.fecha==='$AYER'&&g.monto===20) ? 'con-gasto' : 'SIN-GASTO'; })())" 2>/dev/null | tr -d '\r\n" ')
if [ "$CIERRE_OK" = "con-gasto" ]; then ok "CHECK 2: el gasto viaja DENTRO del cierre del AYER (la caja cuadra)"; else fail "CHECK 2: el cierre no trae el gasto de la corrección ($CIERRE_OK)"; agent-browser screenshot /tmp/bl-check2.png; fi

echo "  · reload de la app (simula salir y volver al rato)…"
agent-browser reload >/dev/null; sleep 7
agent-browser eval "(() => { window.confirm = () => true; return 'ok' })()" >/dev/null
if abrir_caja; then ok "modal tras reload"; else fail "modal tras reload"; fi
if esperar_selector "[data-testid=chip-dia-$AYER]" 15; then ok "CHECK 3: el chip del AYER sobrevive al reload"; else fail "CHECK 3: se perdió tras reload"; agent-browser screenshot /tmp/bl-check3.png; fi
# mensajito para el jefe
agent-browser eval "((() => { const c=document.querySelector('[data-testid=chip-dia-$AYER]'); if(c){c.click(); return 'chip'} return 'sin-chip' })())" >/dev/null
sleep 2.5
agent-browser eval "((() => { const i=[...document.querySelectorAll('input')].find(x=>x.placeholder && x.placeholder.includes('WhatsApp del jefe')); if(i){ const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set; s.call(i,'987654321'); i.dispatchEvent(new Event('input',{bubbles:true})); const g=[...document.querySelectorAll('button')].find(b=>b.textContent.trim().includes('guardar')); if(g){g.click(); return 'jefe-guardado'} } return 'sin-input-jefe'; })())" >/dev/null
sleep 2.5
if esperar_selector "[data-testid=dia-mensaje-jefe]" 12; then ok "CHECK 4: el mensajito para el jefe está ahí (vista del AYER)"; else fail "CHECK 4: mensajito perdido"; agent-browser screenshot /tmp/bl-check4.png; fi

echo "── 6. Limpieza (cuenta de prueba)"
agent-browser eval "((() => { const b=document.querySelector('[data-testid=boton-reabrir-dia]'); if(b){b.click(); return 'reabrir'} return 'sin' })())" >/dev/null
sleep 4
agent-browser eval "((() => { const i=document.querySelector('[data-testid=input-fecha-cierre]'); if(i){ const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set; s.call(i, i.max); i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); return 'hoy' } return 'no' })())" >/dev/null
sleep 1.5
set_input_soles ultimo 0
agent-browser eval "(() => { const b=document.querySelector('[data-testid=boton-cerrar-caja]'); if(b){b.click(); return 'ok'} return 'no' })()" >/dev/null
sleep 4
agent-browser eval "((() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Reabrir'); if(b){b.click(); return 'reabrir-hoy'} return 'sin' })())" >/dev/null
sleep 4
echo "  · limpieza hecha (cierres de prueba reabiertos)"

echo ""
echo "════ RESULTADO: $PASS_N ✓ / $FAIL_N ✗ ════"
pkill -f "vite preview" 2>/dev/null
[ $FAIL_N -eq 0 ] && exit 0 || exit 1
