#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════
# 💜 E2E FASE BK — v0.11.37 (contra el DIST compilado)
# La ruta del Yape Rudy corregida: los pagos marcados YAPE RUDY
# (tu Yape de cobros de clientes) entran al Yape de la EMPRESA;
# yape-plin/POS/transf. NO se anotan (plata de la empresa que no
# es tuya). Aclaración de Rudy (29-nov): «yo separo la plata de
# los clientes en un yape».
#
# E2E SEGURO (CERO toques a producción):
#   1. Login con la CUENTA DE PRUEBA (no la de Rudy)
#   2. La ruta viva vive en ruta_activa/{BOT} = PRODUCCIÓN → NO se
#      toca. El lado trabajo se valida por test-fase-bk.mjs (el
#      servicio real compilado + la migración) + contrato de
#      fuente. Acá se prueba el MISMO patrón de toast de App.tsx
#      (rt-yape-trabajo) con el evento REAL del listener montado.
#   3. Lado inDrive (viajes = LOCAL): marcar ✓ entregado → chape
#      al Yape personal + toast 💜 → sección Mi Yape lo muestra
#      (REGRESIÓN intacta). Desmarcar al final → RETIRA el chape.
#   4. Toast 🏢 «Anotado en el Yape de la empresa — pagó con Yape
#      Rudy» (el texto NUEVO de FASE BK).
#   5. Limpieza: se borran los chapes de auto-sync (yind_/ytrab_/
#      yrudy_) que hayan dejado los E2E de fases anteriores en la
#      cuenta de PRUEBA.
# Lecciones aplicadas: (a) el resultado de cada eval se VERIFICA
# con reintentos — un eval tragado en plena navegación post-login
# no puede dejar el viaje sin sembrar (FASE BK run 1); (b) jamás
# clickear a ciegas: el botón de entregado SOLO se aprieta si la
# fila del viaje sembrado es visible.
# Corre con: bash test-sync/e2e-fase-bk.sh
# ═══════════════════════════════════════════════════════════════
set -u
REPO=/home/z/my-project/repos/ridertrack-fresh
PORT=5214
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
nohup npx vite preview --port $PORT --strictPort --host > /tmp/preview-bk.log 2>&1 &
sleep 4
if ! curl -s "$BASE" | grep -q "html"; then echo "✗ no arrancó el preview"; cat /tmp/preview-bk.log; exit 1; fi
echo "  ✓ preview arriba"

echo "── 1. Abrir la app y loguear (cuenta de prueba)"
agent-browser set viewport 1280 900 >/dev/null
agent-browser open "$BASE" >/dev/null
sleep 4
if esperar_selector "input[type=email]" 10; then
  agent-browser eval "(() => { const e=document.querySelector('input[type=email]'); if(e){e.focus();return 'ok'} return 'no' })()" >/dev/null
  agent-browser fill "input[type=email]" "$EMAIL" >/dev/null
  agent-browser fill "input[type=password]" "$PASS" >/dev/null
  agent-browser eval "(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim().toLowerCase().includes('entrar')); if(b){b.click();return 'clicked'} return 'no' })()" >/dev/null
fi
if esperar_texto "Mi Yape" 25; then ok "login OK (sidebar visible)"; else fail "login"; agent-browser screenshot /tmp/bk-login.png; exit 1; fi
sleep 4

echo "── 2. Sembrar un viaje de inDrive HOY (estado LOCAL, verificado con reintentos)"
SEM=""
for i in 1 2 3 4 5 6; do
  SEM=$(agent-browser eval "(() => { try { const hoy = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima'}).format(new Date()); const v = { id: 'e2ebk1', fecha: hoy, hora: '09:00', origen: 'indrive', cliente: 'Cliente E2E BK', zona: 'Lima', direccion: 'E2E', celular: '', yapeNombre: '', yapeNumero: '', kmGPS: 0, duracionSeg: 0, tarifa: 9, comision: 1.34, neto: 7.66, entregado: false }; localStorage.setItem('dt_viajes_v1', JSON.stringify([v])); return 'sembrado ' + v.fecha; } catch (e) { return 'ERR ' + e.message; } })()" 2>/dev/null)
  case "$SEM" in *sembrado*) break;; esac
  sleep 1.5
done
case "$SEM" in *sembrado*) ok "viaje sembrado ($SEM)";; *) fail "la siembra no prendió: $SEM"; agent-browser screenshot /tmp/bk-siembra.png; exit 1;; esac
agent-browser reload >/dev/null; sleep 6

echo "── 3. Ir a Viajes inDrive y marcar ✓ ENTREGADO (solo si ES visible)"
agent-browser find text "Viajes inDrive" click >/dev/null 2>&1 || agent-browser eval "(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('Viajes inDrive')); if(b){b.click();return 'OK'} return 'NO' })()" >/dev/null
sleep 3
if esperar_texto "Cliente E2E BK" 20; then ok "viaje sembrado visible en Viajes"; else fail "viaje sembrado"; agent-browser screenshot /tmp/bk-siembra.png; exit 1; fi
if esperar_selector "[data-testid=boton-entregado]" 15; then ok "lista de viajes visible"; else fail "lista de viajes"; agent-browser screenshot /tmp/bk-viajes.png; exit 1; fi

echo "── 3.5. PRE-LIMPIEZA: borrar chapes de auto-sync de E2E viejos (saldo parte de 0)"
agent-browser eval "(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Mi Yape' || (x.dataset.testid==='yape-menu-boton')); if(b){b.click(); return 'OK'} return 'NO' })()" >/dev/null
sleep 3
if esperar_selector "[data-testid=yape-gestor]" 15; then
  PRE=$(agent-browser eval "(() => { const movs = [...document.querySelectorAll('[data-testid^=yape-mov-yind_], [data-testid^=yape-mov-ytrab_], [data-testid^=yape-mov-yrudy_]')]; for (const m of movs) { const t = m.querySelector('button'); if (t) t.click(); } return 'pre-clean ' + movs.length; })()" 2>/dev/null)
  sleep 3
  echo "    · pre-limpieza: $PRE"
  SALDO0=$(agent-browser get text "[data-testid=yape-saldo-personal]" 2>/dev/null)
  echo "    · saldo personal base: $SALDO0"
  case "$SALDO0" in *0.00*) ok "cuenta de prueba limpia (base 0.00)";; *) fail "saldo base inesperado: $SALDO0";; esac
else
  fail "Mi Yape no abrió para la pre-limpieza"
fi
agent-browser press Escape >/dev/null 2>&1; sleep 1
agent-browser eval "(() => { const x=document.querySelector('[aria-label=Cerrar],[data-testid=modal-cerrar]'); if(x){x.click();return 'cerrado'}; return 'sin modal' })()" >/dev/null
agent-browser eval "(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('Viajes inDrive')); if(b){b.click();return 'OK'} return 'NO' })()" >/dev/null
sleep 3
if esperar_texto "Cliente E2E BK" 15; then ok "de vuelta en Viajes (viaje visible)"; else fail "viaje no visible tras pre-limpieza"; agent-browser screenshot /tmp/bk-viajes2.png; exit 1; fi

echo "── 4. Marcar ✓ ENTREGADO → toast 💜 del Yape personal (regresión FASE BI)"
agent-browser click "[data-testid=boton-entregado]" >/dev/null
if esperar_texto "anotado en tu Yape personal" 15; then ok "toast 💜 'anotado en tu Yape personal' apareció"; else fail "toast 💜 inDrive"; agent-browser screenshot /tmp/bk-toast-indrive.png; fi

echo "── 5. Sección Mi Yape: el chape del viaje está en el historial"
agent-browser eval "(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Mi Yape' || (x.dataset.testid==='yape-menu-boton')); if(b){b.click(); return 'OK'} return 'NO' })()" >/dev/null
if esperar_selector "[data-testid=yape-gestor]" 15; then ok "Mi Yape abre (yape-gestor)"; else fail "Mi Yape no abre"; agent-browser screenshot /tmp/bk-yape.png; fi
if esperar_texto "Pagado por inDriver" 15; then ok "historial: «Pagado por inDriver · Cliente E2E BK»"; else fail "historial Pagado por inDriver"; agent-browser screenshot /tmp/bk-historia.png; fi
SALDO=$(agent-browser get text "[data-testid=yape-saldo-personal]" 2>/dev/null)
echo "    · saldo personal visible: $SALDO"
case "$SALDO" in *9.00*|*9,00*) ok "saldo personal incluye los S/ 9.00 del viaje";; *) fail "saldo personal inesperado: $SALDO";; esac

echo "── 6. Toast de FASE BK: «Anotado en el Yape de la empresa — pagó con Yape Rudy»"
# el evento REAL que dispara useClientes.cambiarEstado → App.tsx lo escucha
agent-browser eval "window.dispatchEvent(new CustomEvent('rt-yape-trabajo', { detail: { cuenta: 'empresa', monto: 60, nombre: 'Cliente Prueba BK' } }))" >/dev/null
if esperar_texto "Anotado en el Yape de la empresa" 12; then ok "toast 🏢 «Anotado en el Yape de la empresa»"; else fail "toast 🏢 empresa"; agent-browser screenshot /tmp/bk-toast-empresa.png; fi
if esperar_texto "S/ 60.00" 8; then ok "detalle del toast: S/ 60.00"; else fail "detalle S/ 60.00"; fi
if esperar_texto "pagó con Yape Rudy" 8; then ok "…y dice «pagó con Yape Rudy» (texto NUEVO de FASE BK)"; else fail "detalle «pagó con Yape Rudy»"; agent-browser screenshot /tmp/bk-toast-rudy.png; fi

echo "── 7. Cleanup: desmarcar el viaje (retira el chape) + borrar chapes de E2E viejos"
agent-browser press Escape >/dev/null 2>&1; sleep 1
agent-browser eval "(() => { const x=document.querySelector('[aria-label=Cerrar],[data-testid=modal-cerrar]'); if(x){x.click();return 'cerrado'}; return 'sin modal' })()" >/dev/null
agent-browser eval "(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('Viajes inDrive')); if(b){b.click();return 'OK'} return 'NO' })()" >/dev/null
sleep 3
if esperar_texto "Cliente E2E BK" 15; then
  agent-browser eval "(() => { const b=document.querySelector('[data-testid=boton-entregado]'); if(b){b.click();return 'desmarcado'} return 'NO' })()" >/dev/null
  sleep 3
  ok "viaje desmarcado (el chape yind_ se retira)"
else
  fail "no se vio el viaje para desmarcar"
fi
# borrar los chapes de auto-sync que hayan dejado E2E de fases
# anteriores en esta cuenta de PRUEBA (yind_/ytrab_/yrudy_)
agent-browser eval "(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Mi Yape' || (x.dataset.testid==='yape-menu-boton')); if(b){b.click(); return 'OK'} return 'NO' })()" >/dev/null
sleep 3
if esperar_selector "[data-testid=yape-gestor]" 15; then
  BOR=$(agent-browser eval "(() => { const movs = [...document.querySelectorAll('[data-testid^=yape-mov-yind_], [data-testid^=yape-mov-ytrab_], [data-testid^=yape-mov-yrudy_]')]; for (const m of movs) { const t = m.querySelector('button'); if (t) t.click(); } return 'borrados ' + movs.length; })()" 2>/dev/null)
  sleep 3
  echo "    · limpieza de chapes de E2E: $BOR"
  ok "chapes de auto-sync limpiados en la cuenta de prueba"
  SALDO2=$(agent-browser get text "[data-testid=yape-saldo-personal]" 2>/dev/null)
  echo "    · saldo personal final: $SALDO2"
  case "$SALDO2" in *0.00*) ok "saldo personal limpio (0.00)";; *) fail "saldo personal final inesperado: $SALDO2";; esac
else
  fail "Mi Yape no abrió para la limpieza"
fi

agent-browser close >/dev/null 2>&1
pkill -f "vite preview" 2>/dev/null

echo ""
echo "══════════════════════════════════════"
echo "💜 E2E FASE BK: $PASS_N ✓ · $FAIL_N ✗"
echo "══════════════════════════════════════"
[ $FAIL_N -eq 0 ] && echo "✅ E2E OK" || { echo "❌ E2E CON FALLOS"; exit 1; }
