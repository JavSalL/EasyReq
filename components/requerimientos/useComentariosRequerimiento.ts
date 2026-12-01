'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { accionConDeshacer } from '@/lib/deshacer';
import type { Comentario, Requerimiento } from '@/lib/database.types';
import {
  asegurarAccesoComentariosProyecto,
  borrarComentario,
  crearComentario,
  editarComentario,
  suscribirComentariosRequerimiento,
} from '@/lib/firestore-service';
import { mensajeError } from '@/lib/errores';

interface ParamsUseComentariosRequerimiento {
  uid: string | null;
  onActualizarConteo: (requerimientoId: string, total: number) => void;
}

/**
 * Maneja el hilo de comentarios en vivo de un requerimiento (KAN-27):
 * repara o verifica el puntero de acceso al proyecto, mantiene la suscripción
 * abierta mientras el modal lo está, sincroniza el contador y permite borrar con deshacer.
 */
export function useComentariosRequerimiento({
  uid,
  onActualizarConteo,
}: ParamsUseComentariosRequerimiento) {
  const [reqComentarios, setReqComentarios] = useState<Requerimiento | null>(null);
  const [comentarios, setComentarios] = useState<Array<Comentario>>([]);
  const [loadingComentarios, setLoadingComentarios] = useState(false);
  const [comentariosError, setComentariosError] = useState<string | null>(null);
  const [guardandoComentario, setGuardandoComentario] = useState(false);
  // Comentarios borrados que aún se pueden deshacer: se esconden del hilo mientras tanto
  const [comentariosOcultos, setComentariosOcultos] = useState<ReadonlySet<string>>(new Set());

  // Cada apertura recibe un testigo. Si mientras se repara la caché se cierra el
  // modal o se abre otro hilo, el testigo deja de coincidir y esa apertura no
  // llega a suscribirse. Sin él, cerrar y reabrir el mismo requerimiento podía
  // dejar dos escuchas vivas.
  const aperturaComentariosRef = useRef(0);
  const cerrarSuscripcionComentariosRef = useRef<(() => void) | null>(null);
  // Un ref, y no el estado, porque dos clics seguidos comparten el mismo render y
  // `guardandoComentario` todavía valdría `false` en el segundo.
  const guardandoComentarioRef = useRef(false);

  const onActualizarConteoRef = useRef(onActualizarConteo);
  useEffect(() => {
    onActualizarConteoRef.current = onActualizarConteo;
  }, [onActualizarConteo]);

  const cerrarSuscripcionComentarios = useCallback(() => {
    cerrarSuscripcionComentariosRef.current?.();
    cerrarSuscripcionComentariosRef.current = null;
  }, []);

  // La escucha no puede sobrevivir a la página: al desmontar se cancela y se
  // invalida cualquier apertura que siga esperando la reparación de la caché.
  useEffect(
    () => () => {
      aperturaComentariosRef.current++;
      cerrarSuscripcionComentarios();
    },
    [cerrarSuscripcionComentarios]
  );

  const cerrarComentarios = useCallback(() => {
    aperturaComentariosRef.current++;
    cerrarSuscripcionComentarios();
    setReqComentarios(null);
  }, [cerrarSuscripcionComentarios]);

  const abrirComentarios = useCallback(
    async (req: Requerimiento) => {
      const apertura = ++aperturaComentariosRef.current;
      cerrarSuscripcionComentarios();
      setReqComentarios(req);
      setComentarios([]);
      setComentariosError(null);
      setLoadingComentarios(true);

      // Si la membresía llega por un equipo, las reglas leen el puntero de acceso
      // del proyecto. Se asegura antes de abrir el hilo: si el usuario salió del
      // equipo o el equipo se desvinculó, el puntero se repara o se descarta.
      let acceso = false;
      if (uid) {
        try {
          acceso = await asegurarAccesoComentariosProyecto(req.id_proyecto, uid);
        } catch (e) {
          if (apertura !== aperturaComentariosRef.current) return;
          const mensaje = mensajeError(e, 'No se pudo comprobar el acceso a los comentarios');
          setComentariosError(mensaje);
          setLoadingComentarios(false);
          toast.error(mensaje);
          return;
        }
      }

      // El modal pudo cerrarse (o cambiarse de requerimiento) mientras se comprobaba
      // el acceso. Sin esta comprobación quedaría una escucha abierta sin modal que la use.
      if (apertura !== aperturaComentariosRef.current) return;

      if (!acceso) {
        const mensaje = 'No tienes acceso a los comentarios de este proyecto.';
        setComentariosError(mensaje);
        setLoadingComentarios(false);
        toast.error(mensaje);
        return;
      }

      cerrarSuscripcionComentariosRef.current = suscribirComentariosRequerimiento(
        req.id,
        (hilo) => {
          setComentarios(hilo);
          setComentariosError(null);
          setLoadingComentarios(false);
          onActualizarConteoRef.current(req.id, hilo.length);
          setReqComentarios((prev) =>
            prev && prev.id === req.id ? { ...prev, total_comentarios: hilo.length } : prev
          );
        },
        (error) => {
          const mensaje = mensajeError(error, 'No se pudo cargar los comentarios');
          setComentariosError(mensaje);
          setLoadingComentarios(false);
          toast.error(mensaje);
        }
      );
    },
    [uid, cerrarSuscripcionComentarios]
  );

  const handlePublicarComentario = async (texto: string): Promise<boolean> => {
    const req = reqComentarios;
    if (!req || !uid || guardandoComentarioRef.current) return false;
    guardandoComentarioRef.current = true;
    setGuardandoComentario(true);
    try {
      await crearComentario(req.id, texto, uid);
      // El hilo y el contador se actualizan solos con la emisión de la suscripción.
      toast.success('Comentario publicado.');
      return true;
    } catch (e) {
      toast.error(mensajeError(e, 'No se pudo publicar el comentario'));
      return false;
    } finally {
      guardandoComentarioRef.current = false;
      setGuardandoComentario(false);
    }
  };

  const handleEditarComentario = async (
    comentario: Comentario,
    texto: string
  ): Promise<boolean> => {
    const req = reqComentarios;
    if (!req || guardandoComentarioRef.current) return false;
    guardandoComentarioRef.current = true;
    setGuardandoComentario(true);
    try {
      await editarComentario(req.id, comentario.id, texto);
      toast.success('Comentario corregido.');
      return true;
    } catch (e) {
      toast.error(mensajeError(e, 'No se pudo corregir el comentario'));
      return false;
    } finally {
      guardandoComentarioRef.current = false;
      setGuardandoComentario(false);
    }
  };

  const mostrarComentario = (id: string, mostrar: boolean) =>
    setComentariosOcultos((prev) => {
      const sig = new Set(prev);
      if (mostrar) sig.delete(id);
      else sig.add(id);
      return sig;
    });

  const handleBorrarComentario = (comentario: Comentario) => {
    const req = reqComentarios;
    if (!req) return;
    accionConDeshacer({
      mensaje: 'Comentario borrado',
      alAplicar: () => mostrarComentario(comentario.id, false),
      alDeshacer: () => mostrarComentario(comentario.id, true),
      alConfirmar: async () => {
        try {
          await borrarComentario(req.id, comentario.id);
        } catch (e) {
          toast.error(mensajeError(e, 'No se pudo borrar el comentario'));
        } finally {
          mostrarComentario(comentario.id, true);
        }
      },
    });
  };

  const comentariosVisibles = useMemo(
    () =>
      comentariosOcultos.size
        ? comentarios.filter((c) => !comentariosOcultos.has(c.id))
        : comentarios,
    [comentarios, comentariosOcultos]
  );

  return {
    reqComentarios,
    comentariosVisibles,
    loadingComentarios,
    comentariosError,
    guardandoComentario,
    abrirComentarios,
    cerrarComentarios,
    handlePublicarComentario,
    handleEditarComentario,
    handleBorrarComentario,
  };
}
