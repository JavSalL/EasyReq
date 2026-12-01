import { collection, deleteDoc, doc, getDoc, getDocs, query, updateDoc, where } from 'firebase/firestore';
import { auth, db } from '../../firebase';
import type { MiembroEquipo, Rol } from '../../database.types';
import { getRoles } from '../catalogos-service';
import { getAllUsers } from '../usuarios-service';
import { esRolLider, getMiembroEquipoDocId, ordenarRolesLiderPrimero } from './compartido';
import { registrarLogIntegrante } from './historial';

export async function getMiembrosEquipo(id_equipo?: string): Promise<MiembroEquipo[]> {
  try {
    const q = id_equipo
      ? query(collection(db, 'miembros_equipo'), where('id_equipo', '==', id_equipo))
      : collection(db, 'miembros_equipo');
    const snap = await getDocs(q);
    const [users, roles] = await Promise.all([getAllUsers(), getRoles()]);
    const userMap = new Map(users.map(u => [u.id, u]));
    const roleMap = new Map(roles.map(r => [r.id, r]));

    return snap.docs.map(d => {
      const data = d.data();
      // Compatibilidad: documentos anteriores guardaban un solo `id_rol`
      const id_roles: string[] = Array.isArray(data.id_roles)
        ? data.id_roles
        : data.id_rol
          ? [data.id_rol]
          : [];
      return {
        id_equipo: data.id_equipo,
        id_usuario: data.id_usuario,
        id_rol: (data.id_rol as string | null | undefined) ?? id_roles[0] ?? null,
        id_roles,
        joined_at: data.joined_at as string | undefined,
        usuario: userMap.get(data.id_usuario),
        roles: id_roles.map(id => roleMap.get(id)).filter((r): r is Rol => Boolean(r)),
      };
    });
  } catch (e) {
    console.error('Error fetching miembros_equipo:', e);
    return [];
  }
}

async function obtenerIdLiderGlobal(id_equipo: string): Promise<string | null> {
  const globales = await getMiembrosEquipo(id_equipo);
  const liderGlobal = globales.find(m => (m.roles ?? []).some(r => esRolLider(r.nombre_rol)));
  return liderGlobal?.id_usuario ?? null;
}

/** Cambia los roles de un miembro en la plantilla global del equipo y lo registra en `logs_integrantes`. */
export async function actualizarRolesMiembro(
  id_equipo: string,
  id_usuario: string,
  id_roles: string[]
): Promise<void> {
  const docId = getMiembroEquipoDocId(id_equipo, id_usuario);
  const memberRef = doc(db, 'miembros_equipo', docId);
  const [prevSnap, ordenados, idLider] = await Promise.all([
    getDoc(memberRef),
    ordenarRolesLiderPrimero(id_roles),
    obtenerIdLiderGlobal(id_equipo),
  ]);
  const rolesAnteriores: string[] = prevSnap.exists()
    ? Array.isArray(prevSnap.data().id_roles)
      ? prevSnap.data().id_roles
      : prevSnap.data().id_rol
        ? [prevSnap.data().id_rol]
        : []
    : [];

  await updateDoc(memberRef, {
    id_roles: ordenados,
    // Compatibilidad: reglas y código previo a KAN-13 solo leen `id_rol`
    id_rol: ordenados[0] ?? null,
  });

  const idAutor = auth.currentUser?.uid;
  if (idAutor) {
    await registrarLogIntegrante({
      id_equipo,
      id_proyecto: null,
      id_usuario_afectado: id_usuario,
      accion: 'cambio_roles',
      id_autor: idAutor,
      id_lider_en_momento: idLider,
      detalles: {
        roles_anteriores: rolesAnteriores,
        roles_nuevos: ordenados,
      },
    });
  }
}

export async function removeMiembroEquipo(id_equipo: string, id_usuario: string): Promise<void> {
  const docId = getMiembroEquipoDocId(id_equipo, id_usuario);
  const memberRef = doc(db, 'miembros_equipo', docId);
  const [prevSnap, idLider] = await Promise.all([
    getDoc(memberRef),
    obtenerIdLiderGlobal(id_equipo),
  ]);
  const rolesAnteriores: string[] = prevSnap.exists()
    ? Array.isArray(prevSnap.data().id_roles)
      ? prevSnap.data().id_roles
      : prevSnap.data().id_rol
        ? [prevSnap.data().id_rol]
        : []
    : [];

  await deleteDoc(memberRef);

  const idAutor = auth.currentUser?.uid;
  if (idAutor) {
    await registrarLogIntegrante({
      id_equipo,
      id_proyecto: null,
      id_usuario_afectado: id_usuario,
      accion: 'baja',
      id_autor: idAutor,
      id_lider_en_momento: idLider,
      detalles: {
        roles_anteriores: rolesAnteriores,
      },
    });
  }
}
