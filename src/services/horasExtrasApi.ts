import { apiRequest } from '../lib/api'

export type EscopoHorasExtras = 'empresa' | 'lotacao' | 'funcionario'

export type DiaHoraExtra = {
  data: string
  extras_50pct_minutos: number
  extras_100pct_minutos: number
}

export type ColaboradorHorasExtras = {
  funcionario_id: number
  nome: string
  matricula: string | null
  filial_nome: string | null
  lotacao_nome: string | null
  total_extras_50pct_minutos: number
  total_extras_100pct_minutos: number
  total_extras_minutos: number
  dias: DiaHoraExtra[]
}

export type RelatorioHorasExtras = {
  periodo: { inicio: string; fim: string }
  colaboradores: ColaboradorHorasExtras[]
  total_geral: {
    extras_50pct_minutos: number
    extras_100pct_minutos: number
    extras_minutos: number
  }
}

/** Relatório de horas extras (50%/100%) por período — por empresa, lotação ou funcionário. */
export async function fetchRelatorioHorasExtras(params: {
  escopo: EscopoHorasExtras
  inicio: string
  fim: string
  filialId?: number
  lotacaoId?: number
  funcionarioId?: number
}): Promise<RelatorioHorasExtras> {
  const qs = new URLSearchParams({ escopo: params.escopo, inicio: params.inicio, fim: params.fim })
  if (params.filialId) qs.set('filial_id', String(params.filialId))
  if (params.lotacaoId) qs.set('lotacao_id', String(params.lotacaoId))
  if (params.funcionarioId) qs.set('funcionario_id', String(params.funcionarioId))
  const r = await apiRequest<{ data: RelatorioHorasExtras }>(`/api/relatorios/horas-extras?${qs}`)
  return r.data
}
