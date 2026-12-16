'use client';

import { Keyboard, Search, SlidersHorizontal, X } from 'lucide-react';
import type { Modelo, TipoRequerimiento } from '@/lib/database.types';
import type { ItemLeyendaSintaxis } from '@/lib/sintaxis-requerimiento';
import { BarraSintaxis, useFocoSintaxis } from '@/components/requerimientos/SintaxisRequerimiento';
import { btnSecundario, buscador, campo } from '@/components/ui/estilos';

export type Orden = 'recientes' | 'antiguos' | 'estado' | 'numero';
export type Agrupar = 'ninguno' | 'tipo' | 'modelo';

export const FILTROS_INICIALES = {
  q: '',
  estado: 'todos',
  tipo: 'todos',
  modelo: 'todos',
  // Módulo (KAN-40): 'todos', '__sin__' (sin módulo) o el nombre del módulo
  modulo: 'todos',
  orden: 'numero' as Orden,
  agrupar: 'ninguno' as Agrupar,
};

interface PropsBarraFiltrosRequerimientos {
  loading: boolean;
  totalRequerimientos: number;
  totalFiltrados: number;
  pestanasEstado: Array<{ id: string; nombre: string }>;
  filterEstado: string;
  onSelectEstado: (id: string) => void;
  conteoEstado: (id: string) => number;
  searchTerm: string;
  onSearchChange: (q: string) => void;
  panelFiltrosAbierto: boolean;
  onTogglePanelFiltros: () => void;
  filterTipo: string;
  onFilterTipoChange: (id: string) => void;
  filterModelo: string;
  onFilterModeloChange: (id: string) => void;
  filterModulo: string;
  onFilterModuloChange: (mod: string) => void;
  agrupar: Agrupar;
  onAgruparChange: (a: Agrupar) => void;
  orden: Orden;
  onOrdenChange: (o: Orden) => void;
  tiposReq: TipoRequerimiento[];
  modelos: Modelo[];
  modulosProyecto: string[];
  hayFiltros: boolean;
  filtrosActivos: Array<{ clave: string; etiqueta: string; quitar: () => void }>;
  onLimpiarFiltros: () => void;
  onAbrirAtajos: () => void;
  leyendaLista: ItemLeyendaSintaxis[];
  mostrarSintaxisLista: boolean;
  onCambiarMostrarSintaxis: (v: boolean) => void;
  focoSintaxisLista: ReturnType<typeof useFocoSintaxis>;
}

/**
 * Control segmentado por estado, buscador, filtros desplegables, chips activos y
 * barra de resaltado sintáctico de la lista de requerimientos.
 */
export default function BarraFiltrosRequerimientos({
  loading,
  totalRequerimientos,
  totalFiltrados,
  pestanasEstado,
  filterEstado,
  onSelectEstado,
  conteoEstado,
  searchTerm,
  onSearchChange,
  panelFiltrosAbierto,
  onTogglePanelFiltros,
  filterTipo,
  onFilterTipoChange,
  filterModelo,
  onFilterModeloChange,
  filterModulo,
  onFilterModuloChange,
  agrupar,
  onAgruparChange,
  orden,
  onOrdenChange,
  tiposReq,
  modelos,
  modulosProyecto,
  hayFiltros,
  filtrosActivos,
  onLimpiarFiltros,
  onAbrirAtajos,
  leyendaLista,
  mostrarSintaxisLista,
  onCambiarMostrarSintaxis,
  focoSintaxisLista,
}: PropsBarraFiltrosRequerimientos) {
  const selectFiltro = campo;

  return (
    <>
      {/* Estados: control segmentado (no pestañas), para no confundirse con
          las secciones del proyecto que van justo arriba */}
      {!loading && totalRequerimientos > 0 && (
        <div className="overflow-x-auto custom-scrollbar -mx-1 px-1">
          <div
            role="group"
            aria-label="Filtrar por estado"
            className="inline-flex gap-1 p-1 rounded-ui bg-sunken"
          >
            {pestanasEstado.map((p) => {
              const activa = filterEstado === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectEstado(p.id)}
                  aria-pressed={activa}
                  className={`shrink-0 px-3 min-h-9 pointer-coarse:min-h-11 rounded-ui text-sm whitespace-nowrap transition-colors cursor-pointer ${
                    activa
                      ? 'bg-surface text-ink font-semibold'
                      : 'text-ink-muted font-medium hover:text-ink'
                  }`}
                >
                  {p.nombre}
                  <span className="ml-1.5 text-xs tabular-nums text-ink-subtle">
                    {conteoEstado(p.id)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Búsqueda y filtros: una sola fila; el detalle se abre bajo demanda */}
      <div className="space-y-3">
        <div className="flex gap-2">
          <div className="relative flex-1 min-w-0">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-ink-subtle">
              <Search size={14} />
            </div>
            <input
              type="search"
              placeholder="Buscar enunciado o número (REQ-014)..."
              aria-label="Buscar requerimientos"
              value={searchTerm}
              onChange={(e) => onSearchChange(e.target.value)}
              className={buscador}
            />
          </div>
          <button
            type="button"
            onClick={onTogglePanelFiltros}
            aria-expanded={panelFiltrosAbierto}
            aria-controls="panel-filtros-req"
            className={`${btnSecundario} shrink-0`}
          >
            <SlidersHorizontal size={16} aria-hidden />
            <span className="hidden sm:inline">Filtros</span>
            {filtrosActivos.length > 0 && (
              <span className="min-w-5 h-5 px-1.5 rounded-full bg-brand-solid text-on-solid text-xs font-semibold leading-5 tabular-nums">
                {filtrosActivos.length}
              </span>
            )}
          </button>
        </div>

        {panelFiltrosAbierto && (
          <div
            id="panel-filtros-req"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 p-3 rounded-ui bg-sunken"
          >
            <label className="text-sm text-ink-muted space-y-1">
              <span className="block font-medium">Tipo</span>
              <select
                value={filterTipo}
                onChange={(e) => onFilterTipoChange(e.target.value)}
                className={selectFiltro}
              >
                <option value="todos">Todos los tipos</option>
                {tiposReq.map((t) => (
                  <option key={t.tipo_req} value={t.tipo_req}>
                    {t.nombre}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm text-ink-muted space-y-1">
              <span className="block font-medium">Modelo</span>
              <select
                value={filterModelo}
                onChange={(e) => onFilterModeloChange(e.target.value)}
                className={selectFiltro}
              >
                <option value="todos">Todos los modelos</option>
                {modelos.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nombre}
                  </option>
                ))}
              </select>
            </label>
            {(modulosProyecto.length > 0 || filterModulo !== 'todos') && (
              <label className="text-sm text-ink-muted space-y-1">
                <span className="block font-medium">Módulo</span>
                <select
                  value={filterModulo}
                  onChange={(e) => onFilterModuloChange(e.target.value)}
                  className={selectFiltro}
                >
                  <option value="todos">Todos los módulos</option>
                  {modulosProyecto.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                  <option value="__sin__">Sin módulo</option>
                </select>
              </label>
            )}
            <label className="text-sm text-ink-muted space-y-1">
              <span className="block font-medium">Agrupar</span>
              <select
                value={agrupar}
                onChange={(e) => onAgruparChange(e.target.value as Agrupar)}
                className={selectFiltro}
              >
                <option value="ninguno">Sin agrupar</option>
                <option value="tipo">Por tipo</option>
                <option value="modelo">Por modelo</option>
              </select>
            </label>
            <label className="text-sm text-ink-muted space-y-1">
              <span className="block font-medium">Ordenar</span>
              <select
                value={orden}
                onChange={(e) => onOrdenChange(e.target.value as Orden)}
                className={selectFiltro}
              >
                <option value="numero">Por número</option>
                <option value="recientes">Más recientes</option>
                <option value="antiguos">Más antiguos</option>
                <option value="estado">Por estado</option>
              </select>
            </label>
          </div>
        )}

        {!loading && totalRequerimientos > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-ink-subtle">
            <span aria-live="polite" className="font-medium">
              {hayFiltros
                ? `Mostrando ${totalFiltrados} de ${totalRequerimientos}`
                : `${totalRequerimientos} ${totalRequerimientos === 1 ? 'requerimiento' : 'requerimientos'}`}
            </span>
            {filtrosActivos.map((f) => (
              <button
                key={f.clave}
                type="button"
                onClick={f.quitar}
                aria-label={`Quitar filtro ${f.etiqueta}`}
                className="inline-flex items-center gap-1 pl-2.5 pr-1.5 min-h-7 pointer-coarse:min-h-10 rounded-full bg-sunken text-ink text-xs font-medium hover:bg-sunken-strong transition-colors cursor-pointer"
              >
                {f.etiqueta}
                <X size={12} aria-hidden />
              </button>
            ))}
            {hayFiltros && (
              <button
                type="button"
                onClick={onLimpiarFiltros}
                className="font-semibold text-brand-text hover:underline cursor-pointer"
              >
                Quitar filtros
              </button>
            )}
            <button
              type="button"
              onClick={onAbrirAtajos}
              className="ml-auto hidden pointer-fine:inline-flex items-center gap-1.5 text-ink-subtle hover:text-ink cursor-pointer"
            >
              <Keyboard size={15} aria-hidden />
              Atajos
              <kbd className="px-1.5 rounded border border-line-strong text-xs font-sans">?</kbd>
            </button>
          </div>
        )}
        {!loading && leyendaLista.length > 0 && (
          <BarraSintaxis
            activo={mostrarSintaxisLista}
            onCambiarActivo={onCambiarMostrarSintaxis}
            items={leyendaLista}
            foco={focoSintaxisLista}
          />
        )}
      </div>
    </>
  );
}
