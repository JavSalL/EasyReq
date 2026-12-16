'use client';

import React, { useState } from 'react';
import { AlertTriangle, KeyRound, Plus, Settings2 } from 'lucide-react';
import {
  calcularAlertaConsumoKey,
  CATALOGO_PROVEEDORES_CLIENTE,
  formatearTokens,
  type ApiKeyUsuario,
  type InfoProveedorIA,
  type ProveedorIA,
} from '@/lib/services/ai-keys-service';
import ModalMisApis from './ModalMisApis';
import { btnSecundarioCompacto } from '@/components/ui/estilos';

interface SelectorApiIAProps {
  keys: ApiKeyUsuario[];
  proveedores?: Record<ProveedorIA, InfoProveedorIA>;
  loading: boolean;
  keySeleccionadaId: string | null;
  onSeleccionar: (id: string | null) => void;
  disabled?: boolean;
}

export default function SelectorApiIA({
  keys,
  proveedores = CATALOGO_PROVEEDORES_CLIENTE,
  loading,
  keySeleccionadaId,
  onSeleccionar,
  disabled = false,
}: SelectorApiIAProps) {
  const [modalAbierto, setModalAbierto] = useState(false);

  const keyActiva = keys.find((k) => k.id === keySeleccionadaId) ?? keys[0] ?? null;
  const alerta = keyActiva ? calcularAlertaConsumoKey(keyActiva) : null;
  const alternativaSana = keys.find(
    (k) => k.id !== keyActiva?.id && calcularAlertaConsumoKey(k).nivel === 'ok'
  );

  return (
    <>
      {loading && keys.length === 0 ? (
        <div className="px-3.5 py-2.5 border-b border-line bg-sunken/40 flex items-center gap-2 text-xs text-ink-subtle">
          <span className="size-3.5 border-2 border-brand-text border-t-transparent rounded-full animate-spin" />
          Cargando tus APIs de IA...
        </div>
      ) : keys.length === 0 ? (
        <div className="px-3.5 py-2.5 border-b border-line bg-warning-subtle/60 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-warning min-w-0">
            <KeyRound size={14} className="shrink-0" aria-hidden />
            <span>
              Registra tu propia API (Google Gemini, OpenAI o Claude) para generar con IA usando tus tokens.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setModalAbierto(true)}
            className={btnSecundarioCompacto}
          >
            <Plus size={13} />
            Configurar mi API
          </button>
        </div>
      ) : (
        <div className="px-3.5 py-2 border-b border-line bg-sunken/35 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-ink-muted min-w-0 flex-1">
              <KeyRound size={13} className="text-brand-text shrink-0" aria-hidden />
              <span className="shrink-0">API a usar:</span>
              <select
                aria-label="Seleccionar API de IA"
                value={keyActiva?.id ?? ''}
                disabled={disabled}
                onChange={(e) => onSeleccionar(e.target.value || null)}
                className="min-w-0 max-w-xs flex-1 px-2.5 min-h-8 border border-line-strong rounded-ui bg-surface text-xs font-medium text-ink focus:outline-none focus:border-brand-text disabled:opacity-60"
              >
                {keys.map((k) => {
                  const info = proveedores[k.proveedor] ?? CATALOGO_PROVEEDORES_CLIENTE[k.proveedor];
                  const a = calcularAlertaConsumoKey(k);
                  const prefijoEstado =
                    a.nivel === 'agotada' || a.nivel === 'invalida'
                      ? '⚠ '
                      : a.nivel === 'advertencia'
                        ? '! '
                        : '';
                  return (
                    <option key={k.id} value={k.id}>
                      {prefijoEstado}
                      {k.nombre} — {info.nombre} ({k.modelo})
                    </option>
                  );
                })}
              </select>
            </label>

            <div className="flex items-center gap-2 shrink-0">
              {keyActiva && (
                <span
                  className="text-xs text-ink-subtle tabular-nums"
                  title="Consumo acumulado hoy con esta API"
                >
                  Hoy: {formatearTokens(keyActiva.tokens_hoy)} tokens
                  {keyActiva.umbral_tokens_dia
                    ? ` / ${formatearTokens(keyActiva.umbral_tokens_dia)}`
                    : ''}
                </span>
              )}
              <button
                type="button"
                disabled={disabled}
                onClick={() => setModalAbierto(true)}
                className={btnSecundarioCompacto}
                title="Administrar tus APIs registradas"
              >
                <Settings2 size={12} />
                Mis APIs
              </button>
            </div>
          </div>

          {alerta && alerta.nivel !== 'ok' && (
            <div
              role="status"
              className={`rounded-ui px-3 py-2 text-xs border flex flex-wrap items-center justify-between gap-2 ${
                alerta.nivel === 'advertencia'
                  ? 'bg-warning-subtle/70 border-warning-line text-warning'
                  : 'bg-danger-subtle/70 border-danger-line text-danger'
              }`}
            >
              <span className="flex items-start gap-1.5 min-w-0 flex-1">
                <AlertTriangle size={13} className="shrink-0 mt-0.5" aria-hidden />
                <span>
                  <strong>{alerta.titulo}:</strong> {alerta.detalle}
                </span>
              </span>
              {alternativaSana && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onSeleccionar(alternativaSana.id)}
                  className="px-2.5 py-1 rounded-ui bg-surface border border-line-strong text-ink font-semibold hover:bg-sunken transition-colors cursor-pointer shrink-0"
                >
                  Cambiar a «{alternativaSana.nombre}»
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <ModalMisApis open={modalAbierto} onClose={() => setModalAbierto(false)} />
    </>
  );
}
