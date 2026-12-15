import { collection, deleteDoc, doc, getDocs, query, updateDoc, where, writeBatch } from 'firebase/firestore';
import { db } from '../../firebase';
import type {
  AccionLogIntegrante,
  Equipo,
  EstadoEquipoProyecto,
  EstadoMiembroProyecto,
} from '../../database.types';
import {
  getMiembroEquipoDocId,
  getMiembroProyectoEquipoDocId,
  getProyectoEquipoDocId,
} from './compartido';

export async function getEquipos(): Promise<Equipo[]> {
  try {
    const snap = await getDocs(collection(db, 'equipo'));
    return snap.docs.map(d => ({
      equipo_id: d.id,
      nombre: d.data().nombre,
      descripcion: d.data().descripcion || '',
      id_creador: d.data().id_creador || null,
      id_proyecto: (d.data().id_proyecto as string | undefined) ?? null,
      created_at: d.data().created_at || new Date().toISOString(),
    }));
  } catch (e) {
    console.error('Error fetching equipos:', e);
    return [];
  }
}

export async function createEquipo(data: {
  nombre: string;
  descripcion?: string;
  id_creador: string;
  id_rol_lider: string;
}): Promise<Equipo> {
  if (!data.id_creador || !data.id_rol_lider) {
    throw new Error('Se requiere un creador y un rol de líder para crear el equipo');
  }

  const docRef = doc(collection(db, 'equipo'));
  const memberRef = doc(db, 'miembros_equipo', getMiembroEquipoDocId(docRef.id, data.id_creador));
  const logRef = doc(collection(db, 'logs_integrantes'));
  const createdAt = new Date().toISOString();
  const batch = writeBatch(db);

  batch.set(docRef, {
    nombre: data.nombre,
    // Firestore rechaza campos con valor `undefined`
    descripcion: data.descripcion ?? '',
    id_creador: data.id_creador,
    created_at: createdAt,
  });
  batch.set(memberRef, {
    id_equipo: docRef.id,
    id_usuario: data.id_creador,
    id_rol: data.id_rol_lider,
    id_roles: [data.id_rol_lider],
    joined_at: createdAt,
  });
  batch.set(logRef, {
    id_equipo: docRef.id,
    id_proyecto: null,
    id_usuario_afectado: data.id_creador,
    accion: 'alta' satisfies AccionLogIntegrante,
    id_autor: data.id_creador,
    id_lider_en_momento: data.id_creador,
    fecha_hora: createdAt,
    detalles: {
      roles_nuevos: [data.id_rol_lider],
      nota: 'Creación del equipo global y asignación de líder fundador',
    },
  });
  await batch.commit();

  return {
    equipo_id: docRef.id,
    nombre: data.nombre,
    descripcion: data.descripcion || '',
    id_creador: data.id_creador,
    created_at: createdAt,
  };
}

/**
 * Crea un equipo global y lo vincula inmediatamente en estado `'activo'` al proyecto dado,
 * inicializando también la ficha local del líder en `miembros_proyecto_equipo`.
 */
export async function createEquipoEnProyecto(data: {
  nombre: string;
  descripcion?: string;
  id_proyecto: string;
  id_creador: string;
  id_rol_lider: string;
}): Promise<Equipo> {
  if (!data.id_proyecto || !data.id_creador || !data.id_rol_lider) {
    throw new Error('Se requiere un proyecto, un creador y un rol de líder para crear el equipo');
  }

  const docRef = doc(collection(db, 'equipo'));
  const memberRef = doc(db, 'miembros_equipo', getMiembroEquipoDocId(docRef.id, data.id_creador));
  const vinculoRef = doc(db, 'proyecto_equipos', getProyectoEquipoDocId(data.id_proyecto, docRef.id));
  const miembroLocalRef = doc(
    db,
    'miembros_proyecto_equipo',
    getMiembroProyectoEquipoDocId(data.id_proyecto, docRef.id, data.id_creador)
  );
  const logGlobalRef = doc(collection(db, 'logs_integrantes'));
  const logLocalRef = doc(collection(db, 'logs_integrantes'));
  const createdAt = new Date().toISOString();
  const batch = writeBatch(db);

  batch.set(docRef, {
    nombre: data.nombre,
    descripcion: data.descripcion ?? '',
    id_creador: data.id_creador,
    created_at: createdAt,
  });
  batch.set(memberRef, {
    id_equipo: docRef.id,
    id_usuario: data.id_creador,
    id_rol: data.id_rol_lider,
    id_roles: [data.id_rol_lider],
    joined_at: createdAt,
  });
  batch.set(vinculoRef, {
    id_proyecto: data.id_proyecto,
    id_equipo: docRef.id,
    estado: 'activo' satisfies EstadoEquipoProyecto,
    vinculado_at: createdAt,
  });
  batch.set(miembroLocalRef, {
    id_proyecto: data.id_proyecto,
    id_equipo: docRef.id,
    id_usuario: data.id_creador,
    id_rol: data.id_rol_lider,
    id_roles: [data.id_rol_lider],
    estado: 'activo' satisfies EstadoMiembroProyecto,
    es_local: false,
    updated_at: createdAt,
  });
  batch.set(logGlobalRef, {
    id_equipo: docRef.id,
    id_proyecto: null,
    id_usuario_afectado: data.id_creador,
    accion: 'alta' satisfies AccionLogIntegrante,
    id_autor: data.id_creador,
    id_lider_en_momento: data.id_creador,
    fecha_hora: createdAt,
    detalles: {
      roles_nuevos: [data.id_rol_lider],
      nota: 'Creación del equipo global',
    },
  });
  batch.set(logLocalRef, {
    id_equipo: docRef.id,
    id_proyecto: data.id_proyecto,
    id_usuario_afectado: data.id_creador,
    accion: 'clonado_proyecto' satisfies AccionLogIntegrante,
    id_autor: data.id_creador,
    id_lider_en_momento: data.id_creador,
    fecha_hora: createdAt,
    detalles: {
      roles_nuevos: [data.id_rol_lider],
      estado_nuevo: 'activo',
      es_local: false,
    },
  });
  await batch.commit();

  return {
    equipo_id: docRef.id,
    nombre: data.nombre,
    descripcion: data.descripcion || '',
    id_creador: data.id_creador,
    created_at: createdAt,
  };
}

export async function updateEquipo(id: string, data: { nombre: string; descripcion?: string }): Promise<void> {
  await updateDoc(doc(db, 'equipo', id), {
    nombre: data.nombre,
    descripcion: data.descripcion ?? '',
  });
}

export async function deleteEquipo(id: string): Promise<void> {
  await deleteDoc(doc(db, 'equipo', id));
  const [peSnap, mpeSnap, requestsSnap, invitationsSnap, mbSnap, logsSnap] = await Promise.all([
    getDocs(query(collection(db, 'proyecto_equipos'), where('id_equipo', '==', id))),
    getDocs(query(collection(db, 'miembros_proyecto_equipo'), where('id_equipo', '==', id))),
    getDocs(query(collection(db, 'solicitudes_proyecto_equipo'), where('id_equipo', '==', id))),
    getDocs(query(collection(db, 'invitaciones_equipo'), where('id_equipo', '==', id))),
    getDocs(query(collection(db, 'miembros_equipo'), where('id_equipo', '==', id))),
    getDocs(query(collection(db, 'logs_integrantes'), where('id_equipo', '==', id))),
  ]);
  for (const d of peSnap.docs) await deleteDoc(d.ref);
  for (const d of mpeSnap.docs) await deleteDoc(d.ref);
  for (const d of requestsSnap.docs) await deleteDoc(d.ref);
  for (const d of invitationsSnap.docs) await deleteDoc(d.ref);
  for (const d of mbSnap.docs) await deleteDoc(d.ref);
  for (const d of logsSnap.docs) await deleteDoc(d.ref);
}
