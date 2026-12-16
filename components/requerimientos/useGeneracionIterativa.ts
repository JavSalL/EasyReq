'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AIError,
  continuarGeneracion,
  generateBulkRequirements,
  marcaDesdeCoincidencia,
  runIterativeGeneration,
  type AIErrorCode,
  type AlcanceGeneracion,
  type AreaGeneracion,
  type Estrictez,
  type MarcaDuplicado,
  type OpcionesGeneracion,
  type OrigenIA,
  type PlanGeneracion,
  type PrioridadMoSCoW,
  type ProgresoGeneracion,
  type PropuestaIA,
  type RequerimientoExistente,
  type ResultadoIterativo,
  type VariantePatronIA
} from '@/lib/ai-actions';
import { clasificarDuplicado, IndiceDuplicados } from '@/lib/dedup-requerimientos';
import { huellaContexto, UMBRAL_CONTEXTO_RESUMIDO } from '@/lib/contexto-ia';
import { getResumenContexto, guardarResumenContexto } from '@/lib/services/contexto-service';

/** "completa" recorre áreas por lotes hasta cubrirlo todo; "rapida" es la generación masiva de una sola pasada. */
export type Profundidad = 'completa' | 'rapida';

/** Una propuesta en revisión: lo que propuso la IA más lo que el usuario edita y elige. */
export interface PropuestaRevisable extends Omit<PropuestaIA, 'origen' | 'prioridad' | 'justificacion'> {
  origen?: OrigenIA;
  prioridad?: PrioridadMoSCoW;
  justificacion?: string;
  texto: string;
  elegida: boolean;
}

export type Fase = 'inactivo' | 'planificando' | 'revisando-plan' | 'generando' | 'listo';

/** Un job de generación iterativa en el Worker tiene vigencia de 6 horas. */
const VIGENCIA_JOB_MS = 6 * 60 * 60 * 1000;

// Datos que se guardan en sessionStorage para recuperar la corrida tras recargar la pestaña.
export interface OpcionesGuardadas {
  pattern?: string;
  variantes?: VariantePatronIA[];
  tipo?: string;
  estrictez?: Estrictez;
  ejemplos?: string[];
  contexto?: string;
  alcance: AlcanceGeneracion | 'auto';
  apiKeyId?: string;
}

export interface ResultadoGuardado {
  estado: ResultadoIterativo['estado'] | 'rapida';
  motivo?: string;
  codigoError?: AIErrorCode;
}

export interface EstadoGeneracionGuardada {
  fase: Fase;
  plan: PlanGeneracion | null;
  areasPlan: AreaGeneracion[];
  progreso: ProgresoGeneracion | null;
  propuestas: PropuestaRevisable[] | null;
  resultado: ResultadoGuardado | null;
  userPrompt: string;
  opciones: OpcionesGuardadas;
  creadoEn?: number;
}

// Todas nacen elegidas, también los posibles duplicados: la etiqueta dice de cuál podrían
// serlo y el usuario decide si los quita.
const aRevisable = (p: PropuestaIA): PropuestaRevisable => ({ ...p, texto: p.name, elegida: true });

/**
 * Ordena las propuestas por el orden de las áreas (el recorrido de navegación del mapa) sin
 * alterar el orden dentro de cada área. Los lotes de varias áreas llegan intercalados; así la
 * lista, y la numeración REQ al registrar, siguen el orden del SRS.
 */
export function ordenarPorArea<T extends { area: string }>(lista: T[], ordenAreas: string[]): T[] {
  const posicion = (area: string) => {
    const i = ordenAreas.indexOf(area);
    return i === -1 ? ordenAreas.length : i;
  };
  return lista
    .map((p, i) => ({ p, i }))
    .sort((a, b) => posicion(a.p.area) - posicion(b.p.area) || a.i - b.i)
    .map(x => x.p);
}

/** Añade las propuestas nuevas de un lote a la lista, en el orden de las áreas. */
const agregarPropuestas = (prev: PropuestaRevisable[] | null, nuevas: PropuestaIA[], ordenAreas: string[]) =>
  ordenarPorArea([...(prev ?? []), ...nuevas.map(aRevisable)], ordenAreas);

/** Un parecido por significado se marca igual que uno léxico; la propuesta sigue elegida. */
function marcarDuplicadosSemanticos(
  prev: PropuestaRevisable[] | null,
  marcas: Array<{ clave: string; marca: MarcaDuplicado }>
): PropuestaRevisable[] | null {
  const porClave = new Map(marcas.map(m => [m.clave, m.marca]));
  return prev?.map(p => {
    const marca = porClave.get(p.clave);
    return marca ? { ...p, posibleDuplicado: marca } : p;
  }) ?? null;
}

/**
 * Construye un `ProgresoGeneracion` válido a partir de lo guardado. Si la recarga ocurrió justo al
 * confirmar el mapa (antes del primer `onProgreso`) o si hay áreas en estado `'generando'`,
 * normaliza las áreas no completadas a `'pendiente'` para que la corrida las retome.
 */
function normalizarProgresoParaReanudar(
  plan: PlanGeneracion,
  areasPlan: AreaGeneracion[],
  progresoGuardado: ProgresoGeneracion | null,
  propuestasGuardadas: PropuestaRevisable[] | null
): ProgresoGeneracion {
  const porNombre = new Map((progresoGuardado?.areas ?? []).map(a => [a.nombre, a]));
  const areas = areasPlan.map(a => {
    const prev = porNombre.get(a.nombre);
    if (!prev) {
      return { nombre: a.nombre, estado: 'pendiente' as const, lotes: 0, nuevas: 0, descartadas: 0 };
    }
    const yaCompleta = prev.estado === 'completa';
    return {
      ...prev,
      estado: yaCompleta ? ('completa' as const) : ('pendiente' as const),
      mensaje: yaCompleta ? prev.mensaje : undefined,
      ...(prev.pendiente ? { pendiente: [...prev.pendiente] } : {})
    };
  });
  return {
    fase: 'areas',
    areas,
    total: propuestasGuardadas?.length ?? progresoGuardado?.total ?? 0,
    llamadasRestantes: progresoGuardado?.llamadasRestantes ?? plan.llamadas_restantes ?? 0,
    esperando: undefined
  };
}

export function useGeneracionIterativa(proyectoId: string | null) {
  const [fase, setFase] = useState<Fase>('inactivo');
  const [plan, setPlan] = useState<PlanGeneracion | null>(null);
  const [areasPlan, setAreasPlan] = useState<AreaGeneracion[]>([]);
  const [progreso, setProgreso] = useState<ProgresoGeneracion | null>(null);
  const [propuestas, setPropuestas] = useState<PropuestaRevisable[] | null>(null);
  const [resultado, setResultado] = useState<ResultadoGuardado | null>(null);
  const [patronUsado, setPatronUsado] = useState<string | undefined>(undefined);
  // Datos de la última corrida iniciada: se guardan para poder reanudar tras una recarga sin
  // volver a pedir el plan ni empezar desde cero.
  const promptRef = useRef<string>('');
  const opcionesRef = useRef<OpcionesGuardadas>({ alcance: 'auto' });
  const creadoEnRef = useRef<number>(0);

  const controladorRef = useRef<AbortController | null>(null);
  // La promesa que espera el orquestador mientras el usuario edita el mapa de áreas.
  const resolverPlanRef = useRef<((areas: AreaGeneracion[] | null) => void) | null>(null);
  // Orden de las áreas confirmadas: el de la lista de propuestas.
  const ordenAreasRef = useRef<string[]>([]);

  const CLAVE = proyectoId ? `easyreq:gen:${proyectoId}` : null;

  function leerEstado(clave: string | null): EstadoGeneracionGuardada | null {
    if (!clave || typeof window === 'undefined') return null;
    try {
      const raw = window.sessionStorage.getItem(clave);
      if (raw === null) return null;
      const parsed = JSON.parse(raw) as EstadoGeneracionGuardada;
      const tienePropuestas = (parsed.propuestas?.length ?? 0) > 0;
      const caducado = typeof parsed.creadoEn === 'number' && Date.now() - parsed.creadoEn > VIGENCIA_JOB_MS;
      // Si el job caducó (> 6 h) y no dejó propuestas listas para registrar, se limpia.
      if (caducado && !tienePropuestas) {
        window.sessionStorage.removeItem(clave);
        return null;
      }
      // Si caducó pero había propuestas ya generadas, se conservan en estado 'listo' para poder registrarlas.
      if (caducado && tienePropuestas && parsed.fase !== 'listo') {
        return {
          ...parsed,
          fase: 'listo',
          resultado: {
            estado: 'cancelado',
            motivo: 'El tiempo de la corrida expiró, pero puedes revisar y registrar las propuestas que se alcanzaron a generar.'
          }
        };
      }
      // Una generación rápida ('rapida') que quedó en 'generando' sin propuestas ni plan no tiene job que reanudar.
      if (parsed.fase === 'generando' && !parsed.plan && !tienePropuestas) {
        window.sessionStorage.removeItem(clave);
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  const [claveActual, setClaveActual] = useState(CLAVE);
  const [guardado, setGuardado] = useState<EstadoGeneracionGuardada | null>(() => leerEstado(CLAVE));
  // Vuelve a leer cuando cambia el proyecto (se conoce tras cargar la URL de la pestaña).
  if (CLAVE !== claveActual) {
    setClaveActual(CLAVE);
    setGuardado(leerEstado(CLAVE));
  }

  const ocupado = fase === 'planificando' || fase === 'revisando-plan' || fase === 'generando';
  const tienePropuestasGuardadas = (guardado?.propuestas?.length ?? 0) > 0;
  // Un trabajo fallido sin propuestas no tiene nada útil que restaurar; si ya tenía propuestas, sí se ofrece recuperarlas.
  const hayGuardado =
    !!guardado &&
    (tienePropuestasGuardadas || !(guardado.resultado?.estado === 'error' || guardado.resultado?.estado === 'limite'));

  /**
   * Guarda el estado en curso (o lo limpia) en sessionStorage. Si no hay almacenamiento
   * disponible (o se agota el cupo), la corrida sigue viviendo solo en memoria y la app
   * funciona igual.
   */
  useEffect(() => {
    if (!CLAVE) return;
    const hayEstado = fase !== 'inactivo' && fase !== 'planificando';
    const hayPropuestas = (propuestas ?? []).length > 0;
    // Si el trabajo murió sin propuestas que rescatar, se limpia de sessionStorage.
    const sinNadaUtil = (resultado?.estado === 'error' || resultado?.estado === 'invalido') && !hayPropuestas;
    const payload: EstadoGeneracionGuardada | null = (hayEstado || hayPropuestas) && !sinNadaUtil
      ? {
          fase,
          plan,
          areasPlan,
          progreso,
          propuestas,
          resultado,
          userPrompt: promptRef.current,
          opciones: opcionesRef.current,
          creadoEn: creadoEnRef.current
        }
      : null;
    try {
      if (payload) {
        window.sessionStorage.setItem(CLAVE, JSON.stringify(payload));
      } else if (!guardado) {
        // Solo limpiamos sessionStorage si no hay un estado pendiente de que el usuario decida restaurar o descartar.
        window.sessionStorage.removeItem(CLAVE);
      }
    } catch {
      // Sin almacenamiento disponible: nada que persistir, solo memoria.
    }
  }, [CLAVE, fase, plan, areasPlan, progreso, propuestas, resultado, guardado]);

  const limpiarGuardado = useCallback(() => {
    setGuardado(null);
    if (!CLAVE) return;
    try { window.sessionStorage.removeItem(CLAVE); } catch {}
  }, [CLAVE]);

  /**
   * Aplica lo guardado al estado del hook y devuelve los datos normalizados para reanudar la corrida
   * (prompt, opciones, plan, áreas, progreso y propuestas). Solo se aplica una vez.
   */
  const aplicarGuardado = useCallback((): EstadoGeneracionGuardada | null => {
    const g = guardado;
    if (!g) return null;
    const tienePropuestas = (g.propuestas?.length ?? 0) > 0;
    if ((g.resultado?.estado === 'error' || g.resultado?.estado === 'invalido') && !tienePropuestas) {
      limpiarGuardado();
      return null;
    }

    const areasNormalizadas = g.areasPlan?.length ? g.areasPlan : (g.plan?.areas ?? []);
    const progresoNormalizado =
      g.fase === 'generando' && g.plan
        ? normalizarProgresoParaReanudar(g.plan, areasNormalizadas, g.progreso, g.propuestas)
        : g.progreso;
    const propuestasNormalizadas = g.propuestas ?? (g.fase === 'generando' ? [] : null);

    const estadoNormalizado: EstadoGeneracionGuardada = {
      ...g,
      areasPlan: areasNormalizadas,
      progreso: progresoNormalizado,
      propuestas: propuestasNormalizadas
    };

    setFase(estadoNormalizado.fase);
    setPlan(estadoNormalizado.plan);
    setAreasPlan(estadoNormalizado.areasPlan);
    setProgreso(estadoNormalizado.progreso);
    setPropuestas(estadoNormalizado.propuestas);
    setResultado(estadoNormalizado.resultado);
    setPatronUsado(estadoNormalizado.opciones.pattern);
    ordenAreasRef.current = estadoNormalizado.areasPlan.map(a => a.nombre);
    promptRef.current = estadoNormalizado.userPrompt;
    opcionesRef.current = estadoNormalizado.opciones;
    creadoEnRef.current = estadoNormalizado.creadoEn ?? Date.now();
    setGuardado(null);
    return estadoNormalizado;
  }, [guardado, limpiarGuardado]);

  const iniciar = useCallback(async (
    userPrompt: string,
    opciones: OpcionesGeneracion & { alcance: AlcanceGeneracion | 'auto'; existentes: RequerimientoExistente[] }
  ): Promise<ResultadoIterativo> => {
    limpiarGuardado();
    promptRef.current = userPrompt;
    creadoEnRef.current = Date.now();
    opcionesRef.current = {
      pattern: opciones.pattern, variantes: opciones.variantes, tipo: opciones.tipo, estrictez: opciones.estrictez,
      ejemplos: opciones.ejemplos, contexto: opciones.contexto, alcance: opciones.alcance ?? 'auto',
      apiKeyId: opciones.apiKeyId
    };
    setPatronUsado(opciones.pattern);
    controladorRef.current?.abort();
    const controlador = new AbortController();
    controladorRef.current = controlador;
    setFase('planificando');
    setPlan(null);
    setProgreso(null);
    setPropuestas([]);
    setResultado(null);

    // KAN-43: con un contexto largo, los lotes usan un resumen. Si ya hay uno guardado de este mismo
    // contexto se reutiliza; si no, el plan escribe uno y se guarda para la próxima corrida.
    const contexto = opciones.contexto?.trim() ?? '';
    const huella = contexto.length > UMBRAL_CONTEXTO_RESUMIDO ? huellaContexto(contexto) : null;
    const resumenContexto = huella && proyectoId ? await getResumenContexto(proyectoId, huella) : null;

    const res = await runIterativeGeneration(userPrompt, { ...opciones, resumenContexto: resumenContexto ?? undefined, signal: controlador.signal }, {
      onResumenContexto: resumen => {
        if (!huella || !proyectoId) return;
        guardarResumenContexto(proyectoId, huella, resumen).catch(err => console.warn('No se pudo guardar el resumen del contexto:', err));
      },
      revisarPlan: planIA =>
        new Promise(resolve => {
          setPlan(planIA);
          setAreasPlan(planIA.areas.map(a => ({ ...a })));
          ordenAreasRef.current = planIA.areas.map(a => a.nombre);
          setFase('revisando-plan');
          resolverPlanRef.current = resolve;
        }),
      onProgreso: setProgreso,
      onPropuestas: nuevas => setPropuestas(prev => agregarPropuestas(prev, nuevas, ordenAreasRef.current)),
      onDuplicadosSemanticos: marcas => setPropuestas(prev => marcarDuplicadosSemanticos(prev, marcas))
    });

    resolverPlanRef.current = null;
    if (controladorRef.current === controlador) controladorRef.current = null;
    // Un plan cancelado antes de generar no deja nada que revisar.
    if (res.propuestas.length === 0) {
      setPropuestas(null);
      setFase('inactivo');
    } else {
      setFase('listo');
    }
    setResultado({ estado: res.estado, motivo: res.motivo, codigoError: res.codigoError });
    return res;
  }, [limpiarGuardado, proyectoId]);

  /** Generación masiva de una sola pasada (la de antes), con el mismo filtro de repetidos. */
  const iniciarRapida = useCallback(async (
    userPrompt: string,
    opciones: OpcionesGeneracion & { existentes: RequerimientoExistente[] }
  ) => {
    limpiarGuardado();
    promptRef.current = userPrompt;
    creadoEnRef.current = Date.now();
    opcionesRef.current = { ...opciones, alcance: 'auto' };
    setPatronUsado(opciones.pattern);
    setFase('generando');
    setPlan(null);
    setProgreso(null);
    setPropuestas(null);
    setResultado(null);
    try {
      const r = await generateBulkRequirements(userPrompt, opciones);
      if (!r.valido || r.requerimientos.length === 0) {
        setFase('inactivo');
        setResultado({ estado: 'invalido', motivo: r.motivo || 'La IA no encontró requerimientos que respalden el pedido. Detállalo más o agrega contexto al proyecto.' });
        return { cantidad: 0, motivo: r.motivo };
      }
      const indice = new IndiceDuplicados();
      opciones.existentes.forEach(e => indice.agregar(e.enunciado, e.codigo));
      const lista: PropuestaRevisable[] = [];
      r.requerimientos.forEach((req, i) => {
        const v = clasificarDuplicado(indice, req.name);
        if (v.tipo === 'duplicado') return;
        const clave = `${Date.now()}-${i}`;
        indice.agregar(req.name, `otra propuesta (${req.area ?? 'General'})`, clave);
        lista.push({
          ...req,
          area: req.area ?? 'General',
          clave,
          texto: req.name,
          elegida: true,
          ...(v.tipo === 'posible' ? { posibleDuplicado: marcaDesdeCoincidencia(v.de) } : {})
        });
      });
      setPropuestas(ordenarPorArea(lista, r.areas.map(a => a.nombre)));
      setFase(lista.length ? 'listo' : 'inactivo');
      setResultado({ estado: 'rapida' });
      return { cantidad: lista.length, descartadas: r.requerimientos.length - lista.length, areas: r.areas.length };
    } catch (err) {
      setFase('inactivo');
      const motivo = err instanceof AIError ? err.message : 'No se pudo conectar con el servicio de IA. Inténtalo de nuevo.';
      const codigoError = err instanceof AIError ? err.code : undefined;
      setResultado({ estado: 'error', motivo, codigoError });
      return { cantidad: 0, motivo, codigoError };
    }
  }, [limpiarGuardado]);

  /**
   * Reanuda una corrida interrumpida por recarga desde las áreas que quedaron pendientes,
   * sin pedir otro plan ni gastar otro uso diario (mientras el job siga vigente).
   */
  const continuar = useCallback(async (
    userPrompt: string,
    opciones: OpcionesGeneracion & { alcance: AlcanceGeneracion | 'auto' },
    existentes: RequerimientoExistente[],
    /** Datos restaurados de sessionStorage. Se pasan explícitamente porque el setState de
     *  `aplicarGuardado` aún no se ha reflejado en el estado del hook en este mismo render. */
    datosParaReanudar?: {
      plan: PlanGeneracion;
      areasPlan: AreaGeneracion[];
      progreso: ProgresoGeneracion | null;
      propuestas: PropuestaRevisable[] | null;
    }
  ): Promise<ResultadoIterativo> => {
    const planActual = datosParaReanudar?.plan ?? plan;
    const areasPlanActual = datosParaReanudar?.areasPlan ?? areasPlan;
    const propuestasActual = datosParaReanudar?.propuestas ?? propuestas ?? [];

    if (!planActual || areasPlanActual.length === 0) {
      return { estado: 'error', motivo: 'No hay una corrida guardada para reanudar.', plan: null, propuestas: [] };
    }

    const progresoActual = normalizarProgresoParaReanudar(
      planActual,
      areasPlanActual,
      datosParaReanudar?.progreso ?? progreso,
      propuestasActual
    );

    controladorRef.current?.abort();
    const controlador = new AbortController();
    controladorRef.current = controlador;
    promptRef.current = userPrompt;
    opcionesRef.current = {
      pattern: opciones.pattern, variantes: opciones.variantes, tipo: opciones.tipo, estrictez: opciones.estrictez,
      ejemplos: opciones.ejemplos, contexto: opciones.contexto, alcance: opciones.alcance,
      apiKeyId: opciones.apiKeyId
    };
    setPatronUsado(opciones.pattern);
    ordenAreasRef.current = areasPlanActual.map(a => a.nombre);
    setPlan(planActual);
    setAreasPlan(areasPlanActual);
    setProgreso(progresoActual);
    setPropuestas(propuestasActual);
    setFase('generando');
    setResultado(null);

    try {
      const propuestasIA: PropuestaIA[] = propuestasActual.map(p => ({
        clave: p.clave,
        name: p.texto || p.name,
        area: p.area,
        type_furps: p.type_furps,
        ai_evaluation: p.ai_evaluation,
        ai_observations: p.ai_observations,
        elementos_sintaxis: p.elementos_sintaxis,
        variante: p.variante,
        origen: p.origen ?? 'explicito',
        prioridad: p.prioridad ?? 'Must',
        justificacion: p.justificacion ?? '',
        cifras_sin_respaldo: p.cifras_sin_respaldo,
        posibleDuplicado: p.posibleDuplicado
      }));
      const res = await continuarGeneracion(
        userPrompt,
        { ...opciones, alcance: opciones.alcance, existentes, signal: controlador.signal },
        {
          revisarPlan: async () => areasPlanActual,
          onProgreso: setProgreso,
          onPropuestas: nuevas => setPropuestas(prev => agregarPropuestas(prev, nuevas, ordenAreasRef.current)),
          onDuplicadosSemanticos: marcas => setPropuestas(prev => marcarDuplicadosSemanticos(prev, marcas))
        },
        planActual, areasPlanActual, progresoActual, propuestasIA
      );
      resolverPlanRef.current = null;
      if (controladorRef.current === controlador) controladorRef.current = null;
      if (res.codigoError === 'JOB_INVALID' && res.propuestas.length === 0) {
        limpiarGuardado();
      }
      setResultado({ estado: res.estado, motivo: res.motivo, codigoError: res.codigoError });
      if (res.propuestas.length === 0) {
        setPropuestas(null);
        setFase('inactivo');
      } else {
        setFase('listo');
      }
      return res;
    } catch (err) {
      if (controladorRef.current === controlador) controladorRef.current = null;
      const tienePropuestas = propuestasActual.length > 0;
      setFase(tienePropuestas ? 'listo' : 'inactivo');
      if (!tienePropuestas) setPropuestas(null);
      const motivo = err instanceof AIError ? err.message : 'No se pudo reanudar la generación. Inténtalo de nuevo.';
      const codigoError = err instanceof AIError ? err.code : undefined;
      setResultado({ estado: 'error', motivo, codigoError });
      return { estado: 'error', motivo, codigoError, plan: planActual, propuestas: [] };
    }
  }, [plan, areasPlan, progreso, propuestas, limpiarGuardado]);

  /**
   * Reanuda una corrida detenida o con fallo de API/cuota usando la API indicada (conservando
   * las propuestas ya generadas y el avance por áreas).
   */
  const reanudarConApi = useCallback(async (
    existentes: RequerimientoExistente[] = [],
    apiKeyId?: string
  ): Promise<ResultadoIterativo> => {
    const opcionesReanudar = {
      ...opcionesRef.current,
      apiKeyId: apiKeyId ?? opcionesRef.current.apiKeyId,
    };
    return continuar(promptRef.current, opcionesReanudar, existentes);
  }, [continuar]);

  const confirmarPlan = useCallback((existentesParaReanudar?: RequerimientoExistente[], apiKeyId?: string) => {
    const areas = areasPlan
      .map(a => ({ ...a, nombre: a.nombre.trim(), enfoque: a.enfoque.trim() }))
      .filter(a => a.nombre);
    // Dos áreas con el mismo nombre se pisarían los generados: se queda la primera.
    const unicas = areas.filter((a, i) => areas.findIndex(b => b.nombre.toLowerCase() === a.nombre.toLowerCase()) === i);
    if (unicas.length === 0) return false;
    ordenAreasRef.current = unicas.map(a => a.nombre);
    if (apiKeyId !== undefined) {
      opcionesRef.current = { ...opcionesRef.current, apiKeyId };
    }
    setAreasPlan(unicas);
    setFase('generando');
    if (resolverPlanRef.current) {
      resolverPlanRef.current(unicas);
      resolverPlanRef.current = null;
    } else if (plan) {
      // Si se restauró desde sessionStorage mientras estaba en 'revisando-plan', no hay promesa viva
      // de `iniciar`: se arranca directamente `continuar` con el job_id del plan guardado.
      void continuar(promptRef.current, opcionesRef.current, existentesParaReanudar ?? [], {
        plan,
        areasPlan: unicas,
        progreso: normalizarProgresoParaReanudar(plan, unicas, progreso, propuestas),
        propuestas: propuestas ?? []
      });
    }
    return true;
  }, [areasPlan, plan, progreso, propuestas, continuar]);

  const cancelarPlan = useCallback(() => {
    if (resolverPlanRef.current) {
      resolverPlanRef.current(null);
      resolverPlanRef.current = null;
    } else {
      limpiarGuardado();
      setFase('inactivo');
      setPlan(null);
      setProgreso(null);
      setPropuestas(null);
      setResultado(null);
      setPatronUsado(undefined);
    }
  }, [limpiarGuardado]);

  /** Detiene la corrida; lo generado hasta aquí se conserva para revisarlo. */
  const detener = useCallback(() => {
    controladorRef.current?.abort();
    resolverPlanRef.current?.(null);
    resolverPlanRef.current = null;
  }, []);

  const reiniciar = useCallback(() => {
    controladorRef.current?.abort();
    resolverPlanRef.current?.(null);
    resolverPlanRef.current = null;
    limpiarGuardado();
    setFase('inactivo');
    setPlan(null);
    setProgreso(null);
    setPropuestas(null);
    setResultado(null);
    setPatronUsado(undefined);
  }, [limpiarGuardado]);

  /** Quita de la revisión las propuestas ya registradas. */
  const quitar = useCallback((claves: Set<string>) => {
    setPropuestas(prev => {
      const quedan = (prev ?? []).filter(p => !claves.has(p.clave));
      return quedan.length ? quedan : null;
    });
  }, []);

  // Una corrida en marcha se cancela si el componente que la usa desaparece.
  useEffect(() => () => controladorRef.current?.abort(), []);

  return {
    fase, ocupado, plan, areasPlan, setAreasPlan, progreso, propuestas, setPropuestas, resultado,
    patronUsado,
    guardado, hayGuardado, aplicarGuardado, limpiarGuardado,
    iniciar, iniciarRapida, continuar, reanudarConApi, confirmarPlan, cancelarPlan, detener, reiniciar, quitar
  };
}

export type GeneracionIterativa = ReturnType<typeof useGeneracionIterativa>;
