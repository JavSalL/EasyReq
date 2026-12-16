'use client';

import React from 'react';
import Link from 'next/link';
import {
  HelpCircle, FolderGit2, FileText, Users, BookOpen, Shield, Sparkles, Keyboard, KeyRound, ChevronRight, ChevronDown
} from 'lucide-react';
import { tarjeta } from '@/components/ui/estilos';
import PageHeader from '@/components/ui/PageHeader';

const SECCIONES = [
  {
    icono: FolderGit2,
    titulo: 'Proyectos y Colaboraciones',
    href: '/',
    puntos: [
      'Cualquier usuario puede crear un proyecto; quien lo crea o participa en un equipo vinculado puede editarlo.',
      'Cada proyecto cuenta con Estado (En progreso, Pausado, Finalizado, Cancelado), Naturaleza (Materia, Ayudantía, Beca, Independiente) y puede pertenecer a una o varias campañas de Colaboración.',
      'Haz clic en la tarjeta de un proyecto para ver sus requerimientos, equipos asignados y archivos de contexto.',
      'Los proyectos no tienen miembros sueltos: toda participación ocurre mediante los equipos asignados al proyecto.',
    ],
  },
  {
    icono: FileText,
    titulo: 'Requerimientos',
    puntos: [
      'Elige un modelo (EARS, Sistemas Embebidos, Dr. Reyes) y un patrón; con "Usar plantilla" se copia su estructura al enunciado.',
      'Cada requerimiento tiene un identificador dentro de su proyecto (REQ-001, REQ-002...). Van en orden y, si borras uno, su número no se reutiliza. Haz clic en el identificador para copiarlo, o búscalo escribiendo su número.',
      'Con «Insertar después» (el icono de lista con un +, en cada fila) añades un requerimiento entre dos: se registra con el número siguiente y todos los que venían después suben un número.',
      'Cada requerimiento pertenece a un equipo, y su líder es quien lo aprueba. El equipo se elige al redactar y no se cambia después: mover el requerimiento movería al que tiene que decidir sobre él.',
      'Al registrarlo queda «Pendiente de aprobación»: no entra al flujo normal hasta que el líder de su equipo lo acepta.',
      'El líder del equipo tiene tres botones en la fila: aprobar (pasa a «Aprobado»), devolver (pasa a «Devuelto» para corrección) y rechazar (pasa a «Rechazado» de forma definitiva).',
      'Si lo devuelven, puedes corregir el texto y volver a enviarlo con el botón de reenviar; regresa a «Pendiente de aprobación».',
      'El botón de historial muestra quién hizo cada cambio, cuándo ocurrió y, en las ediciones de texto registradas desde esta función, el enunciado anterior y el nuevo. Las entradas anteriores que no guardaban esos textos no pueden reconstruirse.',
      'Si tienes permiso para editar el requerimiento, puedes restaurar una versión desde su entrada en el historial. La restauración reemplaza el enunciado actual y aparece como un cambio nuevo.',
    ],
  },
  {
    icono: Sparkles,
    titulo: 'Generación con IA',
    puntos: [
      'Elige qué API usar en el menú desplegable de la tarjeta «Generar con IA» (si aún no tienes una, pulsa «Configurar mi API» ahí mismo o abre «Mis APIs de IA» en tu perfil).',
      'Describe la funcionalidad y presiona «Generar»; la IA redacta el enunciado siguiendo el patrón seleccionado y con tus propios tokens.',
      'En «Varios requerimientos», marca las propuestas que quieres registrar. Si la API elegida alcanza su límite durante el proceso, cambia de API en el desplegable y pulsa «Reanudar con la API seleccionada» para continuar sin perder lo generado.',
      'Los filtros por prioridad, tipo y posibles duplicados solo cambian lo que ves: no borran lo que ya marcaste. Con filtros activos, «Seleccionar filtrados» marca solo lo visible y el contador muestra cuántos van seleccionados sobre el total.',
      'El botón de registrar indica cuántos se procesarán y pide confirmación; solo se registran los seleccionados, y quedan pendientes de la aprobación de su líder.',
      'Lo generado con IA se registra con la modalidad «Generado con IA» puesta sola, para que se distinga de lo escrito a mano.',
      'Un requerimiento generado con IA sigue el mismo camino: también espera la aprobación de su líder.',
    ],
  },
  {
    icono: KeyRound,
    titulo: 'Mis APIs de IA (BYOK)',
    puntos: [
      'EasyReq ya no usa una llave compartida: cada persona conecta sus propias APIs desde el menú de su avatar → «Mis APIs de IA» o desde «Generar con IA».',
      'Puedes registrar varias llaves de Google Gemini, OpenAI o Anthropic (Claude), ponerles un nombre descriptivo (ej. «Gemini Personal», «OpenAI Proyecto») y marcar una como predeterminada.',
      'La llave se valida en vivo al guardarla y se cifra en el servidor: nunca se envía de vuelta al navegador (solo verás una máscara como AIza••••7x9Q).',
      'Cada API lleva el conteo real de llamadas y tokens usados en el día. Opcionalmente puedes fijar una meta diaria de tokens para recibir avisos preventivos al 80 % y al 100 %.',
    ],
  },
  {
    icono: Users,
    titulo: 'Equipos globales y miembros locales',
    href: '/equipos-global/',
    puntos: [
      'Los equipos existen como entidades globales independientes que se pueden asignar a múltiples proyectos.',
      'Dentro de cada proyecto, los equipos tienen un estado (Activo o Desvinculado) y una configuración local de integrantes.',
      'Puedes modificar los roles de un integrante, activarlo/desactivarlo o agregar miembros locales exclusivamente dentro de un proyecto sin alterar la plantilla global del equipo.',
      'Cada equipo cuenta con un Historial de miembros que registra cronológicamente las altas, bajas y cambios de rol o estado.',
    ],
  },
  {
    icono: BookOpen,
    titulo: 'Patrones y modelos',
    href: '/patrones/',
    puntos: [
      'Catálogo de estructuras sintácticas para redactar requerimientos sin ambigüedad.',
      'Puedes copiar un patrón o crear uno nuevo para cualquier modelo.',
    ],
  },
];

const PERMISOS: Array<[string, string]> = [
  ['Ver proyectos, requerimientos, equipos y patrones', 'Cualquier usuario con sesión'],
  ['Crear proyectos', 'Cualquier usuario con sesión'],
  ['Agregar o quitar miembros de un proyecto', 'El creador y los miembros que él autorice'],
  ['Crear equipos en un proyecto', 'Lo define el creador: solo él, miembros que elija o cualquier miembro'],
  ['Cambiar quién crea equipos o gestiona miembros', 'El creador del proyecto'],
  ['Editar un proyecto', 'Su creador y miembros de equipos vinculados'],
  ['Eliminar un proyecto', 'Únicamente su creador'],
  ['Crear requerimientos', 'Los miembros del proyecto'],
  ['Corregir un requerimiento pendiente o devuelto', 'Su autor'],
  ['Aprobar, devolver o rechazar un requerimiento', 'El líder del equipo al que pertenece'],
  ['Reenviar un requerimiento devuelto', 'Su autor'],
  ['Editar, marcar implementado, reabrir o eliminar un requerimiento aprobado/implementado', 'El líder del equipo del requerimiento o el creador del proyecto'],
  ['Consultar y restaurar versiones del historial', 'Los miembros del proyecto (restaurar requiere permiso para editar el requerimiento)'],
  ['Leer y escribir comentarios en un requerimiento', 'Los miembros del proyecto, incluidos los que llegan por un equipo vinculado. Comentar no depende del estado del requerimiento'],
  ['Corregir o borrar comentarios', 'Corregir: su autor. Borrar: su autor, o el creador del proyecto en los comentarios de cualquiera. El creador no puede corregir los ajenos'],
  ['Editar un equipo, invitar miembros y cambiar roles', 'Los líderes del equipo'],
  ['Editar o eliminar patrones y modelos', 'Nadie por ahora. Se pueden copiar y crear nuevos'],
  ['Registrar y administrar llaves de API de IA', 'Cada usuario gestiona únicamente sus propias llaves privadas'],
];

const FAQS = [
  {
    pregunta: '¿Qué es un modelo y en qué se diferencia de un patrón?',
    respuesta: 'El modelo es el enfoque o familia de especificación (EARS, Sistemas Embebidos, Dr. Reyes). El patrón es una plantilla concreta dentro de ese modelo (por ejemplo, “Event-Driven” dentro de EARS). Un modelo agrupa varios patrones.',
  },
  {
    pregunta: '¿Cómo copio la sintaxis de un patrón?',
    respuesta: 'Ve a Patrones y modelos, localiza la tarjeta del patrón y pulsa el icono de copiar (Copy). Verás un aviso de “Sintaxis copiada al portapapeles” y podrás pegarla en el editor del requerimiento.',
  },
  {
    pregunta: '¿Cómo creo un patrón nuevo?',
    respuesta: 'En Patrones y modelos pulsa “Nuevo patrón”, elige el modelo al que pertenece, escribe un nombre descriptivo (por ejemplo “Timing Constraint”) y la sintaxis o prompt con placeholders entre < >. Guarda y aparecerá en el catálogo.',
  },
  {
    pregunta: '¿Qué hago si un modelo no tiene patrones?',
    respuesta: 'Verifica que el filtro de pestaña sea el correcto y limpia el buscador. Si el catálogo aún está vacío, es probable que falte la siembra inicial (seed) de Firestore; pide a un administrador que ejecute la inicialización de catálogos o crea los patrones manualmente con “Nuevo patrón”.',
  },
  {
    pregunta: '¿Cómo se vincula un modelo a un requerimiento?',
    respuesta: 'Al crear o editar un requerimiento selecciona el modelo correspondiente y redacta el texto siguiendo la sintaxis del patrón elegido. El modelo queda registrado como referencia del estilo usado; el texto del requerimiento es el que debe respetar la plantilla.',
  },
  {
    pregunta: '¿Cómo funcionan los proyectos, equipos y roles?',
    respuesta: 'Los proyectos agrupan requerimientos y participan mediante equipos globales vinculados (no tienen miembros sueltos). Cada equipo se administra globalmente en «Equipos» y, al vincularlo a un proyecto, puedes ajustar roles y miembros locales sin alterar la plantilla global. Las invitaciones para unirte a un equipo aparecen en la campana de la barra superior.',
  },
  {
    pregunta: '¿Cómo configuro mis propias APIs de IA y qué proveedores se aceptan?',
    respuesta: 'Haz clic en tu avatar arriba a la derecha → «Mis APIs de IA» (o en el botón «Configurar mi API» dentro de «Generar con IA»). Pulsa «Agregar API», escribe un nombre para identificarla, elige el proveedor (Google Gemini, OpenAI o Anthropic Claude), selecciona el modelo y pega tu llave. EasyReq verifica la conexión antes de guardarla y la almacena cifrada; nadie más puede verla ni usar tus tokens.',
  },
  {
    pregunta: '¿Cómo sé si llegué al límite de tokens o cuota de mi API y qué puedo hacer?',
    respuesta: 'Si tu proveedor devuelve un límite de cuota o ritmo, EasyReq marca la API con un aviso de cuota agotada o ritmo limitado tanto en el desplegable como en «Mis APIs de IA». Además, puedes configurar un aviso diario de tokens al crear o editar cada API para recibir alertas al 80 % y al 100 % de tu presupuesto. Si ocurre durante una generación por áreas, simplemente elige otra API en el desplegable y pulsa «Reanudar con la API seleccionada» para continuar sin perder lo avanzado.',
  },
  {
    pregunta: '¿Por qué mi requerimiento no aparece en el flujo normal todavía?',
    respuesta: 'Porque está “Pendiente de aprobación”. Todo requerimiento nuevo nace así y solo avanza cuando el líder de su equipo lo aprueba. Si nadie lo aprueba, sigue visible con su estado en la lista: no se ha perdido ni se ha descartado.',
  },
  {
    pregunta: 'Soy líder de un equipo y no me salen los botones de aprobar y rechazar.',
    respuesta: 'Los botones solo aparecen en los requerimientos que están “Pendiente de aprobación” y que pertenecen a un equipo que tú lideras. Si el requerimiento ya está aprobado, implementado o en borrador, no se vuelve a decidir. Ten en cuenta también que el equipo no se puede cambiar al editar: si el requerimiento es de otro equipo, el líder de ese otro equipo es quien decide.',
  },
  {
    pregunta: 'Me rechazaron un requerimiento. ¿Qué hago?',
    respuesta: 'Corrige el texto con el botón de editar y devuélvelo con el de reenviar. Volverá a la cola de tu líder. El motivo queda en el historial del requerimiento, que se abre con el icono de reloj.',
  },
  {
    pregunta: '¿Quién es el autor y el aprobador de un requerimiento?',
    respuesta: 'El autor lo pone el sistema: es quien lo registró, y no se puede cambiar ni desde el formulario ni escribiendo directamente en la base. El aprobador lo escribe el líder al aprobar, y queda vacío mientras tanto o si lo rechaza, porque quien rechaza no aprobó.',
  },
  {
    pregunta: 'Mi requerimiento dice “Sin equipo”. ¿Qué significa?',
    respuesta: 'Que se creó antes de que existiera la aprobación por líder. Esos requerimientos no guardan a qué equipo pertenecían, así que no hay un líder concreto que pueda aprobarlos: se pueden editar como cualquier otro del proyecto. Los nuevos sí llevan equipo y sí pasan por aprobación.',
  },
  {
    pregunta: '¿Puedo registrar solo algunos de los requerimientos que generó la IA?',
    respuesta: 'Sí. Cada propuesta tiene su casilla y puedes combinarla con «Aprobar todos», «Quitar selección», la casilla de un área o «Seleccionar filtrados». El contador y la confirmación muestran cuántos se van a registrar; los que dejes sin marcar permanecen en la revisión y no se envían al flujo de aprobación.',
  },
  {
    pregunta: '¿Cómo comento un requerimiento?',
    respuesta: 'En la lista, cada tarjeta lleva un icono de burbuja de diálogo con el número de comentarios que tiene. Al abrirlo se ve el hilo completo en orden cronológico, con el autor, la fecha de cada entrada y, si se corrigió, cuándo fue la última corrección. Cualquier miembro del proyecto puede escribir, sin importar si el requerimiento está pendiente, aprobado o rechazado: comentar no mueve el estado. Si alguien comenta mientras tienes el hilo abierto, la lista se actualiza sola. Puedes corregir tu propio comentario y borrarlo; el creador del proyecto además puede borrar comentarios de otras personas, pero no corregirlos. El conteo que ves en la tarjeta cuenta los que quedan visibles.',
  },
  {
    pregunta: '¿A quién pido ayuda si algo falla?',
    respuesta: 'Pregunta primero a tu líder de equipo o administrador del proyecto. Si el problema es técnico (error al guardar, catálogo vacío, sesión), repórtalo con captura de pantalla, pasos para reproducirlo y el mensaje de error exacto.',
  },
];

export default function AyudaPage() {

  return (
    <div className="animate-in fade-in">
      <PageHeader title="Ayuda" description="Guía rápida para trabajar con EasyReq." />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {SECCIONES.map(({ icono: Icono, titulo, href, puntos }) => (
          <section key={titulo} className={`${tarjeta} p-5`}>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-semibold text-ink flex items-center gap-2">
                <Icono size={16} className="text-brand-text" />
                {titulo}
              </h2>
              {href && (
                <Link href={href} className="text-xs font-semibold text-brand-text hover:underline inline-flex items-center">
                  Ir <ChevronRight size={12} />
                </Link>
              )}
            </div>
            <ul className="space-y-1.5 text-xs text-ink-muted leading-relaxed list-disc pl-4">
              {puntos.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <section className={`${tarjeta} overflow-hidden`}>
        <h2 className="px-5 py-4 border-b border-line text-base font-semibold text-ink flex items-center gap-2">
          <Shield size={16} className="text-brand-text" />
          ¿Quién puede hacer qué?
        </h2>
        <table className="w-full text-xs">
          <tbody className="divide-y divide-line">
            {PERMISOS.map(([accion, quien]) => (
              <tr key={accion}>
                <td className="px-5 py-2.5 text-ink">{accion}</td>
                <td className="px-5 py-2.5 text-ink-subtle">{quien}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className={`${tarjeta} p-5`}>
        <h2 className="text-base font-semibold text-ink flex items-center gap-2 mb-3">
          <Keyboard size={16} className="text-brand-text" />
          Atajos
        </h2>
        <ul className="space-y-1.5 text-xs text-ink-muted">
          <li>
            <kbd className="px-1.5 py-0.5 rounded-ui border border-line-strong bg-sunken font-mono text-xs">/</kbd>
            {' '}lleva el cursor al buscador de la pantalla.
          </li>
          <li>
            <kbd className="px-1.5 py-0.5 rounded-ui border border-line-strong bg-sunken font-mono text-xs">Esc</kbd>
            {' '}cierra cualquier ventana abierta. Si tienes cambios sin guardar, te pregunta antes de descartarlos.
          </li>
          <li>
            <kbd className="px-1.5 py-0.5 rounded-ui border border-line-strong bg-sunken font-mono text-xs">Ctrl</kbd>
            {' + '}
            <kbd className="px-1.5 py-0.5 rounded-ui border border-line-strong bg-sunken font-mono text-xs">Enter</kbd>
            {' '}guarda el formulario abierto (proyecto, equipo, patrón o requerimiento).
          </li>
          <li>
            Al registrar varios requerimientos seguidos, usa «Guardar y añadir otro»: la ventana se queda abierta
            con el mismo modelo y tipo para que solo escribas el siguiente enunciado.
          </li>
        </ul>
      </section>

      <section className={`${tarjeta} p-5`}>
        <h2 className="text-base font-semibold text-ink flex items-center gap-2 mb-3">
          <HelpCircle size={16} className="text-brand-text" />
          Preguntas frecuentes
        </h2>
        <div className="space-y-2">
          {FAQS.map((faq) => (
            <details
              key={faq.pregunta}
              className="group rounded-ui border border-line p-3 text-sm open:bg-sunken transition-colors"
            >
              <summary className="font-medium text-ink cursor-pointer list-none flex items-center justify-between gap-2">
                <span>{faq.pregunta}</span>
                <ChevronDown size={14} className="text-ink-subtle group-open:rotate-180 transition-transform shrink-0" />
              </summary>
              <p className="mt-2 text-ink-muted leading-relaxed pl-1">
                {faq.respuesta}
              </p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
