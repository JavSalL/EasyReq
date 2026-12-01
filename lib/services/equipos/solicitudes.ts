import { collection, doc, getDoc, getDocs, query, runTransaction, where } from 'firebase/firestore';
import { db } from '../../firebase';
import type {
  Equipo,
  EstadoEquipoProyecto,
  Proyecto,
  SolicitudProyectoEquipo,
} from '../../database.types';
import { esRolLider, esVinculoEquipoActivo, getProyectoEquipoDocId } from './compartido';
import { getMiembrosEquipo } from './miembros-globales';
import { sincronizarPlantillaEquipoEnProyecto } from './miembros-locales';

function getSolicitudProyectoEquipoId(
  tipo: SolicitudProyectoEquipo['tipo'],
  proyectoId: string,
  equipoId: string
) {
  return `${tipo}_${proyectoId}_${equipoId}`;
}

export async function getSolicitudesProyectoEquipoRecibidas(
  userId: string
): Promise<SolicitudProyectoEquipo[]> {
  if (!userId) return [];

  const snap = await getDocs(
    query(collection(db, 'solicitudes_proyecto_equipo'), where('id_destinatario', '==', userId))
  );
  return snap.docs
    .map(d => ({ id: d.id, ...d.data() }) as SolicitudProyectoEquipo)
    .filter(request => request.estado === 'pendiente');
}

export async function getSolicitudesProyectoEquipoEnviadas(
  userId: string,
  proyectoId?: string
): Promise<SolicitudProyectoEquipo[]> {
  if (!userId) return [];

  const snap = await getDocs(
    query(collection(db, 'solicitudes_proyecto_equipo'), where('id_solicitante', '==', userId))
  );
  return snap.docs
    .map(d => ({ id: d.id, ...d.data() }) as SolicitudProyectoEquipo)
    .filter(
      request =>
        (!proyectoId || request.id_proyecto === proyectoId) && request.estado === 'pendiente'
    );
}

export async function crearSolicitudProyectoEquipo(
  proyectoId: string,
  equipoId: string,
  userId: string,
  tipo: SolicitudProyectoEquipo['tipo']
): Promise<void> {
  if (!proyectoId || !equipoId || !userId) {
    throw new Error('Faltan datos para crear la solicitud');
  }

  const [projectSnap, teamSnap, memberships, requesterSnap] = await Promise.all([
    getDoc(doc(db, 'proyecto', proyectoId)),
    getDoc(doc(db, 'equipo', equipoId)),
    getMiembrosEquipo(equipoId),
    getDoc(doc(db, 'perfil_usuario', userId)),
  ]);
  if (!projectSnap.exists() || !teamSnap.exists()) {
    throw new Error('El proyecto o el equipo ya no existe');
  }

  const project = projectSnap.data() as Proyecto;
  const team = teamSnap.data() as Equipo;
  const creatorId = project.id_creador;
  if (!creatorId) {
    throw new Error('Este proyecto no tiene un creador registrado para autorizar solicitudes');
  }

  const leaders = memberships.filter(member =>
    (member.roles ?? []).some(r => esRolLider(r.nombre_rol))
  );
  const leader = leaders.find(member => member.id_usuario === userId) ?? leaders[0];
  if (!leader) {
    throw new Error('El equipo no tiene un líder válido');
  }

  let recipientId: string;
  if (tipo === 'vincular') {
    if (creatorId !== userId) {
      throw new Error('Solo el creador del proyecto puede invitar a un equipo');
    }
    recipientId = leader.id_usuario;
  } else if (creatorId === userId) {
    recipientId = leader.id_usuario;
  } else if (leader.id_usuario === userId) {
    recipientId = creatorId;
  } else {
    throw new Error(
      'Solo el creador del proyecto o el líder del equipo pueden solicitar la desvinculación'
    );
  }
  if (recipientId === userId) {
    throw new Error('No se puede enviar una solicitud a uno mismo');
  }

  const requestId = getSolicitudProyectoEquipoId(tipo, proyectoId, equipoId);
  const requestRef = doc(db, 'solicitudes_proyecto_equipo', requestId);
  const relationRef = doc(db, 'proyecto_equipos', getProyectoEquipoDocId(proyectoId, equipoId));
  const projectRef = doc(db, 'proyecto', proyectoId);
  const teamRef = doc(db, 'equipo', equipoId);
  const requesterName = requesterSnap.exists()
    ? requesterSnap.data().nombre || requesterSnap.data().correo || 'Usuario'
    : 'Usuario';
  const requestData = {
    id_proyecto: proyectoId,
    id_equipo: equipoId,
    id_solicitante: userId,
    id_destinatario: recipientId,
    tipo,
    estado: 'pendiente',
    nombre_proyecto: project.nombre,
    nombre_equipo: team.nombre,
    nombre_solicitante: requesterName,
    created_at: new Date().toISOString(),
  } satisfies Omit<SolicitudProyectoEquipo, 'id'>;

  await runTransaction(db, async transaction => {
    const [currentProject, currentTeam, relationSnap, requestSnap] = await Promise.all([
      transaction.get(projectRef),
      transaction.get(teamRef),
      transaction.get(relationRef),
      transaction.get(requestRef),
    ]);
    if (!currentProject.exists() || !currentTeam.exists()) {
      throw new Error('El proyecto o el equipo ya no existe');
    }
    const vinculoActivo = relationSnap.exists() && esVinculoEquipoActivo(relationSnap.data());
    if (tipo === 'vincular' && vinculoActivo) {
      throw new Error('El equipo ya está vinculado y activo en este proyecto');
    }
    if (tipo === 'desvincular' && !vinculoActivo) {
      throw new Error('El equipo ya no está activo en este proyecto');
    }
    if (requestSnap.exists() && requestSnap.data().estado === 'pendiente') {
      throw new Error('Ya existe una solicitud pendiente para este vínculo');
    }

    transaction.set(requestRef, requestData);
  });
}

export async function responderSolicitudProyectoEquipo(
  requestId: string,
  userId: string,
  aceptar: boolean
): Promise<void> {
  const requestRef = doc(db, 'solicitudes_proyecto_equipo', requestId);
  let proyectoVinculado: { id_proyecto: string; id_equipo: string } | null = null;

  await runTransaction(db, async transaction => {
    const requestSnap = await transaction.get(requestRef);
    if (!requestSnap.exists()) {
      throw new Error('La solicitud ya no está disponible');
    }
    const request = requestSnap.data() as Omit<SolicitudProyectoEquipo, 'id'>;
    if (request.id_destinatario !== userId || request.estado !== 'pendiente') {
      throw new Error('La solicitud ya fue respondida o no te pertenece');
    }

    const relationRef = doc(
      db,
      'proyecto_equipos',
      getProyectoEquipoDocId(request.id_proyecto, request.id_equipo)
    );
    const relationSnap = await transaction.get(relationRef);
    const vinculoActivo = relationSnap.exists() && esVinculoEquipoActivo(relationSnap.data());

    if (aceptar && request.tipo === 'vincular' && vinculoActivo) {
      throw new Error('El equipo ya está vinculado a este proyecto');
    }
    if (aceptar && request.tipo === 'desvincular' && !vinculoActivo) {
      throw new Error('El equipo ya no está activo en este proyecto');
    }

    const ahora = new Date().toISOString();
    if (aceptar && request.tipo === 'vincular') {
      transaction.set(relationRef, {
        id_proyecto: request.id_proyecto,
        id_equipo: request.id_equipo,
        id_solicitud: requestId,
        estado: 'activo' satisfies EstadoEquipoProyecto,
        vinculado_at: ahora,
        desvinculado_at: null,
      });
      proyectoVinculado = { id_proyecto: request.id_proyecto, id_equipo: request.id_equipo };
    } else if (aceptar && request.tipo === 'desvincular') {
      transaction.update(relationRef, {
        estado: 'desvinculado' satisfies EstadoEquipoProyecto,
        desvinculado_at: ahora,
      });
    }
    transaction.update(requestRef, {
      estado: aceptar ? 'aceptada' : 'rechazada',
    });
  });

  if (proyectoVinculado) {
    const { id_proyecto, id_equipo } = proyectoVinculado;
    await sincronizarPlantillaEquipoEnProyecto(id_proyecto, id_equipo, userId, true);
  }
}
