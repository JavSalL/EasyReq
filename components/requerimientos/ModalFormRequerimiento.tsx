'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import {
  Folder,
  Layers,
  ListOrdered,
  Map as MapaIcono,
  Plus,
  Save,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import {
  AIError,
  generateSingleRequirement,
  type AIRequirement,
  type AlcanceGeneracion,
  type Estrictez,
  type RequerimientoExistente,
} from '@/lib/ai-actions';
import type {
  ArchivoContexto,
  ElementoSintactico,
  Equipo,
  Modalidad,
  Modelo,
  Patron,
  PrioridadMoSCoW,
  Proyecto,
  Requerimiento,
  TipoRequerimiento,
} from '@/lib/database.types';
import {
  addLogRequerimiento,
  actualizarRequerimientoConHistorial,
  construirContextoIA,
  createRequerimiento,
  crearRequerimientosEnLote,
  insertarRequerimientoDespuesDe,
  MODALIDAD_GENERADO_IA,
} from '@/lib/firestore-service';
import { mensajeError } from '@/lib/errores';
import { codigoDe, codigoRequerimiento } from '@/lib/requerimientos';
import { prepararRegistro } from '@/lib/seleccion-propuestas';
import type { useMisApisIA } from '@/lib/services/ai-keys-service';
import { elementosSegunPatron, patronReconocible } from '@/lib/sintaxis-en-vivo';
import { filtrarElementosPresentes } from '@/lib/sintaxis-requerimiento';
import { useCierreSeguro } from '@/lib/use-cierre-seguro';
import SelectorApiIA from '@/components/ia/SelectorApiIA';
import ControlEstrictez from '@/components/requerimientos/ControlEstrictez';
import PanelGeneracionIterativa, {
  type GeneracionIterativa,
  type Profundidad,
  type PropuestaRevisable,
} from '@/components/requerimientos/GeneracionIterativa';
import { EditorEnunciadoConSintaxis } from '@/components/requerimientos/SintaxisRequerimiento';
import { Modal, ModalBody, ModalFooter } from '@/components/ui/Modal';
import { BotonPista, PistaCampo, usePista } from '@/components/ui/Pista';
import { btnIcono, btnIconoPeligro, btnPrimario, btnSecundario, campo, etiqueta } from '@/components/ui/estilos';

export const FORM_VACIO = {
  enunciado: '',
  id_tipo_requerimiento: '',
  id_modalidad: '',
  id_modelo: '',
  id_patron_seleccionado: '',
  id_equipo: '',
  modulo: '',
  prioridad: '',
};

export type FormRequerimiento = typeof FORM_VACIO;

// Nombres legibles de los campos, para describir qué cambió en el historial.
// Fuera los que KAN-18 congela: `id_autor`, `id_aprobador`, `id_equipo` e
// `id_estado` no se editan desde el formulario, así que nunca aparecen como
// "campos modificados". El estado tiene su propio historial en el log.
// `id_patron` (KAN-28) sí se edita: guarda la plantilla usada al redactar.
const CAMPOS_EDITABLES: Array<[
  | 'enunciado'
  | 'id_tipo_requerimiento'
  | 'id_modalidad'
  | 'id_modelo'
  | 'id_patron'
  | 'modulo'
  | 'prioridad',
  string
]> = [
  ['enunciado', 'enunciado'],
  ['id_tipo_requerimiento', 'tipo'],
  ['id_modalidad', 'modalidad'],
  ['id_modelo', 'modelo'],
  ['id_patron', 'patrón'],
  ['modulo', 'módulo'],
  ['prioridad', 'prioridad'],
];

/** Máximo de ejemplos (few-shot) que se le dan a la IA. */
const MAX_EJEMPLOS = 3;

/** Categoría FURPS que devuelve la IA -> inicio del nombre del tipo en el catálogo. */
const TIPO_POR_FURPS: Record<AIRequirement['type_furps'], string> = {
  Functionality: 'funcional',
  Usability: 'usabilidad',
  Reliability: 'confiabilidad',
  Performance: 'rendimiento',
  Supportability: 'soporte',
};

/** Áreas de la generación con IA que no son un módulo real y no se guardan como tal (KAN-40). */
const AREAS_SIN_MODULO = new Set(['otros', 'general', 'cobertura adicional']);

interface PropsModalFormRequerimiento {
  open: boolean;
  onCerrar: () => void;
  proyectoId: string | null;
  proyecto: Proyecto | null;
  uid: string | null;
  esMiembroProyecto: boolean;
  puedeAbrirEditor: (req: Requerimiento) => boolean;
  editingReq: Requerimiento | null;
  insertarDespuesDe: { numero: number; codigo: string } | null;
  onActualizarInsertarDespuesDe: (pos: { numero: number; codigo: string } | null) => void;
  formData: FormRequerimiento;
  setFormData: React.Dispatch<React.SetStateAction<FormRequerimiento>>;
  elementosSintaxisForm: ElementoSintactico[] | null;
  setElementosSintaxisForm: React.Dispatch<React.SetStateAction<ElementoSintactico[] | null>>;
  moduloModoLibre: boolean;
  setModuloModoLibre: React.Dispatch<React.SetStateAction<boolean>>;
  aiPrompt: string;
  setAiPrompt: React.Dispatch<React.SetStateAction<string>>;
  modoMasivo: boolean;
  setModoMasivo: React.Dispatch<React.SetStateAction<boolean>>;
  profundidad: Profundidad;
  setProfundidad: React.Dispatch<React.SetStateAction<Profundidad>>;
  alcanceIA: AlcanceGeneracion | 'auto';
  setAlcanceIA: React.Dispatch<React.SetStateAction<AlcanceGeneracion | 'auto'>>;
  estrictez: Estrictez;
  setEstrictez: React.Dispatch<React.SetStateAction<Estrictez>>;
  ejemplos: string[];
  setEjemplos: React.Dispatch<React.SetStateAction<string[]>>;
  gen: GeneracionIterativa;
  apisIA: ReturnType<typeof useMisApisIA>;
  requerimientos: Requerimiento[];
  existentesParaIA: () => RequerimientoExistente[];
  tiposReq: TipoRequerimiento[];
  modalidades: Modalidad[];
  modelos: Modelo[];
  patrones: Patron[];
  equiposProyecto: Equipo[];
  modulosProyecto: string[];
  archivosContexto: ArchivoContexto[];
  carpetasElegidas: string[];
  setCarpetasElegidas: React.Dispatch<React.SetStateAction<string[]>>;
  nombreUsuario: (id: string | null | undefined) => string | null;
  nombreEquipoDe: (id: string | null | undefined) => string | null;
  onGuardarClasificacionReciente: (clasificacion: Partial<FormRequerimiento>) => void;
  onRequerimientosActualizados: () => void;
  confirmar: (opts: {
    titulo: string;
    mensaje: string;
    textoConfirmar?: string;
    textoCancelar?: string;
  }) => Promise<boolean>;
}

/**
 * Modal de creación, inserción, edición y generación masiva con IA de requerimientos.
 */
export default function ModalFormRequerimiento({
  open,
  onCerrar,
  proyectoId,
  proyecto,
  uid,
  esMiembroProyecto,
  puedeAbrirEditor,
  editingReq,
  insertarDespuesDe,
  onActualizarInsertarDespuesDe,
  formData,
  setFormData,
  elementosSintaxisForm,
  setElementosSintaxisForm,
  moduloModoLibre,
  setModuloModoLibre,
  aiPrompt,
  setAiPrompt,
  modoMasivo,
  setModoMasivo,
  profundidad,
  setProfundidad,
  alcanceIA,
  setAlcanceIA,
  estrictez,
  setEstrictez,
  ejemplos,
  setEjemplos,
  gen,
  apisIA,
  requerimientos,
  existentesParaIA,
  tiposReq,
  modalidades,
  modelos,
  patrones,
  equiposProyecto,
  modulosProyecto,
  archivosContexto,
  carpetasElegidas,
  setCarpetasElegidas,
  nombreUsuario,
  nombreEquipoDe,
  onGuardarClasificacionReciente,
  onRequerimientosActualizados,
  confirmar,
}: PropsModalFormRequerimiento) {
  const [saving, setSaving] = useState(false);
  const [isAILoading, setIsAILoading] = useState(false);
  const [registrandoMasivo, setRegistrandoMasivo] = useState<{
    hechos: number;
    total: number;
  } | null>(null);
  // Evita que un doble clic o un Enter repetido lancen dos registros del mismo lote.
  const registrandoMasivoRef = useRef(false);
  // Al registrar varios requerimientos seguidos: "guardar y añadir otro".
  const crearOtroRef = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const pistaCrear = usePista('crear-requerimiento');

  const propuestas = gen.propuestas;

  // Cambios sin guardar: el enunciado, el texto de la IA y, al editar, el resto de campos
  const { hayCambios, intentarCerrar } = useCierreSeguro(
    open,
    {
      enunciado: formData.enunciado,
      ia: aiPrompt,
      propuestas: propuestas?.length ?? 0,
      generando: gen.ocupado,
      resto: editingReq
        ? [
            formData.id_tipo_requerimiento,
            formData.id_modalidad,
            formData.id_modelo,
            formData.id_equipo,
            formData.modulo,
            formData.prioridad,
          ]
        : null,
    },
    onCerrar
  );

  // Aviso nativo del navegador antes de recargar o cerrar la pestaña si hay una generación en curso
  // o propuestas sin registrar (KAN-42 / KAN-45).
  const tieneTrabajoIAPendiente = gen.ocupado || (propuestas?.length ?? 0) > 0;
  useEffect(() => {
    if (!tieneTrabajoIAPendiente) return;
    const alSalir = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', alSalir);
    return () => window.removeEventListener('beforeunload', alSalir);
  }, [tieneTrabajoIAPendiente]);

  // Cerrar el modal detiene una generación en marcha (no sigue gastando llamadas de fondo)
  const { detener: detenerGeneracion } = gen;
  useEffect(() => {
    if (!open) detenerGeneracion();
  }, [open, detenerGeneracion]);

  // Filtrar patrones según el modelo seleccionado
  const patronesFiltrados = patrones.filter((p) => p.id_modelo === formData.id_modelo);
  const patronSeleccionado = patrones.find(
    (p) => p.patron_id === formData.id_patron_seleccionado
  );

  // Partes del enunciado reconocidas al escribir, comparando con la plantilla (sin IA).
  // Si el texto no sigue la estructura se usan las que marcó la IA al generar.
  const elementosEnVivo = useMemo(
    () => elementosSegunPatron(formData.enunciado, patronSeleccionado?.promt),
    [formData.enunciado, patronSeleccionado?.promt]
  );
  const elementosEnunciado =
    elementosEnVivo ?? (elementosSintaxisForm?.length ? elementosSintaxisForm : null);
  const enunciadoFueraDePatron =
    !elementosEnunciado &&
    patronReconocible(patronSeleccionado?.promt) &&
    formData.enunciado.trim().length >= 25 &&
    formData.enunciado.trim() !== patronSeleccionado?.promt.trim();

  const tipoSeleccionado =
    tiposReq.find((t) => t.tipo_req === formData.id_tipo_requerimiento) ?? null;
  const carpetasContexto = archivosContexto.filter((a) => a.tipo === 'carpeta');
  // El modo masivo no aplica al editar ni al insertar en una posición concreta
  const masivoDisponible = !editingReq && !insertarDespuesDe;
  const esMasivo = modoMasivo && masivoDisponible;
  // Mismo criterio que el envío: seleccionadas, con texto y sin claves repetidas.
  const cantidadSeleccionada = prepararRegistro(propuestas ?? []).elegidas.length;

  /** Tipo del catálogo que corresponde a la categoría FURPS que devolvió la IA. */
  const tipoDesdeFurps = (furps?: AIRequirement['type_furps']) => {
    const inicio = furps ? TIPO_POR_FURPS[furps] : undefined;
    return inicio
      ? tiposReq.find((t) => t.nombre.toLowerCase().startsWith(inicio))?.tipo_req ?? null
      : null;
  };

  /**
   * DF-0006: al generar varios se mandan todas las variantes del modelo elegido (las 7 de EARS, por
   * ejemplo) para que cada requerimiento use la que le corresponde. Al generar uno solo manda el
   * patrón elegido.
   */
  const variantesDelModelo = () =>
    patronesFiltrados
      .filter((p) => p.nombre?.trim() && p.promt?.trim())
      .map((p) => ({ nombre: p.nombre.trim(), patron: p.promt.trim() }));

  /** Patrón que corresponde a la variante que usó la IA; si no la reconoce, el elegido. */
  const idPatronDeVariante = (variante?: string) =>
    (variante && patronesFiltrados.find((p) => p.nombre?.trim() === variante.trim())?.patron_id) ||
    formData.id_patron_seleccionado ||
    null;

  const opcionesIA = (varios = false) => ({
    pattern: patronSeleccionado?.promt,
    ...(varios && patronSeleccionado ? { variantes: variantesDelModelo() } : {}),
    tipo: tipoSeleccionado?.nombre,
    estrictez,
    ejemplos,
    contexto: proyecto ? construirContextoIA(proyecto, archivosContexto, carpetasElegidas) : undefined,
    apiKeyId: apisIA.keySeleccionadaId ?? undefined,
  });

  const idGeneradoConIA = () =>
    modalidades.find((m) => m.nombre_modalidad === MODALIDAD_GENERADO_IA)?.id;

  const handleModeloChange = (nuevoModeloId: string) => {
    const primerP = patrones.find((p) => p.id_modelo === nuevoModeloId);
    setFormData({
      ...formData,
      id_modelo: nuevoModeloId,
      id_patron_seleccionado: primerP?.patron_id || '',
    });
    setElementosSintaxisForm(null);
  };

  // Copia la estructura del patrón al enunciado para completarla
  const usarPlantilla = async () => {
    if (!patronSeleccionado) return;
    if (formData.enunciado.trim() && formData.enunciado.trim() !== patronSeleccionado.promt) {
      const ok = await confirmar({
        titulo: '¿Reemplazar el enunciado?',
        mensaje: 'El texto que ya escribiste se reemplazará por la plantilla del patrón.',
        textoConfirmar: 'Reemplazar',
      });
      if (!ok) return;
    }
    setFormData((prev) => ({ ...prev, enunciado: patronSeleccionado.promt }));
    setElementosSintaxisForm(null);
    const navegarAEnunciado = () => {
      const seccion =
        document.getElementById('seccion-enunciado') ?? document.getElementById('req-enunciado');
      seccion?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      document.getElementById('req-enunciado')?.focus({ preventScroll: true });
    };
    requestAnimationFrame(navegarAEnunciado);
    setTimeout(navegarAEnunciado, 60);
  };

  /**
   * Varios requerimientos. "Completa" (KAN-40): la IA arma un mapa de áreas que el usuario edita
   * y luego redacta cada área por lotes hasta cubrirla. "Rápida": la generación masiva de una sola
   * pasada. En las dos se descarta lo que repite requerimientos existentes.
   */
  const handleAIGenerateMasivo = async () => {
    if (profundidad === 'rapida') {
      setIsAILoading(true);
      try {
        const r = await gen.iniciarRapida(aiPrompt, {
          ...opcionesIA(true),
          existentes: existentesParaIA(),
        });
        if (r.cantidad === 0) {
          toast.error(
            r.motivo || 'La IA no propuso nada nuevo: lo que encontró ya está en el proyecto.'
          );
        } else {
          toast.success(
            `La IA propuso ${r.cantidad} requerimientos${r.descartadas ? ` (descartó ${r.descartadas} repetidos)` : ''}. Revísalos antes de registrarlos.`
          );
        }
      } finally {
        setIsAILoading(false);
      }
      return;
    }

    const res = await gen.iniciar(aiPrompt, {
      ...opcionesIA(true),
      alcance: alcanceIA,
      existentes: existentesParaIA(),
    });
    if (res.estado === 'invalido' || (res.estado === 'error' && res.propuestas.length === 0)) {
      toast.error(
        res.motivo ||
          'La IA no encontró requerimientos que respalden el pedido. Detállalo más o agrega contexto al proyecto.'
      );
    } else if (res.propuestas.length > 0) {
      const areas = new Set(res.propuestas.map((p) => p.area)).size;
      toast.success(
        `La IA propuso ${res.propuestas.length} requerimientos en ${areas} ${areas === 1 ? 'área' : 'áreas'}. Revísalos antes de registrarlos.`
      );
    } else if (res.estado === 'completo') {
      toast('La IA no encontró nada nuevo: lo que pide el texto ya está en el proyecto.');
    }
  };

  const handleAIGenerate = async () => {
    // Si el plan ya está listo para revisar, bajar la vista al mapa de áreas
    if (gen.fase === 'revisando-plan') {
      const seccion =
        document.getElementById('gen-mapa') ??
        document.getElementById('contenedor-generacion-ia');
      seccion?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    // Enter en el campo de la IA no debe lanzar otra generación encima de la que está en marcha
    if (isAILoading || gen.ocupado) return;
    if (!apisIA.keySeleccionadaId) {
      toast.error('Configura o selecciona una de tus APIs de IA antes de generar.');
      return;
    }
    if (!aiPrompt.trim()) {
      toast.error(
        esMasivo
          ? 'Describe qué parte del sistema (o el sistema completo) quieres especificar'
          : 'Describe la funcionalidad para generar el requerimiento'
      );
      return;
    }
    if (esMasivo) {
      // Al iniciar generación, bajar la vista al panel del plan/progreso
      requestAnimationFrame(() => {
        document
          .getElementById('contenedor-generacion-ia')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      return handleAIGenerateMasivo();
    }

    setIsAILoading(true);
    try {
      const generated = await generateSingleRequirement(aiPrompt, opcionesIA());
      if (generated && generated.valido === false) {
        // La IA no inventa: si el texto no da base, se explica qué falta y se conserva lo escrito
        toast.error(
          generated.motivo ||
            'No se pudo identificar qué debe hacer el sistema. Descríbelo con más detalle.'
        );
      } else if (generated && generated.name) {
        // KAN-18: "Generar req con IA" marca la modalidad "Generado con IA" sin
        // que nadie la elija. Si el catálogo no la tiene, se avisa y se deja la
        // modalidad como estaba: es información de la tarjeta, no un dato que
        // impida registrar el requerimiento.
        const idIA = idGeneradoConIA();
        setFormData((prev) => ({
          ...prev,
          enunciado: generated.name,
          id_modalidad: idIA ?? prev.id_modalidad,
          // Sin tipo elegido, se usa el que la IA le asignó
          id_tipo_requerimiento:
            prev.id_tipo_requerimiento || tipoDesdeFurps(generated.type_furps) || '',
        }));
        setElementosSintaxisForm(generated.elementos_sintaxis ?? null);
        requestAnimationFrame(() => {
          document
            .getElementById('req-enunciado')
            ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
        toast.success(
          idIA
            ? 'Requerimiento generado. Revísalo antes de guardar.'
            : 'Requerimiento generado, pero falta la modalidad "Generado con IA" en el catálogo: pídela a quien administre el proyecto para que la marca se vea.'
        );
        setAiPrompt('');
      } else {
        toast.error('La IA no devolvió un requerimiento. Intenta describirlo con más detalle.');
      }
    } catch (err) {
      toast.error(
        err instanceof AIError
          ? err.message
          : 'No se pudo conectar con el servicio de IA. Inténtalo de nuevo.'
      );
    } finally {
      setIsAILoading(false);
    }
  };

  /**
   * Registra únicamente las propuestas seleccionadas con la clasificación del formulario. Los
   * números se reservan de una vez y los documentos se escriben por lotes
   * (`crearRequerimientosEnLote`); el área de la IA se guarda como módulo.
   *
   * La selección vive en las propuestas, no en un estado aparte: lo que se manda al servicio es
   * exactamente lo que el usuario marcó. `registrandoMasivoRef` cubre el doble clic y el Enter
   * repetido antes de que React alcance a deshabilitar el botón.
   */
  const registrarPropuestas = async () => {
    if (registrandoMasivoRef.current) return;

    if (!esMiembroProyecto || !uid) {
      toast.error('No tienes permiso para registrar requerimientos en este proyecto');
      return;
    }

    const { elegidas, sinTexto } = prepararRegistro(propuestas ?? []);
    if (elegidas.length === 0 && sinTexto === 0) {
      toast.error('Elige al menos un requerimiento para registrar');
      return;
    }
    if (sinTexto > 0) {
      toast.error(
        `Hay ${sinTexto} ${sinTexto === 1 ? 'propuesta seleccionada' : 'propuestas seleccionadas'} sin texto. Escribe el enunciado o desmárcalas antes de registrar.`
      );
      return;
    }
    if (!formData.id_equipo) {
      toast.error('Elige el equipo al que pertenecen los requerimientos: su líder es quien los aprueba.');
      return;
    }

    const totalPropuestas = (propuestas ?? []).length;
    const totalTexto = `${totalPropuestas} ${totalPropuestas === 1 ? 'propuesta' : 'propuestas'}`;
    registrandoMasivoRef.current = true;
    const ok = await confirmar({
      titulo: `¿Registrar ${elegidas.length} ${elegidas.length === 1 ? 'requerimiento' : 'requerimientos'}?`,
      mensaje: `Se registrarán ${elegidas.length} de ${totalTexto}. Las que no seleccionaste no se registrarán. Quedarán pendientes de aprobación del líder de ${nombreEquipoDe(formData.id_equipo)}.`,
      textoConfirmar: 'Registrar',
    });
    if (!ok) {
      registrandoMasivoRef.current = false;
      return;
    }

    const idIA = idGeneradoConIA();
    const moduloDe = (p: PropuestaRevisable) => {
      const area = p.area.trim().slice(0, 120);
      return area && !AREAS_SIN_MODULO.has(area.toLowerCase()) ? area : null;
    };
    setRegistrandoMasivo({ hechos: 0, total: elegidas.length });
    try {
      const { creados, error, logsFallidos } = await crearRequerimientosEnLote(
        proyectoId!,
        elegidas.map((p) => {
          const enunciadoLimpio = p.texto.trim();
          const sintaxis = formData.id_patron_seleccionado
            ? filtrarElementosPresentes(enunciadoLimpio, p.elementos_sintaxis)
            : null;
          return {
            enunciado: enunciadoLimpio,
            id_tipo_requerimiento:
              formData.id_tipo_requerimiento || tipoDesdeFurps(p.type_furps),
            id_modalidad: idIA ?? (formData.id_modalidad || null),
            id_modelo: formData.id_modelo || null,
            id_patron: idPatronDeVariante(p.variante),
            id_equipo: formData.id_equipo,
            modulo: moduloDe(p),
            origen_ia: p.origen ?? null,
            prioridad: p.prioridad ?? null,
            ...(sintaxis ? { elementos_sintaxis: sintaxis } : {}),
          };
        }),
        uid,
        { inicio: 'Generación masiva con IA' },
        (hechos, total) => setRegistrandoMasivo({ hechos, total })
      );
      // Las que ya se registraron salen de la lista para no duplicarlas al reintentar
      gen.quitar(new Set(elegidas.slice(0, creados.length).map((p) => p.clave)));
      if (logsFallidos > 0) {
        toast.error(
          `${logsFallidos} ${logsFallidos === 1 ? 'requerimiento se registró' : 'requerimientos se registraron'} sin su entrada de historial.`
        );
      }
      if (error) {
        console.error(error);
        toast.error(
          mensajeError(
            error,
            `Se registraron ${creados.length} de ${elegidas.length}. No se pudo registrar el resto`
          )
        );
        return;
      }
      toast.success(
        `${creados.length} ${creados.length === 1 ? 'requerimiento registrado' : 'requerimientos registrados'}. Quedan pendientes de que los apruebe el líder de ${nombreEquipoDe(formData.id_equipo)}.`
      );
      onGuardarClasificacionReciente({
        id_tipo_requerimiento: formData.id_tipo_requerimiento,
        id_modalidad: formData.id_modalidad,
        id_modelo: formData.id_modelo,
        id_patron_seleccionado: formData.id_patron_seleccionado,
        id_equipo: formData.id_equipo,
      });
      // Si quedan propuestas sin elegir, el modal sigue abierto para registrarlas después.
      if ((propuestas ?? []).length === elegidas.length) {
        gen.reiniciar();
        setAiPrompt('');
        onCerrar();
      }
    } catch (err) {
      console.error(err);
      toast.error(mensajeError(err, 'No se pudieron registrar los requerimientos'));
    } finally {
      registrandoMasivoRef.current = false;
      setRegistrandoMasivo(null);
      onRequerimientosActualizados();
    }
  };

  // Guardar Requerimiento (Crear o Editar)
  const handleSaveReq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (esMasivo) {
      crearOtroRef.current = false;
      if (registrandoMasivoRef.current || gen.ocupado) return;
      if (propuestas?.some((p) => p.elegida && p.texto.trim())) {
        void registrarPropuestas();
      } else {
        toast.error('Selecciona al menos un requerimiento para registrar');
      }
      return;
    }
    const crearOtro = crearOtroRef.current;
    crearOtroRef.current = false;
    if (!esMiembroProyecto) {
      toast.error('No tienes permiso para modificar requerimientos de este proyecto');
      return;
    }
    // El formulario es el único camino normal para editar, pero esta comprobación
    // también cubre el envío directo (Enter en el campo). `esReenvioDelAutor` en
    // `firestore.rules` denegaría igual, pero con un mensaje que no explica nada.
    if (editingReq && !puedeAbrirEditor(editingReq)) {
      toast.error('Solo su autor puede corregir este requerimiento.');
      return;
    }
    if (!formData.enunciado.trim()) {
      toast.error('El enunciado del requerimiento es obligatorio');
      return;
    }
    // El equipo decide quién aprueba, así que sin él el requerimiento no se puede
    // registrar. Se valida aquí además de en las reglas para que el error llegue
    // con su explicación y no como un `permission-denied` mudo.
    if (!formData.id_equipo) {
      toast.error(
        'Elige el equipo al que pertenece el requerimiento: su líder es quien lo aprueba.'
      );
      return;
    }

    // Ni estado, ni autor, ni aprobador. El estado inicial lo pone el servicio, el
    // autor lo pone el servicio y el aprobador solo lo escribe quien aprueba. Si se
    // mandaran aquí, `datosDeAlta` los sobrescribiría igualmente y el historial
    // describiría un cambio que no ocurrió.
    const elementosVigentes = formData.id_patron_seleccionado
      ? filtrarElementosPresentes(formData.enunciado.trim(), elementosEnunciado)
      : null;

    const datos = {
      enunciado: formData.enunciado.trim(),
      id_tipo_requerimiento: formData.id_tipo_requerimiento || null,
      id_modalidad: formData.id_modalidad || null,
      id_modelo: formData.id_modelo || null,
      // Plantilla usada al redactar (KAN-28): viaja en el alta y en la edición
      // para que la especificación exportada la muestre. Las reglas la admiten
      // en el alta (`isValidRequerimientoCreate`) y no la prohíben al editar.
      id_patron: formData.id_patron_seleccionado || null,
      id_equipo: formData.id_equipo,
      // Módulo y prioridad (KAN-44): se ven y se editan tanto al crear como al
      // editar. Los requerimientos antiguos los guardan en null y siguen igual.
      modulo: formData.modulo.trim() || null,
      prioridad: formData.prioridad ? (formData.prioridad as PrioridadMoSCoW) : null,
      ...(elementosVigentes ? { elementos_sintaxis: elementosVigentes } : {}),
    };

    setSaving(true);
    let siguientePosicion: { numero: number; codigo: string } | null = null;
    try {
      if (editingReq) {
        const camposModificados = CAMPOS_EDITABLES.filter(
          ([campoReq]) => (editingReq[campoReq] || null) !== datos[campoReq]
        );
        const cambioSintaxis =
          JSON.stringify(editingReq.elementos_sintaxis ?? null) !==
          JSON.stringify(elementosVigentes);
        const cambios = camposModificados.map(([, nombre]) => nombre);
        if (cambios.length === 0 && !cambioSintaxis) {
          toast('No hay cambios que guardar');
          onCerrar();
          return;
        }

        const nombreValorClasificacion = (nombreCampo: string, id: string | null) => {
          if (!id) {
            return (
              {
                tipo: 'Sin tipo',
                modalidad: 'Sin modalidad',
                modelo: 'Sin modelo',
                patrón: 'Sin patrón',
              }[nombreCampo] || 'Sin valor'
            );
          }
          switch (nombreCampo) {
            case 'tipo':
              return tiposReq.find((tipo) => tipo.tipo_req === id)?.nombre || 'Tipo no disponible';
            case 'modalidad':
              return (
                modalidades.find((modalidad) => modalidad.id === id)?.nombre_modalidad ||
                'Modalidad no disponible'
              );
            case 'modelo':
              return modelos.find((modelo) => modelo.id === id)?.nombre || 'Modelo no disponible';
            case 'patrón':
              return (
                patrones.find((patron) => patron.patron_id === id)?.nombre ||
                'Patrón no disponible'
              );
            case 'módulo':
              return id || 'Sin módulo';
            case 'prioridad':
              return id === 'Wont' ? "Won't" : id || 'Sin prioridad';
            default:
              return id;
          }
        };
        const cambiosClasificacion = camposModificados
          .filter(([campoReq]) => campoReq !== 'enunciado')
          .map(([campoReq, nombre]) => ({
            campo: nombre,
            anterior: nombreValorClasificacion(nombre, editingReq[campoReq] || null),
            nuevo: nombreValorClasificacion(nombre, datos[campoReq] || null),
            anteriorId: editingReq[campoReq] || null,
            nuevoId: datos[campoReq] || null,
          }));

        // El equipo no se manda al editar. Es inmutable por dos motivos: las reglas lo
        // excluyen de las claves editables (`esReenvioDelAutor` y
        // `esEdicionEnFlujoNormal`), y cambiarlo movería al juez: un requerimiento
        // rechazado que pasa al equipo de otro líder se esquivaría de la revisión que
        // le tocaba. El selector está deshabilitado mientras se edita por lo mismo.
        await actualizarRequerimientoConHistorial(
          editingReq.id,
          {
            enunciado: datos.enunciado,
            id_tipo_requerimiento: datos.id_tipo_requerimiento,
            id_modalidad: datos.id_modalidad,
            id_modelo: datos.id_modelo,
            id_patron: datos.id_patron,
            modulo: datos.modulo,
            prioridad: datos.prioridad,
            elementos_sintaxis: elementosVigentes,
          },
          uid!,
          cambios.length > 0 ? cambios : ['sintaxis'],
          cambiosClasificacion
        );
        toast.success('Requerimiento actualizado');
      } else {
        let newReq: Requerimiento;
        let renumerados = 0;
        if (insertarDespuesDe) {
          const resultado = await insertarRequerimientoDespuesDe(
            proyectoId!,
            insertarDespuesDe.numero,
            { ...datos, id_proyecto: proyectoId! },
            uid!
          );
          newReq = resultado.requerimiento;
          renumerados = resultado.renumerados;
          // Para "insertar y añadir otro": el siguiente va justo después del que se acaba de insertar
          siguientePosicion = { numero: newReq.numero!, codigo: codigoDe(newReq)! };
        } else {
          // KAN-18: `uid` es el autor y el requerimiento nace pendiente de aprobación. El
          // servicio lo impone, no esta página.
          newReq = await createRequerimiento({ ...datos, id_proyecto: proyectoId! }, uid!);
        }
        if (newReq?.id) {
          await addLogRequerimiento({
            id_requerimiento: newReq.id,
            accion: 'Creación de requerimiento',
            id_autor: uid,
            detalles: insertarDespuesDe
              ? {
                  inicio: `Insertado después de ${insertarDespuesDe.codigo}`,
                  renumerados,
                  enunciado_nuevo: newReq.enunciado,
                }
              : { inicio: 'Creación inicial', enunciado_nuevo: newReq.enunciado },
          });
        }
        toast.success(
          insertarDespuesDe
            ? `Registrado como ${codigoDe(newReq)}.` +
                (renumerados > 0
                  ? ` Los ${renumerados} siguientes subieron un número.`
                  : '')
            : `Requerimiento registrado. Queda pendiente de que lo apruebe el líder de ${nombreEquipoDe(formData.id_equipo)}.`
        );
        onGuardarClasificacionReciente({
          id_tipo_requerimiento: formData.id_tipo_requerimiento,
          id_modalidad: formData.id_modalidad,
          id_modelo: formData.id_modelo,
          id_patron_seleccionado: formData.id_patron_seleccionado,
          id_equipo: formData.id_equipo,
          modulo: formData.modulo,
          prioridad: formData.prioridad,
        });
      }

      if (crearOtro && !editingReq) {
        // Se queda abierto con la misma clasificación para redactar el siguiente
        setFormData((prev) => ({ ...prev, enunciado: '' }));
        setElementosSintaxisForm(null);
        setAiPrompt('');
        if (siguientePosicion) onActualizarInsertarDespuesDe(siguientePosicion);
        requestAnimationFrame(() => document.getElementById('req-enunciado')?.focus());
      } else {
        onCerrar();
      }
      onRequerimientosActualizados();
    } catch (err) {
      console.error(err);
      toast.error(mensajeError(err, 'No se pudo guardar el requerimiento'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={intentarCerrar}
      cerrarConFondo={!hayCambios}
      title={
        editingReq ? (
          'Editar requerimiento'
        ) : (
          <span className="inline-flex items-center gap-1.5">
            {insertarDespuesDe
              ? `Nuevo requerimiento después de ${insertarDespuesDe.codigo}`
              : 'Nuevo requerimiento'}
            <BotonPista activo={pistaCrear.visible} onClick={pistaCrear.alternar} />
          </span>
        )
      }
      description={
        esMasivo
          ? 'Elige el tipo y el modelo, describe qué parte del sistema especificar y revisa lo que propone la IA.'
          : 'Elige el tipo y el modelo, genera con IA o redacta respetando la estructura del patrón.'
      }
      // Más ancho al revisar varias propuestas: el texto completo cabe sin tantos saltos de línea
      size={esMasivo ? '3xl' : 'xl'}
    >
      <form ref={formRef} onSubmit={handleSaveReq} noValidate className="flex flex-col flex-1 min-h-0">
        <ModalBody className="space-y-6">
          {insertarDespuesDe && !editingReq && (
            <div className="flex items-start gap-3 rounded-ui border border-warning-line bg-warning-subtle p-3 text-sm text-warning">
              <ListOrdered size={18} aria-hidden className="mt-0.5 shrink-0" />
              <p>
                Se registrará como{' '}
                <strong>{codigoRequerimiento(insertarDespuesDe.numero + 1)}</strong>.{' '}
                {requerimientos.filter((r) => (r.numero ?? 0) > insertarDespuesDe.numero).length >
                0
                  ? `Los ${requerimientos.filter((r) => (r.numero ?? 0) > insertarDespuesDe.numero).length} requerimientos que van después subirán un número.`
                  : 'No hay requerimientos posteriores que renumerar.'}
              </p>
            </div>
          )}

          {/* Tipo, modelo y patrón: lo primero que se elige; la IA los respeta al redactar */}
          <div className="space-y-4">
            <div>
              <label htmlFor="req-tipo" className={etiqueta}>
                Tipo de requerimiento
              </label>
              <select
                id="req-tipo"
                value={formData.id_tipo_requerimiento}
                onChange={(e) =>
                  setFormData({ ...formData, id_tipo_requerimiento: e.target.value })
                }
                className={campo}
              >
                <option value="">{esMasivo ? 'Todos (la IA los clasifica)' : 'Sin tipo'}</option>
                {tiposReq.map((t) => (
                  <option key={t.tipo_req} value={t.tipo_req}>
                    {t.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="req-modelo" className={etiqueta}>
                  Modelo de requisitos
                </label>
                <select
                  id="req-modelo"
                  value={formData.id_modelo}
                  onChange={(e) => handleModeloChange(e.target.value)}
                  className={campo}
                >
                  <option value="">Sin modelo</option>
                  {modelos.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="req-patron" className={etiqueta}>
                  Patrón (plantilla)
                </label>
                <select
                  id="req-patron"
                  value={formData.id_patron_seleccionado}
                  onChange={(e) => {
                    setFormData({ ...formData, id_patron_seleccionado: e.target.value });
                    setElementosSintaxisForm(null);
                  }}
                  disabled={patronesFiltrados.length === 0}
                  className={campo}
                >
                  <option value="">
                    {patronesFiltrados.length === 0
                      ? 'Este modelo no tiene patrones'
                      : 'Sin patrón'}
                  </option>
                  {patronesFiltrados.map((p) => (
                    <option key={p.patron_id} value={p.patron_id}>
                      {p.nombre}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {patronSeleccionado && (
              <div className="flex items-start justify-between gap-3 bg-sunken border border-line rounded-ui px-4 py-3">
                <code className="font-mono text-xs text-ink leading-relaxed whitespace-pre-wrap">
                  {patronSeleccionado.promt}
                </code>
                {!esMasivo && (
                  <button
                    type="button"
                    onClick={usarPlantilla}
                    className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-brand-text hover:underline cursor-pointer"
                  >
                    <Wand2 size={12} />
                    Usar plantilla
                  </button>
                )}
              </div>
            )}
            <PistaCampo visible={pistaCrear.visible}>
              Todo es opcional. El patrón es una plantilla con la estructura que debe seguir el
              enunciado, y la IA la respeta al redactar.
            </PistaCampo>
          </div>

          {/* Prompt para la IA */}
          <div>
            <label htmlFor="req-ia" className={`${etiqueta} flex items-center gap-1.5`}>
              <Sparkles size={14} className="text-brand-text" aria-hidden />
              Generar con IA
            </label>

            <div className="rounded-ui border border-line-strong bg-surface focus-within:border-brand-text focus-within:ring-1 focus-within:ring-brand-text transition-colors overflow-hidden">
              <SelectorApiIA
                keys={apisIA.keys}
                proveedores={apisIA.proveedores}
                loading={apisIA.loading}
                keySeleccionadaId={apisIA.keySeleccionadaId}
                onSeleccionar={apisIA.seleccionarKey}
                disabled={isAILoading || gen.ocupado}
              />
              <textarea
                id="req-ia"
                rows={esMasivo ? 4 : 3}
                placeholder={
                  esMasivo
                    ? 'Ej. «Requerimientos del módulo de pagos» o «Todos los requerimientos del sistema». La IA decide cuántos según el alcance y el contexto del proyecto.'
                    : 'Describe la funcionalidad brevemente...'
                }
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                onKeyDown={(e) => {
                  // Enter genera; Shift+Enter hace un salto de línea; Ctrl+Enter sigue guardando el formulario
                  if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
                    e.preventDefault();
                    void handleAIGenerate();
                  }
                }}
                className="block w-full px-4 pt-3.5 pb-2 bg-transparent text-base text-ink placeholder:text-ink-subtle resize-none focus:outline-none"
              />

              {/* Carpetas de contexto opcionales (la raíz de la pestaña Contexto se usa siempre) */}
              {carpetasContexto.length > 0 && (
                <div className="px-4 pb-3 flex flex-wrap items-center gap-1.5 text-xs">
                  {carpetasContexto.map((c) => {
                    const activa = carpetasElegidas.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        aria-pressed={activa}
                        onClick={() =>
                          setCarpetasElegidas((prev) =>
                            activa ? prev.filter((x) => x !== c.id) : [...prev, c.id]
                          )
                        }
                        className={`inline-flex items-center gap-1 px-2.5 min-h-7 rounded-full border cursor-pointer transition-colors ${
                          activa
                            ? 'bg-brand-subtle border-brand-text text-brand-text'
                            : 'bg-surface border-line text-ink-muted hover:text-ink'
                        }`}
                        title={
                          activa
                            ? 'Quitar esta carpeta del contexto'
                            : 'Usar también esta carpeta como contexto'
                        }
                      >
                        <Folder size={12} aria-hidden />
                        {c.nombre}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Profundidad y alcance de la generación de varios requerimientos (KAN-40): van antes del botón de generar para mantener un flujo lineal */}
              {esMasivo && (
                <div className="px-3.5 py-2.5 border-t border-line bg-sunken/40 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-muted">
                  <label className="inline-flex items-center gap-2">
                    Generación
                    <select
                      value={profundidad}
                      onChange={(e) => setProfundidad(e.target.value as Profundidad)}
                      disabled={gen.ocupado || isAILoading}
                      className="px-2 min-h-8 border border-line-strong rounded-ui bg-surface text-ink focus:outline-none focus:border-brand-text"
                    >
                      <option value="completa">Completa (por áreas, hasta cubrirlo todo)</option>
                      <option value="rapida">Rápida (una sola pasada)</option>
                    </select>
                  </label>
                  {profundidad === 'completa' && (
                    <label className="inline-flex items-center gap-2">
                      Alcance
                      <select
                        value={alcanceIA}
                        onChange={(e) =>
                          setAlcanceIA(e.target.value as AlcanceGeneracion | 'auto')
                        }
                        disabled={gen.ocupado}
                        className="px-2 min-h-8 border border-line-strong rounded-ui bg-surface text-ink focus:outline-none focus:border-brand-text"
                      >
                        <option value="auto">Lo decide la IA según el pedido</option>
                        <option value="sistema">Sistema completo</option>
                        <option value="modulo">Solo el módulo pedido</option>
                      </select>
                    </label>
                  )}
                  <span className="text-ink-subtle">
                    La estrictez decide cuánto infiere: Baja añade lo habitual del dominio; Máxima,
                    solo lo literal.
                  </span>
                </div>
              )}

              {/* Barra inferior: modo masivo a la izquierda; estrictez y generar a la derecha */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 border-t border-line">
                {masivoDisponible ? (
                  <label className="inline-flex items-center gap-2 px-1 min-h-8 text-xs font-semibold text-ink-muted cursor-pointer select-none">
                    <span className="relative inline-flex">
                      <input
                        type="checkbox"
                        role="switch"
                        checked={modoMasivo}
                        onChange={(e) => {
                          setModoMasivo(e.target.checked);
                          gen.reiniciar();
                        }}
                        className="peer sr-only"
                      />
                      <span className="w-8 h-4.5 rounded-full bg-line-strong peer-checked:bg-brand-solid transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-brand-text" />
                      <span className="absolute top-0.5 left-0.5 size-3.5 rounded-full bg-surface shadow transition-transform peer-checked:translate-x-3.5" />
                    </span>
                    <Layers size={13} aria-hidden />
                    Varios requerimientos
                  </label>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-1 ml-auto">
                  <ControlEstrictez
                    valor={estrictez}
                    onChange={setEstrictez}
                    disabled={isAILoading || gen.ocupado}
                  />
                  <button
                    type="button"
                    onClick={handleAIGenerate}
                    disabled={
                      isAILoading ||
                      (gen.fase !== 'inactivo' && gen.fase !== 'revisando-plan') ||
                      !aiPrompt.trim() ||
                      !apisIA.keySeleccionadaId
                    }
                    className="px-3.5 min-h-8 bg-brand-solid hover:bg-brand-solid-hover text-on-solid rounded-ui text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    {isAILoading ||
                    gen.fase === 'planificando' ||
                    gen.fase === 'generando' ? (
                      <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : gen.fase === 'revisando-plan' ? (
                      <MapaIcono size={13} aria-hidden />
                    ) : (
                      <Sparkles size={13} aria-hidden />
                    )}
                    {gen.fase === 'planificando'
                      ? 'Armando el mapa...'
                      : gen.fase === 'revisando-plan'
                        ? 'Revisa el mapa abajo'
                        : gen.fase === 'generando'
                          ? 'Generando...'
                          : isAILoading
                            ? esMasivo
                              ? 'Analizando el sistema...'
                              : 'Generando...'
                            : esMasivo
                              ? 'Generar varios'
                              : 'Generar'}
                  </button>
                </div>
              </div>
            </div>

            <PistaCampo visible={pistaCrear.visible}>
              {esMasivo
                ? 'Pide un módulo o el sistema entero; la IA decide cuántos requerimientos proponer. La estrictez decide cuánto se apega a lo que escribiste.'
                : 'Describe en pocas palabras lo que necesitas y pulsa Generar (o Enter). Si no sabes qué estrictez elegir, déjala como está.'}
            </PistaCampo>

            {/* Ejemplos (few-shot) */}
            <div className="mt-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-ink-muted">
                  Ejemplos para la IA (opcional)
                  {pistaCrear.visible && (
                    <span className="text-ink-subtle">: la IA imitará su estilo</span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => setEjemplos((prev) => [...prev, ''])}
                  disabled={ejemplos.length >= MAX_EJEMPLOS}
                  title={
                    ejemplos.length >= MAX_EJEMPLOS
                      ? `Máximo ${MAX_EJEMPLOS} ejemplos`
                      : 'Agregar un ejemplo'
                  }
                  aria-label="Agregar un ejemplo"
                  className={btnIcono}
                >
                  <Plus size={16} />
                </button>
              </div>
              {ejemplos.map((ejemplo, i) => (
                <div key={i} className="flex items-start gap-2">
                  <textarea
                    rows={2}
                    value={ejemplo}
                    onChange={(e) =>
                      setEjemplos((prev) =>
                        prev.map((x, j) => (j === i ? e.target.value : x))
                      )
                    }
                    placeholder="Ej. El sistema debe permitir al cliente descargar su factura en PDF desde el historial de pedidos."
                    aria-label={`Ejemplo ${i + 1}`}
                    maxLength={1500}
                    className={`${campo} text-sm leading-relaxed`}
                  />
                  <button
                    type="button"
                    onClick={() => setEjemplos((prev) => prev.filter((_, j) => j !== i))}
                    aria-label={`Quitar el ejemplo ${i + 1}`}
                    className={`${btnIconoPeligro} mt-0.5 shrink-0`}
                  >
                    <X size={15} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {esMasivo ? (
            /* Mapa de áreas, progreso y propuestas de la generación con IA (KAN-40) */
            <div id="contenedor-generacion-ia" className="scroll-mt-4">
              <PanelGeneracionIterativa
                gen={gen}
                existentes={existentesParaIA()}
                apiKeyId={apisIA.keySeleccionadaId ?? undefined}
                bloqueado={registrandoMasivo !== null}
                nombreTipo={(p) =>
                  tiposReq.find(
                    (t) =>
                      t.tipo_req ===
                      (formData.id_tipo_requerimiento || tipoDesdeFurps(p.type_furps))
                  )?.nombre ?? p.type_furps
                }
              />
            </div>
          ) : (
            /* 4. Enunciado */
            <div id="seccion-enunciado" className="scroll-mt-4">
              <label htmlFor="req-enunciado" className={etiqueta}>
                Enunciado del requerimiento <span className="text-danger">*</span>
              </label>
              {/* Las partes del patrón se marcan dentro del propio campo mientras se escribe */}
              <EditorEnunciadoConSintaxis
                id="req-enunciado"
                rows={4}
                placeholder={
                  patronSeleccionado?.promt ||
                  'Escribe el enunciado siguiendo la estructura del patrón...'
                }
                value={formData.enunciado}
                onChange={(enunciado) => setFormData({ ...formData, enunciado })}
                elementos={formData.enunciado.trim() ? elementosEnunciado : null}
                patron={patronSeleccionado?.promt}
                className={`${campo} min-h-28 leading-relaxed`}
              />
              <PistaCampo visible={pistaCrear.visible}>
                Escríbelo a mano o edita lo que generó la IA. Es el único campo obligatorio.
              </PistaCampo>
              <p className="text-xs text-ink-subtle mt-1">Ctrl + Enter para guardar.</p>
              {enunciadoFueraDePatron && (
                <p className="mt-1.5 text-sm text-ink-muted" role="status">
                  Aún no reconozco la estructura del patrón en este texto. Revisa que tenga sus
                  palabras fijas (por ejemplo «Cuando…, el sistema deberá…») o usa la plantilla.
                </p>
              )}
            </div>
          )}

          {/* Modalidad y equipo: decide qué líder aprueba (KAN-18) */}
          <div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {!esMasivo && (
                <div>
                  <label htmlFor="req-modalidad" className={etiqueta}>
                    Modalidad
                  </label>
                  <select
                    id="req-modalidad"
                    value={formData.id_modalidad}
                    onChange={(e) =>
                      setFormData({ ...formData, id_modalidad: e.target.value })
                    }
                    className={campo}
                  >
                    <option value="">Sin modalidad</option>
                    {modalidades.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.nombre_modalidad}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className={esMasivo ? 'sm:col-span-2' : ''}>
                <label htmlFor="req-equipo" className={etiqueta}>
                  Equipo
                </label>
                <select
                  id="req-equipo"
                  value={formData.id_equipo}
                  onChange={(e) => setFormData({ ...formData, id_equipo: e.target.value })}
                  disabled={editingReq !== null}
                  aria-describedby="req-equipo-ayuda"
                  className={`${campo} disabled:opacity-60 disabled:cursor-not-allowed`}
                >
                  <option value="">Sin equipo</option>
                  {equiposProyecto.map((e) => (
                    <option key={e.equipo_id} value={e.equipo_id}>
                      {e.nombre}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <p id="req-equipo-ayuda" className="text-xs text-ink-subtle mt-1.5">
              {editingReq
                ? 'El equipo no se puede cambiar al editar: de él depende qué líder aprueba, y moverlo movería al juez.'
                : esMasivo
                  ? 'Su líder aprueba los requerimientos registrados. Se marcan como «Generado con IA».'
                  : 'Su líder es quien aprueba este requerimiento. No se puede cambiar después.'}
            </p>
          </div>

          {/* Módulo y prioridad (KAN-44): se ven y se editan tanto al crear como al editar.
              El módulo sugiere los que ya usa el proyecto y permite escribir uno nuevo. */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="req-modulo" className={etiqueta}>
                Módulo
              </label>
              <div className="relative">
                <select
                  id="req-modulo"
                  value={formData.modulo || ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    const esOtro = val === '__otro__';
                    setModuloModoLibre(esOtro);
                    setFormData({
                      ...formData,
                      modulo: esOtro ? '' : val,
                    });
                  }}
                  className={campo}
                >
                  <option value="">Sin módulo</option>
                  {modulosProyecto.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                  <option value="__otro__">Otro (escribir)</option>
                </select>
                {(moduloModoLibre ||
                  ((formData.modulo || '') !== '' &&
                    !modulosProyecto.includes(formData.modulo))) && (
                  <div className="flex items-center gap-1">
                    <input
                      id="req-modulo-libre"
                      value={formData.modulo || ''}
                      onChange={(e) =>
                        setFormData({ ...formData, modulo: e.target.value })
                      }
                      placeholder="Escribe el módulo"
                      maxLength={120}
                      className={campo}
                    />
                    {formData.modulo && (
                      <button
                        type="button"
                        onClick={() => {
                          setFormData({ ...formData, modulo: '' });
                          setModuloModoLibre(false);
                        }}
                        aria-label="Borrar módulo"
                        className="inline-flex items-center justify-center size-6 rounded-ui border border-line-strong bg-surface text-ink-muted hover:bg-sunken hover:text-ink transition-colors"
                      >
                        <X size={12} aria-hidden />
                      </button>
                    )}
                  </div>
                )}
              </div>
              <p className="text-xs text-ink-subtle mt-1">
                Sugerencias: los módulos que ya usa el proyecto (máx. 120 caracteres).
              </p>
            </div>

            <div>
              <label htmlFor="req-prioridad" className={etiqueta}>
                Prioridad (MoSCoW)
              </label>
              <select
                id="req-prioridad"
                value={formData.prioridad}
                onChange={(e) => setFormData({ ...formData, prioridad: e.target.value })}
                className={campo}
              >
                <option value="">Sin prioridad</option>
                <option value="Must">Must</option>
                <option value="Should">Should</option>
                <option value="Could">Could</option>
                <option value="Wont">Won&apos;t</option>
              </select>
              <p className="text-xs text-ink-subtle mt-1">
                MoSCoW: Must (imprescindible), Should (debería), Could (podría), Won&apos;t (no
                ahora).
              </p>
            </div>
          </div>

          {/* Estado, autor y aprobador: información de solo lectura.
              Solo se muestra al editar para dar contexto; al crear es redundante. */}
          {editingReq && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="req-estado-info" className={etiqueta}>
                  Estado
                </label>
                <input
                  id="req-estado-info"
                  readOnly
                  value={editingReq.estado?.nombre_estado ?? 'Sin estado'}
                  className={`${campo} opacity-70 cursor-default`}
                />
              </div>

              <div>
                <label htmlFor="req-autor-info" className={etiqueta}>
                  Autor
                </label>
                <input
                  id="req-autor-info"
                  readOnly
                  value={nombreUsuario(editingReq.id_autor) ?? 'Sin autor'}
                  className={`${campo} opacity-70 cursor-default`}
                />
              </div>

              <div>
                <label htmlFor="req-aprobador-info" className={etiqueta}>
                  Aprobador
                </label>
                <input
                  id="req-aprobador-info"
                  readOnly
                  value={nombreUsuario(editingReq.id_aprobador) ?? 'Sin asignar todavía'}
                  className={`${campo} opacity-70 cursor-default`}
                />
              </div>
            </div>
          )}
        </ModalBody>

        <ModalFooter>
          <button
            type="button"
            onClick={intentarCerrar}
            disabled={registrandoMasivo !== null}
            className={btnSecundario}
          >
            Cancelar
          </button>
          {esMasivo ? (
            <button
              type="button"
              onClick={registrarPropuestas}
              disabled={registrandoMasivo !== null || gen.ocupado || cantidadSeleccionada === 0}
              className={btnPrimario}
              title={
                cantidadSeleccionada === 0
                  ? 'Selecciona al menos un requerimiento con texto'
                  : undefined
              }
            >
              <Save size={16} />
              {registrandoMasivo
                ? `Registrando ${registrandoMasivo.hechos} de ${registrandoMasivo.total}...`
                : cantidadSeleccionada > 0
                  ? `Registrar ${cantidadSeleccionada} ${cantidadSeleccionada === 1 ? 'requerimiento' : 'requerimientos'}`
                  : 'Registrar requerimientos'}
            </button>
          ) : (
            <>
              {!editingReq && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    crearOtroRef.current = true;
                    formRef.current?.requestSubmit();
                  }}
                  className={btnSecundario}
                >
                  {insertarDespuesDe ? 'Insertar y añadir otro' : 'Guardar y añadir otro'}
                </button>
              )}
              <button type="submit" disabled={saving} className={btnPrimario}>
                <Save size={16} />
                {saving
                  ? 'Guardando...'
                  : editingReq
                    ? 'Guardar cambios'
                    : insertarDespuesDe
                      ? 'Insertar requerimiento'
                      : 'Registrar requerimiento'}
              </button>
            </>
          )}
        </ModalFooter>
      </form>
    </Modal>
  );
}
