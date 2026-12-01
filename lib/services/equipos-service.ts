/**
 * Fachada de compatibilidad para servicios de equipos, miembros, historial, invitaciones y solicitudes.
 * La implementación vive organizada por subdominio dentro de `lib/services/equipos/`.
 */
export {
  getProyectoEquipoDocId,
  getMiembroEquipoDocId,
  getMiembroProyectoEquipoDocId,
  esVinculoEquipoActivo,
  esRolLider,
} from './equipos/compartido';
export * from './equipos/equipos-crud';
export * from './equipos/proyecto-equipos';
export * from './equipos/miembros-globales';
export {
  getMiembrosProyectoEquipo,
  sincronizarPlantillaEquipoEnProyecto,
  agregarMiembroLocalProyectoEquipo,
  actualizarRolesMiembroLocal,
  cambiarEstadoMiembroLocal,
  isLiderDeEquipo,
  getEquiposLideradosPor,
} from './equipos/miembros-locales';
export * from './equipos/historial';
export * from './equipos/invitaciones';
export * from './equipos/solicitudes';
