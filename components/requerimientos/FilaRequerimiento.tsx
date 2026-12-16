'use client';

import {
  ArrowRight,
  Check,
  CheckCheck,
  Copy,
  Edit2,
  History,
  ListPlus,
  MessageSquare,
  RotateCcw,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { Requerimiento } from '@/lib/database.types';
import { fechaCompleta, fechaRelativa } from '@/lib/fechas';
import { estaDevuelto, estaPendienteDeAprobacion, estaRechazado } from '@/lib/permisos';
import { codigoDe } from '@/lib/requerimientos';
import type { construirLeyendaSintaxis } from '@/lib/sintaxis-requerimiento';
import {
  BotonDesgloseSintaxis,
  DesgloseSintaxis,
  TextoConSintaxis,
  useFocoSintaxis,
} from '@/components/requerimientos/SintaxisRequerimiento';
import MenuAcciones, { type AccionMenu } from '@/components/ui/MenuAcciones';
import { btnIcono } from '@/components/ui/estilos';

// Los colores se eligen por el nombre EXACTO del estado, no por que el texto
// "contenga" algo. Con `includes`, "Pendiente de aprobación" no casa con
// 'aprobado' (no es subcadena) y un estado nuevo se quedaría en gris sin que nadie
// lo notara. La comparación literal obliga a decidir el color al añadir un estado,
// que es justo cuando hay que hacerlo.
const COLORES_ESTADO: Array<[string, string]> = [
  ['Aprobado', 'bg-success-subtle text-success border-success-line'],
  ['Devuelto', 'bg-warning-subtle text-warning border-warning-line'],
  ['Rechazado', 'bg-danger-subtle text-danger border-danger-line'],
  ['Pendiente de aprobación', 'bg-warning-subtle text-warning border-warning-line'],
  ['Implementado', 'bg-brand-subtle text-brand-text border-brand-line'],
  ['Borrador', 'bg-sunken text-ink-muted border-line'],
];

export const getBadgeColorEstado = (nombre?: string) => {
  const n = (nombre || '').trim().toLowerCase();
  const exacto = COLORES_ESTADO.find(([estado]) => estado.toLowerCase() === n);
  if (exacto) return exacto[1];
  // Un estado que no esté en la lista (catálogo antigo, entorno a medio sembrar)
  // no se queda sin color: se busca por coincidencia parcial.
  const parcial = COLORES_ESTADO.find(([estado]) => n.includes(estado.toLowerCase()));
  return parcial ? parcial[1] : 'bg-sunken text-ink-muted border-line';
};

interface PropsFilaRequerimiento {
  req: Requerimiento;
  uid: string | null;
  filaActiva: boolean;
  esMiembroProyecto: boolean;
  puedeDecidir: boolean;
  puedeReenviar: boolean;
  puedeComentar: boolean;
  puedeAbrirEditor: boolean;
  puedeEliminar: boolean;
  puedeMarcarImplementado: boolean;
  puedeReabrir: boolean;
  nombreEquipo: string | null;
  mostrarSintaxisLista: boolean;
  desgloseAbierto: boolean;
  onAlternarDesglose: (id: string) => void;
  mapaTonosLista: ReturnType<typeof construirLeyendaSintaxis>['mapaTonos'];
  focoSintaxisLista: ReturnType<typeof useFocoSintaxis>;
  onCopiarCodigo: (codigo: string) => void;
  onCopiarEnunciado: (req: Requerimiento) => void;
  onVerLogs: (req: Requerimiento) => void;
  onInsertarDespues: (req: Requerimiento) => void;
  onEliminar: (req: Requerimiento) => void;
  onDecision: (req: Requerimiento, decision: 'aprobar' | 'devolver' | 'rechazar') => void;
  onReenviar: (req: Requerimiento) => void;
  onAbrirComentarios: (req: Requerimiento) => void;
  onEditar: (req: Requerimiento) => void;
  onMarcarImplementado: (req: Requerimiento) => void;
  onReabrir: (req: Requerimiento) => void;
}

/**
 * Fila individual de requerimiento con su estado, resaltado sintáctico, metadatos
 * y acciones disponibles según los permisos del usuario y el estado actual.
 */
export default function FilaRequerimiento({
  req,
  uid,
  filaActiva,
  esMiembroProyecto,
  puedeDecidir,
  puedeReenviar,
  puedeComentar,
  puedeAbrirEditor,
  puedeEliminar,
  puedeMarcarImplementado,
  puedeReabrir,
  nombreEquipo,
  mostrarSintaxisLista,
  desgloseAbierto,
  onAlternarDesglose,
  mapaTonosLista,
  focoSintaxisLista,
  onCopiarCodigo,
  onCopiarEnunciado,
  onVerLogs,
  onInsertarDespues,
  onEliminar,
  onDecision,
  onReenviar,
  onAbrirComentarios,
  onEditar,
  onMarcarImplementado,
  onReabrir,
}: PropsFilaRequerimiento) {
  const codigo = codigoDe(req);
  // Clasificación en una sola línea de texto separada por "·" (sin cajitas):
  // el color se reserva para el estado, que es lo que se busca de un vistazo.
  const clasificacion = [
    req.modulo,
    req.tipo_requerimiento?.nombre,
    req.prioridad ? (req.prioridad === 'Wont' ? "Won't" : req.prioridad) : null,
    req.modelo?.nombre,
    req.modalidad?.nombre_modalidad,
  ].filter((v): v is string => !!v);

  const accionesMenu: AccionMenu[] = [
    { etiqueta: 'Copiar enunciado', icono: <Copy size={16} />, onSelect: () => onCopiarEnunciado(req) },
  ];
  if (codigo) {
    accionesMenu.push({
      etiqueta: `Copiar ${codigo}`,
      icono: <Copy size={16} />,
      onSelect: () => onCopiarCodigo(codigo),
    });
  }
  if (esMiembroProyecto) {
    accionesMenu.push({
      etiqueta: 'Ver historial de cambios',
      icono: <History size={16} />,
      onSelect: () => onVerLogs(req),
    });
    if (req.numero != null) {
      accionesMenu.push({
        etiqueta: `Insertar uno después de ${codigo}`,
        icono: <ListPlus size={16} />,
        onSelect: () => onInsertarDespues(req),
      });
    }
    if (puedeEliminar) {
      accionesMenu.push({
        etiqueta: 'Eliminar',
        icono: <Trash2 size={16} />,
        onSelect: () => onEliminar(req),
        peligro: true,
      });
    }
  }

  return (
    <li
      data-fila-req={req.id}
      aria-current={filaActiva ? 'true' : undefined}
      className="px-5 py-5 scroll-my-24 hover:bg-sunken/60 aria-[current=true]:bg-brand-subtle/50 aria-[current=true]:shadow-[inset_3px_0_0_var(--brand-solid)] transition-colors flex flex-col md:flex-row md:items-start justify-between gap-3 md:gap-4 first:rounded-t-ui last:rounded-b-ui"
    >
      <div className="space-y-2 flex-1 min-w-0">
        {/* Código y estado; las notas de estado van como texto, no como etiqueta */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
          {codigo && (
            <button
              type="button"
              onClick={() => onCopiarCodigo(codigo)}
              title="Copiar identificador"
              aria-label={`Copiar identificador ${codigo}`}
              className="font-semibold tabular-nums text-ink rounded-ui hover:underline underline-offset-2 cursor-pointer"
            >
              {codigo}
            </button>
          )}
          {/* El estado ya no es un desplegable (KAN-18). Antes cualquiera con permiso de
              edición podía elegir "Aprobado" sobre su propio requerimiento.
              Ahora es una etiqueta y lo mueve el líder o el autor. */}
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${getBadgeColorEstado(req.estado?.nombre_estado)}`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-current" />
            {req.estado?.nombre_estado || 'Sin estado'}
          </span>

          {/* Sin equipo no hay líder que apruebe. Los requerimientos de antes
              de KAN-18 están así y no se pueden migrar: el texto guardado no
              dice a qué equipo pertenecían. */}
          {!req.id_equipo && (
            <span
              className="text-ink-subtle"
              title="Creado antes de la aprobación por líder: no tiene equipo, así que nadie puede aprobarlo. Se puede editar como cualquier otro requerimiento del proyecto."
            >
              Sin equipo
            </span>
          )}
          {estaPendienteDeAprobacion(req.estado?.nombre_estado) && (
            <span className="text-ink-subtle">
              Esperando al líder de {nombreEquipo ?? 'su equipo'}
            </span>
          )}
          {estaDevuelto(req.estado?.nombre_estado) && (
            <span className="text-ink-subtle">
              {req.id_autor === uid
                ? 'Corrígelo y vuelve a enviarlo'
                : 'Devuelto a su autor para corrección'}
            </span>
          )}
          {estaRechazado(req.estado?.nombre_estado) && (
            <span className="text-ink-subtle">Rechazado definitivamente</span>
          )}
        </div>

        {/* El enunciado es lo que se viene a leer: va en la fuente del texto y a tamaño de lectura */}
        <p className="text-ink text-base leading-relaxed whitespace-pre-wrap break-words max-w-[75ch]">
          {mostrarSintaxisLista && req.elementos_sintaxis?.length ? (
            <TextoConSintaxis
              texto={req.enunciado}
              elementos={req.elementos_sintaxis}
              mapaTonos={mapaTonosLista}
              claveEnfocada={focoSintaxisLista.claveActiva}
            />
          ) : (
            req.enunciado
          )}
        </p>

        {desgloseAbierto && req.elementos_sintaxis?.length ? (
          <DesgloseSintaxis
            texto={req.enunciado}
            elementos={req.elementos_sintaxis}
            patron={req.patron?.promt}
            mapaTonos={mapaTonosLista}
          />
        ) : null}

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-subtle">
          {[
            clasificacion.length > 0 ? (
              <span key="clasificacion" className="text-ink-muted">
                {clasificacion.join(' · ')}
              </span>
            ) : null,
            req.autor ? <span key="autor">Por {req.autor.nombre || req.autor.correo}</span> : null,
            req.aprobador ? (
              <span key="aprobador" className="inline-flex items-center gap-1">
                <CheckCheck size={14} className="text-success" aria-hidden />
                Aprobó {req.aprobador.nombre || req.aprobador.correo}
              </span>
            ) : null,
            req.created_at ? (
              <time key="fecha" dateTime={req.created_at} title={fechaCompleta(req.created_at)}>
                {fechaRelativa(req.created_at)}
              </time>
            ) : null,
          ]
            .filter(Boolean)
            // El "·" va al final de cada dato para que, al partirse la línea en móvil,
            // ninguna línea empiece con un separador
            .map((nodo, i, lista) => (
              <span key={i} className="inline-flex items-center">
                {nodo}
                {i < lista.length - 1 && (
                  <span aria-hidden className="ml-2">
                    ·
                  </span>
                )}
              </span>
            ))}
          {req.elementos_sintaxis?.length ? (
            <BotonDesgloseSintaxis
              abierto={desgloseAbierto}
              onAlternar={() => onAlternarDesglose(req.id)}
              cantidad={req.elementos_sintaxis.length}
            />
          ) : null}
        </div>
      </div>

      {/* Acciones: a la vista solo las del flujo (decidir, reenviar, editar, comentar);
          el resto en el menú "⋯" */}
      <div className="flex flex-wrap items-center gap-1 -ml-2 md:ml-0">
        {puedeDecidir && (
          <>
            <button
              onClick={() => onDecision(req, 'aprobar')}
              title="Aprobar requerimiento"
              aria-label={`Aprobar requerimiento ${codigo ?? ''}`.trim()}
              className={`${btnIcono} text-success`}
            >
              <Check size={16} />
            </button>
            <button
              onClick={() => onDecision(req, 'devolver')}
              title="Devolver requerimiento para corrección"
              aria-label={`Devolver requerimiento ${codigo ?? ''}`.trim()}
              className={`${btnIcono} text-warning`}
            >
              <RotateCcw size={16} />
            </button>
            <button
              onClick={() => onDecision(req, 'rechazar')}
              title="Rechazar requerimiento definitivamente"
              aria-label={`Rechazar requerimiento ${codigo ?? ''}`.trim()}
              className={`${btnIcono} text-danger`}
            >
              <XCircle size={16} />
            </button>
          </>
        )}
        {puedeReenviar && (
          <button
            onClick={() => onReenviar(req)}
            title="Reenviar a aprobación"
            aria-label={`Reenviar a aprobación el requerimiento ${codigo ?? ''}`.trim()}
            className={btnIcono}
          >
            <Send size={16} />
          </button>
        )}
        {puedeComentar && (
          <button
            onClick={() => onAbrirComentarios(req)}
            title={`Ver comentarios (${req.total_comentarios ?? 0})`}
            aria-label={`Ver comentarios de ${codigo ?? ''} (${req.total_comentarios ?? 0})`.trim()}
            className={`${btnIcono} relative`}
          >
            <MessageSquare size={16} />
            {/* El indicador de la lista (KAN-27). Con cero no se pinta nada,
                para no cargar de puntos la tarjeta; el título y el nombre
                accesible siempre dicen la cantidad. */}
            {(req.total_comentarios ?? 0) > 0 && (
              <span
                aria-hidden="true"
                className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-brand-solid text-on-solid text-[10px] font-bold leading-4"
              >
                {req.total_comentarios}
              </span>
            )}
          </button>
        )}
        {puedeAbrirEditor && (
          <button
            onClick={() => onEditar(req)}
            title="Editar requerimiento"
            aria-label={`Editar requerimiento ${codigo ?? ''}`.trim()}
            className={btnIcono}
          >
            <Edit2 size={16} />
          </button>
        )}
        {puedeMarcarImplementado && (
          <button
            onClick={() => onMarcarImplementado(req)}
            title="Marcar como implementado"
            aria-label={`Marcar como implementado el requerimiento ${codigo ?? ''}`.trim()}
            className={`${btnIcono} text-success`}
          >
            <Check size={16} />
          </button>
        )}
        {puedeReabrir && (
          <button
            onClick={() => onReabrir(req)}
            title="Reabrir"
            aria-label={`Reabrir el requerimiento ${codigo ?? ''}`.trim()}
            className={`${btnIcono} text-brand`}
          >
            <ArrowRight size={16} />
          </button>
        )}
        <MenuAcciones
          acciones={accionesMenu}
          label={`Más acciones de ${codigo ?? 'este requerimiento'}`}
        />
      </div>
    </li>
  );
}
