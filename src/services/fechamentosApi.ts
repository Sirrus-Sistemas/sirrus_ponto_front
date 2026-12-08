import { apiRequest } from '../lib/api'

export type EscopoFechamento = 'empresa' | 'lotacao' | 'funcionario'

export type Fechamento = {
  id: number
  escopo_tipo: EscopoFechamento
  escopo_id: number | null
  mes_referencia: string
  created_at: string
  fechado_por_nome: string | null
  escopo_nome: string | null
}

export type ResumoPendencias = {
  batidas_pendentes: number
  ocorrencias_pendentes: number
  marcacoes_pendentes_vinculo: number
  dias_inconsistentes: number
  funcionarios_considerados: number
}

type ApiResponse<T> = { data: T }

export async function fetchFechamentos(mesReferencia: string): Promise<Fechamento[]> {
  const res = await apiRequest<ApiResponse<Fechamento[]>>(
    `/api/fechamentos?mes_referencia=${encodeURIComponent(mesReferencia)}`,
  )
  return Array.isArray(res.data) ? res.data : []
}

export async function fetchResumoPendencias(params: {
  mesReferencia: string
  escopoTipo: EscopoFechamento
  escopoId?: number | null
}): Promise<ResumoPendencias> {
  const qs = new URLSearchParams({ mes_referencia: params.mesReferencia, escopo_tipo: params.escopoTipo })
  if (params.escopoId) qs.set('escopo_id', String(params.escopoId))
  const res = await apiRequest<ApiResponse<ResumoPendencias>>(`/api/fechamentos/pendencias?${qs.toString()}`)
  return res.data
}

export async function fecharPeriodo(params: {
  escopoTipo: EscopoFechamento
  escopoId?: number | null
  mesReferencia: string
}): Promise<{ id: number }> {
  const res = await apiRequest<ApiResponse<{ id: number }>>('/api/fechamentos', {
    method: 'POST',
    body: JSON.stringify({
      escopo_tipo: params.escopoTipo,
      escopo_id: params.escopoId ?? undefined,
      mes_referencia: params.mesReferencia,
    }),
  })
  return res.data
}

export async function reabrirPeriodo(id: number): Promise<void> {
  await apiRequest(`/api/fechamentos/${id}`, { method: 'DELETE' })
}
