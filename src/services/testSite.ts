/**
 * Versión de prueba: cualquier dirección que no sea la oficial (p. ej. la copia de Cloudflare
 * donde se prueban los cambios antes de publicarlos). Ahí no se envían registros ni opiniones a
 * Firebase ni estadísticas, y se muestra una franja «VERSIÓN DE PRUEBA».
 */
export const OFFICIAL_HOST = 'hispanapp.hispanapercusion.com';

export const isTestSite: boolean =
  typeof location !== 'undefined' &&
  import.meta.env.PROD &&
  location.hostname !== OFFICIAL_HOST;

/**
 * En la versión de prueba el PRO está siempre activo (pedido por Jordan): cada versión tiene su propia dirección
 * y empieza con la memoria vacía. Para ver la app como alguien sin PRO: añadir ?gratis a la dirección.
 */
export function applyTestPro() {
  if (!isTestSite) return;
  try {
    if (new URLSearchParams(location.search).has('gratis')) localStorage.removeItem('hispanapp_pro');
    else localStorage.setItem('hispanapp_pro', 'true');
  } catch {
    // Ignorar
  }
}
applyTestPro(); // al cargar, antes de que la app lea si hay PRO
