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
