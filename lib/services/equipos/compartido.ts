import type { ProyectoEquipo } from '../../database.types';
import { getRoles } from '../catalogos-service';

/** Tope de valores en una consulta `in` de Firestore. */
export const MAX_EN_UNA_IN = 30;

export function getProyectoEquipoDocId(id_proyecto: string, id_equipo: string): string {
  return `${id_proyecto}_${id_equipo}`;
}

export function getMiembroEquipoDocId(id_equipo: string, id_usuario: string): string {
  return `${id_equipo}_${id_usuario}`;
}

export function getMiembroProyectoEquipoDocId(
  id_proyecto: string,
  id_equipo: string,
  id_usuario: string
): string {
  return `${id_proyecto}_${id_equipo}_${id_usuario}`;
}

/** Determina si un documento `proyecto_equipos` está activo (retrocompatible con documentos sin `estado`). */
export function esVinculoEquipoActivo(
  data: Record<string, unknown> | ProyectoEquipo | null | undefined
): boolean {
  if (!data) return false;
  const estado = (data as { estado?: string }).estado;
  return (estado ?? 'activo') === 'activo';
}

/** Normaliza un nombre de rol y detecta si corresponde a líder de equipo. */
export function esRolLider(nombreRol: string | null | undefined): boolean {
  const normalizado = (nombreRol ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return normalizado.includes('lider');
}

/**
 * Ordena los roles con el de líder primero: `id_rol` (el primero) es el que
 * leen las reglas de Firestore y el código previo a KAN-13 para saber quién
 * es líder.
 */
export async function ordenarRolesLiderPrimero(id_roles: string[]): Promise<string[]> {
  if (id_roles.length < 2) return id_roles;
  const roles = await getRoles();
  const esLider = (id: string) => esRolLider(roles.find(r => r.id === id)?.nombre_rol);
  return [...id_roles].sort((a, b) => Number(esLider(b)) - Number(esLider(a)));
}
