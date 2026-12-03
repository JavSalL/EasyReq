'use client';

import React from 'react';
import { Check, Crown } from 'lucide-react';
import type { PerfilUsuario, Rol } from '@/lib/database.types';
import { esRolLider } from '@/lib/firestore-service';
import { etiqueta } from '@/components/ui/estilos';

export const nombreVisibleUsuario = (u: PerfilUsuario): string => u.nombre || u.correo;

export const inicialesUsuario = (u: PerfilUsuario): string =>
  nombreVisibleUsuario(u).slice(0, 2).toUpperCase();

interface SelectorRolesEquipoProps {
  roles: Rol[];
  seleccionados: string[];
  onToggle: (rolId: string) => void;
  etiquetaTexto: string;
  ariaLabel: string;
  mostrarMensajeVacio?: boolean;
}

/**
 * Selector de roles reutilizado entre la plantilla global del equipo y los ajustes locales
 * de integrantes por proyecto.
 */
export function SelectorRolesEquipo({
  roles,
  seleccionados,
  onToggle,
  etiquetaTexto,
  ariaLabel,
  mostrarMensajeVacio = false,
}: SelectorRolesEquipoProps) {
  return (
    <div>
      <span className={etiqueta}>{etiquetaTexto}</span>
      {roles.length === 0 && mostrarMensajeVacio ? (
        <p className="text-sm text-ink-subtle">No hay roles disponibles</p>
      ) : (
        <div className="flex flex-wrap gap-2" role="group" aria-label={ariaLabel}>
          {roles.map(r => {
            const seleccionado = seleccionados.includes(r.id);
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => onToggle(r.id)}
                aria-pressed={seleccionado}
                className={`inline-flex items-center gap-1 px-3 min-h-9 rounded-full text-sm font-medium border transition-colors cursor-pointer ${
                  seleccionado
                    ? 'bg-brand-solid border-brand-text text-on-solid'
                    : 'bg-sunken border-line text-ink-muted hover:border-brand-text'
                }`}
              >
                {seleccionado ? (
                  <Check size={13} />
                ) : esRolLider(r.nombre_rol) ? (
                  <Crown size={13} />
                ) : null}
                {r.nombre_rol}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function AvatarIntegranteEquipo({
  usuario,
  esLider,
  inactivo = false,
}: {
  usuario: PerfilUsuario;
  esLider: boolean;
  inactivo?: boolean;
}) {
  return (
    <div className="relative size-9 shrink-0 rounded-full bg-brand-subtle text-brand-text flex items-center justify-center text-xs font-bold">
      {inicialesUsuario(usuario)}
      {esLider && !inactivo && (
        <span
          className="absolute -top-1 -right-1 size-4 rounded-full bg-warning text-canvas flex items-center justify-center"
          title="Líder"
        >
          <Crown size={9} />
        </span>
      )}
    </div>
  );
}

export function ChipsRolesIntegrante({ roles }: { roles: Rol[] }) {
  return (
    <div className="flex flex-wrap gap-1 sm:justify-end">
      {roles.length === 0 ? (
        <span className="text-xs text-ink-subtle italic">Sin rol</span>
      ) : (
        roles.map(r => (
          <span
            key={r.id}
            className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-brand-subtle text-brand-text border border-brand-line"
          >
            {r.nombre_rol}
          </span>
        ))
      )}
    </div>
  );
}
