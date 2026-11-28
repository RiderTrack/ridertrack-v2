#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════
# 💜 E2E FASE BJ — v0.11.36 (contra el DIST compilado)
# Reporte de Rudy: los pedidos de la empresa caían en su Yape
# personal. El fix: comprobante yape → yape-plin (empresa) +
# toast que dice A DÓNDE fue la plata.
#
# E2E SEGURO (CERO toques a producción):
#   1. Login con la CUENTA DE PRUEBA (no la de Rudy)
#   2. La ruta viva vive en ruta_activa/{BOT} = PRODUCCIÓN → NO se
#      toca. El lado trabajo se valida por test-fase-bj.mjs (el
#      servicio real compilado) + contrato de fuente. Acá se prueba
#      el MISMO patrón de toast de App.tsx (rt-yape-trabajo) con el
#      evento REAL del listener montado.
#   3. Lado inDrive (viajes = LOCAL): marcar ✓ entregado → chape
#      al Yape personal + toast 💜 → sección Mi Yape lo muestra.
#      Desmarcar al final → RETIRA el chape (cleanup cloud-safe).
# Corre con: bash /home/z/my-project/repos/ridertrack-sync/scripts-e2e-bj.sh
# ═══════════════════════════════════════════════════════════════
set -u
REPO=/home/z/my-project/repos/ridertrack-sync
PORT=5213
BASE="http://localhost:$PORT"
EMAIL="test-fasec2@trackverse.cloud"
PASS="PruebaFaseC2-2026"
PASS_N=0; FAIL_N=0

ok()   { PASS_N=$((PASS_N+1)); echo "  ✓ $1"; }
fail() { FAIL_N=$((FAIL_N+1)); echo "  ✗ $1"; }

# espera un texto en la página con reintentos (los toasts viven ~4s —
# lección FASE BE: sondear, nunca sleep fijo)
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
nohup npx vite preview --port $PORT --strictPort --host > /tmp/preview-bj.log 2>&1 &
sleep 4
if ! curl -s "$BASE" | grep -q "html"; then echo "✗ no arrancó el preview"; cat /tmp/preview-bj.log; exit 1; fi
echo "  ✓ preview arriba"

echo "── 1. Abrir la app y loguear (cuenta de prueba)"
agent-browser set viewport 1280 900 >/dev/null
agent-browser open "$BASE" >/dev/null
sleep 3
if esperar_selector "input[type=email]" 10; then
  agent-browser eval "(() => { const e=document.querySelector('input[type=email]'); if(e){e.focus();return 'ok'} return 'no' })()" >/dev/null
  agent-browser fill "input[type=email]" "$EMAIL" >/dev/null
  agent-browser fill "input[type=password]" "$PASS" >/dev/null
  agent-browser eval "(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim().toLowerCase().includes('entrar')); if(b){b.click();return 'clicked'} return 'no' })()" >/dev/null
  sleep 4
fi
if esperar_texto "Mi Yape" 20; then ok "login OK (sidebar visible)"; else fail "login"; agent-browser screenshot /tmp/bj-login.png; exit 1; fi

echo "── 2. Sembrar un viaje de inDrive HOY (estado LOCAL, sin tocar la nube del bot)"
agent-browser eval "(window.__hoyLima = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima'}).format(new Date()))" >/dev/null
agent-browser eval "(() => {
  const v = { id: 'e2ebj1', fecha: window.__hoyLima, hora: '09:00', origen: 'indrive',
    cliente: 'Cliente E2E BJ', zona: 'Lima', direccion: 'E2E', celular: '',
    yapeNombre: '', yapeNumero: '', kmGPS: 0, duracionSeg: 0,
    tarifa: 9, comision: 1.34, neto: 7.66, entregado: false };
  localStorage.setItem('dt_viajes_v1', JSON.stringify([v]));
  return 'sembrado ' + v.fecha;
})()" 
agent-browser reload >/dev/null; sleep 4

echo "── 3. Ir a Viajes inDrive y marcar ✓ ENTREGADO"
agent-browser find text "Viajes inDrive" click >/dev/null 2>&1 || agent-browser eval "(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('Viajes inDrive')); if(b){b.click();return 'OK'} return 'NO' })()"
sleep 3
if esperar_texto "Cliente E2E BJ" 15; then ok "viaje sembrado visible en Viajes"; else fail "viaje sembrado"; agent-browser screenshot /tmp/bj-siembra.png; fi
if esperar_selector "[data-testid=boton-entregado]" 15; then ok "lista de viajes visible"; else fail "lista de viajes"; agent-browser screenshot /tmp/bj-viajes.png; fi
agent-browser click "[data-testid=boton-entregado]" >/dev/null

echo "── 4. Toast 💜 del Yape personal (patrón FASE BI, regresión)"
if esperar_texto "anotado en tu Yape personal" 15; then ok "toast 💜 'anotado en tu Yape personal' apareció"; else fail "toast 💜 inDrive"; agent-browser screenshot /tmp/bj-toast-indrive.png; fi

echo "── 5. Sección Mi Yape: el chape del viaje está en el historial"
agent-browser eval "(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Mi Yape' || (x.dataset.testid==='yape-menu-boton')); if(b){b.click(); return 'OK'} return 'NO' })()"
if esperar_selector "[data-testid=yape-gestor]" 15; then ok "Mi Yape abre (yape-gestor)"; else fail "Mi Yape no abre"; agent-browser screenshot /tmp/bj-yape.png; fi
if esperar_texto "Pagado por inDriver" 15; then ok "historial: «Pagado por inDriver · Cliente E2E BJ»"; else fail "historial Pagado por inDriver"; agent-browser screenshot /tmp/bj-historia.png; fi
SALDO=$(agent-browser get text "[data-testid=yape-saldo-personal]" 2>/dev/null)
echo "    · saldo personal visible: $SALDO"
case "$SALDO" in *9.00*|*9,00*) ok "saldo personal incluye los S/ 9.00 del viaje";; *) fail "saldo personal inesperado: $SALDO";; esac

echo "── 6. Toast de FASE BJ: el que dice A DÓNDE fue la plata del trabajo"
# el evento REAL que dispara useClientes.cambiarEstado → App.tsx lo escucha
agent-browser eval "window.dispatchEvent(new CustomEvent('rt-yape-trabajo', { detail: { cuenta: 'empresa', monto: 60, nombre: 'Cliente Prueba BJ' } }))" >/dev/null
if esperar_texto "Anotado en el Yape de la empresa" 12; then ok "toast 🏢 «Anotado en el Yape de la empresa»"; else fail "toast 🏢 empresa"; agent-browser screenshot /tmp/bj-toast-empresa.png; fi
if esperar_texto "S/ 60.00" 8; then ok "detalle del toast: S/ 60.00 — Cliente Prueba BJ pagó productos"; else fail "detalle S/ 60.00"; fi

agent-browser eval "window.dispatchEvent(new CustomEvent('rt-yape-trabajo', { detail: { cuenta: 'personal', monto: 25.5, nombre: 'Juan E2E' } }))" >/dev/null
if esperar_texto "Anotado en tu Yape personal" 12; then ok "toast 💜 «Anotado en tu Yape personal»"; else fail "toast 💜 personal"; agent-browser screenshot /tmp/bj-toast-personal.png; fi
if esperar_texto "te yapeó directo" 8; then ok "detalle del toast 💜: te yapeó directo (tu trabajo)"; else fail "detalle te yapeó directo"; fi

echo "── 7. Cleanup: cerrar Mi Yape, desmarcar el viaje (RETIRA el chape)"
agent-browser press Escape >/dev/null 2>&1; sleep 1
agent-browser eval "(() => { const x=document.querySelector('[aria-label=Cerrar],[data-testid=modal-cerrar]'); if(x){x.click();return 'cerrado'}; return 'sin modal' })()" >/dev/null
agent-browser eval "(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('Viajes inDrive')); if(b){b.click();return 'OK'} return 'NO' })()" >/dev/null
sleep 2
agent-browser eval "(() => { const b=document.querySelector('[data-testid=boton-entregado]'); if(b){b.click();return 'desmarcado'} return 'NO' })()"
sleep 2
echo "    (el chape del viaje queda retirado — nada de plata fantasma)"

agent-browser close >/dev/null 2>&1
pkill -f "vite preview" 2>/dev/null

echo ""
echo "══════════════════════════════════════"
echo "💜 E2E FASE BJ: $PASS_N ✓ · $FAIL_N ✗"
echo "══════════════════════════════════════"
[ $FAIL_N -eq 0 ] && echo "✅ E2E OK" || { echo "❌ E2E CON FALLOS"; exit 1; }
