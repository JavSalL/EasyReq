'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';
import type {
  LogRequerimiento,
  Modalidad,
  Modelo,
  Patron,
  Requerimiento,
  TipoRequerimiento,
} from '@/lib/database.types';
import {
  getLogsRequerimientos,
  getRequerimientos,
  restaurarVersionRequerimiento,
} from '@/lib/firestore-service';
import { mensajeError } from '@/lib/errores';

interface ParamsUseHistorialRequerimiento {
  uid: string | null;
  esMiembroProyecto: boolean;
  puedeAbrirEditor: (req: Requerimiento) => boolean;
  tiposReq: TipoRequerimiento[];
  modalidades: Modalidad[];
  modelos: Modelo[];
  patrones: Patron[];
  confirmar: (opts: { titulo: string; mensaje: string; textoConfirmar?: string }) => Promise<boolean>;
  onRequerimientosActualizados: (listaOrdenada: Requerimiento[]) => void;
}

/**
 * Controla la consulta del historial de cambios de un requerimiento y
 * la restauración a una versión anterior con recarga sincronizada.
 */
export function useHistorialRequerimiento({
  uid,
  esMiembroProyecto,
  puedeAbrirEditor,
  tiposReq,
  modalidades,
  modelos,
  patrones,
  confirmar,
  onRequerimientosActualizados,
}: ParamsUseHistorialRequerimiento) {
  const [currentReqForLogs, setCurrentReqForLogs] = useState<Requerimiento | null>(null);
  const [selectedReqLogs, setSelectedReqLogs] = useState<Array<LogRequerimiento>>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [restoringLogId, setRestoringLogId] = useState<string | null>(null);

  const cerrarHistorial = () => setCurrentReqForLogs(null);

  const handleViewLogs = async (req: Requerimiento) => {
    setCurrentReqForLogs(req);
    setSelectedReqLogs([]);
    setLogsError(null);
    setLoadingLogs(true);
    try {
      setSelectedReqLogs(await getLogsRequerimientos(req.id));
    } catch (e) {
      const mensaje = mensajeError(e, 'No se pudo cargar el historial');
      setLogsError(mensaje);
      toast.error(mensaje);
    } finally {
      setLoadingLogs(false);
    }
  };

  const handleRestoreVersion = async (log: LogRequerimiento) => {
    const req = currentReqForLogs;
    const detalles = log.detalles;
    const cambiosClasificacionOriginales = Array.isArray(detalles?.cambios_clasificacion)
      ? detalles.cambios_clasificacion.filter(
          (cambio) =>
            cambio &&
            typeof cambio.campo === 'string' &&
            typeof cambio.anterior === 'string'
        )
      : [];

    const resolverIdClasificacion = (campo: string, nombre: string): string | null | undefined => {
      const sinValor = {
        tipo: 'Sin tipo',
        modalidad: 'Sin modalidad',
        modelo: 'Sin modelo',
        patrón: 'Sin patrón',
      }[campo];
      if (nombre === sinValor) return null;

      const opciones = {
        tipo: tiposReq.filter((tipo) => tipo.nombre === nombre).map((tipo) => tipo.tipo_req),
        modalidad: modalidades
          .filter((modalidad) => modalidad.nombre_modalidad === nombre)
          .map((modalidad) => modalidad.id),
        modelo: modelos.filter((modelo) => modelo.nombre === nombre).map((modelo) => modelo.id),
        patrón: patrones.filter((patron) => patron.nombre === nombre).map((patron) => patron.patron_id),
      }[campo];
      return opciones?.length === 1 ? opciones[0] : undefined;
    };

    const cambiosClasificacion = cambiosClasificacionOriginales.map((cambio) => ({
      ...cambio,
      anteriorId:
        typeof cambio.anteriorId === 'string' || cambio.anteriorId === null
          ? cambio.anteriorId
          : resolverIdClasificacion(cambio.campo, cambio.anterior),
      nuevoId:
        typeof cambio.nuevoId === 'string' || cambio.nuevoId === null
          ? cambio.nuevoId
          : resolverIdClasificacion(cambio.campo, cambio.nuevo),
    }));

    const cambiosClasificacionRestaurables = cambiosClasificacion.filter(
      (cambio) => typeof cambio.anteriorId === 'string' || cambio.anteriorId === null
    );
    const tieneEnunciadoAnterior = typeof detalles?.enunciado_anterior === 'string';

    if (!req || !esMiembroProyecto || !puedeAbrirEditor(req) || !uid) {
      toast.error('No tienes permiso para restaurar esta versión.');
      return;
    }
    if (cambiosClasificacionRestaurables.length !== cambiosClasificacionOriginales.length) {
      toast.error('No se puede identificar de forma única alguno de los valores de esta versión en el catálogo.');
      return;
    }
    if (!tieneEnunciadoAnterior && cambiosClasificacionRestaurables.length === 0) {
      toast.error('Esta versión no contiene valores anteriores que se puedan restaurar.');
      return;
    }

    const logRestaurable: LogRequerimiento = {
      ...log,
      detalles: {
        ...detalles,
        cambios_clasificacion: cambiosClasificacionRestaurables,
      },
    };
    const ok = await confirmar({
      titulo: '¿Restaurar esta versión?',
      mensaje:
        'Los campos que cambiaron volverán a los valores de esta versión. La restauración quedará registrada como un cambio nuevo.',
      textoConfirmar: 'Restaurar versión',
    });
    if (!ok) return;

    setRestoringLogId(log.id);
    try {
      const restaurado = await restaurarVersionRequerimiento(req.id, logRestaurable, uid);
      if (!restaurado) {
        toast('El requerimiento ya tiene los valores de esta versión.');
        return;
      }
      const [requerimientosActualizados] = await Promise.all([
        getRequerimientos(req.id_proyecto),
        getLogsRequerimientos(req.id).then(setSelectedReqLogs),
      ]);
      onRequerimientosActualizados(
        requerimientosActualizados.sort((a, b) =>
          (b.created_at || '').localeCompare(a.created_at || '')
        )
      );
      const actualizado = requerimientosActualizados.find((item) => item.id === req.id) ?? null;
      if (actualizado) setCurrentReqForLogs(actualizado);
      toast.success('Versión restaurada y registrada en el historial.');
    } catch (e) {
      toast.error(mensajeError(e, 'No se pudo restaurar la versión'));
    } finally {
      setRestoringLogId(null);
    }
  };

  return {
    currentReqForLogs,
    cerrarHistorial,
    selectedReqLogs,
    loadingLogs,
    logsError,
    restoringLogId,
    handleViewLogs,
    handleRestoreVersion,
  };
}
