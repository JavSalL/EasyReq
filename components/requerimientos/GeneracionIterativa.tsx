'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleDashed, Loader2, Map as MapaIcono, Play, Plus, Search, SlidersHorizontal, Square, X, XCircle
} from 'lucide-react';
import type {
  AIErrorCode,
  OrigenIA,
  PrioridadMoSCoW,
  PropuestaIA,
  RequerimientoExistente,
} from '@/lib/ai-actions';
import {
  aplicarSeleccion,
  contarSeleccionadas,
  esSeleccionable,
  estadoSeleccion,
  todasSeleccionadas
} from '@/lib/seleccion-propuestas';
import { construirLeyendaSintaxis } from '@/lib/sintaxis-requerimiento';
import {
  BarraSintaxis,
  BotonDesgloseSintaxis,
  DesgloseSintaxis,
  useFocoSintaxis
} from '@/components/requerimientos/SintaxisRequerimiento';
import { useEstadoSesion } from '@/lib/use-estado-sesion';
import { useAtajos } from '@/lib/use-atajos';
import { btnPrimario, btnSecundario, btnSecundarioCompacto, btnIconoPeligro, campo } from '@/components/ui/estilos';
import type {
  Fase,
  GeneracionIterativa,
  PropuestaRevisable,
} from './useGeneracionIterativa';
import {
  areaDeEtiqueta,
  CampoEnunciadoPropuesta,
  etiquetaChip,
  justificacionUtil,
  MarcaPosibleDuplicado,
  NOMBRES_FURPS,
} from './ControlesPropuestaIA';

export * from './useGeneracionIterativa';

const selectChico = 'px-2 min-h-8 text-xs border border-line-strong rounded-ui bg-surface text-ink focus:outline-none focus:border-brand-text';

// ==========================================
// PANEL DE GENERACIÓN ITERATIVA DE REQUERIMIENTOS (KAN-40 / KAN-42)
// ==========================================

interface FiltrosPropuestas {
  q: string;
  origen: 'todos' | OrigenIA;
  prioridad: 'todas' | PrioridadMoSCoW;
  furps: 'todos' | PropuestaIA['type_furps'];
  duplicados: 'todos' | 'ocultar' | 'solo';
}

const FILTROS_VACIOS: FiltrosPropuestas = { q: '', origen: 'todos', prioridad: 'todas', furps: 'todos', duplicados: 'todos' };

const CODIGOS_ERROR_API_RECUPERABLES = new Set<AIErrorCode>([
  'NO_API_KEY',
  'KEY_NOT_FOUND',
  'KEY_INVALID',
  'KEY_RATE_LIMITED',
  'KEY_QUOTA_EXCEEDED',
  'MODEL_NOT_FOUND',
]);

interface PanelProps {
  gen: GeneracionIterativa;
  /** Nombre del tipo del catálogo con el que se registrará cada propuesta. */
  nombreTipo: (p: PropuestaRevisable) => string;
  /** Requerimientos existentes del proyecto (para reanudar desde un mapa restaurado). */
  existentes?: RequerimientoExistente[];
  /** Identificador de la API BYOK actualmente elegida para confirmar mapa o reanudar. */
  apiKeyId?: string;
  /** Mientras se registran, nada se puede editar. */
  bloqueado?: boolean;
}

export default function PanelGeneracionIterativa({ gen, nombreTipo, existentes, apiKeyId, bloqueado }: PanelProps) {
  const { fase, plan, areasPlan, setAreasPlan, progreso, propuestas, setPropuestas, resultado, patronUsado } = gen;
  const [filtros, setFiltros] = useState<FiltrosPropuestas>(FILTROS_VACIOS);
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  const [mostrarSintaxis, setMostrarSintaxis] = useEstadoSesion('easyreq:sintaxis:visible', true);
  const focoSintaxis = useFocoSintaxis();
  const [desglosesAbiertos, setDesglosesAbiertos] = useState<Set<string>>(() => new Set());
  // Revisión una por una: una propuesta a la vez, con seleccionar o descartar y paso a la siguiente
  const [modoRevision, setModoRevision] = useEstadoSesion<'una' | 'lista'>('easyreq:gen:modo-revision', 'una');
  const [indiceActual, setIndiceActual] = useState(0);
  const [revisadas, setRevisadas] = useState<ReadonlySet<string>>(() => new Set());

  const alternarDesglose = useCallback((clave: string) => {
    setDesglosesAbiertos(prev => {
      const copia = new Set(prev);
      if (copia.has(clave)) copia.delete(clave);
      else copia.add(clave);
      return copia;
    });
  }, []);

  const { items: leyendaSintaxis, mapaTonos: mapaTonosSintaxis } = useMemo(
    () => construirLeyendaSintaxis((propuestas ?? []).map(p => p.elementos_sintaxis), patronUsado),
    [propuestas, patronUsado]
  );

  const contenedorRef = useRef<HTMLDivElement>(null);
  const seccionPlanificandoRef = useRef<HTMLElement>(null);
  const seccionMapaRef = useRef<HTMLElement>(null);
  const seccionProgresoRef = useRef<HTMLElement>(null);
  const seccionCargandoRapidaRef = useRef<HTMLElement>(null);

  const scrollHacia = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const scroll = () => {
      if (typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
    requestAnimationFrame(scroll);
    const timer = setTimeout(scroll, 100);
    return () => clearTimeout(timer);
  }, []);

  const faseAnteriorRef = useRef<Fase>(fase);
  useEffect(() => {
    const previa = faseAnteriorRef.current;
    faseAnteriorRef.current = fase;

    if (fase === 'planificando') {
      scrollHacia(seccionPlanificandoRef.current ?? contenedorRef.current);
    } else if (fase === 'revisando-plan') {
      scrollHacia(seccionMapaRef.current ?? contenedorRef.current);
    } else if (fase === 'generando' && previa !== 'generando') {
      scrollHacia(seccionProgresoRef.current ?? seccionCargandoRapidaRef.current ?? contenedorRef.current);
    }
  }, [fase, scrollHacia]);

  const visibles = useMemo(() => {
    const q = filtros.q.trim().toLowerCase();
    return (propuestas ?? []).filter(p =>
      (!q || p.texto.toLowerCase().includes(q) || p.area.toLowerCase().includes(q)) &&
      (filtros.origen === 'todos' || p.origen === filtros.origen) &&
      (filtros.prioridad === 'todas' || p.prioridad === filtros.prioridad) &&
      (filtros.furps === 'todos' || p.type_furps === filtros.furps) &&
      (filtros.duplicados === 'todos' || (filtros.duplicados === 'solo') === !!p.posibleDuplicado)
    );
  }, [propuestas, filtros]);

  // Agrupadas por área, en el orden del mapa (y al final las que la cobertura puso en otras).
  const grupos = useMemo(() => {
    const orden = progreso?.areas.map(a => a.nombre) ?? areasPlan.map(a => a.nombre);
    const mapa = new Map<string, PropuestaRevisable[]>();
    for (const p of visibles) mapa.set(p.area, [...(mapa.get(p.area) ?? []), p]);
    return [...mapa.entries()].sort(([a], [b]) => {
      const ia = orden.indexOf(a);
      const ib = orden.indexOf(b);
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    });
  }, [visibles, progreso, areasPlan]);

  /** Mueve un área del mapa una posición arriba (-1) o abajo (+1). */
  const moverArea = (i: number, paso: -1 | 1) =>
    setAreasPlan(prev => {
      const j = i + paso;
      if (j < 0 || j >= prev.length) return prev;
      const copia = [...prev];
      [copia[i], copia[j]] = [copia[j], copia[i]];
      return copia;
    });

  const actualizar = (clave: string, cambio: Partial<PropuestaRevisable>) =>
    setPropuestas(prev => prev?.map(p => {
      if (p.clave !== clave) return p;
      const siguiente = { ...p, ...cambio };
      // Una propuesta sin texto no se puede registrar; si el usuario borra el
      // enunciado de una que estaba elegida, deja de estarlo.
      return esSeleccionable(siguiente) ? siguiente : { ...siguiente, elegida: false };
    }) ?? null);

  /** Elige o quita de una vez un conjunto de propuestas. */
  const elegirVarias = (claves: Iterable<string>, elegida: boolean) => {
    setPropuestas(prev => prev ? aplicarSeleccion(prev, claves, elegida) : null);
  };

  // KAN-49: número visible de cada propuesta (su posición en la lista completa) para que la marca
  // de posible duplicado diga cuál es la otra, y acceso por clave para desmarcarla desde ahí.
  const { numeroDe, porClave } = useMemo(() => {
    const lista = propuestas ?? [];
    return {
      numeroDe: new Map(lista.map((p, i) => [p.clave, i + 1])),
      porClave: new Map(lista.map(p => [p.clave, p]))
    };
  }, [propuestas]);
  const [resaltada, setResaltada] = useState<string | null>(null);

  /** Lleva la vista a una propuesta (quitando los filtros si la ocultan) y la resalta un momento. */
  const verPropuesta = (clave: string) => {
    if (!visibles.some(p => p.clave === clave)) setFiltros(FILTROS_VACIOS);
    setResaltada(clave);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.getElementById(`propuesta-${clave}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));
    setTimeout(() => setResaltada(actual => (actual === clave ? null : actual)), 2500);
  };

  // El estado de selección vive en cada propuesta, así que los filtros y los
  // cambios de área no lo tocan. `propuestasPorArea` sirve para que el checkbox
  // de un área seleccione también lo que los filtros ocultan.
  const propuestasPorArea = useMemo(() => {
    const mapa = new Map<string, PropuestaRevisable[]>();
    for (const p of propuestas ?? []) {
      mapa.set(p.area, [...(mapa.get(p.area) ?? []), p]);
    }
    return mapa;
  }, [propuestas]);

  const seleccionables = useMemo(() => (propuestas ?? []).filter(esSeleccionable), [propuestas]);
  const visiblesSeleccionables = useMemo(() => visibles.filter(esSeleccionable), [visibles]);
  const hayFiltros = JSON.stringify(filtros) !== JSON.stringify(FILTROS_VACIOS);
  // Filtros del panel (sin contar la búsqueda, que ya se ve en su campo)
  const cantidadFiltros = (['origen', 'prioridad', 'furps', 'duplicados'] as const)
    .filter(k => filtros[k] !== FILTROS_VACIOS[k]).length;
  const total = propuestas?.length ?? 0;
  const elegidas = contarSeleccionadas(seleccionables);
  const todasElegidas = todasSeleccionadas(seleccionables);
  const todasVisiblesElegidas = todasSeleccionadas(visiblesSeleccionables);
  const hayPropuestas = !!propuestas?.length;

  // Cómo terminó la última corrida, si hay algo que contar además de las propuestas.
  const aviso = !resultado || fase === 'generando' || fase === 'revisando-plan'
    ? null
    : resultado.estado === 'cancelado' && hayPropuestas
      ? (resultado.motivo || 'Detuviste la generación: puedes revisar y registrar lo que se alcanzó a generar.')
      : resultado.estado === 'limite'
        ? 'Se alcanzó el tope de esta generación. Revisa lo generado; si falta algo, inicia otra con un pedido más concreto.'
        : resultado.estado === 'error' && resultado.motivo
          ? hayPropuestas ? `${resultado.motivo} Se conserva lo generado hasta el fallo.` : resultado.motivo
          : null;

  /** Número, tipo, prioridad, avisos, desglose y duplicado de una propuesta (lista y vista una por una). */
  const detallesPropuesta = (p: PropuestaRevisable) => (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-semibold text-ink-subtle tabular-nums" title="Número de la propuesta en la lista">
          n.º {numeroDe.get(p.clave)}
        </span>
        <span className={`${etiquetaChip} bg-sunken text-ink-muted border-line`}>{nombreTipo(p)}</span>
        {p.prioridad && (
          <span className={`${etiquetaChip} bg-surface text-ink-muted border-line`} title="Prioridad MoSCoW propuesta">
            {p.prioridad === 'Wont' ? "Won't" : p.prioridad}
          </span>
        )}
        {p.origen === 'inferido' && (
          <span className={`${etiquetaChip} bg-brand-subtle text-brand-text border-brand-line`} title="La IA lo dedujo: el pedido y el contexto no lo dicen">
            Inferido
          </span>
        )}
        {p.cifras_sin_respaldo?.length ? (
          <span className={`${etiquetaChip} bg-danger-subtle text-danger border-danger-line`} title="Estas cifras no aparecen en el pedido ni en el contexto">
            <AlertTriangle size={10} aria-hidden />
            Revisa: {p.cifras_sin_respaldo.join(', ')}
          </span>
        ) : null}
        {p.elementos_sintaxis?.length ? (
          <BotonDesgloseSintaxis
            abierto={desglosesAbiertos.has(p.clave)}
            onAlternar={() => alternarDesglose(p.clave)}
            cantidad={p.elementos_sintaxis.length}
          />
        ) : null}
      </div>
      {desglosesAbiertos.has(p.clave) && p.elementos_sintaxis?.length ? (
        <DesgloseSintaxis
          texto={p.texto}
          elementos={p.elementos_sintaxis}
          patron={patronUsado}
          mapaTonos={mapaTonosSintaxis}
        />
      ) : null}
      {p.posibleDuplicado && (() => {
        // Las marcas guardadas antes de KAN-49 no traen la clave: se busca la otra por su texto.
        const marca = p.posibleDuplicado;
        const otra = marca.clave
          ? porClave.get(marca.clave)
          : areaDeEtiqueta(marca.etiqueta)
            ? propuestas?.find(x => x.clave !== p.clave && (x.name === marca.texto || x.texto === marca.texto))
            : undefined;
        return (
          <MarcaPosibleDuplicado
            marca={p.posibleDuplicado}
            propia={p}
            otra={otra}
            numeroOtra={otra ? numeroDe.get(otra.clave) : undefined}
            bloqueado={bloqueado}
            onAlternar={(clave, elegida) => actualizar(clave, { elegida })}
            onVerOtra={verPropuesta}
          />
        );
      })()}
      {justificacionUtil(p.justificacion) && <p className="text-xs text-ink-subtle leading-snug">{p.justificacion}</p>}
    </>
  );

  // Vista una por una: recorre las propuestas visibles (respeta filtros y búsqueda)
  const indiceSeguro = Math.min(indiceActual, Math.max(0, visibles.length - 1));
  const actual = visibles[indiceSeguro];
  const revisadasVisibles = visibles.filter(p => revisadas.has(p.clave)).length;
  const terminoRevision = visibles.length > 0 && revisadasVisibles === visibles.length;

  /** Decide la propuesta actual y pasa a la siguiente que falte revisar. */
  const decidir = (p: PropuestaRevisable, elegida: boolean) => {
    if (bloqueado || (elegida && !esSeleccionable(p))) return;
    actualizar(p.clave, { elegida });
    const nuevas = new Set(revisadas).add(p.clave);
    setRevisadas(nuevas);
    const desde = visibles.indexOf(p);
    const orden = [...visibles.slice(desde + 1), ...visibles.slice(0, desde)];
    const siguiente = orden.find(x => !nuevas.has(x.clave));
    if (siguiente) setIndiceActual(visibles.indexOf(siguiente));
  };

  // Atajos de la vista una por una (dentro del formulario, que es un diálogo)
  useAtajos(
    {
      s: () => { if (actual) decidir(actual, true); },
      x: () => { if (actual) decidir(actual, false); },
      arrowleft: () => setIndiceActual(Math.max(0, indiceSeguro - 1)),
      arrowright: () => setIndiceActual(Math.min(visibles.length - 1, indiceSeguro + 1)),
    },
    { activo: modoRevision === 'una' && !!actual && !bloqueado, dentroDeDialogo: true }
  );

  return (
    <div ref={contenedorRef} className="space-y-4 scroll-mt-4">
      {/* Paso 0: armando el plan */}
      {fase === 'planificando' && (
        <section
          ref={seccionPlanificandoRef}
          aria-labelledby="gen-planificando-titulo"
          aria-live="polite"
          className="rounded-ui border border-brand-line bg-brand-subtle/40 p-4 space-y-2 animate-in fade-in scroll-mt-4"
        >
          <div className="flex items-center gap-2.5">
            <Loader2 size={16} className="animate-spin text-brand-text shrink-0" aria-hidden />
            <h3 id="gen-planificando-titulo" className="text-sm font-semibold text-ink">
              Armando el mapa de áreas...
            </h3>
          </div>
          <p className="text-xs text-ink-muted">
            Analizando el pedido y el contexto para estructurar la generación por áreas funcionales. En unos segundos podrás revisar y ajustar el mapa.
          </p>
        </section>
      )}

      {/* Generación rápida cargando */}
      {fase === 'generando' && !progreso && (!propuestas || propuestas.length === 0) && (
        <section
          ref={seccionCargandoRapidaRef}
          aria-labelledby="gen-rapida-cargando"
          aria-live="polite"
          className="rounded-ui border border-brand-line bg-brand-subtle/40 p-4 space-y-2 animate-in fade-in scroll-mt-4"
        >
          <div className="flex items-center gap-2.5">
            <Loader2 size={16} className="animate-spin text-brand-text shrink-0" aria-hidden />
            <h3 id="gen-rapida-cargando" className="text-sm font-semibold text-ink">
              Generando requerimientos...
            </h3>
          </div>
          <p className="text-xs text-ink-muted">
            Analizando el sistema y redactando las propuestas de requerimientos.
          </p>
        </section>
      )}

      {/* Paso 1: mapa de áreas editable */}
      {fase === 'revisando-plan' && plan && (
        <section
          ref={seccionMapaRef}
          id="gen-mapa"
          aria-labelledby="gen-mapa-titulo"
          className="rounded-ui border border-brand-line bg-brand-subtle/40 p-4 space-y-3 animate-in fade-in scroll-mt-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 id="gen-mapa-titulo" className="text-sm font-semibold text-ink flex items-center gap-1.5">
                <MapaIcono size={15} aria-hidden className="text-brand-text" />
                Mapa de áreas ({plan.alcance === 'sistema' ? 'sistema completo' : 'un módulo'})
              </h3>
              <p className="text-xs text-ink-muted mt-0.5">
                Están en el orden en que se recorre el sistema. Reordénalas, quítalas, agrégalas o renómbralas antes de generar: ese orden es el de la lista y el de la numeración.
              </p>
            </div>
          </div>
          <ul className="space-y-2">
            {areasPlan.map((a, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-2.5 w-5 shrink-0 text-right text-xs font-semibold text-ink-subtle tabular-nums">{i + 1}.</span>
                <div className="flex-1 grid grid-cols-1 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
                  <input
                    value={a.nombre}
                    maxLength={120}
                    onChange={e => setAreasPlan(prev => prev.map((x, j) => (j === i ? { ...x, nombre: e.target.value } : x)))}
                    aria-label={`Nombre del área ${i + 1}`}
                    className={`${campo} text-sm font-medium`}
                  />
                  <input
                    value={a.enfoque}
                    maxLength={300}
                    placeholder="Qué debe cubrir (opcional)"
                    onChange={e => setAreasPlan(prev => prev.map((x, j) => (j === i ? { ...x, enfoque: e.target.value } : x)))}
                    aria-label={`Enfoque del área ${i + 1}`}
                    className={`${campo} text-sm`}
                  />
                </div>
                {a.transversal && (
                  <span className={`${etiquetaChip} mt-2.5 bg-sunken text-ink-muted border-line`} title="Área de calidad que atraviesa todo el sistema">
                    Calidad
                  </span>
                )}
                <div className="flex flex-col shrink-0">
                  <button
                    type="button"
                    onClick={() => moverArea(i, -1)}
                    disabled={i === 0}
                    aria-label={`Subir el área ${a.nombre || i + 1}`}
                    title="Subir"
                    className="inline-flex items-center justify-center size-5 rounded-ui text-ink-subtle hover:text-ink hover:bg-sunken cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                  >
                    <ChevronUp size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => moverArea(i, 1)}
                    disabled={i === areasPlan.length - 1}
                    aria-label={`Bajar el área ${a.nombre || i + 1}`}
                    title="Bajar"
                    className="inline-flex items-center justify-center size-5 rounded-ui text-ink-subtle hover:text-ink hover:bg-sunken cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                  >
                    <ChevronDown size={14} />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setAreasPlan(prev => prev.filter((_, j) => j !== i))}
                  aria-label={`Quitar el área ${a.nombre || i + 1}`}
                  className={`${btnIconoPeligro} mt-0.5 shrink-0`}
                >
                  <X size={15} />
                </button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setAreasPlan(prev => [...prev, { nombre: '', enfoque: '', transversal: false }])}
              disabled={areasPlan.length >= 25}
              className="inline-flex items-center gap-1 text-xs font-semibold text-brand-text hover:underline cursor-pointer disabled:opacity-50"
            >
              <Plus size={13} aria-hidden />
              Agregar área
            </button>
            <div className="flex items-center gap-2">
              <button type="button" onClick={gen.cancelarPlan} className={btnSecundario}>Cancelar</button>
              <button
                type="button"
                onClick={() => gen.confirmarPlan(existentes, apiKeyId)}
                disabled={!areasPlan.some(a => a.nombre.trim()) || !apiKeyId}
                className={btnPrimario}
              >
                Generar {areasPlan.filter(a => a.nombre.trim()).length} áreas
              </button>
            </div>
          </div>
          <p className="text-xs text-ink-subtle">
            Cada llamada usa los tokens de la API seleccionada. Puedes detener la generación cuando quieras y conservar lo generado.
          </p>
        </section>
      )}

      {/* Paso 2: progreso por área */}
      {(fase === 'generando' || fase === 'listo') && progreso && progreso.areas.length > 0 && (
        <section
          ref={seccionProgresoRef}
          id="gen-progreso"
          aria-labelledby="gen-progreso-titulo"
          className="rounded-ui border border-line p-3 space-y-2 animate-in fade-in scroll-mt-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 id="gen-progreso-titulo" className="text-sm font-semibold text-ink">
              {fase === 'generando'
                ? progreso.fase === 'cobertura'
                  ? 'Revisando que no falte nada...'
                  : progreso.fase === 'duplicados' ? 'Buscando duplicados por significado...' : 'Generando por áreas...'
                : 'Generación terminada'}
              <span className="font-normal text-ink-subtle"> · {progreso.total} propuestas</span>
            </h3>
            {fase === 'generando' && (
              <button type="button" onClick={gen.detener} className={`${btnSecundario} min-h-8 px-3 text-xs`}>
                <Square size={12} aria-hidden />
                Detener
              </button>
            )}
          </div>
          {progreso.esperando ? (
            <p className="text-xs text-warning" role="status">
              En cola, continúa en {progreso.esperando} s.
            </p>
          ) : null}
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs">
            {progreso.areas.map(a => (
              <li key={a.nombre} className="flex items-center gap-2 min-w-0" title={a.mensaje}>
                {a.estado === 'generando' ? (
                  <Loader2 size={13} className="animate-spin text-brand-text shrink-0" aria-label="Generando" />
                ) : a.estado === 'completa' ? (
                  <Check size={13} className="text-success shrink-0" aria-label="Completa" />
                ) : a.estado === 'error' ? (
                  <XCircle size={13} className="text-danger shrink-0" aria-label="Con error" />
                ) : a.estado === 'detenida' ? (
                  <Square size={11} className="text-ink-subtle shrink-0" aria-label="Detenida" />
                ) : (
                  <CircleDashed size={13} className="text-ink-subtle shrink-0" aria-label="En espera" />
                )}
                <span className="truncate text-ink">{a.nombre}</span>
                <span className="ml-auto shrink-0 text-ink-subtle tabular-nums">
                  {a.nuevas}{a.descartadas ? ` · ${a.descartadas} repetidas` : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {aviso && (
        <div className="rounded-ui border border-warning-line bg-warning-subtle/40 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink" role="status">
          <p className="flex items-start gap-2 min-w-0">
            <AlertTriangle size={14} className="text-warning shrink-0 mt-0.5" aria-hidden />
            <span>{aviso}</span>
          </p>
          {plan &&
            resultado?.estado === 'error' &&
            resultado.codigoError &&
            CODIGOS_ERROR_API_RECUPERABLES.has(resultado.codigoError) && (
              <button
                type="button"
                onClick={() => void gen.reanudarConApi(existentes, apiKeyId)}
                disabled={bloqueado || !apiKeyId}
                className={`${btnSecundarioCompacto} shrink-0`}
                title={!apiKeyId ? 'Elige primero una API de IA arriba' : 'Continuar desde donde se detuvo usando la API seleccionada'}
              >
                <Play size={12} aria-hidden />
                Reanudar con la API seleccionada
              </button>
            )}
        </div>
      )}

      {/* Paso 3: revisión de las propuestas */}
      {propuestas && propuestas.length > 0 && (
        <section aria-labelledby="gen-propuestas" className="space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 id="gen-propuestas" className="text-sm font-semibold text-ink">
                Propuestas de la IA{' '}
                <span className="font-normal text-ink-subtle">
                  ({total} {total === 1 ? 'propuesta' : 'propuestas'})
                </span>
              </h3>
              <p className="text-xs text-ink-muted mt-0.5">
                Revisa y elige las que se registrarán. La selección se conserva al cambiar de filtro.
              </p>
            </div>
            <p
              role="status"
              aria-live="polite"
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                elegidas > 0
                  ? 'border-brand-line bg-brand-subtle text-brand-text'
                  : 'border-line bg-surface text-ink-muted'
              }`}
            >
              <Check size={13} aria-hidden />
              {elegidas} de {total} {total === 1 ? 'seleccionada' : 'seleccionadas'}
            </p>
          </div>

          <div
            role="group"
            aria-label="Selección de propuestas"
            className="flex flex-wrap items-center gap-2"
          >
            <button
              type="button"
              onClick={() => elegirVarias(seleccionables.map(p => p.clave), true)}
              disabled={bloqueado || seleccionables.length === 0 || todasElegidas}
              className={btnSecundarioCompacto}
              title="Marca todas las propuestas, también las que ocultan los filtros. Se registran con el botón de abajo."
            >
              <Check size={14} aria-hidden />
              Seleccionar todas
            </button>
            <button
              type="button"
              onClick={() => elegirVarias((propuestas ?? []).map(p => p.clave), false)}
              disabled={bloqueado || elegidas === 0}
              className={btnSecundarioCompacto}
              title="Desmarca todos los requerimientos seleccionados."
            >
              <X size={14} aria-hidden />
              Quitar selección
            </button>
            {hayFiltros && (
              <button
                type="button"
                onClick={() => elegirVarias(visiblesSeleccionables.map(p => p.clave), true)}
                disabled={bloqueado || visiblesSeleccionables.length === 0 || todasVisiblesElegidas}
                className={btnSecundarioCompacto}
                title={`Selecciona solo los ${visiblesSeleccionables.length} requerimientos visibles con los filtros actuales.`}
              >
                <Search size={14} aria-hidden />
                Seleccionar filtrados ({visiblesSeleccionables.length})
              </button>
            )}
          </div>

          {/* Filtros: buscador y un botón en una fila; los desplegables se abren bajo demanda */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-subtle" aria-hidden />
                <input
                  value={filtros.q}
                  onChange={e => setFiltros(f => ({ ...f, q: e.target.value }))}
                  // Enter en el buscador no debe enviar el formulario ni abrir el registro.
                  onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
                  placeholder="Buscar en las propuestas"
                  aria-label="Buscar en las propuestas"
                  className={`${selectChico} w-full pl-7`}
                />
              </div>
              <button
                type="button"
                onClick={() => setFiltrosAbiertos(a => !a)}
                aria-expanded={filtrosAbiertos}
                aria-controls="panel-filtros-propuestas"
                className={`${btnSecundarioCompacto} shrink-0`}
              >
                <SlidersHorizontal size={14} aria-hidden />
                Filtros
                {cantidadFiltros > 0 && (
                  <span className="min-w-4 h-4 px-1 rounded-full bg-brand-solid text-on-solid text-[10px] font-bold leading-4 tabular-nums">
                    {cantidadFiltros}
                  </span>
                )}
              </button>
              {hayFiltros && (
                <button type="button" onClick={() => setFiltros(FILTROS_VACIOS)} className="shrink-0 text-xs font-semibold text-brand-text hover:underline cursor-pointer">
                  Quitar filtros
                </button>
              )}
            </div>
            {filtrosAbiertos && (
              <div id="panel-filtros-propuestas" className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2 rounded-ui bg-sunken">
                <label className="text-xs text-ink-muted space-y-1">
                  <span className="block font-medium">Origen</span>
                  <select value={filtros.origen} onChange={e => setFiltros(f => ({ ...f, origen: e.target.value as FiltrosPropuestas['origen'] }))} className={`${selectChico} w-full`}>
                    <option value="todos">Todos</option>
                    <option value="explicito">Solo explícitos</option>
                    <option value="inferido">Solo inferidos</option>
                  </select>
                </label>
                <label className="text-xs text-ink-muted space-y-1">
                  <span className="block font-medium">Prioridad</span>
                  <select value={filtros.prioridad} onChange={e => setFiltros(f => ({ ...f, prioridad: e.target.value as FiltrosPropuestas['prioridad'] }))} className={`${selectChico} w-full`}>
                    <option value="todas">Todas</option>
                    <option value="Must">Must</option>
                    <option value="Should">Should</option>
                    <option value="Could">Could</option>
                    <option value="Wont">Won&apos;t</option>
                  </select>
                </label>
                <label className="text-xs text-ink-muted space-y-1">
                  <span className="block font-medium">Tipo</span>
                  <select value={filtros.furps} onChange={e => setFiltros(f => ({ ...f, furps: e.target.value as FiltrosPropuestas['furps'] }))} className={`${selectChico} w-full`}>
                    <option value="todos">Todos</option>
                    {Object.entries(NOMBRES_FURPS).map(([valor, nombre]) => (
                      <option key={valor} value={valor}>{nombre}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-ink-muted space-y-1">
                  <span className="block font-medium">Posibles duplicados</span>
                  <select value={filtros.duplicados} onChange={e => setFiltros(f => ({ ...f, duplicados: e.target.value as FiltrosPropuestas['duplicados'] }))} className={`${selectChico} w-full`}>
                    <option value="todos">Mostrarlos</option>
                    <option value="ocultar">Ocultarlos</option>
                    <option value="solo">Solo duplicados</option>
                  </select>
                </label>
              </div>
            )}
          </div>

          <BarraSintaxis
            activo={mostrarSintaxis}
            onCambiarActivo={setMostrarSintaxis}
            items={leyendaSintaxis}
            foco={focoSintaxis}
          />

          <div role="group" aria-label="Forma de revisar" className="inline-flex bg-sunken rounded-ui p-1 gap-1">
            {([['una', 'Una por una'], ['lista', 'Lista']] as const).map(([valor, nombre]) => (
              <button
                key={valor}
                type="button"
                onClick={() => setModoRevision(valor)}
                aria-pressed={modoRevision === valor}
                className={`px-3 min-h-8 rounded-[calc(var(--radius-ui)-2px)] text-sm font-medium transition-colors cursor-pointer ${
                  modoRevision === valor ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {nombre}
              </button>
            ))}
          </div>

          {grupos.length === 0 ? (
            <p className="text-sm text-ink-subtle py-6 text-center border border-line rounded-ui">Ninguna propuesta coincide con los filtros.</p>
          ) : modoRevision === 'una' && actual ? (
            <div className="rounded-ui border border-line bg-surface" aria-label="Revisión una por una">
              <div className="px-4 pt-3 space-y-2">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-ink-muted min-w-0 truncate">
                    <span className="font-semibold text-ink tabular-nums">{indiceSeguro + 1} de {visibles.length}</span>
                    <span className="text-ink-subtle"> · {actual.area}</span>
                  </span>
                  <span className="shrink-0 text-ink-subtle tabular-nums">
                    {revisadasVisibles} revisadas
                  </span>
                </div>
                <div className="h-1 rounded-full bg-sunken overflow-hidden" aria-hidden>
                  <div
                    className="h-full bg-brand-solid transition-[width] duration-300"
                    style={{ width: `${(revisadasVisibles / visibles.length) * 100}%` }}
                  />
                </div>
              </div>

              {terminoRevision ? (
                <div className="px-4 py-8 text-center space-y-2" role="status">
                  <p className="text-base font-semibold text-ink">Revisaste todas las propuestas</p>
                  <p className="text-sm text-ink-muted">
                    {elegidas} {elegidas === 1 ? 'quedó seleccionada' : 'quedaron seleccionadas'}. Regístralas con el botón de abajo,
                    o vuelve a cualquiera con las flechas para cambiar tu decisión.
                  </p>
                </div>
              ) : null}

              <div key={actual.clave} className={`px-4 py-4 space-y-3 animate-in fade-in ${terminoRevision ? 'border-t border-line' : ''}`}>
                <div className="flex items-center gap-2 text-sm">
                  {revisadas.has(actual.clave) ? (
                    actual.elegida ? (
                      <span className="inline-flex items-center gap-1 font-medium text-success"><Check size={14} aria-hidden />Seleccionada</span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-medium text-ink-subtle"><X size={14} aria-hidden />Descartada</span>
                    )
                  ) : (
                    <span className="text-ink-subtle">Sin revisar</span>
                  )}
                </div>
                <CampoEnunciadoPropuesta
                  value={actual.texto}
                  disabled={bloqueado}
                  grande
                  onChange={texto => actualizar(actual.clave, { texto })}
                  mostrarSintaxis={mostrarSintaxis}
                  elementos={actual.elementos_sintaxis}
                  mapaTonos={mapaTonosSintaxis}
                  claveEnfocada={mostrarSintaxis ? focoSintaxis.claveActiva : null}
                />
                <p className="text-xs text-ink-subtle">Haz clic en el texto para editarlo antes de decidir.</p>
                {!esSeleccionable(actual) && (
                  <p className="text-xs text-warning">Escribe el enunciado para poder seleccionarlo.</p>
                )}
                <div className="space-y-1">{detallesPropuesta(actual)}</div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-line">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setIndiceActual(Math.max(0, indiceSeguro - 1))}
                    disabled={indiceSeguro === 0}
                    aria-label="Propuesta anterior"
                    title="Anterior"
                    className={btnSecundarioCompacto}
                  >
                    <ChevronLeft size={16} aria-hidden />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIndiceActual(Math.min(visibles.length - 1, indiceSeguro + 1))}
                    disabled={indiceSeguro >= visibles.length - 1}
                    aria-label="Propuesta siguiente"
                    title="Siguiente"
                    className={btnSecundarioCompacto}
                  >
                    <ChevronRight size={16} aria-hidden />
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => decidir(actual, false)}
                    disabled={bloqueado}
                    className={btnSecundario}
                  >
                    <X size={16} aria-hidden />
                    Descartar
                    <kbd className="hidden pointer-fine:inline ml-1 px-1 rounded border border-current/30 text-xs font-sans opacity-70">X</kbd>
                  </button>
                  <button
                    type="button"
                    onClick={() => decidir(actual, true)}
                    disabled={bloqueado || !esSeleccionable(actual)}
                    className={btnPrimario}
                  >
                    <Check size={16} aria-hidden />
                    Seleccionar
                    <kbd className="hidden pointer-fine:inline ml-1 px-1 rounded border border-current/30 text-xs font-sans opacity-70">S</kbd>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="sm:max-h-112 sm:overflow-y-auto rounded-ui border border-line custom-scrollbar">
              {grupos.map(([area, lista]) => {
                const delArea = propuestasPorArea.get(area) ?? lista;
                const seleccionablesArea = delArea.filter(esSeleccionable);
                const estadoArea = estadoSeleccion(seleccionablesArea);
                const parcial = estadoArea === 'parcial';
                const todasArea = estadoArea === 'completa';
                const seleccionadasArea = contarSeleccionadas(seleccionablesArea);
                const totalArea = seleccionablesArea.length;
                const ocultas = delArea.length - lista.length;
                const sinTexto = delArea.length - totalArea;
                const detalleArea = [
                  `${seleccionadasArea} de ${totalArea} seleccionables`,
                  ocultas > 0 ? `${ocultas} ocultas por los filtros` : '',
                  sinTexto > 0 ? `${sinTexto} sin texto` : ''
                ].filter(Boolean).join('; ');
                return (
                  <section key={area} aria-label={`Área ${area}`}>
                    <div className="sticky top-0 z-10 flex items-center gap-2 px-3 py-1.5 bg-sunken border-b border-line">
                      <input
                        type="checkbox"
                        checked={todasArea}
                        ref={el => { if (el) el.indeterminate = parcial; }}
                        disabled={bloqueado || totalArea === 0}
                        onChange={() => elegirVarias(seleccionablesArea.map(p => p.clave), !todasArea)}
                        aria-label={`Seleccionar toda el área ${area}`}
                        aria-checked={parcial ? 'mixed' : todasArea}
                        title={totalArea === 0 ? `No hay propuestas con texto en ${area}` : `${todasArea ? 'Desmarcar' : 'Seleccionar'} todo el área ${area}: ${detalleArea}`}
                        className="size-4 accent-brand-text shrink-0 cursor-pointer disabled:cursor-not-allowed"
                      />
                      <span className="text-sm font-semibold text-ink truncate">{area}</span>
                      {ocultas > 0 && (
                        <span className="text-xs text-ink-subtle" title={`Los filtros ocultan ${ocultas} propuestas de esta área`}>
                          {ocultas} ocultas
                        </span>
                      )}
                      <span className="ml-auto text-xs text-ink-subtle tabular-nums" title={detalleArea}>
                        {seleccionadasArea}/{totalArea}
                      </span>
                    </div>
                    <ul className="divide-y divide-line">
                      {lista.map(p => {
                        const disponible = esSeleccionable(p);
                        return (
                          <li
                            key={p.clave}
                            id={`propuesta-${p.clave}`}
                            className={`flex items-start gap-3 px-3 py-2.5 scroll-mt-12 transition-colors duration-500 ${resaltada === p.clave ? 'bg-warning-subtle' : p.elegida ? 'bg-brand-subtle/20' : disponible ? 'opacity-70' : ''}`}
                          >
                            <input
                              type="checkbox"
                              checked={p.elegida}
                              disabled={bloqueado || !disponible}
                              onChange={() => actualizar(p.clave, { elegida: !p.elegida })}
                              aria-label={`Seleccionar: ${p.texto.trim().slice(0, 60) || 'propuesta sin texto'}`}
                              title={disponible ? undefined : 'Escribe el enunciado para poder seleccionarlo'}
                              className="mt-2 size-4 accent-brand-text shrink-0 cursor-pointer disabled:cursor-not-allowed"
                            />
                            <div className="flex-1 min-w-0 space-y-1">
                              <CampoEnunciadoPropuesta
                                value={p.texto}
                                disabled={bloqueado}
                                onChange={texto => actualizar(p.clave, { texto })}
                                mostrarSintaxis={mostrarSintaxis}
                                elementos={p.elementos_sintaxis}
                                mapaTonos={mapaTonosSintaxis}
                                claveEnfocada={mostrarSintaxis ? focoSintaxis.claveActiva : null}
                              />
                              {!disponible && (
                                <p className="text-xs text-warning">
                                  Escribe el enunciado para poder seleccionarlo.
                                </p>
                              )}
                              {detallesPropuesta(p)}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
