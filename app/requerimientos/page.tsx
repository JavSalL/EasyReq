'use client';

import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import toast from 'react-hot-toast';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronLeft, Download, Lock, Plus } from 'lucide-react';
import { accionConDeshacer } from '@/lib/deshacer';
import { useAtajos } from '@/lib/use-atajos';
import {
  ESTRICTEZ_POR_DEFECTO,
  type AlcanceGeneracion,
  type Estrictez,
} from '@/lib/ai-actions';
import type {
  ArchivoContexto,
  ElementoSintactico,
  Equipo,
  Estado,
  Modalidad,
  Modelo,
  Patron,
  PerfilUsuario,
  Proyecto,
  Requerimiento,
  TipoRequerimiento,
} from '@/lib/database.types';
import {
  addLogRequerimiento,
  asignarNumerosRequerimientos,
  decidirAprobacionRequerimiento,
  deleteRequerimiento,
  esMiembroPorEquipoVinculado,
  ESTADO_APROBADO,
  ESTADO_DEVUELTO,
  ESTADO_PENDIENTE_APROBACION,
  ESTADO_RECHAZADO,
  getAllUsers,
  getContextoProyecto,
  getEquiposDelProyecto,
  getEquiposLideradosPor,
  getEstados,
  getModalidades,
  getModelos,
  getPatrones,
  getProyectoById,
  getRequerimientos,
  getTiposRequerimientos,
  marcarRequerimientoImplementado,
  reabrirRequerimientoAprobado,
  reenviarRequerimientoAprobacion,
} from '@/lib/firestore-service';
import { useAuth } from '@/lib/firebase-auth-provider';
import { mensajeError } from '@/lib/errores';
import { usePageTitle } from '@/lib/use-page-title';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { btnPrimario, btnSecundario } from '@/components/ui/estilos';
import PageHeader from '@/components/ui/PageHeader';
import ListaEsqueleto from '@/components/ui/Esqueleto';
import EjemploSintaxis from '@/components/EjemploSintaxis';
import ModalHistorialLogs from '@/components/requerimientos/ModalHistorialLogs';
import ModalComentarios from '@/components/requerimientos/ModalComentarios';
import EquiposDelProyecto from '@/components/equipos/EquiposDelProyecto';
import ContextoDelProyecto from '@/components/proyectos/ContextoDelProyecto';
import { BotonPista, Pista, usePista } from '@/components/ui/Pista';
import {
  useGeneracionIterativa,
  type OpcionesGuardadas,
  type Profundidad,
} from '@/components/requerimientos/GeneracionIterativa';
import { useFocoSintaxis } from '@/components/requerimientos/SintaxisRequerimiento';
import { construirLeyendaSintaxis } from '@/lib/sintaxis-requerimiento';
import {
  irA,
  leerNavegacion,
  suscribirNavegacion,
  type VistaProyecto,
} from '@/lib/navegacion-proyecto';
import { useMisApisIA } from '@/lib/services/ai-keys-service';
import { useEstadoSesion } from '@/lib/use-estado-sesion';
import { codigoDe, numeroDesdeBusqueda } from '@/lib/requerimientos';
import { esCreadorDelProyecto, esMiembroDelProyecto } from '@/lib/equipos-proyecto';
import {
  estaDevuelto,
  estaPendienteDeAprobacion,
  estaRechazado,
  puedeAprobarRequerimientos,
  puedeComentarRequerimiento,
  puedeEditarRequerimiento,
  puedeEliminarRequerimiento,
  puedeMarcarImplementado,
  puedeReabrirRequerimiento,
  puedeReenviarRequerimiento,
} from '@/lib/permisos';
import BarraFiltrosRequerimientos, {
  FILTROS_INICIALES,
  type Agrupar,
  type Orden,
} from '@/components/requerimientos/BarraFiltrosRequerimientos';
import FilaRequerimiento from '@/components/requerimientos/FilaRequerimiento';
import ModalAtajosRequerimientos from '@/components/requerimientos/ModalAtajosRequerimientos';
import ModalExportarRequerimientos from '@/components/requerimientos/ModalExportarRequerimientos';
import ModalFormRequerimiento, {
  FORM_VACIO,
  type FormRequerimiento,
} from '@/components/requerimientos/ModalFormRequerimiento';
import { useComentariosRequerimiento } from '@/components/requerimientos/useComentariosRequerimiento';
import { useHistorialRequerimiento } from '@/components/requerimientos/useHistorialRequerimiento';

// ==========================================
// APROBACIÓN DE REQUERIMIENTOS (KAN-18)
// ==========================================
// Las decisiones que cuentan son las de `lib/permisos.ts`, espejo de las reglas
// de `firestore.rules`. Aquí solo se decide qué acciones se muestran y se orquesta
// el estado de la página entre la lista, los filtros y los modales.

export default function RequerimientosPage() {
  const router = useRouter();
  const confirmar = useConfirm();
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  // Lectura directa de window.location.search: con `output: 'export'` (sitio estático
  // en Firebase Hosting) no hay servidor que resuelva `searchParams` por request, así
  // que se lee la URL real del navegador en el cliente en vez de usar el hook de Next.
  const [proyectoId, setProyectoId] = useState<string | null>(null);
  const [urlLeida, setUrlLeida] = useState(false);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    setProyectoId(sp.get('id') || sp.get('proyectoId') || null);
    setUrlLeida(true);
  }, []);

  // States
  const [proyecto, setProyecto] = useState<Proyecto | null>(null);
  const [requerimientos, setRequerimientos] = useState<Array<Requerimiento>>([]);
  const [loading, setLoading] = useState(true);
  usePageTitle(proyecto?.nombre ?? 'Requerimientos');

  // Catálogos
  const [tiposReq, setTiposReq] = useState<Array<TipoRequerimiento>>([]);
  const [estados, setEstados] = useState<Array<Estado>>([]);
  const [modalidades, setModalidades] = useState<Array<Modalidad>>([]);
  const [modelos, setModelos] = useState<Array<Modelo>>([]);
  const [patrones, setPatrones] = useState<Array<Patron>>([]);
  // Equipos del proyecto: el selector de "a qué equipo pertenece" y el que cuenta
  // para la pestaña. Vienen del mismo getter, así que el número de la pestaña y las
  // opciones del formulario nunca discrepan.
  const [equiposProyecto, setEquiposProyecto] = useState<Array<Equipo>>([]);
  const [usuarios, setUsuarios] = useState<Array<PerfilUsuario>>([]);
  // Equipos donde el usuario es líder. Se cargan una vez y sirven para los tres
  // sitios que necesitan saber si puede aprobar.
  const [equiposLiderados, setEquiposLiderados] = useState<Array<string>>([]);

  // Filtros (se recuerdan por proyecto mientras dure la sesión del navegador)
  const [filtros, setFiltros] = useEstadoSesion(
    proyectoId ? `easyreq:req:v2:${proyectoId}` : null,
    FILTROS_INICIALES
  );
  const [panelFiltrosAbierto, setPanelFiltrosAbierto] = useState(false);
  const { q: searchTerm, estado: filterEstado, tipo: filterTipo, modelo: filterModelo, orden } = filtros;
  const setSearchTerm = (q: string) => setFiltros((f) => ({ ...f, q }));
  const setFilterEstado = (estado: string) => setFiltros((f) => ({ ...f, estado }));
  const setFilterTipo = (tipo: string) => setFiltros((f) => ({ ...f, tipo }));
  const setFilterModelo = (modelo: string) => setFiltros((f) => ({ ...f, modelo }));
  // Los filtros guardados antes de KAN-40 no traen el módulo
  const filterModulo = filtros.modulo ?? 'todos';
  const setFilterModulo = (modulo: string) => setFiltros((f) => ({ ...f, modulo }));
  const setOrden = (nuevo: Orden) => setFiltros((f) => ({ ...f, orden: nuevo }));
  // Los filtros guardados antes de existir "agrupar" no lo traen
  const agrupar: Agrupar = filtros.agrupar ?? 'ninguno';
  const setAgrupar = (nuevo: Agrupar) => setFiltros((f) => ({ ...f, agrupar: nuevo }));

  // Modales auxiliares y estado del formulario principal
  const [showExportModal, setShowExportModal] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingReq, setEditingReq] = useState<Requerimiento | null>(null);
  const [formData, setFormData] = useState<FormRequerimiento>(FORM_VACIO);
  const [elementosSintaxisForm, setElementosSintaxisForm] = useState<ElementoSintactico[] | null>(
    null
  );
  // Cuando el usuario elige "Otro (escribir)" en el select de módulo se activa
  // el input libre para escribir un módulo nuevo.
  const [moduloModoLibre, setModuloModoLibre] = useState(false);

  // Resaltado sintáctico en la lista principal del proyecto
  const [mostrarSintaxisLista, setMostrarSintaxisLista] = useEstadoSesion(
    urlLeida ? 'easyreq:sintaxis:visible' : null,
    true
  );
  const focoSintaxisLista = useFocoSintaxis();
  const [desglosesListaAbiertos, setDesglosesListaAbiertos] = useState<Set<string>>(
    () => new Set()
  );
  const alternarDesgloseLista = useCallback((id: string) => {
    setDesglosesListaAbiertos((prev) => {
      const copia = new Set(prev);
      if (copia.has(id)) copia.delete(id);
      else copia.add(id);
      return copia;
    });
  }, []);

  // Vista del proyecto (requerimientos o equipos), reflejada en la URL
  const [vista, setVista] = useState<VistaProyecto>('requerimientos');
  useEffect(() => {
    const leer = () => setVista(leerNavegacion().vista);
    leer();
    return suscribirNavegacion(leer);
  }, []);
  // Cantidad de equipos del proyecto, para la pestaña (la lista la carga EquiposDelProyecto)
  const [cantidadEquipos, setCantidadEquipos] = useState<number | null>(null);

  // Control de acceso: lectura total para cualquiera con sesión; escribir
  // requiere ser creador del proyecto o miembro activo de algún equipo activo vinculado.
  const esMiembroDirecto = esMiembroDelProyecto(proyecto, uid);
  const [esMiembroPorEquipo, setEsMiembroPorEquipo] = useState(false);
  useEffect(() => {
    let activo = true;
    if (uid && proyecto?.proyecto_id) {
      esMiembroPorEquipoVinculado(proyecto.proyecto_id, uid)
        .then((res) => {
          if (activo) setEsMiembroPorEquipo(res);
        })
        .catch(() => {
          if (activo) setEsMiembroPorEquipo(false);
        });
    } else {
      setEsMiembroPorEquipo(false);
    }
    return () => {
      activo = false;
    };
  }, [uid, proyecto?.proyecto_id, cantidadEquipos]);
  const esMiembroProyecto = esMiembroDirecto || esMiembroPorEquipo;
  // KAN-27: el creador del proyecto puede borrar comentarios ajenos en el hilo.
  const esCreadorProyecto = esCreadorDelProyecto(proyecto, uid);
  // KAN-27: comentar es cosa de miembros del proyecto, y no depende del estado de
  // aprobación del requerimiento: discutirlo no lo mueve.
  const puedeComentar = puedeComentarRequerimiento(esMiembroProyecto);

  // KAN-18: los equipos donde el usuario es líder (global o local en este proyecto), que son los únicos que puede aprobar.
  useEffect(() => {
    let activo = true;
    if (!uid) {
      setEquiposLiderados([]);
      return;
    }
    getEquiposLideradosPor(uid, proyectoId ?? undefined)
      .then((ids) => {
        if (activo) setEquiposLiderados(ids);
      })
      .catch((e) => {
        console.error('No se pudieron cargar los equipos liderados:', e);
        if (activo) setEquiposLiderados([]);
      });
    return () => {
      activo = false;
    };
  }, [uid, proyectoId, cantidadEquipos]);

  // KAN-60: al agregar o quitar un equipo en la pestaña Equipos cambia la cantidad; se vuelve a leer
  // la lista para que "Nuevo requerimiento" y el selector de equipo la vean sin recargar la página.
  useEffect(() => {
    if (!proyectoId || cantidadEquipos === null) return;
    let activo = true;
    getEquiposDelProyecto(proyectoId)
      .then((equipos) => {
        if (activo) setEquiposProyecto(equipos);
      })
      .catch((e) => console.error('No se pudieron recargar los equipos del proyecto:', e));
    return () => {
      activo = false;
    };
  }, [proyectoId, cantidadEquipos]);

  // Opciones de IA y contexto del proyecto conservados entre aperturas del modal
  const [aiPrompt, setAiPrompt] = useState('');
  const [estrictez, setEstrictez] = useState<Estrictez>(ESTRICTEZ_POR_DEFECTO);
  const [ejemplos, setEjemplos] = useState<string[]>([]);
  const [modoMasivo, setModoMasivo] = useState(false);
  const [archivosContexto, setArchivosContexto] = useState<ArchivoContexto[]>([]);
  const [carpetasElegidas, setCarpetasElegidas] = useState<string[]>([]);
  const [cantidadContexto, setCantidadContexto] = useState<number | null>(null);
  const gen = useGeneracionIterativa(proyectoId);
  const apisIA = useMisApisIA();
  const { seleccionarKey: seleccionarApiKey } = apisIA;
  const [alcanceIA, setAlcanceIA] = useState<AlcanceGeneracion | 'auto'>('auto');
  const [profundidad, setProfundidad] = useState<Profundidad>('completa');

  // Si no es null, el requerimiento nuevo se inserta justo después de este y los siguientes suben un número
  const [insertarDespuesDe, setInsertarDespuesDe] = useState<{
    numero: number;
    codigo: string;
  } | null>(null);
  const ultimaClasificacionRef = useRef<Partial<FormRequerimiento> | null>(null);
  const pistaProyecto = usePista('proyecto');

  // Requerimientos borrados que aún se pueden deshacer: no se pintan aunque se recargue la lista
  const eliminandoRef = useRef(new Set<string>());

  const fetchRequerimientos = useCallback(async () => {
    if (!proyectoId) return;
    const data = (await getRequerimientos(proyectoId)).filter(
      (r) => !eliminandoRef.current.has(r.id)
    );
    setRequerimientos(
      data.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
    );
  }, [proyectoId]);

  const cargarTodo = useCallback(async () => {
    if (!proyectoId) return;
    setLoading(true);
    try {
      const [found, trData, estData, modData, modelData, patData, userData, equipos] =
        await Promise.all([
          getProyectoById(proyectoId),
          getTiposRequerimientos(),
          getEstados(),
          getModalidades(),
          getModelos(),
          getPatrones(),
          getAllUsers(),
          getEquiposDelProyecto(proyectoId),
          fetchRequerimientos(),
        ]);

      if (!found) {
        toast.error('El proyecto no existe o fue eliminado');
        router.push('/');
        return;
      }
      setProyecto(found);
      setTiposReq(trData);
      setEstados(estData);
      setModalidades(modData);
      setModelos(modelData);
      setPatrones(patData);
      setUsuarios(
        [...userData].sort((a, b) => (a.nombre || a.correo).localeCompare(b.nombre || b.correo))
      );
      setEquiposProyecto(equipos);
      setCantidadEquipos(equipos.length);
    } catch (e) {
      console.error(e);
      toast.error(mensajeError(e, 'No se pudieron cargar los datos del proyecto'));
    } finally {
      setLoading(false);
    }
  }, [proyectoId, router, fetchRequerimientos]);

  useEffect(() => {
    cargarTodo();
  }, [cargarTodo]);

  // Contexto del proyecto para la IA. Se relee al abrir el modal para usar lo último que se subió.
  const cargarContexto = useCallback(async () => {
    if (!proyectoId) return;
    try {
      const lista = await getContextoProyecto(proyectoId);
      setArchivosContexto(lista);
      setCantidadContexto(lista.filter((a) => a.tipo === 'archivo').length);
      setCarpetasElegidas((prev) =>
        prev.filter((id) => lista.some((a) => a.id === id && a.tipo === 'carpeta'))
      );
    } catch (e) {
      console.error('No se pudo cargar el contexto del proyecto:', e);
    }
  }, [proyectoId]);

  useEffect(() => {
    void cargarContexto();
  }, [cargarContexto]);

  // Los requerimientos anteriores a los identificadores reciben su número (en orden de creación).
  const numerandoRef = useRef(false);
  const numeracionFallidaRef = useRef(false);
  useEffect(() => {
    if (loading || !proyectoId || numerandoRef.current || numeracionFallidaRef.current) return;
    const pendientes = requerimientos.filter((r) => r.numero == null || !r.codigo);
    if (pendientes.length === 0) return;
    numerandoRef.current = true;
    asignarNumerosRequerimientos(proyectoId, pendientes)
      .then(fetchRequerimientos)
      .catch((e) => {
        console.error('No se pudieron numerar los requerimientos:', e);
        numeracionFallidaRef.current = true;
        toast.error(
          'No se pudieron asignar los identificadores de los requerimientos. Recarga la página para reintentar.'
        );
      })
      .finally(() => {
        numerandoRef.current = false;
      });
  }, [loading, proyectoId, requerimientos, fetchRequerimientos]);

  const nombreUsuario = (id: string | null | undefined) => {
    const u = usuarios.find((x) => x.id === id);
    return u ? u.nombre || u.correo : null;
  };

  /** Nombre del equipo por su ID. Sale del proyecto en curso, no de toda la app. */
  const nombreEquipoDe = (id: string | null | undefined) => {
    const e = equiposProyecto.find((x) => x.equipo_id === id);
    return e ? e.nombre : null;
  };

  const copiarCodigo = async (codigo: string) => {
    try {
      await navigator.clipboard.writeText(codigo);
      toast.success(`${codigo} copiado`);
    } catch {
      toast.error('No se pudo copiar el identificador.');
    }
  };

  const copiarEnunciado = async (req: Requerimiento) => {
    try {
      await navigator.clipboard.writeText(req.enunciado);
      toast.success('Enunciado copiado');
    } catch {
      toast.error('No se pudo copiar. Selecciona el texto y cópialo manualmente.');
    }
  };

  // ==========================================
  // CONSULTAS DE PERMISOS POR REQUERIMIENTO (KAN-18)
  // ==========================================
  const nombreEstadoDe = (req: Requerimiento) => req.estado?.nombre_estado ?? null;
  const lideraSuEquipo = (req: Requerimiento) =>
    !!req.id_equipo && equiposLiderados.includes(req.id_equipo);
  const puedeGestionarAprobado = (req: Requerimiento) =>
    esCreadorProyecto || lideraSuEquipo(req);
  const puedeDecidir = (req: Requerimiento) =>
    puedeAprobarRequerimientos(lideraSuEquipo(req), nombreEstadoDe(req));
  const puedeEditarEste = (req: Requerimiento) =>
    puedeEditarRequerimiento(req.id_autor != null && req.id_autor === uid);
  const puedeReenviarEste = (req: Requerimiento) =>
    puedeReenviarRequerimiento(req.id_autor != null && req.id_autor === uid, nombreEstadoDe(req));
  const enCicloEditable = (req: Requerimiento) => {
    const nombre = nombreEstadoDe(req);
    return estaPendienteDeAprobacion(nombre) || estaDevuelto(nombre);
  };
  const puedeAbrirEditor = (req: Requerimiento) => {
    if (!esMiembroProyecto) return false;
    if (estaRechazado(nombreEstadoDe(req))) return false;
    if (enCicloEditable(req)) return puedeEditarEste(req);
    return puedeGestionarAprobado(req);
  };
  const puedeEliminarEste = (req: Requerimiento) =>
    esMiembroProyecto &&
    puedeEliminarRequerimiento(
      puedeGestionarAprobado(req),
      req.id_autor != null && req.id_autor === uid,
      nombreEstadoDe(req)
    );

  /** Requerimientos del proyecto en la forma compacta que la IA usa para no repetirlos. */
  const existentesParaIA = useCallback(
    () =>
      [...requerimientos]
        .sort((a, b) => (a.numero ?? Number.MAX_SAFE_INTEGER) - (b.numero ?? Number.MAX_SAFE_INTEGER))
        .map((r) => ({
          codigo: codigoDe(r) ?? 'REQ-?',
          modulo: r.modulo ?? null,
          enunciado: r.enunciado,
        })),
    [requerimientos]
  );

  const construirFormInicial = useCallback(
    (opcionesGuardadas?: OpcionesGuardadas): FormRequerimiento => {
      const primerModelo = modelos[0]?.id || '';
      const primerPatron = patrones.find((p) => p.id_modelo === primerModelo);
      const previa = ultimaClasificacionRef.current;
      const sigueExistiendo = (lista: Array<string>, id?: string) => !!id && lista.includes(id);

      let modeloInicial = sigueExistiendo(
        modelos.map((m) => m.id),
        previa?.id_modelo
      )
        ? previa!.id_modelo!
        : primerModelo;
      let patronInicial =
        patrones.find(
          (p) =>
            p.patron_id === previa?.id_patron_seleccionado && p.id_modelo === modeloInicial
        ) ??
        patrones.find((p) => p.id_modelo === modeloInicial) ??
        primerPatron;

      if (opcionesGuardadas?.pattern) {
        const patronGuardado = patrones.find((pt) => pt.promt === opcionesGuardadas.pattern);
        if (patronGuardado) {
          patronInicial = patronGuardado;
          if (patronGuardado.id_modelo) modeloInicial = patronGuardado.id_modelo;
        }
      }

      let tipoInicial = sigueExistiendo(
        tiposReq.map((t) => t.tipo_req),
        previa?.id_tipo_requerimiento
      )
        ? previa!.id_tipo_requerimiento!
        : tiposReq[0]?.tipo_req || '';

      if (opcionesGuardadas) {
        const tipoGuardado = opcionesGuardadas.tipo
          ? tiposReq.find((t) => t.nombre === opcionesGuardadas.tipo)
          : null;
        tipoInicial = tipoGuardado ? tipoGuardado.tipo_req : '';
      }

      return {
        ...FORM_VACIO,
        id_tipo_requerimiento: tipoInicial,
        id_modalidad: sigueExistiendo(
          modalidades.map((m) => m.id),
          previa?.id_modalidad
        )
          ? previa!.id_modalidad!
          : modalidades[0]?.id || '',
        id_modelo: modeloInicial,
        id_patron_seleccionado: patronInicial?.patron_id || '',
        id_equipo:
          equiposProyecto.length === 1
            ? equiposProyecto[0].equipo_id
            : sigueExistiendo(
                  equiposProyecto.map((e) => e.equipo_id),
                  previa?.id_equipo
                )
              ? previa!.id_equipo!
              : '',
      };
    },
    [modelos, patrones, tiposReq, modalidades, equiposProyecto]
  );

  const ofrecerRestaurarGeneracion = useCallback(async (): Promise<boolean> => {
    if (!proyectoId || !gen.hayGuardado) return false;
    const estadoGuardado = gen.guardado;
    const ibaEnMarcha = estadoGuardado?.fase === 'generando';
    const cantPropuestas = estadoGuardado?.propuestas?.length ?? 0;

    const restaurar = await confirmar({
      titulo: ibaEnMarcha
        ? '¿Reanudar la generación interrumpida?'
        : '¿Restaurar la generación previa?',
      mensaje: ibaEnMarcha
        ? `La generación de requerimientos se interrumpió al recargar la página${cantPropuestas > 0 ? ` (llevaba ${cantPropuestas} propuestas)` : ''}. Puedes reanudarla desde el área en que quedó sin volver a planificar las áreas, o descartarla.`
        : 'Hay un mapa de áreas y propuestas de esta sesión que aún no se han registrado. Puedes restaurarlos para continuar donde quedaste o descartarlos.',
      textoConfirmar: ibaEnMarcha ? 'Reanudar generación' : 'Restaurar',
      textoCancelar: 'Descartar',
    });

    if (!restaurar) {
      gen.limpiarGuardado();
      return false;
    }

    const datos = gen.aplicarGuardado();
    if (!datos) return false;

    setEditingReq(null);
    setInsertarDespuesDe(null);
    setElementosSintaxisForm(null);
    setModoMasivo(true);
    setAiPrompt(datos.userPrompt);
    setProfundidad(datos.resultado?.estado === 'rapida' ? 'rapida' : 'completa');
    setAlcanceIA(datos.opciones.alcance);
    setEstrictez(datos.opciones.estrictez ?? ESTRICTEZ_POR_DEFECTO);
    setEjemplos(datos.opciones.ejemplos ?? []);
    if (datos.opciones.apiKeyId) seleccionarApiKey(datos.opciones.apiKeyId);
    setFormData(construirFormInicial(datos.opciones));
    setIsModalOpen(true);
    void cargarContexto();

    if (datos.fase === 'generando' && datos.plan) {
      toast('Reanudando la generación desde donde quedó...');
      void gen
        .continuar(datos.userPrompt, datos.opciones, existentesParaIA(), {
          plan: datos.plan,
          areasPlan: datos.areasPlan,
          progreso: datos.progreso,
          propuestas: datos.propuestas,
        })
        .then((res) => {
          if (res.estado === 'error') {
            toast.error(res.motivo || 'No se pudo reanudar la generación.');
          } else if (res.propuestas.length > 0 && res.estado === 'completo') {
            const areas = new Set(res.propuestas.map((p) => p.area)).size;
            toast.success(
              `Generación completada: ${res.propuestas.length} requerimientos en ${areas} ${areas === 1 ? 'área' : 'áreas'}.`
            );
          }
        });
    }
    return true;
  }, [
    proyectoId,
    gen,
    confirmar,
    construirFormInicial,
    cargarContexto,
    existentesParaIA,
    seleccionarApiKey,
  ]);

  // Al cargar la página tras un refresh en mitad de una generación guardada, se ofrece restaurar.
  const avisoRecargaMostradoRef = useRef<string | null>(null);
  useEffect(() => {
    if (loading || !proyectoId || !esMiembroProyecto || equiposProyecto.length === 0) return;
    if (!gen.hayGuardado || isModalOpen) return;
    if (avisoRecargaMostradoRef.current === proyectoId) return;
    avisoRecargaMostradoRef.current = proyectoId;
    void ofrecerRestaurarGeneracion();
  }, [
    loading,
    proyectoId,
    esMiembroProyecto,
    equiposProyecto.length,
    gen.hayGuardado,
    isModalOpen,
    ofrecerRestaurarGeneracion,
  ]);

  const abrirNuevo = async (despuesDe: Requerimiento | null) => {
    if (!esMiembroProyecto) {
      toast.error('Solo los miembros del proyecto pueden registrar requerimientos');
      return;
    }
    if (equiposProyecto.length === 0) {
      toast.error(
        'Este proyecto no tiene equipos. Crea al menos uno antes de registrar requerimientos.'
      );
      return;
    }
    if (!despuesDe && proyectoId && gen.hayGuardado) {
      avisoRecargaMostradoRef.current = proyectoId;
      const restaurada = await ofrecerRestaurarGeneracion();
      if (restaurada) return;
    }

    setEditingReq(null);
    const codigoBase = despuesDe ? codigoDe(despuesDe) : null;
    setInsertarDespuesDe(
      despuesDe && codigoBase && despuesDe.numero != null
        ? { numero: despuesDe.numero, codigo: codigoBase }
        : null
    );
    setFormData(construirFormInicial());
    setElementosSintaxisForm(null);
    setModuloModoLibre(false);
    setAiPrompt('');
    gen.reiniciar();
    setIsModalOpen(true);
    void cargarContexto();
  };

  const openCreateModal = () => abrirNuevo(null);
  const openInsertModal = (req: Requerimiento) => abrirNuevo(req);

  const openEditModal = (req: Requerimiento) => {
    if (!esMiembroProyecto) {
      toast.error('Solo los miembros del proyecto pueden editar requerimientos');
      return;
    }
    if (!puedeAbrirEditor(req)) {
      const estadoNombre = nombreEstadoDe(req);
      toast.error(
        estaRechazado(estadoNombre)
          ? 'Este requerimiento fue rechazado definitivamente y no se puede editar.'
          : estaPendienteDeAprobacion(estadoNombre)
            ? 'Este requerimiento está esperando aprobación. Solo su autor puede corregirlo mientras espera decisión.'
            : estaDevuelto(estadoNombre)
              ? 'Solo su autor puede corregir este requerimiento mientras está devuelto.'
              : 'Solo el líder del equipo o el creador del proyecto puede editar este requerimiento.'
      );
      return;
    }
    setEditingReq(req);
    setInsertarDespuesDe(null);
    setFormData({
      enunciado: req.enunciado,
      id_tipo_requerimiento: req.id_tipo_requerimiento || '',
      id_modalidad: req.id_modalidad || '',
      id_modelo: req.id_modelo || '',
      id_patron_seleccionado:
        req.id_patron ||
        patrones.find((p) => p.id_modelo === req.id_modelo)?.patron_id ||
        '',
      id_equipo: req.id_equipo || '',
      modulo: req.modulo || '',
      prioridad: req.prioridad || '',
    });
    setElementosSintaxisForm(req.elementos_sintaxis ?? null);
    setModuloModoLibre(false);
    setAiPrompt('');
    gen.reiniciar();
    setIsModalOpen(true);
    void cargarContexto();
  };

  // ==========================================
  // ACCIONES SOBRE REQUERIMIENTOS (KAN-18)
  // ==========================================
  const handleDecision = async (req: Requerimiento, decision: 'aprobar' | 'devolver' | 'rechazar') => {
    if (!puedeDecidir(req)) {
      toast.error('Solo el líder del equipo de este requerimiento puede aprobarlo, devolverlo o rechazarlo.');
      return;
    }
    const anterior = nombreEstadoDe(req);
    const configDecision = {
      aprobar: {
        titulo: '¿Aprobar requerimiento?',
        mensaje:
          'El requerimiento queda aprobado y pasa al flujo de implementación.',
        textoConfirmar: 'Aprobar',
        peligro: false,
        accionLog: 'Aprobación del líder',
        estadoNuevo: ESTADO_APROBADO,
        toastOk: `${codigoDe(req) ?? 'Requerimiento'} aprobado.`,
      },
      devolver: {
        titulo: '¿Devolver requerimiento?',
        mensaje:
          'Pasa a "Devuelto" para que su autor lo corrija y vuelva a enviarlo a aprobación.',
        textoConfirmar: 'Devolver',
        peligro: false,
        accionLog: 'Devolución del líder',
        estadoNuevo: ESTADO_DEVUELTO,
        toastOk: `${codigoDe(req) ?? 'Requerimiento'} devuelto. Su autor puede corregirlo y reenviarlo.`,
      },
      rechazar: {
        titulo: '¿Rechazar requerimiento definitivamente?',
        mensaje:
          'Pasa a "Rechazado" de forma definitiva y no podrá editarse ni reenviarse a aprobación.',
        textoConfirmar: 'Rechazar',
        peligro: true,
        accionLog: 'Rechazo del líder',
        estadoNuevo: ESTADO_RECHAZADO,
        toastOk: `${codigoDe(req) ?? 'Requerimiento'} rechazado definitivamente.`,
      },
    }[decision];

    const ok = await confirmar({
      titulo: configDecision.titulo,
      mensaje: configDecision.mensaje,
      textoConfirmar: configDecision.textoConfirmar,
      peligro: configDecision.peligro,
    });
    if (!ok) return;

    try {
      await decidirAprobacionRequerimiento(req.id, decision, uid!);
      await addLogRequerimiento({
        id_requerimiento: req.id,
        accion: configDecision.accionLog,
        id_autor: uid,
        detalles: {
          estado_anterior: anterior,
          estado_nuevo: configDecision.estadoNuevo,
        },
      });
      toast.success(configDecision.toastOk);
      fetchRequerimientos();
    } catch (e) {
      toast.error(mensajeError(e, 'No se pudo registrar la decisión'));
    }
  };

  const handleReenviar = async (req: Requerimiento) => {
    if (!puedeReenviarEste(req)) {
      toast.error('Solo su autor puede reenviar un requerimiento devuelto.');
      return;
    }
    try {
      await reenviarRequerimientoAprobacion(req.id);
      await addLogRequerimiento({
        id_requerimiento: req.id,
        accion: 'Reenvío a aprobación',
        id_autor: uid,
        detalles: {
          estado_anterior: nombreEstadoDe(req),
          estado_nuevo: ESTADO_PENDIENTE_APROBACION,
        },
      });
      toast.success('Reenviado. Vuelve a estar pendiente de aprobación.');
      fetchRequerimientos();
    } catch (e) {
      toast.error(mensajeError(e, 'No se pudo reenviar el requerimiento'));
    }
  };

  const handleMarcarImplementado = async (req: Requerimiento) => {
    if (!puedeMarcarImplementado(puedeGestionarAprobado(req), nombreEstadoDe(req))) {
      toast.error('Solo el líder del equipo o el creador del proyecto puede marcar como implementado.');
      return;
    }
    const ok = await confirmar({
      titulo: '¿Marcar como implementado?',
      mensaje:
        '¿Estás seguro de que el desarrollo/programación de este requerimiento ha finalizado? Esta acción cambia el estado a "Implementado" y registra la transición en el historial.',
      textoConfirmar: 'Marcar como implementado',
      textoCancelar: 'Cancelar',
    });
    if (!ok) return;
    try {
      await marcarRequerimientoImplementado(req.id, uid!);
      toast.success('Requerimiento marcado como implementado');
      fetchRequerimientos();
    } catch (e) {
      toast.error(mensajeError(e, 'No se pudo marcar el requerimiento como implementado'));
    }
  };

  const handleReabrirRequerimiento = async (req: Requerimiento) => {
    if (!puedeReabrirRequerimiento(puedeGestionarAprobado(req), nombreEstadoDe(req))) {
      toast.error('Solo el líder del equipo o el creador del proyecto puede reabrir un requerimiento.');
      return;
    }
    const ok = await confirmar({
      titulo: '¿Reabrir requerimiento?',
      mensaje:
        '¿El requerimiento tiene un error o queda trabajo pendiente? Esta acción regresa el estado a "Aprobado" y permite retomar el desarrollo.',
      textoConfirmar: 'Reabrir',
      textoCancelar: 'Cancelar',
    });
    if (!ok) return;
    try {
      await reabrirRequerimientoAprobado(req.id, uid!);
      toast.success('Requerimiento regresado a aprobado');
      fetchRequerimientos();
    } catch (e) {
      toast.error(mensajeError(e, 'No se pudo reabrir el requerimiento'));
    }
  };

  const handleDeleteReq = (req: Requerimiento) => {
    if (!puedeEliminarEste(req) || !uid) {
      toast.error('No tienes permiso para eliminar este requerimiento');
      return;
    }
    accionConDeshacer({
      mensaje: `${codigoDe(req) ?? 'Requerimiento'} eliminado`,
      alAplicar: () => {
        eliminandoRef.current.add(req.id);
        setRequerimientos((prev) => prev.filter((r) => r.id !== req.id));
      },
      alDeshacer: () => {
        eliminandoRef.current.delete(req.id);
        void fetchRequerimientos();
      },
      alConfirmar: async () => {
        try {
          const renumerados = await deleteRequerimiento(req.id, uid);
          if (renumerados > 0) toast.success(`Se actualizaron ${renumerados} identificadores.`);
        } catch (e) {
          toast.error(mensajeError(e, 'No se pudo eliminar el requerimiento'));
        } finally {
          eliminandoRef.current.delete(req.id);
          await fetchRequerimientos();
        }
      },
    });
  };

  // Hooks de comentarios en vivo (KAN-27) e historial de versiones
  const ajustarConteoComentarios = useCallback((requerimientoId: string, total: number) => {
    setRequerimientos((prev) =>
      prev.map((r) => (r.id === requerimientoId ? { ...r, total_comentarios: total } : r))
    );
  }, []);

  const {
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
  } = useComentariosRequerimiento({
    uid,
    onActualizarConteo: ajustarConteoComentarios,
  });

  const {
    currentReqForLogs,
    cerrarHistorial,
    selectedReqLogs,
    loadingLogs,
    logsError,
    restoringLogId,
    handleViewLogs,
    handleRestoreVersion,
  } = useHistorialRequerimiento({
    uid,
    esMiembroProyecto,
    puedeAbrirEditor,
    tiposReq,
    modalidades,
    modelos,
    patrones,
    confirmar,
    onRequerimientosActualizados: setRequerimientos,
  });

  // Filtrado, orden y agrupación de lista
  const termino = searchTerm.trim().toLowerCase();
  const hayFiltros =
    termino !== '' ||
    filterEstado !== 'todos' ||
    filterTipo !== 'todos' ||
    filterModelo !== 'todos' ||
    filterModulo !== 'todos';
  const modulosProyecto = [
    ...new Set(requerimientos.map((r) => r.modulo?.trim()).filter((m): m is string => !!m)),
  ].sort((a, b) => a.localeCompare(b));
  const limpiarFiltros = () =>
    setFiltros((f) => ({ ...FILTROS_INICIALES, orden: f.orden, agrupar: f.agrupar }));

  const filtrosActivos: { clave: string; etiqueta: string; quitar: () => void }[] = [
    ...(termino !== ''
      ? [{ clave: 'q', etiqueta: `“${searchTerm.trim()}”`, quitar: () => setSearchTerm('') }]
      : []),
    ...(filterTipo !== 'todos'
      ? [
          {
            clave: 'tipo',
            etiqueta:
              tiposReq.find((t) => String(t.tipo_req) === String(filterTipo))?.nombre ?? 'Tipo',
            quitar: () => setFilterTipo('todos'),
          },
        ]
      : []),
    ...(filterModelo !== 'todos'
      ? [
          {
            clave: 'modelo',
            etiqueta:
              modelos.find((m) => String(m.id) === String(filterModelo))?.nombre ?? 'Modelo',
            quitar: () => setFilterModelo('todos'),
          },
        ]
      : []),
    ...(filterModulo !== 'todos'
      ? [
          {
            clave: 'modulo',
            etiqueta: filterModulo === '__sin__' ? 'Sin módulo' : filterModulo,
            quitar: () => setFilterModulo('todos'),
          },
        ]
      : []),
  ];

  const numeroBuscado = numeroDesdeBusqueda(termino);
  const coincideSinEstado = (r: Requerimiento) =>
    (!termino ||
      r.enunciado.toLowerCase().includes(termino) ||
      (numeroBuscado !== null && r.numero === numeroBuscado) ||
      !!codigoDe(r)?.toLowerCase().includes(termino)) &&
    (filterTipo === 'todos' || r.id_tipo_requerimiento === filterTipo) &&
    (filterModelo === 'todos' || r.id_modelo === filterModelo) &&
    (filterModulo === 'todos' ||
      (filterModulo === '__sin__'
        ? !r.modulo?.trim()
        : r.modulo?.trim() === filterModulo));
  const esDelEstado = (r: Requerimiento, id: string) =>
    id === 'todos' || (id === 'sin-estado' ? !r.id_estado : r.id_estado === id);
  const requerimientosBase = requerimientos.filter(coincideSinEstado);
  const conteoEstado = (id: string) => requerimientosBase.filter((r) => esDelEstado(r, id)).length;
  const filteredRequerimientos = requerimientosBase.filter((r) => esDelEstado(r, filterEstado));

  // El orden deseado de izquierda a derecha.
  const ORDEN_PESTANAS = ['pendiente', 'devuelt', 'rechaz', 'aprobado', 'implementado'];
  const getPesoPestana = (nombre: string) => {
    const min = nombre.toLowerCase();
    const index = ORDEN_PESTANAS.findIndex((k) => min.includes(k));
    return index === -1 ? 99 : index;
  };
  const estadosOrdenados = [...estados].sort(
    (a, b) => getPesoPestana(a.nombre_estado) - getPesoPestana(b.nombre_estado)
  );
  const pestanasEstado = [
    { id: 'todos', nombre: 'Todos' },
    ...estadosOrdenados.map((e) => ({ id: e.id, nombre: e.nombre_estado })),
    ...(requerimientos.some((r) => !r.id_estado)
      ? [{ id: 'sin-estado', nombre: 'Sin estado' }]
      : []),
  ];

  const ordenarParaPantalla = (lista: Array<Requerimiento>) =>
    [...lista].sort((a, b) => {
      if (orden === 'antiguos') return (a.created_at || '').localeCompare(b.created_at || '');
      if (orden === 'numero') {
        const sinNumero = Number.MAX_SAFE_INTEGER;
        return (a.numero ?? sinNumero) - (b.numero ?? sinNumero);
      }
      if (orden === 'estado') {
        const porEstado = (a.estado?.nombre_estado || 'zzz').localeCompare(
          b.estado?.nombre_estado || 'zzz',
          'es'
        );
        return porEstado || (b.created_at || '').localeCompare(a.created_at || '');
      }
      return (b.created_at || '').localeCompare(a.created_at || '');
    });
  const requerimientosOrdenados = ordenarParaPantalla(filteredRequerimientos);

  const gruposRequerimientos = (() => {
    if (agrupar === 'ninguno') return [];
    const catalogo =
      agrupar === 'tipo'
        ? tiposReq.map((t) => ({ id: t.tipo_req, nombre: t.nombre }))
        : modelos.map((m) => ({ id: m.id, nombre: m.nombre }));
    const idDe = (r: Requerimiento) =>
      agrupar === 'tipo' ? r.id_tipo_requerimiento : r.id_modelo;
    const grupos = catalogo.map((c) => ({
      ...c,
      items: requerimientosOrdenados.filter((r) => idDe(r) === c.id),
    }));
    const resto = requerimientosOrdenados.filter((r) => !catalogo.some((c) => c.id === idDe(r)));
    return [
      ...grupos,
      {
        id: 'sin-clasificar',
        nombre: agrupar === 'tipo' ? 'Sin tipo' : 'Sin modelo',
        items: resto,
      },
    ].filter((g) => g.items.length > 0);
  })();

  const patronFiltroUnico = useMemo(() => {
    const idsPatron = new Set(
      filteredRequerimientos
        .filter((r) => r.elementos_sintaxis?.length && r.id_patron)
        .map((r) => r.id_patron!)
    );
    if (idsPatron.size !== 1) return null;
    const unicoId = [...idsPatron][0];
    return patrones.find((p) => p.patron_id === unicoId)?.promt ?? null;
  }, [filteredRequerimientos, patrones]);

  const { items: leyendaLista, mapaTonos: mapaTonosLista } = useMemo(
    () =>
      construirLeyendaSintaxis(
        filteredRequerimientos.map((r) => r.elementos_sintaxis),
        patronFiltroUnico
      ),
    [filteredRequerimientos, patronFiltroUnico]
  );

  // Atajos de teclado de la lista: J/K recorren las filas y la letra actúa sobre la marcada
  const [filaActiva, setFilaActiva] = useState<string | null>(null);
  const [verAtajos, setVerAtajos] = useState(false);
  const moverFila = (paso: 1 | -1) => {
    const filas = Array.from(document.querySelectorAll<HTMLElement>('[data-fila-req]'));
    if (filas.length === 0) return;
    const actual = filas.findIndex((f) => f.dataset.filaReq === filaActiva);
    const siguiente =
      actual === -1
        ? paso === 1
          ? 0
          : filas.length - 1
        : Math.min(filas.length - 1, Math.max(0, actual + paso));
    setFilaActiva(filas[siguiente].dataset.filaReq ?? null);
    filas[siguiente].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const reqActivo = filaActiva ? requerimientos.find((r) => r.id === filaActiva) : undefined;
  useAtajos(
    {
      j: () => moverFila(1),
      k: () => moverFila(-1),
      a: () => {
        if (reqActivo && puedeDecidir(reqActivo)) void handleDecision(reqActivo, 'aprobar');
      },
      d: () => {
        if (reqActivo && puedeDecidir(reqActivo)) void handleDecision(reqActivo, 'devolver');
      },
      r: () => {
        if (reqActivo && puedeDecidir(reqActivo)) void handleDecision(reqActivo, 'rechazar');
      },
      e: () => {
        if (reqActivo && esMiembroProyecto && puedeAbrirEditor(reqActivo))
          openEditModal(reqActivo);
      },
      c: () => {
        if (reqActivo && puedeComentar) void abrirComentarios(reqActivo);
      },
      n: () => {
        if (esMiembroProyecto) void openCreateModal();
      },
      escape: () => setFilaActiva(null),
      '?': () => setVerAtajos(true),
    },
    { activo: vista === 'requerimientos' && !loading }
  );

  if (urlLeida && !proyectoId) {
    return (
      <div className="p-8 text-center bg-surface rounded-ui border border-line">
        <p className="text-sm font-semibold text-ink">No se indicó ningún proyecto</p>
        <p className="text-xs text-ink-subtle mt-1">
          Abre un proyecto desde la lista para ver sus requerimientos.
        </p>
        <button onClick={() => router.push('/')} className={`${btnPrimario} mt-4`}>
          Ir a Proyectos
        </button>
      </div>
    );
  }

  const renderFilaRequerimiento = (req: Requerimiento) => (
    <FilaRequerimiento
      key={req.id}
      req={req}
      uid={uid}
      filaActiva={filaActiva === req.id}
      esMiembroProyecto={esMiembroProyecto}
      puedeDecidir={puedeDecidir(req)}
      puedeReenviar={puedeReenviarEste(req)}
      puedeComentar={puedeComentar}
      puedeAbrirEditor={esMiembroProyecto && puedeAbrirEditor(req)}
      puedeEliminar={puedeEliminarEste(req)}
      puedeMarcarImplementado={puedeMarcarImplementado(puedeGestionarAprobado(req), nombreEstadoDe(req))}
      puedeReabrir={puedeReabrirRequerimiento(puedeGestionarAprobado(req), nombreEstadoDe(req))}
      nombreEquipo={nombreEquipoDe(req.id_equipo)}
      mostrarSintaxisLista={mostrarSintaxisLista}
      desgloseAbierto={desglosesListaAbiertos.has(req.id)}
      onAlternarDesglose={alternarDesgloseLista}
      mapaTonosLista={mapaTonosLista}
      focoSintaxisLista={focoSintaxisLista}
      onCopiarCodigo={copiarCodigo}
      onCopiarEnunciado={copiarEnunciado}
      onVerLogs={handleViewLogs}
      onInsertarDespues={openInsertModal}
      onEliminar={handleDeleteReq}
      onDecision={handleDecision}
      onReenviar={handleReenviar}
      onAbrirComentarios={abrirComentarios}
      onEditar={openEditModal}
      onMarcarImplementado={handleMarcarImplementado}
      onReabrir={handleReabrirRequerimiento}
    />
  );

  return (
    <div className="space-y-6 animate-in fade-in">
      <PageHeader
        back={
          <Link
            href="/"
            className="inline-flex items-center text-sm font-medium text-ink-subtle hover:text-ink transition-colors group"
          >
            <ChevronLeft
              size={16}
              className="mr-1 group-hover:-translate-x-0.5 transition-transform"
            />
            Proyectos
          </Link>
        }
        title={
          proyecto ? (
            <span className="flex flex-wrap items-center gap-2.5">
              {proyecto.nombre}
              <BotonPista activo={pistaProyecto.visible} onClick={pistaProyecto.alternar} />
              {proyecto.estado_proyecto?.nombre_estado && (
                <span className="px-2.5 py-0.5 rounded-full tracking-normal text-xs font-semibold bg-brand-subtle text-brand-text border border-brand-line">
                  {proyecto.estado_proyecto.nombre_estado}
                </span>
              )}
            </span>
          ) : (
            <span className="block h-8 w-64 max-w-full bg-sunken-strong rounded-ui animate-pulse" />
          )
        }
        description={
          proyecto ? (
            <>
              {(() => {
                const meta = [
                  proyecto.tipos_sistema?.nombre,
                  proyecto.naturaleza_proyecto?.nombre_naturaleza,
                  ...(proyecto.colaboraciones ?? []).map((c) => `Campaña: ${c.nombre}`),
                ].filter((v): v is string => !!v);
                return meta.length > 0 ? (
                  <span className="block text-sm text-ink-subtle mb-1">{meta.join(' · ')}</span>
                ) : null;
              })()}
              <span className="block">{proyecto.descripcion || 'Sin descripción'}</span>
            </>
          ) : undefined
        }
        actions={
          vista === 'requerimientos' && (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
              <button
                onClick={() => setShowExportModal(true)}
                className={btnSecundario}
                title="Exportar requerimientos a PDF, Markdown o Word"
              >
                <Download size={16} />
                Exportar
              </button>
              {esMiembroProyecto && (
                <button onClick={openCreateModal} className={btnPrimario}>
                  <Plus size={16} />
                  Nuevo requerimiento
                </button>
              )}
            </div>
          )
        }
      />

      {/* Secciones del proyecto */}
      {proyecto && proyectoId && (
        <nav
          aria-label="Secciones del proyecto"
          className="flex gap-1 border-b border-line overflow-x-auto overflow-y-hidden custom-scrollbar"
        >
          {[
            {
              id: 'requerimientos' as const,
              nombre: 'Requerimientos',
              cantidad: loading ? null : requerimientos.length,
            },
            { id: 'equipos' as const, nombre: 'Equipos', cantidad: cantidadEquipos },
            { id: 'contexto' as const, nombre: 'Contexto', cantidad: cantidadContexto },
          ].map((p) => {
            const activa = vista === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => irA(proyectoId, p.id)}
                aria-current={activa ? 'page' : undefined}
                className={`px-4 min-h-11 text-base whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                  activa
                    ? 'border-ink text-ink font-semibold'
                    : 'border-transparent text-ink-muted font-medium hover:text-ink'
                }`}
              >
                {p.nombre}
                {p.cantidad !== null && (
                  <span className="ml-2 text-sm tabular-nums text-ink-subtle">{p.cantidad}</span>
                )}
              </button>
            );
          })}
        </nav>
      )}

      {proyecto && vista === 'requerimientos' && (
        <Pista
          visible={pistaProyecto.visible}
          onOcultar={pistaProyecto.ocultar}
          titulo="Cómo funciona un proyecto"
          className="mt-6"
        >
          Aquí viven los requerimientos del sistema. Crea uno con IA o a mano desde{' '}
          <strong className="font-semibold text-ink">Nuevo requerimiento</strong> y descarga la
          especificación con <strong className="font-semibold text-ink">Exportar</strong>. En{' '}
          <strong className="font-semibold text-ink">Equipos</strong> decides quién aprueba, y en{' '}
          <strong className="font-semibold text-ink">Contexto</strong> lo que la IA toma como
          referencia.
        </Pista>
      )}

      {vista === 'equipos' || vista === 'contexto' ? (
        !proyecto ? (
          <div
            role="status"
            aria-label="Cargando"
            className="h-40 bg-sunken rounded-ui animate-pulse"
          />
        ) : vista === 'equipos' ? (
          <EquiposDelProyecto proyecto={proyecto} onCantidad={setCantidadEquipos} />
        ) : (
          <ContextoDelProyecto proyecto={proyecto} onCantidad={setCantidadContexto} />
        )
      ) : (
        <>
          {/* Aviso de solo lectura para no miembros del proyecto */}
          {!loading && !esMiembroProyecto && (
            <div className="bg-warning-subtle border border-warning-line rounded-ui p-3.5 flex items-center gap-2.5 text-xs text-warning">
              <Lock size={15} className="shrink-0" />
              <span>
                Tienes acceso de lectura. Solo los miembros del proyecto pueden registrar o editar
                requerimientos, y quien lo aprueba es el líder del equipo al que pertenece.
              </span>
            </div>
          )}

          <BarraFiltrosRequerimientos
            loading={loading}
            totalRequerimientos={requerimientos.length}
            totalFiltrados={filteredRequerimientos.length}
            pestanasEstado={pestanasEstado}
            filterEstado={filterEstado}
            onSelectEstado={setFilterEstado}
            conteoEstado={conteoEstado}
            searchTerm={searchTerm}
            onSearchChange={setSearchTerm}
            panelFiltrosAbierto={panelFiltrosAbierto}
            onTogglePanelFiltros={() => setPanelFiltrosAbierto((a) => !a)}
            filterTipo={filterTipo}
            onFilterTipoChange={setFilterTipo}
            filterModelo={filterModelo}
            onFilterModeloChange={setFilterModelo}
            filterModulo={filterModulo}
            onFilterModuloChange={setFilterModulo}
            agrupar={agrupar}
            onAgruparChange={setAgrupar}
            orden={orden}
            onOrdenChange={setOrden}
            tiposReq={tiposReq}
            modelos={modelos}
            modulosProyecto={modulosProyecto}
            hayFiltros={hayFiltros}
            filtrosActivos={filtrosActivos}
            onLimpiarFiltros={limpiarFiltros}
            onAbrirAtajos={() => setVerAtajos(true)}
            leyendaLista={leyendaLista}
            mostrarSintaxisLista={mostrarSintaxisLista}
            onCambiarMostrarSintaxis={setMostrarSintaxisLista}
            focoSintaxisLista={focoSintaxisLista}
          />

          {/* Lista de Requerimientos */}
          {loading ? (
            <ListaEsqueleto filas={4} etiqueta="Cargando requerimientos" />
          ) : filteredRequerimientos.length === 0 ? (
            hayFiltros ? (
              <div className="text-center py-20">
                <h3 className="text-lg font-semibold text-ink">Sin resultados</h3>
                <p className="text-base text-ink-muted mt-2 max-w-sm mx-auto">
                  Ningún requerimiento coincide con los filtros seleccionados.
                </p>
                <div className="mt-4 flex justify-center">
                  <button onClick={limpiarFiltros} className={btnSecundario}>
                    Quitar filtros
                  </button>
                </div>
              </div>
            ) : (
              // Proyecto nuevo: se enseña cómo se ve un requerimiento bien escrito y los dos caminos para empezar
              <div className="grid gap-8 lg:grid-cols-[1fr_1.1fr] lg:items-center bg-surface rounded-ui p-6 sm:p-10">
                <div>
                  <h3 className="text-2xl font-semibold tracking-tight text-ink">
                    Todavía no hay requerimientos
                  </h3>
                  <p className="text-base text-ink-muted mt-3 max-w-[48ch]">
                    {esMiembroProyecto
                      ? 'Redacta el primero con un patrón como EARS o describe el sistema y deja que la IA proponga una lista. Cada uno queda pendiente hasta que lo aprueba el líder de su equipo.'
                      : 'Cuando el equipo redacte requerimientos, aparecerán aquí.'}
                  </p>
                  {esMiembroProyecto && (
                    <div className="mt-6 flex flex-wrap gap-2">
                      <button onClick={openCreateModal} className={btnPrimario}>
                        <Plus size={16} />
                        Nuevo requerimiento
                      </button>
                    </div>
                  )}
                </div>
                <EjemploSintaxis className="bg-sunken" />
              </div>
            )
          ) : agrupar === 'ninguno' ? (
            <ul className="bg-surface rounded-ui divide-y divide-canvas">
              {requerimientosOrdenados.map(renderFilaRequerimiento)}
            </ul>
          ) : (
            <div className="space-y-10">
              {gruposRequerimientos.map((grupo) => (
                <section key={grupo.id} aria-labelledby={`req-grupo-${grupo.id}`}>
                  <h2
                    id={`req-grupo-${grupo.id}`}
                    className="text-lg font-semibold text-ink pb-3 mb-4 border-b-2 border-line-strong"
                  >
                    {grupo.nombre}
                    <span className="ml-2 text-sm font-normal text-ink-subtle">
                      {grupo.items.length}
                    </span>
                  </h2>
                  <ul className="bg-surface rounded-ui divide-y divide-canvas">
                    {grupo.items.map(renderFilaRequerimiento)}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </>
      )}

      {/* Modal Redactar / Editar / IA Masiva */}
      <ModalFormRequerimiento
        open={isModalOpen}
        onCerrar={() => setIsModalOpen(false)}
        proyectoId={proyectoId}
        proyecto={proyecto}
        uid={uid}
        esMiembroProyecto={esMiembroProyecto}
        puedeAbrirEditor={puedeAbrirEditor}
        editingReq={editingReq}
        insertarDespuesDe={insertarDespuesDe}
        onActualizarInsertarDespuesDe={setInsertarDespuesDe}
        formData={formData}
        setFormData={setFormData}
        elementosSintaxisForm={elementosSintaxisForm}
        setElementosSintaxisForm={setElementosSintaxisForm}
        moduloModoLibre={moduloModoLibre}
        setModuloModoLibre={setModuloModoLibre}
        aiPrompt={aiPrompt}
        setAiPrompt={setAiPrompt}
        modoMasivo={modoMasivo}
        setModoMasivo={setModoMasivo}
        profundidad={profundidad}
        setProfundidad={setProfundidad}
        alcanceIA={alcanceIA}
        setAlcanceIA={setAlcanceIA}
        estrictez={estrictez}
        setEstrictez={setEstrictez}
        ejemplos={ejemplos}
        setEjemplos={setEjemplos}
        gen={gen}
        apisIA={apisIA}
        requerimientos={requerimientos}
        existentesParaIA={existentesParaIA}
        tiposReq={tiposReq}
        modalidades={modalidades}
        modelos={modelos}
        patrones={patrones}
        equiposProyecto={equiposProyecto}
        modulosProyecto={modulosProyecto}
        archivosContexto={archivosContexto}
        carpetasElegidas={carpetasElegidas}
        setCarpetasElegidas={setCarpetasElegidas}
        nombreUsuario={nombreUsuario}
        nombreEquipoDe={nombreEquipoDe}
        onGuardarClasificacionReciente={(clasif) => {
          ultimaClasificacionRef.current = clasif;
        }}
        onRequerimientosActualizados={() => {
          void fetchRequerimientos();
        }}
        confirmar={confirmar}
      />

      {/* Modal Historial */}
      <ModalHistorialLogs
        open={currentReqForLogs !== null}
        onClose={cerrarHistorial}
        requerimiento={currentReqForLogs}
        logs={selectedReqLogs}
        loading={loadingLogs}
        error={logsError}
        nombreUsuario={nombreUsuario}
        codigoDe={codigoDe}
        puedeRestaurar={
          !!currentReqForLogs && esMiembroProyecto && puedeAbrirEditor(currentReqForLogs)
        }
        restoringLogId={restoringLogId}
        onRestore={handleRestoreVersion}
      />

      {/* Modal de comentarios (KAN-27) */}
      <ModalComentarios
        key={reqComentarios?.id ?? 'comentarios-cerrados'}
        open={reqComentarios !== null}
        onClose={cerrarComentarios}
        requerimiento={reqComentarios}
        comentarios={comentariosVisibles}
        loading={loadingComentarios}
        error={comentariosError}
        uid={uid}
        esCreadorProyecto={esCreadorProyecto}
        puedeComentar={puedeComentar}
        guardando={guardandoComentario}
        codigoDe={codigoDe}
        onPublicar={handlePublicarComentario}
        onEditar={handleEditarComentario}
        onBorrar={handleBorrarComentario}
      />

      <ModalAtajosRequerimientos open={verAtajos} onClose={() => setVerAtajos(false)} />

      {/* Modal Exportar especificación (KAN-28) */}
      <ModalExportarRequerimientos
        open={showExportModal}
        onClose={() => setShowExportModal(false)}
        proyecto={proyecto}
        requerimientos={requerimientos}
        requerimientosOrdenados={requerimientosOrdenados}
        ordenarParaPantalla={ordenarParaPantalla}
        patrones={patrones}
        hayFiltros={hayFiltros}
      />
    </div>
  );
}
