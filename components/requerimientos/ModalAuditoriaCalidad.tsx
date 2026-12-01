'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit2,
  HelpCircle,
  Layers,
  Plus,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { Modal, ModalBody, ModalFooter } from '@/components/ui/Modal';
import { btnPrimario, btnSecundario, campo } from '@/components/ui/estilos';
import {
  AIError,
  auditProjectRequirements,
  type HallazgoAuditoria,
  type RequerimientoAuditable,
  type ResultadoAuditoria,
  type SeveridadHallazgo,
  type TipoHallazgoAuditoria,
} from '@/lib/ai-actions';
import { mensajeError } from '@/lib/errores';

export interface RequerimientoAuditableUI extends RequerimientoAuditable {
  estado?: string;
}

interface ModalAuditoriaCalidadProps {
  open: boolean;
  onClose: () => void;
  requerimientos: RequerimientoAuditableUI[];
  contextoProyecto?: string;
  puedeEditarCodigo: (codigo: string) => boolean;
  puedeCrear: boolean;
  onEditarRequerimiento: (codigo: string, enunciadoSugerido?: string) => void;
  onCrearRequerimiento: (enunciadoSugerido?: string, moduloSugerido?: string) => void;
}

const ETIQUETA_TIPO: Record<TipoHallazgoAuditoria, string> = {
  contradiccion: 'Contradicción',
  ambiguedad: 'Ambigüedad',
  hueco: 'Hueco / faltante',
};

const CLASE_TIPO: Record<TipoHallazgoAuditoria, string> = {
  contradiccion: 'bg-danger-subtle text-danger border-danger-line',
  ambiguedad: 'bg-warning-subtle text-warning border-warning-line',
  hueco: 'bg-brand-subtle text-brand-text border-brand-line',
};

const ETIQUETA_SEVERIDAD: Record<SeveridadHallazgo, string> = {
  alta: 'Prioridad alta',
  media: 'Prioridad media',
  baja: 'Prioridad baja',
};

const CLASE_SEVERIDAD: Record<SeveridadHallazgo, string> = {
  alta: 'bg-danger-subtle text-danger border-danger-line',
  media: 'bg-warning-subtle text-warning border-warning-line',
  baja: 'bg-sunken text-ink-muted border-line',
};

const ORDEN_SEVERIDAD: Record<SeveridadHallazgo, number> = { alta: 0, media: 1, baja: 2 };
const TAMANO_LOTE = 150;

function valoresUnicosOrdenados(
  lista: RequerimientoAuditableUI[],
  selector: (r: RequerimientoAuditableUI) => string | undefined
): string[] {
  return [...new Set(lista.map((r) => selector(r)?.trim()).filter((v): v is string => Boolean(v)))].sort(
    (a, b) => a.localeCompare(b)
  );
}

export default function ModalAuditoriaCalidad({
  open,
  onClose,
  requerimientos,
  contextoProyecto,
  puedeEditarCodigo,
  puedeCrear,
  onEditarRequerimiento,
  onCrearRequerimiento,
}: ModalAuditoriaCalidadProps) {
  const [filtroModulo, setFiltroModulo] = useState<string>('todos');
  const [filtroEstado, setFiltroEstado] = useState<string>('todos');
  const [filtroTipoReq, setFiltroTipoReq] = useState<string>('todos');

  const [ejecutando, setEjecutando] = useState(false);
  const [progresoLote, setProgresoLote] = useState<{ actual: number; total: number } | null>(null);
  const [esperaSegundos, setEsperaSegundos] = useState<number | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoAuditoria | null>(null);
  const [filtroHallazgo, setFiltroHallazgo] = useState<'todos' | TipoHallazgoAuditoria>('todos');
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      abortRef.current = null;
      setEjecutando(false);
      setProgresoLote(null);
      setEsperaSegundos(undefined);
    }
  }, [open]);

  const modulosDisponibles = useMemo(
    () => valoresUnicosOrdenados(requerimientos, (r) => r.modulo),
    [requerimientos]
  );

  const estadosDisponibles = useMemo(
    () => valoresUnicosOrdenados(requerimientos, (r) => r.estado),
    [requerimientos]
  );

  const tiposDisponibles = useMemo(
    () => valoresUnicosOrdenados(requerimientos, (r) => r.tipo),
    [requerimientos]
  );

  const listaSeleccionada = useMemo(() => {
    return requerimientos.filter((r) => {
      if (filtroModulo !== 'todos') {
        if (filtroModulo === '__sin__' && r.modulo?.trim()) return false;
        if (filtroModulo !== '__sin__' && r.modulo?.trim() !== filtroModulo) return false;
      }
      if (filtroEstado !== 'todos' && r.estado?.trim() !== filtroEstado) return false;
      if (filtroTipoReq !== 'todos' && r.tipo?.trim() !== filtroTipoReq) return false;
      return true;
    });
  }, [requerimientos, filtroModulo, filtroEstado, filtroTipoReq]);

  const conteos = useMemo(() => {
    const acc = { contradiccion: 0, ambiguedad: 0, hueco: 0 };
    for (const h of resultado?.hallazgos ?? []) {
      acc[h.tipo]++;
    }
    return acc;
  }, [resultado]);

  const hallazgosVisibles = useMemo(() => {
    if (!resultado) return [];
    if (filtroHallazgo === 'todos') return resultado.hallazgos;
    return resultado.hallazgos.filter((h) => h.tipo === filtroHallazgo);
  }, [resultado, filtroHallazgo]);

  const ejecutarAuditoria = async () => {
    if (listaSeleccionada.length === 0) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    const lotes: RequerimientoAuditable[][] = [];
    for (let i = 0; i < listaSeleccionada.length; i += TAMANO_LOTE) {
      lotes.push(
        listaSeleccionada.slice(i, i + TAMANO_LOTE).map(({ estado: _e, ...rest }) => rest)
      );
    }

    setEjecutando(true);
    setError(null);
    setEsperaSegundos(undefined);
    setFiltroHallazgo('todos');

    const resumenes: string[] = [];
    const todosHallazgos: HallazgoAuditoria[] = [];

    try {
      for (let i = 0; i < lotes.length; i++) {
        setProgresoLote({ actual: i + 1, total: lotes.length });
        const res = await auditProjectRequirements(lotes[i], {
          contexto: contextoProyecto,
          signal: ctrl.signal,
          onEspera: setEsperaSegundos,
        });
        if (res.resumen) {
          resumenes.push(lotes.length > 1 ? `Lote ${i + 1}: ${res.resumen}` : res.resumen);
        }
        todosHallazgos.push(...res.hallazgos);
      }

      todosHallazgos.sort((a, b) => ORDEN_SEVERIDAD[a.severidad] - ORDEN_SEVERIDAD[b.severidad]);
      setResultado({
        resumen: resumenes.join(' '),
        hallazgos: todosHallazgos,
      });
    } catch (err) {
      if (ctrl.signal.aborted) return;
      if (err instanceof AIError) {
        setError(err.message);
      } else {
        setError(mensajeError(err, 'No se pudo completar la auditoría de calidad.'));
      }
    } finally {
      if (abortRef.current === ctrl) {
        abortRef.current = null;
      }
      setEjecutando(false);
      setProgresoLote(null);
      setEsperaSegundos(undefined);
    }
  };

  const iconoDe = (tipo: TipoHallazgoAuditoria) => {
    if (tipo === 'contradiccion') return <AlertTriangle size={15} className="text-danger shrink-0" />;
    if (tipo === 'ambiguedad') return <HelpCircle size={15} className="text-warning shrink-0" />;
    return <Layers size={15} className="text-brand-text shrink-0" />;
  };

  const hayFiltrosInternos =
    filtroModulo !== 'todos' || filtroEstado !== 'todos' || filtroTipoReq !== 'todos';

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="3xl"
      title="Auditoría de calidad con IA"
      description="Detecta contradicciones entre requerimientos, ambigüedades no verificables y escenarios faltantes (IEEE 830 / EARS)."
    >
      <ModalBody className="space-y-5">
        {/* Filtros internos de alcance */}
        <div className="rounded-ui border border-line bg-sunken/50 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-ink">
              Qué auditar{' '}
              <span className="font-normal text-ink-muted">
                ({listaSeleccionada.length} de {requerimientos.length})
              </span>
            </p>
            {hayFiltrosInternos && (
              <button
                type="button"
                disabled={ejecutando}
                onClick={() => {
                  setFiltroModulo('todos');
                  setFiltroEstado('todos');
                  setFiltroTipoReq('todos');
                }}
                className="text-xs font-semibold text-brand-text hover:underline cursor-pointer disabled:opacity-50"
              >
                Limpiar filtros
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {[
              {
                label: 'Filtrar por módulo',
                value: filtroModulo,
                onChange: setFiltroModulo,
                todas: 'Todos los módulos',
                prefijo: 'Módulo',
                opciones: modulosDisponibles,
                incluirSinModulo: requerimientos.some((r) => !r.modulo?.trim()),
              },
              {
                label: 'Filtrar por estado',
                value: filtroEstado,
                onChange: setFiltroEstado,
                todas: 'Todos los estados',
                prefijo: 'Estado',
                opciones: estadosDisponibles,
                incluirSinModulo: false,
              },
              {
                label: 'Filtrar por tipo',
                value: filtroTipoReq,
                onChange: setFiltroTipoReq,
                todas: 'Todos los tipos',
                prefijo: 'Tipo',
                opciones: tiposDisponibles,
                incluirSinModulo: false,
              },
            ].map((f) => (
              <select
                key={f.label}
                aria-label={f.label}
                disabled={ejecutando}
                value={f.value}
                onChange={(e) => f.onChange(e.target.value)}
                className={campo}
              >
                <option value="todos">{f.todas}</option>
                {f.opciones.map((op) => (
                  <option key={op} value={op}>
                    {f.prefijo}: {op}
                  </option>
                ))}
                {f.incluirSinModulo && <option value="__sin__">Sin módulo</option>}
              </select>
            ))}
          </div>

          {listaSeleccionada.length > TAMANO_LOTE && (
            <p className="text-xs text-ink-muted">
              Se analizarán automáticamente en {Math.ceil(listaSeleccionada.length / TAMANO_LOTE)} lotes de hasta {TAMANO_LOTE} requerimientos hasta cubrir los {listaSeleccionada.length}.
            </p>
          )}
        </div>

        {/* Estado de carga o error */}
        {ejecutando && (
          <div className="rounded-ui border border-brand-line bg-brand-subtle/40 p-5 flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-brand-text border-t-transparent rounded-full animate-spin shrink-0" />
            <div className="text-sm text-ink">
              {esperaSegundos !== undefined ? (
                <p>
                  La IA está atendiendo muchas peticiones. En cola, continúa en{' '}
                  <strong className="tabular-nums">{esperaSegundos} s</strong>...
                </p>
              ) : progresoLote && progresoLote.total > 1 ? (
                <p>
                  Analizando lote {progresoLote.actual} de {progresoLote.total} ({listaSeleccionada.length} requerimientos en total)...
                </p>
              ) : (
                <p>Analizando {listaSeleccionada.length} requerimientos en busca de contradicciones, ambigüedades y huecos...</p>
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-ui border border-danger-line bg-danger-subtle p-4 text-sm text-danger">
            {error}
          </div>
        )}

        {/* Resultados */}
        {resultado && !ejecutando && (
          <div className="space-y-4">
            <div className="rounded-ui border border-line bg-surface p-4">
              <p className="text-sm text-ink leading-relaxed">{resultado.resumen}</p>
            </div>

            {resultado.hallazgos.length === 0 ? (
              <div className="rounded-ui border border-success-line bg-success-subtle/40 p-5 flex items-center gap-3">
                <CheckCircle2 size={20} className="text-success shrink-0" />
                <p className="text-sm text-ink">
                  No se detectaron contradicciones, ambigüedades ni huecos críticos en los requerimientos analizados.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'todos' as const, label: `Todos (${resultado.hallazgos.length})` },
                      { id: 'contradiccion' as const, label: `Contradicciones (${conteos.contradiccion})` },
                      { id: 'ambiguedad' as const, label: `Ambigüedades (${conteos.ambiguedad})` },
                      { id: 'hueco' as const, label: `Huecos (${conteos.hueco})` },
                    ]
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFiltroHallazgo(tab.id)}
                      className={`px-3 min-h-8 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                        filtroHallazgo === tab.id
                          ? 'bg-ink text-surface border-ink'
                          : 'bg-surface text-ink-muted border-line hover:text-ink'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <ul className="space-y-3">
                  {hallazgosVisibles.map((h: HallazgoAuditoria) => {
                    const primerEditable = h.codigos.find((c) => puedeEditarCodigo(c));
                    return (
                      <li
                        key={`${h.tipo}-${h.titulo}-${h.codigos.join(',')}`}
                        className="rounded-ui border border-line bg-surface p-4 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {iconoDe(h.tipo)}
                            <h4 className="text-sm font-semibold text-ink">{h.titulo}</h4>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full border text-xs font-semibold ${CLASE_TIPO[h.tipo]}`}
                            >
                              {ETIQUETA_TIPO[h.tipo]}
                            </span>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full border text-xs font-semibold ${CLASE_SEVERIDAD[h.severidad]}`}
                            >
                              {ETIQUETA_SEVERIDAD[h.severidad]}
                            </span>
                          </div>
                        </div>

                        <p className="text-sm text-ink-muted leading-relaxed">{h.descripcion}</p>

                        {h.codigos.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-medium text-ink-subtle">Implicados:</span>
                            {h.codigos.map((cod) => {
                              const editable = puedeEditarCodigo(cod);
                              return editable ? (
                                <button
                                  key={cod}
                                  type="button"
                                  onClick={() => onEditarRequerimiento(cod)}
                                  title={`Abrir editor de ${cod}`}
                                  className="px-2 py-0.5 rounded-ui bg-sunken hover:bg-sunken-strong border border-line text-xs font-mono font-semibold text-ink cursor-pointer"
                                >
                                  {cod}
                                </button>
                              ) : (
                                <span
                                  key={cod}
                                  className="px-2 py-0.5 rounded-ui bg-sunken border border-line text-xs font-mono font-semibold text-ink-muted"
                                >
                                  {cod}
                                </span>
                              );
                            })}
                          </div>
                        )}

                        <div className="rounded-ui bg-sunken/70 border border-line p-3 space-y-1.5">
                          <p className="text-xs font-semibold text-ink">Sugerencia</p>
                          <p className="text-xs text-ink-muted leading-relaxed">{h.sugerencia}</p>
                          {h.enunciado_sugerido && (
                            <p className="text-xs text-ink bg-surface border border-line rounded-ui p-2.5 mt-1.5 font-medium leading-relaxed">
                              “{h.enunciado_sugerido}”
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {primerEditable && h.enunciado_sugerido && h.tipo !== 'hueco' && (
                            <button
                              type="button"
                              onClick={() => onEditarRequerimiento(primerEditable, h.enunciado_sugerido)}
                              className="inline-flex items-center gap-1.5 px-2.5 min-h-8 rounded-ui bg-brand-subtle hover:bg-brand-subtle/80 border border-brand-line text-brand-text text-xs font-semibold cursor-pointer"
                            >
                              <Wand2 size={13} />
                              Aplicar sugerencia en {primerEditable}
                            </button>
                          )}
                          {primerEditable && (
                            <button
                              type="button"
                              onClick={() => onEditarRequerimiento(primerEditable)}
                              className="inline-flex items-center gap-1.5 px-2.5 min-h-8 rounded-ui border border-line bg-surface hover:bg-sunken text-ink text-xs font-semibold cursor-pointer"
                            >
                              <Edit2 size={13} />
                              Editar {primerEditable}
                            </button>
                          )}
                          {puedeCrear && (h.tipo === 'hueco' || (h.enunciado_sugerido && h.codigos.length === 0)) && (
                            <button
                              type="button"
                              onClick={() => onCrearRequerimiento(h.enunciado_sugerido, h.modulo_sugerido)}
                              className="inline-flex items-center gap-1.5 px-2.5 min-h-8 rounded-ui bg-brand-subtle hover:bg-brand-subtle/80 border border-brand-line text-brand-text text-xs font-semibold cursor-pointer"
                            >
                              <Plus size={13} />
                              Crear requerimiento faltante
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        )}
      </ModalBody>

      <ModalFooter>
        <button
          type="button"
          onClick={() => {
            if (ejecutando) abortRef.current?.abort();
            onClose();
          }}
          className={btnSecundario}
        >
          {ejecutando ? 'Cancelar' : 'Cerrar'}
        </button>
        <button
          type="button"
          disabled={ejecutando || listaSeleccionada.length === 0}
          onClick={ejecutarAuditoria}
          className={btnPrimario}
        >
          <Sparkles size={15} />
          {ejecutando
            ? 'Auditando...'
            : resultado
              ? 'Volver a auditar'
              : `Auditar ${listaSeleccionada.length} ${listaSeleccionada.length === 1 ? 'requerimiento' : 'requerimientos'}`}
        </button>
      </ModalFooter>
    </Modal>
  );
}
