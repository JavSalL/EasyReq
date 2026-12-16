'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';
import { Download } from 'lucide-react';
import type { Patron, Proyecto, Requerimiento } from '@/lib/database.types';
import { mensajeError } from '@/lib/errores';
import {
  exportarMarkdown,
  exportarPdf,
  exportarWord,
  prepararItems,
  type AgrupacionExportacion,
  type AlcanceExportacion,
  type FormatoExportacion,
} from '@/lib/export-requerimientos';
import { Modal, ModalBody, ModalFooter } from '@/components/ui/Modal';
import { btnPrimario, btnSecundario, campo, etiqueta } from '@/components/ui/estilos';

interface PropsModalExportarRequerimientos {
  open: boolean;
  onClose: () => void;
  proyecto: Proyecto | null;
  requerimientos: Requerimiento[];
  requerimientosOrdenados: Requerimiento[];
  ordenarParaPantalla: (lista: Requerimiento[]) => Requerimiento[];
  patrones: Patron[];
  hayFiltros: boolean;
}

/**
 * Modal de exportación a PDF, Markdown o Word (.doc) en el navegador (KAN-28).
 */
export default function ModalExportarRequerimientos({
  open,
  onClose,
  proyecto,
  requerimientos,
  requerimientosOrdenados,
  ordenarParaPantalla,
  patrones,
  hayFiltros,
}: PropsModalExportarRequerimientos) {
  const [formatoExport, setFormatoExport] = useState<FormatoExportacion>('pdf');
  const [alcanceExport, setAlcanceExport] = useState<AlcanceExportacion>('visibles');
  const [agrupacionExport, setAgrupacionExport] = useState<AgrupacionExportacion>('ninguna');
  const [exportando, setExportando] = useState(false);

  const itemsAExportar =
    alcanceExport === 'visibles' ? requerimientosOrdenados : ordenarParaPantalla(requerimientos);
  const conteoExport = itemsAExportar.length;

  const handleExportar = async () => {
    if (!proyecto) {
      toast.error('Aún no se cargó el proyecto');
      return;
    }
    if (conteoExport === 0) {
      toast.error(
        requerimientos.length === 0
          ? 'Este proyecto aún no tiene requerimientos para exportar'
          : 'Ningún requerimiento coincide con los filtros actuales'
      );
      return;
    }
    setExportando(true);
    try {
      const items = prepararItems(itemsAExportar, patrones);
      if (formatoExport === 'markdown') {
        const nombre = exportarMarkdown(proyecto, items, agrupacionExport);
        toast.success(`Markdown descargado (${nombre})`);
      } else if (formatoExport === 'word') {
        const nombre = exportarWord(proyecto, items, agrupacionExport);
        toast.success(`Documento Word descargado (${nombre})`);
      } else {
        const nombre = await exportarPdf(proyecto, items, agrupacionExport);
        toast.success(`PDF descargado (${nombre})`);
      }
      onClose();
    } catch (e) {
      console.error('Error al exportar requerimientos:', e);
      toast.error(mensajeError(e, 'No se pudo generar el documento'));
    } finally {
      setExportando(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Exportar requerimientos"
      description="Genera el documento de especificación en el navegador, con los mismos identificadores y orden de la pantalla."
    >
      <ModalBody className="space-y-4">
        {requerimientos.length === 0 ? (
          <div className="bg-warning-subtle border border-warning-line rounded-ui p-3.5 text-sm text-warning">
            Este proyecto aún no tiene requerimientos. Registra el primero antes de exportar; no se genera
            un documento vacío.
          </div>
        ) : (
          <>
            <div>
              <span className={etiqueta}>Formato</span>
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Formato de exportación">
                {([
                  ['pdf', 'PDF'],
                  ['markdown', 'Markdown'],
                  ['word', 'Word (.doc)'],
                ] as Array<[FormatoExportacion, string]>).map(([valor, texto]) => (
                  <button
                    key={valor}
                    type="button"
                    role="radio"
                    aria-checked={formatoExport === valor}
                    onClick={() => setFormatoExport(valor)}
                    className={`px-3 min-h-10 rounded-ui text-sm font-semibold border transition-colors cursor-pointer ${
                      formatoExport === valor
                        ? 'bg-ink text-white border-ink'
                        : 'bg-surface border-line-strong text-ink-muted hover:bg-sunken'
                    }`}
                  >
                    {texto}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="export-alcance" className={etiqueta}>Requerimientos a incluir</label>
              <select
                id="export-alcance"
                value={alcanceExport}
                onChange={(e) => setAlcanceExport(e.target.value as AlcanceExportacion)}
                className={campo}
              >
                <option value="visibles">
                  Los visibles en pantalla ({requerimientosOrdenados.length})
                  {hayFiltros ? ' — respeta búsqueda y filtros' : ''}
                </option>
                <option value="todos">Todos los del proyecto ({requerimientos.length})</option>
              </select>
            </div>

            <div>
              <label htmlFor="export-agrupacion" className={etiqueta}>Organización</label>
              <select
                id="export-agrupacion"
                value={agrupacionExport}
                onChange={(e) => setAgrupacionExport(e.target.value as AgrupacionExportacion)}
                className={campo}
              >
                <option value="ninguna">En el orden de la pantalla</option>
                <option value="tipo">Agrupados por tipo FURPS</option>
              </select>
            </div>

            {conteoExport === 0 ? (
              <div className="bg-warning-subtle border border-warning-line rounded-ui p-3.5 text-sm text-warning">
                Ningún requerimiento coincide con los filtros actuales. Ajusta la búsqueda o elige
                «Todos los del proyecto»; no se genera un documento vacío.
              </div>
            ) : (
              <p className="text-xs text-ink-subtle">
                Se exportarán {conteoExport} {conteoExport === 1 ? 'requerimiento' : 'requerimientos'} con
                identificador, texto, tipo FURPS y patrón usado. El documento incluye el nombre y la
                descripción del proyecto.
              </p>
            )}
          </>
        )}
      </ModalBody>
      <ModalFooter>
        <button type="button" onClick={onClose} className={btnSecundario}>
          Cancelar
        </button>
        <button
          type="button"
          onClick={handleExportar}
          disabled={exportando || conteoExport === 0}
          className={btnPrimario}
        >
          {exportando ? (
            <span className="size-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
          ) : (
            <Download size={16} />
          )}
          {exportando ? 'Generando...' : 'Descargar'}
        </button>
      </ModalFooter>
    </Modal>
  );
}
