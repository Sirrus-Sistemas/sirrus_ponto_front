import { apiRequest, ApiError, getApiBaseUrl, getStoredToken, refreshAccessToken } from '../lib/api'

export type TurnoTipo = 'fixo' | 'flexivel' | 'escala'

export type Turno = {
  id: number
  empresa_id?: number
  nome: string
  entrada: string
  saida: string
  saida_intervalo?: string
  retorno_intervalo?: string
  tolerancia_atraso_min?: number
  tolerancia_extra_min?: number
  intervalo_minimo_min?: number
  carga_horaria_diaria?: string | null
  tipo?: TurnoTipo
  /** Par 2–24; ciclo diário esperado no espelho. */
  batidas_esperadas_dia?: number
  /** Array JSON com todos os horários de batidas. Suporta > 4 batidas/dia. */
  batida_times_json?: string | null
  ativo?: number
  total_funcionarios?: number
}

type ListaResponse<T> = {
  success?: boolean
  data: T
}

/** Converte TIME do MySQL (`08:00:00`) para valor de `<input type="time" />`. */
export function horaParaInput(v: string | null | undefined): string {
  if (!v) return ''
  const s = String(v).trim()
  return s.length >= 5 ? s.slice(0, 5) : s
}

export async function fetchTurnos(): Promise<Turno[]> {
  const res = await apiRequest<ListaResponse<Turno[]>>('/api/turnos')
  return Array.isArray(res.data) ? res.data : []
}

export async function fetchTurnoById(id: number): Promise<Turno | null> {
  const list = await fetchTurnos()
  return list.find((t) => t.id === id) ?? null
}

export type CreateTurnoPayload = {
  nome: string
  entrada: string
  saida_intervalo: string
  retorno_intervalo: string
  saida: string
  tolerancia_atraso_min?: number
  tolerancia_extra_min?: number
  intervalo_minimo_min?: number
  tipo?: TurnoTipo
  batidas_esperadas_dia?: number
  batida_times_json?: string | null
}

type CreateTurnoResponse = {
  success?: boolean
  data: Record<string, unknown>
}

export async function createTurno(payload: CreateTurnoPayload): Promise<Record<string, unknown>> {
  const body: CreateTurnoPayload = {
    nome: payload.nome,
    entrada: payload.entrada,
    saida_intervalo: payload.saida_intervalo,
    retorno_intervalo: payload.retorno_intervalo,
    saida: payload.saida,
    tolerancia_atraso_min: payload.tolerancia_atraso_min ?? 10,
    tolerancia_extra_min: payload.tolerancia_extra_min ?? 10,
    intervalo_minimo_min: payload.intervalo_minimo_min ?? 60,
    tipo: payload.tipo ?? 'fixo',
    batidas_esperadas_dia: payload.batidas_esperadas_dia ?? 8,
    batida_times_json: payload.batida_times_json ?? null,
  }
  const res = await apiRequest<CreateTurnoResponse>('/api/turnos', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  return res.data
}

export type UpdateTurnoPayload = Partial<{
  nome: string
  entrada: string
  saida_intervalo: string
  retorno_intervalo: string
  saida: string
  tolerancia_atraso_min: number
  tolerancia_extra_min: number
  intervalo_minimo_min: number
  tipo: TurnoTipo
  ativo: number
  batidas_esperadas_dia: number
  batida_times_json: string | null
}>

export async function updateTurno(id: number, payload: UpdateTurnoPayload): Promise<void> {
  await apiRequest(`/api/turnos/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

// ── Horários por dia da semana ────────────────────────────────────────────────

export type TurnoHorarioDia = {
  dia_semana: number       // 0=Dom … 6=Sáb
  trabalha: boolean
  entrada: string          // "HH:MM" ou ""
  saida_intervalo: string
  retorno_intervalo: string
  saida: string
  carga_minutos: number    // calculado pelo backend no save
}

type TurnoHorarioResponse = { success?: boolean; data: Array<{
  dia_semana: number
  trabalha: number
  entrada: string | null
  saida_intervalo: string | null
  retorno_intervalo: string | null
  saida: string | null
  carga_minutos: number
}> }

export async function fetchTurnoHorarios(turnoId: number): Promise<TurnoHorarioDia[]> {
  const res = await apiRequest<TurnoHorarioResponse>(`/api/turnos/${turnoId}/horarios`)
  return (res.data ?? []).map((r) => ({
    dia_semana: r.dia_semana,
    trabalha: Boolean(r.trabalha),
    entrada: horaParaInput(r.entrada),
    saida_intervalo: horaParaInput(r.saida_intervalo),
    retorno_intervalo: horaParaInput(r.retorno_intervalo),
    saida: horaParaInput(r.saida),
    carga_minutos: r.carga_minutos ?? 0,
  }))
}

export async function saveTurnoHorarios(turnoId: number, dias: TurnoHorarioDia[]): Promise<void> {
  const body = dias.map((d) => ({
    dia_semana: d.dia_semana,
    trabalha: d.trabalha ? 1 : 0,
    entrada: d.trabalha ? d.entrada || null : null,
    saida_intervalo: d.trabalha ? d.saida_intervalo || null : null,
    retorno_intervalo: d.trabalha ? d.retorno_intervalo || null : null,
    saida: d.trabalha ? d.saida || null : null,
  }))
  await apiRequest(`/api/turnos/${turnoId}/horarios`, {
    method: 'PUT',
    body: JSON.stringify(body),
  })
}

// ── Planilha (exportar para o Excel e importar de volta) ─────────────────────

export type PlanilhaErro = { linha: number; campo: string; mensagem: string }

export type PlanilhaTurnoNovo = {
  nome: string
  /** Linhas da planilha, ex.: "37 a 44". */
  linhas: string
  horas_semanais: string
  /** Tipo/tolerâncias e o horário de cada dia, já em texto. */
  detalhes: string[]
}

export type PlanilhaTurnoAlterado = {
  codigo: number
  nome: string
  linha: number
  colaboradores: number
  horas_semanais: { de: string; para: string } | null
  itens: Array<{ campo: string; de: string; para: string }>
  avisos: string[]
}

export type PlanilhaConferencia = {
  novos: PlanilhaTurnoNovo[]
  alteracoes: PlanilhaTurnoAlterado[]
  total: { novos: number; turnos_alterados: number; alteracoes: number }
  /** Devolvida ao gravar: o backend só grava se a análise ainda for a mesma. */
  assinatura: string
}

export type PlanilhaGravada = {
  novos: Array<{ codigo: number; nome: string }>
  turnos_alterados: number
  alteracoes: number
}

/** Erros linha a linha que o backend devolve (422) quando a planilha tem problemas. */
export function errosDaPlanilha(err: unknown): PlanilhaErro[] | null {
  if (!(err instanceof ApiError) || err.status !== 422) return null
  const erros = (err.body as { erros?: unknown } | null)?.erros
  return Array.isArray(erros) ? (erros as PlanilhaErro[]) : null
}

/** Baixa a planilha com todos os turnos ativos (o navegador salva o .xlsx). */
export async function exportarPlanilhaTurnos(): Promise<void> {
  const base = getApiBaseUrl()
  if (!base) throw new ApiError('Defina VITE_API_URL no arquivo .env na raiz do projeto.', 0)

  const baixar = () => {
    const token = getStoredToken()
    return fetch(`${base}/api/turnos/planilha/exportar`, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    })
  }
  let res = await baixar()
  if (res.status === 401 && (await refreshAccessToken())) res = await baixar()
  if (!res.ok) throw new ApiError('Não foi possível gerar a planilha.', res.status)

  const blob = await res.blob()
  const hoje = new Date()
  const data = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `tabelas-de-horarios-${data}.xlsx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

/** Lê a planilha e devolve o que vai mudar, sem gravar nada. */
export async function conferirPlanilhaTurnos(arquivo: File): Promise<PlanilhaConferencia> {
  const form = new FormData()
  form.append('file', arquivo)
  const res = await apiRequest<{ data: PlanilhaConferencia }>('/api/turnos/planilha/conferir', {
    method: 'POST',
    body: form,
  })
  return res.data
}

/** Grava o que foi conferido. 409 = os turnos mudaram depois da conferência. */
export async function gravarPlanilhaTurnos(arquivo: File, assinatura: string): Promise<PlanilhaGravada> {
  const form = new FormData()
  form.append('assinatura', assinatura)
  form.append('file', arquivo)
  const res = await apiRequest<{ data: PlanilhaGravada }>('/api/turnos/planilha/gravar', {
    method: 'POST',
    body: form,
  })
  return res.data
}

/** Calcula carga em minutos a partir dos horários (client-side, só para exibição) */
export function calcCargaDisplay(d: TurnoHorarioDia): string {
  if (!d.trabalha) return 'Folga'
  if (!d.entrada || !d.saida) return '—'
  const toMin = (t: string) => {
    const [h, m] = t.split(':').map(Number)
    return h * 60 + m
  }
  let min: number
  if (d.saida_intervalo && d.retorno_intervalo) {
    min = Math.max(0, (toMin(d.saida_intervalo) - toMin(d.entrada)) + (toMin(d.saida) - toMin(d.retorno_intervalo)))
  } else {
    min = Math.max(0, toMin(d.saida) - toMin(d.entrada))
  }
  const h = Math.floor(min / 60)
  const m = min % 60
  return m === 0 ? `${h}h` : `${h}h ${String(m).padStart(2, '0')}m`
}

// ─── Turno da folha por período ("Alterar turno" na Ficha de Ponto) ─────────
// Nos dias do período a folha calcula com outro turno; o cadastro do
// funcionário não muda. Ver turnoPeriodoService.js no backend.

export type TurnoPeriodo = {
  id: number
  turno_id: number
  turno_nome: string
  data_inicio: string // YYYY-MM-DD
  data_fim: string // YYYY-MM-DD
  alterado_por: string | null
  alterado_em: string | null
}

export type TurnosPeriodoMes = {
  mes_referencia: string // YYYY-MM
  /** Turno da folha sem alteração (cadastro / histórico). */
  turno_original: { id: number; nome: string } | null
  periodos: TurnoPeriodo[]
  /** Mês fechado: não dá para alterar nem desfazer. */
  fechado: boolean
  /** Parâmetro da lotação: sem ele só dá para voltar ao turno original. */
  permite_alterar: boolean
}

export type TurnoPeriodoResultado = {
  message: string
  /** Ex.: dias do período com escala gerada, que continua mandando nos horários. */
  aviso?: string | null
}

export async function fetchTurnosPeriodo(funcionarioId: number, ano: number, mes: number): Promise<TurnosPeriodoMes> {
  const qs = new URLSearchParams({ funcionario_id: String(funcionarioId), ano: String(ano), mes: String(mes) })
  const res = await apiRequest<{ success: boolean; data: TurnosPeriodoMes }>(`/api/turnos-periodo?${qs}`)
  return res.data
}

export async function alterarTurnoPeriodo(payload: {
  funcionario_id: number
  turno_id: number
  data_inicio: string
  data_fim: string
}): Promise<TurnoPeriodoResultado> {
  const res = await apiRequest<{ success: boolean; data: TurnoPeriodoResultado }>('/api/turnos-periodo', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return res.data
}

export async function restaurarTurnoPeriodo(payload: {
  funcionario_id: number
  data_inicio: string
  data_fim: string
}): Promise<TurnoPeriodoResultado> {
  const res = await apiRequest<{ success: boolean; data: TurnoPeriodoResultado }>('/api/turnos-periodo/restaurar', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return res.data
}
