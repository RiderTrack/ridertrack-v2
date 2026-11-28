// ═══════════════════════════════════════════════════════════
// 💜 FASE BI — inDrive → tu Yape personal, SOLITO
//
// Al marcar un viaje ✓ entregado, lo que ganaste se anota SOLO en
// tu Yape personal: origen 🚗 inDriver, nota «Pagado por inDriver
// · cliente · zona», ENTERO (lo que pagó el cliente) o NETO (lo
// que queda después de la comisión de inDrive) según lo que
// elegiste en la pestaña Viajes (chip 💜 de arriba).
//
// Desmarcar / borrar el viaje retira el chape — la plata fantasma
// no existe. El id es FIJO (fecha del viaje + id) → re-marcar no
// duplica NUNCA, ni entre celulares (la fusión de la nube deduplica
// por id). Se ve abajo en la historia del Yape, junto al desglose
// de HOY (🚗 inDriver · 🏢 tu trabajo · 🛍 clientes).
// ═══════════════════════════════════════════════════════════
import { aplicarChapeSync } from '../../services/yape';
import { idSyncViajeIndriver, planViajeIndriver, MovimientoYape } from '../../utils/yapeCore';
import { uidDisponible } from './robotBot';
import type { Viaje } from '../types';

/**
 * Anota/retira el chape del viaje en tu Yape personal según su
 * estado (entregado → chape «Pagado por inDriver»; desmarcado /
 * cancelado → retira). `modoYapeViajes` es tu elección de la
 * pestaña Viajes ('entero' | 'neto' | 'off' — undefined = entero).
 * Devuelve el chape creado/actualizado (para el toast), o null.
 */
export async function syncViajeYape(
  viaje: Viaje | null | undefined,
  modoYapeViajes?: string,
): Promise<MovimientoYape | null> {
  if (!viaje?.id) return null;
  const uid = uidDisponible();
  if (!uid) return null; // sin sesión no hay Yape que anotar
  try {
    return await aplicarChapeSync(uid, planViajeIndriver(viaje, modoYapeViajes));
  } catch {
    return null; // quedó en el teléfono; la próxima marca re-intenta
  }
}

/** Retira el chape del viaje (se borró el viaje del día) */
export async function quitarViajeYape(viaje: Viaje | null | undefined): Promise<void> {
  if (!viaje?.id) return;
  const uid = uidDisponible();
  if (!uid) return;
  try {
    await aplicarChapeSync(uid, { borrarIds: [idSyncViajeIndriver(viaje.fecha || '', viaje.id)] });
  } catch {
    // queda anotado a mano si la nube no responde
  }
}
