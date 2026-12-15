'use client';

import { Modal, ModalBody } from '@/components/ui/Modal';

interface PropsModalAtajosRequerimientos {
  open: boolean;
  onClose: () => void;
}

const ATAJOS_LISTA: Array<[string, string]> = [
  ['J / K', 'Bajar o subir por la lista'],
  ['A', 'Aprobar el requerimiento marcado (si eres líder)'],
  ['D', 'Devolverlo a su autor para corrección (si eres líder)'],
  ['R', 'Rechazarlo definitivamente (si eres líder)'],
  ['E', 'Editarlo'],
  ['C', 'Ver sus comentarios'],
  ['N', 'Nuevo requerimiento'],
  ['/', 'Buscar'],
  ['Esc', 'Quitar la marca'],
];

/** Muestra la referencia rápida de atajos de teclado para la lista de requerimientos. */
export default function ModalAtajosRequerimientos({
  open,
  onClose,
}: PropsModalAtajosRequerimientos) {
  return (
    <Modal open={open} onClose={onClose} title="Atajos de teclado" size="md">
      <ModalBody>
        <dl className="divide-y divide-line text-sm">
          {ATAJOS_LISTA.map(([tecla, que]) => (
            <div key={tecla} className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-ink-muted">{que}</dt>
              <dd>
                <kbd className="inline-block min-w-8 px-2 py-0.5 rounded-ui border border-line-strong bg-sunken text-center text-xs font-semibold text-ink">
                  {tecla}
                </kbd>
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-sm text-ink-subtle">
          Al revisar las propuestas de la IA una por una: S selecciona, X descarta y las flechas cambian de propuesta.
        </p>
      </ModalBody>
    </Modal>
  );
}
