import { collection, doc, getDoc, getDocs, query, updateDoc, where, writeBatch } from 'firebase/firestore';
import { auth, db } from '../../firebase';
import type {
  AccionLogIntegrante,
  EstadoMiembroProyecto,
  MiembroEquipo,
  MiembroProyectoEquipo,
  Rol,
  UUID,
} from '../../database.types';
import { getRoles } from '../catalogos-service';
import { getAllUsers } from '../usuarios-service';
import {
  esRolLider,
  getMiembroEquipoDocId,
  getMiembroProyectoEquipoDocId,
  ordenarRolesLiderPrimero,
} from './compartido';
import { registrarLogIntegrante } from './historial';
import { getMiembrosEquipo } from './miembros-globales';

/**
 * Obtiene los miembros de un equipo (o de todos los equipos activos) dentro de un proyecto.
 * Si un equipo vinculado aún no tiene registros en `miembros_proyecto_equipo` (documentos previos),
 * proyecta su plantilla global como activa para mantener compatibilidad inmediata.
 */
export async function getMiembrosProyectoEquipo(
  id_proyecto: string,
  id_equipo?: string,
  incluirInactivos = false
): Promise<MiembroProyectoEquipo[]> {
  if (!id_proyecto) return [];
  try {
    const q = id_equipo
      ? query(
          collection(db, 'miembros_proyecto_equipo'),
          where('id_proyecto', '==', id_proyecto),
          where('id_equipo', '==', id_equipo)
        )
      : query(collection(db, 'miembros_proyecto_equipo'), where('id_proyecto', '==', id_proyecto));

    const [snap, users, roles] = await Promise.all([
      getDocs(q),
      getAllUsers(),
      getRoles(),
    ]);
    const userMap = new Map(users.map(u => [u.id, u]));
    const roleMap = new Map(roles.map(r => [r.id, r]));

    const resultado: MiembroProyectoEquipo[] = snap.docs.map(d => {
      const data = d.data();
      const id_roles: string[] = Array.isArray(data.id_roles)
        ? data.id_roles
        : data.id_rol
          ? [data.id_rol]
          : [];
      const estado = ((data.estado as EstadoMiembroProyecto | undefined) ?? 'activo');
      return {
        id: d.id,
        id_proyecto: data.id_proyecto,
        id_equipo: data.id_equipo,
        id_usuario: data.id_usuario,
        id_rol: (data.id_rol as string | null | undefined) ?? id_roles[0] ?? null,
        id_roles,
        estado,
        es_local: Boolean(data.es_local),
        updated_at: (data.updated_at as string | undefined) ?? new Date().toISOString(),
        usuario: userMap.get(data.id_usuario),
        roles: id_roles.map(id => roleMap.get(id)).filter((r): r is Rol => Boolean(r)),
      };
    });

    // Fallback para equipos vinculados antes de existir `miembros_proyecto_equipo`
    if (id_equipo && resultado.length === 0) {
      const globales = await getMiembrosEquipo(id_equipo);
      return globales.map(m => ({
        id: getMiembroProyectoEquipoDocId(id_proyecto, id_equipo, m.id_usuario),
        id_proyecto,
        id_equipo,
        id_usuario: m.id_usuario,
        id_rol: m.id_rol ?? m.id_roles[0] ?? null,
        id_roles: m.id_roles,
        estado: 'activo',
        es_local: false,
        updated_at: m.joined_at ?? new Date().toISOString(),
        usuario: m.usuario,
        roles: m.roles,
      }));
    }

    return incluirInactivos ? resultado : resultado.filter(m => m.estado === 'activo');
  } catch (e) {
    console.error('Error fetching miembros_proyecto_equipo:', e);
    return [];
  }
}

/**
 * Clona o sincroniza la plantilla global de `miembros_equipo` hacia `miembros_proyecto_equipo`
 * para el proyecto dado, preservando las fichas locales que ya existieran si `respetarExistentes` es `true`.
 */
export async function sincronizarPlantillaEquipoEnProyecto(
  id_proyecto: string,
  id_equipo: string,
  id_autor?: string | null,
  respetarExistentes = true
): Promise<MiembroProyectoEquipo[]> {
  if (!id_proyecto || !id_equipo) return [];
  const [plantillaSnap, localesSnap] = await Promise.all([
    getDocs(query(collection(db, 'miembros_equipo'), where('id_equipo', '==', id_equipo))),
    getDocs(
      query(
        collection(db, 'miembros_proyecto_equipo'),
        where('id_proyecto', '==', id_proyecto),
        where('id_equipo', '==', id_equipo)
      )
    ),
  ]);

  const existentesMap = new Map<string, Record<string, unknown>>();
  for (const d of localesSnap.docs) {
    existentesMap.set(d.id, d.data());
  }

  const ahora = new Date().toISOString();
  const autor = id_autor ?? auth.currentUser?.uid ?? null;
  const batch = writeBatch(db);
  let huboEscrituras = false;

  // Identificar al líder actual del equipo global para el registro de auditoría
  let idLiderGlobal: string | null = null;
  const roles = await getRoles();
  const esLiderId = (idRol: string | null | undefined) =>
    Boolean(idRol && esRolLider(roles.find(r => r.id === idRol)?.nombre_rol));

  for (const d of plantillaSnap.docs) {
    const data = d.data();
    const idRoles: string[] = Array.isArray(data.id_roles)
      ? data.id_roles
      : data.id_rol
        ? [data.id_rol]
        : [];
    if (!idLiderGlobal && idRoles.some(r => esLiderId(r))) {
      idLiderGlobal = data.id_usuario;
    }
  }

  for (const d of plantillaSnap.docs) {
    const data = d.data();
    const idUsuario = data.id_usuario as string;
    if (!idUsuario) continue;
    const docId = getMiembroProyectoEquipoDocId(id_proyecto, id_equipo, idUsuario);
    if (respetarExistentes && existentesMap.has(docId)) continue;

    const idRoles: string[] = Array.isArray(data.id_roles)
      ? data.id_roles
      : data.id_rol
        ? [data.id_rol]
        : [];
    const ordenados = await ordenarRolesLiderPrimero(idRoles);

    batch.set(doc(db, 'miembros_proyecto_equipo', docId), {
      id_proyecto,
      id_equipo,
      id_usuario: idUsuario,
      id_rol: ordenados[0] ?? null,
      id_roles: ordenados,
      estado: 'activo' satisfies EstadoMiembroProyecto,
      es_local: false,
      updated_at: ahora,
    });
    batch.set(doc(collection(db, 'logs_integrantes')), {
      id_equipo,
      id_proyecto,
      id_usuario_afectado: idUsuario,
      accion: 'clonado_proyecto' satisfies AccionLogIntegrante,
      id_autor: autor ?? idUsuario,
      id_lider_en_momento: idLiderGlobal,
      fecha_hora: ahora,
      detalles: {
        roles_nuevos: ordenados,
        estado_nuevo: 'activo',
        es_local: false,
      },
    });
    huboEscrituras = true;
  }

  if (huboEscrituras) {
    await batch.commit();
  }

  return getMiembrosProyectoEquipo(id_proyecto, id_equipo, true);
}

/** Obtiene el ID del líder actual de un equipo (en ámbito global o de proyecto). */
async function obtenerIdLiderActual(
  id_equipo: string,
  id_proyecto?: string | null
): Promise<string | null> {
  if (id_proyecto) {
    const locales = await getMiembrosProyectoEquipo(id_proyecto, id_equipo, false);
    const liderLocal = locales.find(m => (m.roles ?? []).some(r => esRolLider(r.nombre_rol)));
    if (liderLocal) return liderLocal.id_usuario;
  }
  const globales = await getMiembrosEquipo(id_equipo);
  const liderGlobal = globales.find(m => (m.roles ?? []).some(r => esRolLider(r.nombre_rol)));
  return liderGlobal?.id_usuario ?? null;
}

/**
 * Agrega (o reactiva) un miembro dentro del equipo de un proyecto específico (`miembros_proyecto_equipo`),
 * registrando la acción en `logs_integrantes`.
 */
export async function agregarMiembroLocalProyectoEquipo(data: {
  id_proyecto: string;
  id_equipo: string;
  id_usuario: string;
  id_roles: string[];
  id_autor: string;
}): Promise<void> {
  if (!data.id_proyecto || !data.id_equipo || !data.id_usuario || !data.id_autor) {
    throw new Error('Faltan datos para agregar al miembro en el proyecto');
  }
  await sincronizarPlantillaEquipoEnProyecto(data.id_proyecto, data.id_equipo, data.id_autor, true);

  const [ordenados, globalSnap, idLider] = await Promise.all([
    ordenarRolesLiderPrimero(data.id_roles),
    getDoc(doc(db, 'miembros_equipo', getMiembroEquipoDocId(data.id_equipo, data.id_usuario))),
    obtenerIdLiderActual(data.id_equipo, data.id_proyecto),
  ]);

  const docId = getMiembroProyectoEquipoDocId(data.id_proyecto, data.id_equipo, data.id_usuario);
  const localRef = doc(db, 'miembros_proyecto_equipo', docId);
  const localSnap = await getDoc(localRef);
  if (localSnap.exists() && localSnap.data().estado === 'activo') {
    throw new Error('Este usuario ya está activo en el equipo dentro de este proyecto');
  }

  const esLocal = !globalSnap.exists();
  const ahora = new Date().toISOString();
  const batch = writeBatch(db);

  batch.set(localRef, {
    id_proyecto: data.id_proyecto,
    id_equipo: data.id_equipo,
    id_usuario: data.id_usuario,
    id_rol: ordenados[0] ?? null,
    id_roles: ordenados,
    estado: 'activo' satisfies EstadoMiembroProyecto,
    es_local: esLocal,
    updated_at: ahora,
  });
  batch.set(doc(collection(db, 'logs_integrantes')), {
    id_equipo: data.id_equipo,
    id_proyecto: data.id_proyecto,
    id_usuario_afectado: data.id_usuario,
    accion: 'alta' satisfies AccionLogIntegrante,
    id_autor: data.id_autor,
    id_lider_en_momento: idLider,
    fecha_hora: ahora,
    detalles: {
      roles_nuevos: ordenados,
      estado_nuevo: 'activo',
      es_local: esLocal,
    },
  });
  await batch.commit();
}

/**
 * Modifica localmente los roles de un integrante dentro de un proyecto concreto sin alterar
 * sus roles en el equipo global ni en otros proyectos.
 */
export async function actualizarRolesMiembroLocal(data: {
  id_proyecto: string;
  id_equipo: string;
  id_usuario: string;
  id_roles: string[];
  id_autor: string;
}): Promise<void> {
  if (!data.id_proyecto || !data.id_equipo || !data.id_usuario || !data.id_autor) {
    throw new Error('Faltan datos para actualizar los roles locales del miembro');
  }
  await sincronizarPlantillaEquipoEnProyecto(data.id_proyecto, data.id_equipo, data.id_autor, true);

  const docId = getMiembroProyectoEquipoDocId(data.id_proyecto, data.id_equipo, data.id_usuario);
  const localRef = doc(db, 'miembros_proyecto_equipo', docId);
  const [localSnap, ordenados, idLider] = await Promise.all([
    getDoc(localRef),
    ordenarRolesLiderPrimero(data.id_roles),
    obtenerIdLiderActual(data.id_equipo, data.id_proyecto),
  ]);

  if (!localSnap.exists()) {
    throw new Error('El integrante no existe en la configuración local de este proyecto');
  }

  const prevData = localSnap.data();
  const rolesAnteriores: string[] = Array.isArray(prevData.id_roles)
    ? prevData.id_roles
    : prevData.id_rol
      ? [prevData.id_rol]
      : [];
  const ahora = new Date().toISOString();

  await updateDoc(localRef, {
    id_rol: ordenados[0] ?? null,
    id_roles: ordenados,
    updated_at: ahora,
  });

  await registrarLogIntegrante({
    id_equipo: data.id_equipo,
    id_proyecto: data.id_proyecto,
    id_usuario_afectado: data.id_usuario,
    accion: 'cambio_roles',
    id_autor: data.id_autor,
    id_lider_en_momento: idLider,
    detalles: {
      roles_anteriores: rolesAnteriores,
      roles_nuevos: ordenados,
      es_local: Boolean(prevData.es_local),
    },
  });
}

/**
 * Activa o desactiva la participación local de un miembro de equipo dentro de un proyecto.
 * Impide dejar al equipo sin al menos un líder activo en el proyecto.
 */
export async function cambiarEstadoMiembroLocal(data: {
  id_proyecto: string;
  id_equipo: string;
  id_usuario: string;
  estado: EstadoMiembroProyecto;
  id_autor: string;
}): Promise<void> {
  if (!data.id_proyecto || !data.id_equipo || !data.id_usuario || !data.id_autor) {
    throw new Error('Faltan datos para cambiar el estado local del miembro');
  }
  await sincronizarPlantillaEquipoEnProyecto(data.id_proyecto, data.id_equipo, data.id_autor, true);

  const docId = getMiembroProyectoEquipoDocId(data.id_proyecto, data.id_equipo, data.id_usuario);
  const localRef = doc(db, 'miembros_proyecto_equipo', docId);
  const [localSnap, miembrosActivos, idLider] = await Promise.all([
    getDoc(localRef),
    getMiembrosProyectoEquipo(data.id_proyecto, data.id_equipo, false),
    obtenerIdLiderActual(data.id_equipo, data.id_proyecto),
  ]);

  if (!localSnap.exists()) {
    throw new Error('El integrante no pertenece al equipo en este proyecto');
  }

  if (data.estado === 'inactivo') {
    const lideresActivos = miembrosActivos.filter(m =>
      (m.roles ?? []).some(r => esRolLider(r.nombre_rol))
    );
    if (lideresActivos.length === 1 && lideresActivos[0].id_usuario === data.id_usuario) {
      throw new Error('No puedes desactivar al único líder activo del equipo en este proyecto');
    }
  }

  const prevData = localSnap.data();
  const estadoAnterior = ((prevData.estado as EstadoMiembroProyecto | undefined) ?? 'activo');
  if (estadoAnterior === data.estado) return;

  const ahora = new Date().toISOString();
  await updateDoc(localRef, {
    estado: data.estado,
    updated_at: ahora,
  });

  await registrarLogIntegrante({
    id_equipo: data.id_equipo,
    id_proyecto: data.id_proyecto,
    id_usuario_afectado: data.id_usuario,
    accion: data.estado === 'inactivo' ? 'baja' : 'cambio_estado',
    id_autor: data.id_autor,
    id_lider_en_momento: idLider,
    detalles: {
      estado_anterior: estadoAnterior,
      estado_nuevo: data.estado,
      es_local: Boolean(prevData.es_local),
    },
  });
}

/** Indica si el usuario tiene rol de líder en la plantilla global del equipo dado. */
export async function isLiderDeEquipo(userId: string, equipoId: string): Promise<boolean> {
  if (!userId || !equipoId) return false;
  const miembros = await getMiembrosEquipo(equipoId);
  const propio = miembros.find((m: MiembroEquipo) => m.id_usuario === userId);
  return (propio?.roles ?? []).some(r => esRolLider(r.nombre_rol));
}

export async function isLiderDeEquipoEnProyecto(
  userId: string,
  proyectoId: string,
  equipoId: string
): Promise<boolean> {
  if (!userId || !proyectoId || !equipoId) return false;
  const locales = await getMiembrosProyectoEquipo(proyectoId, equipoId, true);
  const propioLocal = locales.find(m => m.id_usuario === userId);
  if (propioLocal) {
    return (
      propioLocal.estado === 'activo' &&
      (propioLocal.roles ?? []).some(r => esRolLider(r.nombre_rol))
    );
  }
  return isLiderDeEquipo(userId, equipoId);
}

/** IDs de equipos donde el usuario tiene rol de líder (global o local en algún proyecto). */
export async function getEquiposLideradosPor(
  userId: string,
  proyectoId?: string
): Promise<UUID[]> {
  if (!userId) return [];
  if (proyectoId) {
    const locales = await getMiembrosProyectoEquipo(proyectoId, undefined, false);
    const lideradosLocales = new Set(
      locales
        .filter(m => m.id_usuario === userId && (m.roles ?? []).some(r => esRolLider(r.nombre_rol)))
        .map(m => m.id_equipo)
    );
    const globales = await getMiembrosEquipo();
    for (const m of globales) {
      if (m.id_usuario === userId && (m.roles ?? []).some(r => esRolLider(r.nombre_rol))) {
        lideradosLocales.add(m.id_equipo);
      }
    }
    return [...lideradosLocales];
  }

  const membresias = await getMiembrosEquipo();
  return membresias
    .filter((m: MiembroEquipo) => m.id_usuario === userId && (m.roles ?? []).some(r => esRolLider(r.nombre_rol)))
    .map((m: MiembroEquipo) => m.id_equipo);
}
