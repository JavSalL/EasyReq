export type TipoHallazgoAuditoria = 'contradiccion' | 'ambiguedad' | 'hueco';
export type SeveridadHallazgo = 'alta' | 'media' | 'baja';

export interface RequerimientoAuditable {
  codigo: string;
  modulo?: string;
  tipo?: string;
  prioridad?: string;
  enunciado: string;
}

export interface HallazgoAuditoria {
  tipo: TipoHallazgoAuditoria;
  severidad: SeveridadHallazgo;
  titulo: string;
  descripcion: string;
  codigos: string[];
  sugerencia: string;
  enunciado_sugerido?: string;
  modulo_sugerido?: string;
}

export interface ResultadoAuditoria {
  resumen: string;
  hallazgos: HallazgoAuditoria[];
}
