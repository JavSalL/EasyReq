import { addDoc, collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../firebase';
import type {
  AccionLogIntegrante,
  DetallesLogIntegrante,
  LogIntegrante,
} from '../../database.types';
import { getRoles } from '../catalogos-service';
import { getAllUsers } from '../usuarios-service';

export async function registrarLogIntegrante(data: {
  id_equipo: string;
  id_proyecto?: string | null;
  id_usuario_afectado: string | null;
  accion: AccionLogIntegrante;
  id_autor: string;
  id_lider_en_momento?: string | null;
  detalles?: DetallesLogIntegrante;
}): Promise<void> {
  try {
    await addDoc(collection(db, 'logs_integrantes'), {
      id_equipo: data.id_equipo,
      id_proyecto: data.id_proyecto ?? null,
      id_usuario_afectado: data.id_usuario_afectado,
      accion: data.accion,
      id_autor: data.id_autor,
      id_lider_en_momento: data.id_lider_en_momento ?? null,
      fecha_hora: new Date().toISOString(),
      detalles: data.detalles ?? {},
    });
  } catch (e) {
    console.error('Error registrando log de integrante:', e);
  }
}

/**
 * Obtiene el historial cronológico (más reciente primero) de altas, bajas y cambios de roles/estado
 * de un equipo. Si se pasa `id_proyecto`, filtra por los movimientos ocurridos en ese proyecto
 * (o globales si `id_proyecto === null`).
 */
export async function getHistorialMiembrosEquipo(
  id_equipo: string,
  id_proyecto?: string | null
): Promise<LogIntegrante[]> {
  if (!id_equipo) return [];
  try {
    const snap = await getDocs(
      query(collection(db, 'logs_integrantes'), where('id_equipo', '==', id_equipo))
    );
    const [users, roles] = await Promise.all([getAllUsers(), getRoles()]);
    const userMap = new Map(users.map(u => [u.id, u]));
    const roleMap = new Map(roles.map(r => [r.id, r.nombre_rol]));

    const logs: LogIntegrante[] = snap.docs
      .map(d => {
        const data = d.data();
        const detallesRaw = (data.detalles as DetallesLogIntegrante | undefined) ?? {};
        const rolesAnt = Array.isArray(detallesRaw.roles_anteriores) ? detallesRaw.roles_anteriores : undefined;
        const rolesNue = Array.isArray(detallesRaw.roles_nuevos) ? detallesRaw.roles_nuevos : undefined;
        const detalles: DetallesLogIntegrante = {
          ...detallesRaw,
          ...(rolesAnt
            ? { nombres_roles_anteriores: rolesAnt.map(id => roleMap.get(id) ?? id) }
            : {}),
          ...(rolesNue
            ? { nombres_roles_nuevos: rolesNue.map(id => roleMap.get(id) ?? id) }
            : {}),
        };
        const idUsuarioAfectado = (data.id_usuario_afectado as string | null | undefined) ?? null;
        const idAutor = (data.id_autor as string | null | undefined) ?? null;
        const idLider = (data.id_lider_en_momento as string | null | undefined) ?? null;
        return {
          id: d.id,
          id_equipo: data.id_equipo as string,
          id_proyecto: (data.id_proyecto as string | null | undefined) ?? null,
          id_usuario_afectado: idUsuarioAfectado,
          accion: data.accion as AccionLogIntegrante,
          id_autor: idAutor,
          id_lider_en_momento: idLider,
          fecha_hora: (data.fecha_hora as string | undefined) ?? '',
          detalles,
          usuario_afectado: idUsuarioAfectado ? userMap.get(idUsuarioAfectado) ?? null : null,
          autor: idAutor ? userMap.get(idAutor) ?? null : null,
          lider: idLider ? userMap.get(idLider) ?? null : null,
        };
      })
      .filter(log => {
        if (id_proyecto === undefined) return true;
        return (log.id_proyecto ?? null) === id_proyecto;
      });

    return logs.sort((a, b) => b.fecha_hora.localeCompare(a.fecha_hora));
  } catch (e) {
    console.error('Error fetching historial de miembros:', e);
    return [];
  }
}
