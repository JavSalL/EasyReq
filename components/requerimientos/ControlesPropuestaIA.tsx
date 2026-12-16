'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Copy } from 'lucide-react';
import type { MarcaDuplicado, PropuestaIA } from '@/lib/ai-actions';
import { esSeleccionable } from '@/lib/seleccion-propuestas';
import type { ElementoSintactico } from '@/lib/database.types';
import { segmentarTextoSintaxis, type TonoSintaxis } from '@/lib/sintaxis-requerimiento';
import { TextoConSintaxis } from '@/components/requerimientos/SintaxisRequerimiento';
import type { PropuestaRevisable } from './useGeneracionIterativa';

/** Textarea que crece con su contenido: el enunciado se lee entero, sin scroll interno. */
function TextareaAutoajustable({ value, onChange, disabled, autoFocus, onBlur, onKeyDown, grande, ...rest }: {
  value: string;
  grande?: boolean;
  onChange: (valor: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  onBlur?: () => void;
  onKeyDown?: React.KeyboardEventHandler<HTMLTextAreaElement>;
  'aria-label': string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const ajustar = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, []);
  useLayoutEffect(ajustar, [value, ajustar]);
  useEffect(() => {
    const el = ref.current;
    if (!autoFocus || !el) return;
    el.focus();
    const len = el.value.length;
    el.setSelectionRange(len, len);
  }, [autoFocus]);
  // Al cambiar el ancho (girar el móvil, redimensionar) el texto ocupa otras líneas
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let ancho = el.clientWidth;
    const observador = new ResizeObserver(() => {
      if (el.clientWidth !== ancho) {
        ancho = el.clientWidth;
        ajustar();
      }
    });
    observador.observe(el);
    return () => observador.disconnect();
  }, [ajustar]);
  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      disabled={disabled}
      onChange={e => onChange(e.target.value)}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
      {...rest}
      className={`block w-full px-2 py-1 bg-transparent border border-transparent hover:border-line focus:border-brand-text rounded-ui ${grande ? 'text-lg' : 'text-sm'} text-ink leading-relaxed resize-none overflow-hidden focus:outline-none`}
    />
  );
}

/**
 * Muestra el enunciado con resaltado sintáctico en modo lectura y conmuta sin fricción al
 * textarea editable al hacer clic o recibir foco por teclado, realineando al salir.
 */
export function CampoEnunciadoPropuesta({
  value,
  onChange,
  disabled,
  mostrarSintaxis,
  elementos,
  mapaTonos,
  claveEnfocada,
  grande = false,
}: {
  value: string;
  onChange: (valor: string) => void;
  disabled?: boolean;
  grande?: boolean;
  mostrarSintaxis: boolean;
  elementos?: ReadonlyArray<ElementoSintactico> | null;
  mapaTonos: ReadonlyMap<string, TonoSintaxis>;
  claveEnfocada: string | null;
}) {
  const [editando, setEditando] = useState(false);

  const tieneResaltado = useMemo(
    () =>
      mostrarSintaxis &&
      !!value.trim() &&
      !!elementos?.length &&
      segmentarTextoSintaxis(value, elementos, mapaTonos).some(s => s.tipo === 'elemento'),
    [mostrarSintaxis, value, elementos, mapaTonos]
  );

  if (!tieneResaltado || editando) {
    return (
      <TextareaAutoajustable
        value={value}
        disabled={disabled}
        autoFocus={editando}
        onBlur={() => setEditando(false)}
        onKeyDown={e => {
          if (e.key === 'Escape' && editando) {
            e.stopPropagation();
            e.currentTarget.blur();
          }
        }}
        onChange={onChange}
        grande={grande}
        aria-label="Texto de la propuesta"
      />
    );
  }

  return (
    <div
      role={disabled ? undefined : 'textbox'}
      aria-multiline={disabled ? undefined : true}
      aria-label="Texto de la propuesta (haz clic para editar)"
      tabIndex={disabled ? -1 : 0}
      onClick={() => { if (!disabled) setEditando(true); }}
      onFocus={() => { if (!disabled) setEditando(true); }}
      className={`block w-full px-2 py-1 bg-transparent border border-transparent rounded-ui ${grande ? 'text-lg' : 'text-sm'} text-ink leading-relaxed whitespace-pre-wrap break-words ${
        disabled ? '' : 'hover:border-line cursor-text'
      }`}
    >
      <TextoConSintaxis
        texto={value}
        elementos={elementos}
        mapaTonos={mapaTonos}
        claveEnfocada={claveEnfocada}
      />
    </div>
  );
}

export const NOMBRES_FURPS: Record<PropuestaIA['type_furps'], string> = {
  Functionality: 'Funcional',
  Usability: 'Usabilidad',
  Reliability: 'Confiabilidad',
  Performance: 'Rendimiento',
  Supportability: 'Soporte'
};

export const etiquetaChip = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-ui text-xs font-medium border';
const botonMarca = 'inline-flex items-center gap-1 min-h-7 px-2 rounded-ui text-xs font-semibold border border-warning-line bg-surface text-ink hover:bg-warning-subtle cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

/** Área de una etiqueta antigua "otra propuesta (Seguridad)", para marcas guardadas antes de KAN-49. */
export const areaDeEtiqueta = (etiqueta: string) => /^otra propuesta \((.+)\)$/.exec(etiqueta)?.[1];

/**
 * Marca de posible duplicado (KAN-49): dice con qué se parece (código del existente, o número y
 * módulo de la otra propuesta), muestra su texto y permite desmarcar esta o la otra sin buscarla.
 */
export function MarcaPosibleDuplicado({ marca, propia, otra, numeroOtra, bloqueado, onAlternar, onVerOtra }: {
  marca: MarcaDuplicado;
  propia: PropuestaRevisable;
  /** La otra propuesta, si el parecido es de esta misma generación y sigue en la lista. */
  otra?: PropuestaRevisable;
  numeroOtra?: number;
  bloqueado?: boolean;
  onAlternar: (clave: string, elegida: boolean) => void;
  onVerOtra: (clave: string) => void;
}) {
  const esPropuesta = !!marca.clave || !!areaDeEtiqueta(marca.etiqueta);
  const area = otra?.area ?? areaDeEtiqueta(marca.etiqueta);
  const titulo = !esPropuesta
    ? `Posible duplicado de ${marca.etiqueta}`
    : otra && numeroOtra
      ? `Posible duplicado de la propuesta n.º ${numeroOtra}${area ? ` (módulo ${area})` : ''}`
      : `Posible duplicado de otra propuesta${area ? ` del módulo ${area}` : ''}`;
  const donde = !esPropuesta
    ? 'Ya está registrado en el proyecto.'
    : otra || !marca.clave
      ? 'Es de esta misma generación.'
      : 'Era de esta generación y ya no está en la lista.';
  const tipo = marca.semantico ? 'Mismo significado' : 'Texto parecido';
  const texto = otra?.texto ?? marca.texto;
  const [abierto, setAbierto] = useState(false);

  const resumen = !esPropuesta
    ? `Posible duplicado de ${marca.etiqueta}`
    : otra && numeroOtra
      ? `Posible duplicado de la n.º ${numeroOtra}`
      : 'Posible duplicado de otra propuesta';

  return (
    <div className="rounded-ui bg-warning-subtle text-sm" role="note" aria-label={titulo}>
      {/* Una línea con lo esencial; el texto parecido y las demás acciones se abren bajo demanda */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-2 pr-1 py-1">
        <button
          type="button"
          onClick={() => setAbierto(a => !a)}
          aria-expanded={abierto}
          className="inline-flex items-center gap-1.5 min-h-8 pointer-coarse:min-h-11 text-left font-semibold text-ink cursor-pointer hover:underline underline-offset-2"
        >
          <Copy size={14} className="text-warning shrink-0" aria-hidden />
          {resumen}
          <span className="font-normal text-ink-muted tabular-nums">· {Math.round(marca.similitud * 100)} %</span>
          {abierto ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
        </button>
        <button
          type="button"
          className={`${botonMarca} ml-auto`}
          disabled={bloqueado || (!propia.elegida && !esSeleccionable(propia))}
          onClick={() => onAlternar(propia.clave, !propia.elegida)}
        >
          {propia.elegida ? 'Desmarcar esta' : 'Volver a marcar esta'}
        </button>
      </div>
      {abierto && (
        <div className="px-3 pb-2.5 space-y-1.5">
          <p className="text-xs text-ink-muted">
            {titulo}. {tipo}. {donde}
          </p>
          {texto && <p className="text-sm text-ink leading-snug">«{texto}»</p>}
          {otra && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                className={botonMarca}
                disabled={bloqueado || (!otra.elegida && !esSeleccionable(otra))}
                onClick={() => onAlternar(otra.clave, !otra.elegida)}
              >
                {otra.elegida ? `Desmarcar la n.º ${numeroOtra}` : `Volver a marcar la n.º ${numeroOtra}`}
              </button>
              <button type="button" className={botonMarca} onClick={() => onVerOtra(otra.clave)}>
                Ver la n.º {numeroOtra}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * La IA a veces justifica con una frase genérica ("Sale del pedido."). Repetida en cada
 * propuesta es ruido; solo se muestra cuando dice algo concreto.
 */
export const justificacionUtil = (texto?: string | null) =>
  !!texto && !/^sale (del|de la|de el) (pedido|contexto|solicitud|descripci[oó]n)\.?$/i.test(texto.trim());
