import { collection, doc, documentId, getDoc, getDocs, query, updateDoc, where, writeBatch } from 'firebase/firestore';
import { db } from '../../firebase';
import type { Equipo, EstadoEquipoProyecto, Proyecto, ProyectoEquipo, UUID } from '../../database.types';
import {
  esVinculoEquipoActivo,
  getMiembroEquipoDocId,
  getMiembroProyectoEquipoDocId,
  getProyectoEquipoDocId,
  MAX_EN_UNA_IN,
} from './compartido';
import {
  isLiderDeEquipo,
  isLiderDeEquipoEnProyecto,
  sincronizarPlantillaEquipoEnProyecto,
} from './miembros-locales';
import { crearSolicitudProyectoEquipo } from './solicitudes';

export async function getProyectoEquipos(soloActivos = true): Promise<ProyectoEquipo[]> {
  try {
    const snap = await getDocs(collection(db, 'proyecto_equipos'));
    const lista = snap.docs.map(d => {
      const data = d.data();
      return {
        id_proyecto: data.id_proyecto,
        id_equipo: data.id_equipo,
        estado: ((data.estado as EstadoEquipoProyecto | undefined) ?? 'activo'),
        id_solicitud: (data.id_solicitud as string | null | undefined) ?? null,
        vinculado_at: data.vinculado_at as string | undefined,
        desvinculado_at: (data.desvinculado_at as string | null | undefined) ?? null,
      } satisfies ProyectoEquipo;
    });
    return soloActivos ? lista.filter(pe => pe.estado === 'activo') : lista;
  } catch (e) {
    console.error('Error fetching proyecto_equipos:', e);
    return [];
  }
}

/**
 * Devuelve los vínculos `proyecto_equipos` de un proyecto con su `estado` (`'activo' | 'desvinculado'`)
 * y el objeto `Equipo` hidratado.
 */
export async function getVinculosEquiposDeProyecto(
  id_proyecto: string,
  incluirDesvinculados = true
): Promise<ProyectoEquipo[]> {
  if (!id_proyecto) return [];
  try {
    const vinculosSnap = await getDocs(
      query(collection(db, 'proyecto_equipos'), where('id_proyecto', '==', id_proyecto))
    );
    const vinculos: ProyectoEquipo[] = vinculosSnap.docs
      .map(d => {
        const data = d.data();
        return {
          id_proyecto: data.id_proyecto as string,
          id_equipo: data.id_equipo as string,
          estado: ((data.estado as EstadoEquipoProyecto | undefined) ?? 'activo'),
          id_solicitud: (data.id_solicitud as string | null | undefined) ?? null,
          vinculado_at: data.vinculado_at as string | undefined,
          desvinculado_at: (data.desvinculado_at as string | null | undefined) ?? null,
        };
      })
      .filter(v => Boolean(v.id_equipo) && (incluirDesvinculados || v.estado === 'activo'));

    const idsEquipos = [...new Set(vinculos.map(v => v.id_equipo))];
    const equiposMap = new Map<string, Equipo>();
    for (let i = 0; i < idsEquipos.length; i += MAX_EN_UNA_IN) {
      const lote = idsEquipos.slice(i, i + MAX_EN_UNA_IN);
      const snap = await getDocs(
        query(collection(db, 'equipo'), where(documentId(), 'in', lote))
      );
      for (const d of snap.docs) {
        equiposMap.set(d.id, { ...(d.data() as Omit<Equipo, 'equipo_id'>), equipo_id: d.id });
      }
    }

    return vinculos
      .map(v => ({
        ...v,
        equipo: equiposMap.get(v.id_equipo),
      }))
      .filter(v => Boolean(v.equipo));
  } catch (e) {
    console.error('Error fetching vínculos de equipos del proyecto:', e);
    return [];
  }
}

/**
 * Equipos activos (o todos si `incluirDesvinculados` es `true`) que pertenecen a un proyecto.
 * Soporta tanto el vínculo estándar en `proyecto_equipos` (con `estado === 'activo'`) como
 * documentos legacy que aún tuvieran `equipo.id_proyecto`.
 */
export async function getEquiposDelProyecto(
  id_proyecto: string,
  incluirDesvinculados = false
): Promise<Equipo[]> {
  if (!id_proyecto) return [];
  try {
    const [directos, vinculos] = await Promise.all([
      getDocs(query(collection(db, 'equipo'), where('id_proyecto', '==', id_proyecto))),
      getDocs(query(collection(db, 'proyecto_equipos'), where('id_proyecto', '==', id_proyecto))),
    ]);

    const desvinculados = new Set<string>();
    const idsActivosPorVinculo: string[] = [];
    for (const vinculo of vinculos.docs) {
      const data = vinculo.data();
      const idEquipo = data.id_equipo as UUID | undefined;
      if (!idEquipo) continue;
      if (!incluirDesvinculados && !esVinculoEquipoActivo(data)) {
        desvinculados.add(idEquipo);
        continue;
      }
      if (!idsActivosPorVinculo.includes(idEquipo)) {
        idsActivosPorVinculo.push(idEquipo);
      }
    }

    const docsDirectos = directos.docs.filter(d => !desvinculados.has(d.id));
    const yaTraidos = new Set(docsDirectos.map(d => d.id));
    const faltan = idsActivosPorVinculo.filter(id => !yaTraidos.has(id));

    const porVinculo: Array<{ id: string; data: () => Record<string, unknown> }> = [];
    for (let i = 0; i < faltan.length; i += MAX_EN_UNA_IN) {
      const lote = faltan.slice(i, i + MAX_EN_UNA_IN);
      const snap = await getDocs(query(collection(db, 'equipo'), where(documentId(), 'in', lote)));
      porVinculo.push(...snap.docs);
    }

    return [...docsDirectos, ...porVinculo].map(d => ({ ...d.data(), equipo_id: d.id } as Equipo));
  } catch (e) {
    console.error('Error fetching los equipos del proyecto:', e);
    return [];
  }
}

/**
 * Asigna un equipo global a un proyecto:
 * - Si `userId` (creador del proyecto) es además líder del equipo global, lo vincula o reactiva
 *   de forma inmediata (`estado: 'activo'`) y clona su plantilla en `miembros_proyecto_equipo`.
 * - Si el equipo está liderado por otro usuario, envía una solicitud en `solicitudes_proyecto_equipo`.
 */
export async function asignarEquipoAProyecto(
  id_proyecto: string,
  id_equipo: string,
  userId: string
): Promise<{ modo: 'directo' | 'solicitud' }> {
  if (!id_proyecto || !id_equipo || !userId) {
    throw new Error('Faltan datos para asignar el equipo al proyecto');
  }

  const [projectSnap, teamSnap, vinculoSnap, esLider] = await Promise.all([
    getDoc(doc(db, 'proyecto', id_proyecto)),
    getDoc(doc(db, 'equipo', id_equipo)),
    getDoc(doc(db, 'proyecto_equipos', getProyectoEquipoDocId(id_proyecto, id_equipo))),
    isLiderDeEquipo(userId, id_equipo),
  ]);

  if (!projectSnap.exists() || !teamSnap.exists()) {
    throw new Error('El proyecto o el equipo ya no existe');
  }
  const project = projectSnap.data() as Proyecto;
  if (project.id_creador !== userId) {
    throw new Error('Solo el creador del proyecto puede asignar equipos al proyecto');
  }
  if (vinculoSnap.exists() && esVinculoEquipoActivo(vinculoSnap.data())) {
    throw new Error('El equipo ya se encuentra activo en este proyecto');
  }

  if (esLider) {
    const ahora = new Date().toISOString();
    const vinculoRef = doc(db, 'proyecto_equipos', getProyectoEquipoDocId(id_proyecto, id_equipo));
    const batch = writeBatch(db);
    batch.set(vinculoRef, {
      id_proyecto,
      id_equipo,
      estado: 'activo' satisfies EstadoEquipoProyecto,
      vinculado_at: ahora,
      desvinculado_at: null,
    });
    await batch.commit();
    await sincronizarPlantillaEquipoEnProyecto(id_proyecto, id_equipo, userId, true);
    return { modo: 'directo' };
  }

  await crearSolicitudProyectoEquipo(id_proyecto, id_equipo, userId, 'vincular');
  return { modo: 'solicitud' };
}

/**
 * Cambia el estado de un equipo dentro de un proyecto (`'activo'` o `'desvinculado'`).
 * Si quien lo ejecuta es al mismo tiempo creador del proyecto y líder del equipo, el cambio
 * se aplica directamente; si solo es una de las dos partes y pide desvincular, inicia la solicitud.
 */
export async function cambiarEstadoEquipoEnProyecto(
  id_proyecto: string,
  id_equipo: string,
  nuevoEstado: EstadoEquipoProyecto,
  userId: string
): Promise<{ modo: 'directo' | 'solicitud' }> {
  if (!id_proyecto || !id_equipo || !userId) {
    throw new Error('Faltan datos para actualizar el estado del equipo en el proyecto');
  }

  if (nuevoEstado === 'activo') {
    return asignarEquipoAProyecto(id_proyecto, id_equipo, userId);
  }

  const [projectSnap, vinculoSnap, esLiderGlobal, esLiderLocal] = await Promise.all([
    getDoc(doc(db, 'proyecto', id_proyecto)),
    getDoc(doc(db, 'proyecto_equipos', getProyectoEquipoDocId(id_proyecto, id_equipo))),
    isLiderDeEquipo(userId, id_equipo),
    isLiderDeEquipoEnProyecto(userId, id_proyecto, id_equipo),
  ]);

  if (!projectSnap.exists()) {
    throw new Error('El proyecto ya no existe');
  }
  if (!vinculoSnap.exists() || !esVinculoEquipoActivo(vinculoSnap.data())) {
    throw new Error('El equipo ya se encuentra desvinculado de este proyecto');
  }

  const esCreador = projectSnap.data().id_creador === userId;
  const esLider = esLiderGlobal || esLiderLocal;

  if (esCreador && esLider) {
    await updateDoc(doc(db, 'proyecto_equipos', getProyectoEquipoDocId(id_proyecto, id_equipo)), {
      estado: 'desvinculado' satisfies EstadoEquipoProyecto,
      desvinculado_at: new Date().toISOString(),
    });
    return { modo: 'directo' };
  }

  await crearSolicitudProyectoEquipo(id_proyecto, id_equipo, userId, 'desvincular');
  return { modo: 'solicitud' };
}

/**
 * Devuelve el ID de un equipo activo en el proyecto del que el usuario es miembro activo
 * (ya sea en `miembros_proyecto_equipo` o en la plantilla `miembros_equipo`), o `null` si no hay ninguno.
 */
export async function equipoVinculadoDelUsuario(
  proyectoId: string,
  uid: string
): Promise<string | null> {
  if (!proyectoId || !uid) return null;
  try {
    const [vinculosSnap, misLocalesSnap, misGlobalesSnap] = await Promise.all([
      getDocs(query(collection(db, 'proyecto_equipos'), where('id_proyecto', '==', proyectoId))),
      getDocs(
        query(
          collection(db, 'miembros_proyecto_equipo'),
          where('id_proyecto', '==', proyectoId),
          where('id_usuario', '==', uid)
        )
      ),
      getDocs(query(collection(db, 'miembros_equipo'), where('id_usuario', '==', uid))),
    ]);
    if (vinculosSnap.empty) return null;

    const equipoIdsVinculados = new Set<string>();
    vinculosSnap.forEach(v => {
      const dataV = v.data() as { id_equipo?: string; estado?: string };
      if (
        dataV.id_equipo &&
        v.id === getProyectoEquipoDocId(proyectoId, dataV.id_equipo) &&
        esVinculoEquipoActivo(dataV)
      ) {
        equipoIdsVinculados.add(dataV.id_equipo);
      }
    });
    if (equipoIdsVinculados.size === 0) return null;

    const inactivosEnProyecto = new Set<string>();
    for (const m of misLocalesSnap.docs) {
      const dataM = m.data() as { id_equipo?: string; estado?: string };
      const idEquipo = dataM.id_equipo;
      if (!idEquipo || m.id !== getMiembroProyectoEquipoDocId(proyectoId, idEquipo, uid)) continue;
      if ((dataM.estado ?? 'activo') === 'activo' && equipoIdsVinculados.has(idEquipo)) {
        return idEquipo;
      }
      if (dataM.estado === 'inactivo') {
        inactivosEnProyecto.add(idEquipo);
      }
    }

    for (const m of misGlobalesSnap.docs) {
      const dataM = m.data() as { id_equipo?: string };
      const idEquipo = dataM.id_equipo;
      if (
        idEquipo &&
        m.id === getMiembroEquipoDocId(idEquipo, uid) &&
        equipoIdsVinculados.has(idEquipo) &&
        !inactivosEnProyecto.has(idEquipo)
      ) {
        return idEquipo;
      }
    }
    return null;
  } catch (e) {
    console.error('Error comprobando membresía por equipo vinculado:', e);
    return null;
  }
}

/** ¿Es el usuario miembro activo de algún equipo activo vinculado al proyecto? */
export async function esMiembroPorEquipoVinculado(
  proyectoId: string,
  uid: string
): Promise<boolean> {
  return (await equipoVinculadoDelUsuario(proyectoId, uid)) !== null;
}

/**
 * Comprueba un equipo concreto: el equipo debe estar activo en `proyecto_equipos` y el usuario
 * debe ser miembro activo de ese equipo en el proyecto (en `miembros_proyecto_equipo`, o en
 * `miembros_equipo` si no tiene ficha local).
 */
export async function esMiembroDeEquipoVinculadoAProyecto(
  proyectoId: string,
  equipoId: string,
  uid: string
): Promise<boolean> {
  if (!proyectoId || !equipoId || !uid) return false;
  try {
    const [localSnap, globalSnap, vinculoSnap] = await Promise.all([
      getDoc(
        doc(db, 'miembros_proyecto_equipo', getMiembroProyectoEquipoDocId(proyectoId, equipoId, uid))
      ),
      getDoc(doc(db, 'miembros_equipo', getMiembroEquipoDocId(equipoId, uid))),
      getDoc(doc(db, 'proyecto_equipos', getProyectoEquipoDocId(proyectoId, equipoId))),
    ]);
    if (!vinculoSnap.exists() || !esVinculoEquipoActivo(vinculoSnap.data())) {
      return false;
    }
    if (localSnap.exists()) {
      return (localSnap.data().estado ?? 'activo') === 'activo';
    }
    return globalSnap.exists();
  } catch (e) {
    console.error('Error comprobando el vínculo del equipo con el proyecto:', e);
    return false;
  }
}
