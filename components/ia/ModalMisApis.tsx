'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  RefreshCw,
  Save,
  Star,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import {
  calcularAlertaConsumoKey,
  CATALOGO_PROVEEDORES_CLIENTE,
  formatearTokens,
  useMisApisIA,
  type ApiKeyUsuario,
  type ProveedorIA,
} from '@/lib/services/ai-keys-service';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { Modal, ModalBody, ModalFooter } from '@/components/ui/Modal';
import {
  btnIcono,
  btnIconoPeligro,
  btnPrimario,
  btnSecundario,
  btnSecundarioCompacto,
  campo,
  etiqueta,
  tarjeta,
} from '@/components/ui/estilos';

interface ModalMisApisProps {
  open: boolean;
  onClose: () => void;
}

const PRESETS_UMBRAL = [
  { etiqueta: 'Sin aviso', valor: '' },
  { etiqueta: '250k / día', valor: '250000' },
  { etiqueta: '1M / día', valor: '1000000' },
  { etiqueta: '5M / día', valor: '5000000' },
];

export default function ModalMisApis({ open, onClose }: ModalMisApisProps) {
  const confirmar = useConfirm();
  const {
    keys,
    proveedores,
    loading,
    error,
    crear,
    actualizar,
    eliminar,
    probar,
    recargar,
  } = useMisApisIA();

  const [formAbierto, setFormAbierto] = useState(false);
  const [editandoKey, setEditandoKey] = useState<ApiKeyUsuario | null>(null);

  const [proveedor, setProveedor] = useState<ProveedorIA>('gemini');
  const [nombre, setNombre] = useState('');
  const [modelo, setModelo] = useState(CATALOGO_PROVEEDORES_CLIENTE.gemini.modeloPorDefecto);
  const [modeloPersonalizado, setModeloPersonalizado] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [mostrarApiKey, setMostrarApiKey] = useState(false);
  const [umbralTokensDia, setUmbralTokensDia] = useState('');
  const [esPredeterminada, setEsPredeterminada] = useState(false);

  const [guardando, setGuardando] = useState(false);
  const [probandoId, setProbandoId] = useState<string | null>(null);
  const [eliminandoId, setEliminandoId] = useState<string | null>(null);

  const sinKeys = keys.length === 0;
  useEffect(() => {
    if (!open) return;
    setEditandoKey(null);
    setFormAbierto(sinKeys);
  }, [open, sinKeys]);

  const infoProveedor = proveedores[proveedor] ?? CATALOGO_PROVEEDORES_CLIENTE[proveedor];

  const limpiarFormulario = (abrir = false) => {
    setEditandoKey(null);
    setProveedor('gemini');
    setNombre('');
    setModelo(CATALOGO_PROVEEDORES_CLIENTE.gemini.modeloPorDefecto);
    setModeloPersonalizado(false);
    setApiKey('');
    setMostrarApiKey(false);
    setUmbralTokensDia('');
    setEsPredeterminada(keys.length === 0);
    setFormAbierto(abrir);
  };

  const iniciarEdicion = (k: ApiKeyUsuario) => {
    const info = proveedores[k.proveedor] ?? CATALOGO_PROVEEDORES_CLIENTE[k.proveedor];
    setEditandoKey(k);
    setProveedor(k.proveedor);
    setNombre(k.nombre);
    setModelo(k.modelo);
    setModeloPersonalizado(!info.modelosSugeridos.includes(k.modelo));
    setApiKey('');
    setMostrarApiKey(false);
    setUmbralTokensDia(k.umbral_tokens_dia ? String(k.umbral_tokens_dia) : '');
    setEsPredeterminada(k.es_predeterminada);
    setFormAbierto(true);
  };

  const cambiarProveedor = (nuevo: ProveedorIA) => {
    const info = proveedores[nuevo] ?? CATALOGO_PROVEEDORES_CLIENTE[nuevo];
    setProveedor(nuevo);
    setModelo(info.modeloPorDefecto);
    setModeloPersonalizado(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const nombreLimpio = nombre.trim();
    const modeloLimpio = modelo.trim();
    const keyLimpia = apiKey.trim();

    if (!nombreLimpio) {
      toast.error('Escribe un nombre para identificar esta API.');
      return;
    }
    if (!modeloLimpio) {
      toast.error('Indica el modelo a utilizar.');
      return;
    }
    if (!editandoKey && keyLimpia.length < 10) {
      toast.error('Pega tu clave de API válida.');
      return;
    }

    let umbralParsed: number | null = null;
    if (umbralTokensDia.trim()) {
      const n = Number(umbralTokensDia.trim());
      if (!Number.isFinite(n) || n < 1000) {
        toast.error('El aviso diario debe ser de al menos 1,000 tokens (o déjalo vacío).');
        return;
      }
      umbralParsed = Math.round(n);
    }

    setGuardando(true);
    try {
      if (editandoKey) {
        await actualizar(editandoKey.id, {
          nombre: nombreLimpio,
          modelo: modeloLimpio,
          umbralTokensDia: umbralParsed,
          esPredeterminada: esPredeterminada || undefined,
          ...(keyLimpia ? { apiKey: keyLimpia } : {}),
        });
        toast.success(`API «${nombreLimpio}» actualizada`);
      } else {
        await crear({
          nombre: nombreLimpio,
          proveedor,
          modelo: modeloLimpio,
          apiKey: keyLimpia,
          umbralTokensDia: umbralParsed,
          esPredeterminada,
        });
        toast.success(`API «${nombreLimpio}» verificada y guardada`);
      }
      limpiarFormulario(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo guardar la API.');
    } finally {
      setGuardando(false);
    }
  };

  const handleProbar = async (k: ApiKeyUsuario) => {
    setProbandoId(k.id);
    try {
      const res = await probar(k.id);
      if (res.ultimo_estado === 'ok') {
        toast.success(`«${k.nombre}» responde correctamente`);
      } else {
        toast.error(res.ultimo_error || `«${k.nombre}» reportó un problema`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo probar la conexión.');
    } finally {
      setProbandoId(null);
    }
  };

  const handleMarcarPredeterminada = async (k: ApiKeyUsuario) => {
    try {
      await actualizar(k.id, { esPredeterminada: true });
      toast.success(`«${k.nombre}» marcada como predeterminada`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo actualizar.');
    }
  };

  const handleEliminar = async (k: ApiKeyUsuario) => {
    const ok = await confirmar({
      titulo: '¿Eliminar API registrada?',
      mensaje: (
        <>
          Se eliminará <strong className="text-ink">{k.nombre}</strong> ({k.mascara}) de tu cuenta.
          Tu clave en el proveedor original no se revoca, solo se borra de EasyReq.
        </>
      ),
      textoConfirmar: 'Eliminar',
      peligro: true,
    });
    if (!ok) return;

    setEliminandoId(k.id);
    try {
      await eliminar(k.id);
      toast.success(`API «${k.nombre}» eliminada`);
      if (editandoKey?.id === k.id) limpiarFormulario(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo eliminar la API.');
    } finally {
      setEliminandoId(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Mis APIs de IA"
      description="Registra tus propias claves (Google Gemini, OpenAI o Anthropic Claude). Cada generación usará tus propios tokens y cuota."
      size="xl"
    >
      <ModalBody className="space-y-5">
        <div className="rounded-ui border border-line bg-sunken/60 px-4 py-3 text-xs text-ink-muted leading-relaxed flex items-start gap-2.5">
          <KeyRound size={16} className="text-brand-text shrink-0 mt-0.5" aria-hidden />
          <div>
            Tus claves se validan al guardar y se almacenan cifradas con AES-256-GCM vinculadas exclusivamente a tu cuenta.{' '}
            <strong className="text-ink">Nunca vuelven a mostrarse completas en pantalla</strong> y cada petición a Gemini, OpenAI o Claude consume directamente tu cuota o créditos.
          </div>
        </div>

        {/* Barra superior de acciones */}
        {!formAbierto && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-ink">
              APIs registradas ({keys.length})
            </h4>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void recargar(true)}
                disabled={loading}
                className={btnSecundarioCompacto}
              >
                <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                Actualizar consumo
              </button>
              <button
                type="button"
                onClick={() => limpiarFormulario(true)}
                className={btnPrimario}
              >
                <Plus size={15} />
                Agregar API
              </button>
            </div>
          </div>
        )}

        {/* Formulario agregar / editar API */}
        {formAbierto && (
          <form
            onSubmit={handleSubmit}
            noValidate
            className={`${tarjeta} p-4 sm:p-5 space-y-4 bg-sunken/30`}
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-ink">
                {editandoKey ? `Editar «${editandoKey.nombre}»` : 'Registrar nueva API'}
              </h4>
              {keys.length > 0 && (
                <button
                  type="button"
                  onClick={() => limpiarFormulario(false)}
                  className={btnSecundarioCompacto}
                >
                  Cancelar
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="api-proveedor" className={etiqueta}>
                  Proveedor
                </label>
                <select
                  id="api-proveedor"
                  value={proveedor}
                  disabled={Boolean(editandoKey) || guardando}
                  onChange={(e) => cambiarProveedor(e.target.value as ProveedorIA)}
                  className={campo}
                >
                  {Object.values(proveedores).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre}
                    </option>
                  ))}
                </select>
                {!editandoKey && (
                  <a
                    href={infoProveedor.urlObtenerKey}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-brand-text hover:underline"
                  >
                    Obtener clave en {infoProveedor.nombreConsola}
                    <ExternalLink size={11} aria-hidden />
                  </a>
                )}
              </div>

              <div>
                <label htmlFor="api-nombre" className={etiqueta}>
                  Nombre identificador <span className="text-danger">*</span>
                </label>
                <input
                  id="api-nombre"
                  type="text"
                  maxLength={60}
                  value={nombre}
                  disabled={guardando}
                  onChange={(e) => setNombre(e.target.value)}
                  placeholder="Ej. Gemini Personal, OpenAI Trabajo..."
                  className={campo}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label htmlFor="api-modelo" className="text-sm font-medium text-ink">
                    Modelo
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !modeloPersonalizado;
                      setModeloPersonalizado(next);
                      if (!next && !infoProveedor.modelosSugeridos.includes(modelo)) {
                        setModelo(infoProveedor.modeloPorDefecto);
                      }
                    }}
                    className="text-xs font-medium text-brand-text hover:underline cursor-pointer"
                  >
                    {modeloPersonalizado ? 'Elegir sugerido' : 'Escribir otro ID'}
                  </button>
                </div>
                {modeloPersonalizado ? (
                  <input
                    id="api-modelo"
                    type="text"
                    maxLength={80}
                    value={modelo}
                    disabled={guardando}
                    onChange={(e) => setModelo(e.target.value)}
                    placeholder={infoProveedor.modeloPorDefecto}
                    className={campo}
                  />
                ) : (
                  <select
                    id="api-modelo"
                    value={modelo}
                    disabled={guardando}
                    onChange={(e) => setModelo(e.target.value)}
                    className={campo}
                  >
                    {infoProveedor.modelosSugeridos.map((m) => (
                      <option key={m} value={m}>
                        {m}
                        {m === infoProveedor.modeloPorDefecto ? ' (recomendado)' : ''}
                      </option>
                    ))}
                  </select>
                )}
                {!infoProveedor.soportaEmbeddings && (
                  <p className="text-xs text-ink-subtle mt-1">
                    Nota: Anthropic no ofrece API de embeddings; la detección de duplicados usará análisis léxico.
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="api-key-secreta" className={etiqueta}>
                  {editandoKey ? 'Nueva clave de API (opcional)' : 'Clave de API (API Key)'}{' '}
                  {!editandoKey && <span className="text-danger">*</span>}
                </label>
                <div className="relative">
                  <input
                    id="api-key-secreta"
                    type={mostrarApiKey ? 'text' : 'password'}
                    value={apiKey}
                    disabled={guardando}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={
                      editandoKey
                        ? `Actual: ${editandoKey.mascara} (deja vacío para conservar)`
                        : infoProveedor.prefijoEjemplo
                    }
                    autoComplete="new-password"
                    spellCheck={false}
                    className={`${campo} pr-10 font-mono text-sm`}
                  />
                  <button
                    type="button"
                    onClick={() => setMostrarApiKey((v) => !v)}
                    aria-label={mostrarApiKey ? 'Ocultar clave' : 'Mostrar clave'}
                    className="absolute inset-y-0 right-0 px-2.5 flex items-center text-ink-subtle hover:text-ink cursor-pointer"
                  >
                    {mostrarApiKey ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
              <div>
                <label htmlFor="api-umbral" className={etiqueta}>
                  Aviso preventivo de tokens al día (opcional)
                </label>
                <input
                  id="api-umbral"
                  type="number"
                  min={1000}
                  step={1000}
                  value={umbralTokensDia}
                  disabled={guardando}
                  onChange={(e) => setUmbralTokensDia(e.target.value)}
                  placeholder="Sin límite de aviso"
                  className={campo}
                />
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {PRESETS_UMBRAL.map((preset) => (
                    <button
                      key={preset.etiqueta}
                      type="button"
                      onClick={() => setUmbralTokensDia(preset.valor)}
                      className={`px-2 py-0.5 rounded-full text-xs border transition-colors cursor-pointer ${
                        umbralTokensDia === preset.valor
                          ? 'bg-brand-subtle border-brand-text text-brand-text font-medium'
                          : 'bg-surface border-line text-ink-subtle hover:text-ink'
                      }`}
                    >
                      {preset.etiqueta}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pb-1">
                <label className="inline-flex items-center gap-2 text-sm text-ink cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={esPredeterminada}
                    disabled={guardando}
                    onChange={(e) => setEsPredeterminada(e.target.checked)}
                    className="size-4 accent-brand-solid cursor-pointer"
                  />
                  Usar como API predeterminada
                </label>
                <p className="text-xs text-ink-subtle mt-1">
                  También se usa al extraer texto de archivos PDF en la pestaña Contexto.
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="submit" disabled={guardando} className={btnPrimario}>
                {guardando ? (
                  <span className="size-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Save size={15} />
                )}
                {guardando
                  ? 'Validando y guardando...'
                  : editandoKey
                    ? 'Guardar cambios'
                    : 'Validar y guardar API'}
              </button>
            </div>
          </form>
        )}

        {/* Estado de carga / error */}
        {error && (
          <div className="rounded-ui border border-danger-line bg-danger-subtle px-4 py-3 text-xs text-danger">
            {error}
          </div>
        )}

        {loading && keys.length === 0 ? (
          <div className="space-y-2.5" role="status" aria-label="Cargando APIs">
            {[1, 2].map((i) => (
              <div key={i} className="h-24 rounded-ui bg-sunken animate-pulse" />
            ))}
          </div>
        ) : keys.length === 0 && !formAbierto ? (
          <div className="text-center py-8 text-sm text-ink-subtle">
            Aún no tienes APIs registradas. Agrega tu primera API para comenzar a generar requerimientos.
          </div>
        ) : (
          <ul className="space-y-3">
            {keys.map((k) => {
              const info = proveedores[k.proveedor] ?? CATALOGO_PROVEEDORES_CLIENTE[k.proveedor];
              const alerta = calcularAlertaConsumoKey(k);
              const probando = probandoId === k.id;
              const eliminando = eliminandoId === k.id;
              return (
                <li key={k.id} className={`${tarjeta} p-4 space-y-2.5`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-ink">{k.nombre}</span>
                        <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-sunken border border-line text-ink-muted">
                          {info.nombre} · <span className="font-mono">{k.modelo}</span>
                        </span>
                        {k.es_predeterminada && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-brand-subtle text-brand-text border border-brand-line">
                            <Star size={11} aria-hidden />
                            Predeterminada
                          </span>
                        )}
                        {alerta.nivel === 'ok' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-success-subtle text-success border border-success-line">
                            <CheckCircle2 size={11} aria-hidden />
                            Disponible
                          </span>
                        ) : alerta.nivel === 'advertencia' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-warning-subtle text-warning border border-warning-line">
                            <AlertTriangle size={11} aria-hidden />
                            {alerta.titulo}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-danger-subtle text-danger border border-danger-line">
                            <XCircle size={11} aria-hidden />
                            {alerta.titulo}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-subtle">
                        <span className="font-mono">{k.mascara}</span>
                        <span className="tabular-nums">
                          Hoy: <strong className="text-ink-muted">{k.llamadas_hoy}</strong>{' '}
                          {k.llamadas_hoy === 1 ? 'llamada' : 'llamadas'} ·{' '}
                          <strong className="text-ink-muted">{formatearTokens(k.tokens_hoy)}</strong>{' '}
                          tokens
                          {k.umbral_tokens_dia
                            ? ` / ${formatearTokens(k.umbral_tokens_dia)} aviso`
                            : ''}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {!k.es_predeterminada && (
                        <button
                          type="button"
                          onClick={() => handleMarcarPredeterminada(k)}
                          title="Usar por defecto"
                          className={btnSecundarioCompacto}
                        >
                          <Star size={12} />
                          Predeterminada
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={probando}
                        onClick={() => handleProbar(k)}
                        title="Probar conexión con el proveedor"
                        aria-label={`Probar ${k.nombre}`}
                        className={btnIcono}
                      >
                        <RefreshCw size={15} className={probando ? 'animate-spin' : ''} />
                      </button>
                      <button
                        type="button"
                        onClick={() => iniciarEdicion(k)}
                        title="Editar API"
                        aria-label={`Editar ${k.nombre}`}
                        className={btnIcono}
                      >
                        <Edit2 size={15} />
                      </button>
                      <button
                        type="button"
                        disabled={eliminando}
                        onClick={() => handleEliminar(k)}
                        title="Eliminar API"
                        aria-label={`Eliminar ${k.nombre}`}
                        className={btnIconoPeligro}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>

                  {k.umbral_tokens_dia && k.umbral_tokens_dia > 0 && (
                    <div className="w-full h-1.5 rounded-full bg-sunken overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          alerta.nivel === 'agotada'
                            ? 'bg-danger-solid'
                            : alerta.nivel === 'advertencia'
                              ? 'bg-warning'
                              : 'bg-brand-solid'
                        }`}
                        style={{
                          width: `${Math.min(100, Math.round((k.tokens_hoy / k.umbral_tokens_dia) * 100))}%`,
                        }}
                      />
                    </div>
                  )}

                  {alerta.nivel !== 'ok' && alerta.detalle && (
                    <p
                      className={`text-xs leading-relaxed rounded-ui px-3 py-2 border ${
                        alerta.nivel === 'advertencia'
                          ? 'bg-warning-subtle/60 border-warning-line text-warning'
                          : 'bg-danger-subtle/60 border-danger-line text-danger'
                      }`}
                    >
                      {alerta.detalle}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </ModalBody>
      <ModalFooter>
        <button type="button" onClick={onClose} className={btnSecundario}>
          Cerrar
        </button>
      </ModalFooter>
    </Modal>
  );
}
