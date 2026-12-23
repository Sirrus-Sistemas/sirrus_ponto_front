import { apiRequest } from '../lib/api'

// ─── Tipos ────────────────────────────────────────────────────────────────────

export type StatusDia =
  | 'presente'
  | 'falta'
  | 'folga'
  | 'futuro'
  | 'sem_escala'
  | 'ocorrencia'

export type ModifierDia =
  | 'feriado'
  | 'incompleto'
  | 'escala_ausente'
  | 'sem_regime'
  | 'trabalho_em_folga'
  | 'jornada_anomala'

export type MarcacaoEspelho = {
  id: number
  data_hora: string
  data_hora_local: string | null
  tipo: string
  tipo_label: string
  motivo_edicao: string | null
  original: number
  slot_override: number | null
}

export type FeriadoDia = {
  descricao: string
  tipo: string
}

export type OcorrenciaDia = {
  id: number
  tipo: string
  /** Período inteiro da ocorrência (YYYY-MM-DD) — pode ir além do dia. */
  data_inicio?: string
  data_fim?: string
  descricao: string | null
  tipo_ocorrencia_descricao: string | null
  tipo_lancamento: 'credito' | 'debito' | null
  turno: string | null
  quantidade_horas: number | null
  informativa: boolean
}

export type DiaEspelho = {
  data: string
  dia_semana: number
  dia_semana_label: string
  status: StatusDia
  modifiers: ModifierDia[]
  dia_trabalho: boolean
  feriado: FeriadoDia | null
  /** Mantido por compatibilidade — primeira ocorrência do dia (ou a 'integral', quando existe). Ver `ocorrencias` para todas. */
  ocorrencia: OcorrenciaDia | null
  /** Todas as ocorrências do dia — pode ter mais de uma quando são de períodos diferentes (ex.: 1º e 2º período), cada uma afetando só o par de batidas do seu período. */
  ocorrencias: OcorrenciaDia[]
  marcacoes: MarcacaoEspelho[]
  /** Batidas do relógio/app desconsideradas: fora do cálculo, mas mantidas (originais). */
  marcacoes_desconsideradas?: Pick<MarcacaoEspelho, 'id' | 'data_hora' | 'data_hora_local' | 'tipo' | 'tipo_label'>[]
  /** Soma dos intervalos entre pares de batidas (1ª–2ª, 3ª–4ª, …). */
  minutos_trabalhados: number
  /** minutos_trabalhados ajustado por ocorrência de crédito/débito no dia (igual ao anterior quando não há ocorrência). Use este pra exibir o "Total" do dia. */
  minutos_trabalhados_ajustado: number
  /** Meta da jornada em dias de trabalho; null em folga/feriado/futuro. */
  minutos_previstos: number | null
  /** trabalhadas − previsto (somente quando há previsto). */
  saldo_minutos: number | null
  /** Minutos a pagar a 100% conforme regra feriado/domingo da lotação. */
  extras_100pct_minutos: number
  /** Minutos de extras 50% (somente quando dividir_extras_50_100 está ativo na lotação). */
  extras_50pct_minutos: number
  /** Minutos em período noturno (lotação: hora_inicio_adicional_noturno até 05:00). */
  minutos_noturno: number
  /** Batida ímpar (intervalo aberto) ou ciclo incompleto. */
  incompleto: boolean
  /** Dia protegido contra sobrescrita por pull do REP/mobile. */
  bloqueado: boolean
  /** Quantidade de batidas esperadas para o dia conforme turno do colaborador. */
  batidas_esperadas?: number | null
  /** Horários previstos do turno/escala para o dia (HH:MM), em hora local. */
  horarios_previstos: string[]
  /** Turno usado no cálculo deste dia. */
  turno_id?: number | null
  turno_nome?: string | null
  /** Dia dentro de um período de "Alterar turno" da Ficha de Ponto (não é o turno do cadastro). */
  turno_alterado?: boolean
}

export type ResumoEspelho = {
  minutos_trabalhados_mes: number
  dias_com_marcacao: number
  dias_incompletos: number
  total_marcacoes: number
  /** Soma(dias de trabalho): trabalhadas − previsto; null sem turno definido. */
  saldo_mes_minutos: number | null
  dias_presentes: number
  dias_falta: number
  dias_folga: number
  dias_ocorrencia: number
  total_extras_100pct_minutos: number
  total_extras_50pct_minutos: number
  /** Soma dos dias com saldo negativo (dias em débito) — independente do saldo líquido do mês. */
  total_debito_minutos: number
  /** Débito de ocorrências lançadas com tipo_hora = 'hora_100' — abate da carteira 100%, não da 50%. */
  total_debito_100pct_minutos: number
  /** "Resumo de Ocorrências": horas DECLARADAS por ocorrência lançada (não o efeito líquido no saldo). */
  total_ocorrencia_debito_minutos: number
  total_ocorrencia_credito_minutos: number
  total_minutos_noturno: number
  /** Banco de horas: saldo transportado de meses anteriores — consolidado (50%+100% somados, sem separação por percentual, padrão Ponto Velox). */
  banco_horas_saldo_anterior_minutos: number
  /** Saldo anterior + líquido deste mês (50% e 100% somados). As horas GERADAS neste mês continuam detalhadas por percentual em total_extras_50pct_minutos/total_extras_100pct_minutos. */
  banco_horas_saldo_atual_minutos: number
  /** Lançamento manual (crédito/débito) feito para este mês, carteira 50% — já somado em banco_horas_saldo_atual_minutos. */
  banco_horas_ajuste_manual_50pct_minutos: number
  /** Lançamento manual (crédito/débito) feito para este mês, carteira 100% — já somado em banco_horas_saldo_atual_minutos. */
  banco_horas_ajuste_manual_100pct_minutos: number
}

export type EspelhoMeta = {
  funcionario_id: number
  funcionario_nome: string | null
  funcionario_cargo: string | null
  funcionario_matricula: string | null
  funcionario_pis: string | null
  funcionario_cpf: string | null
  funcionario_data_admissao: string | null
  /** Cadastro do funcionário: exibe o bloco Banco de Horas na ficha impressa. */
  usa_banco_horas: boolean
  empresa_razao_social: string | null
  empresa_cnpj: string | null
  empresa_endereco: string | null
  empresa_cidade: string | null
  empresa_uf: string | null
  usa_escala: number
  turno_id: number | null
  turno_nome: string | null
  /** Lotação do funcionário libera a ação "Alterar turno" da Ficha de Ponto. */
  permite_alterar_turno?: boolean
  /** Períodos do mês com turno alterado na Ficha de Ponto ("Alterar turno"). */
  turnos_alterados?: { data_inicio: string; data_fim: string; turno_id: number; turno_nome: string }[]
  turno_horario: string | null
  minutos_previsto_dia_referencia: number | null
  dias_feriado_calendario: number
  /** Par 2–24; vem do turno do funcionário. */
  batidas_esperadas_dia?: number | null
  /** Offset de fuso horário do funcionário, ex: "-03:00". */
  tz_offset: string | null
  /** Tolerância do turno (minutos) para atraso/antecipação, usada na comparação batida a batida. */
  tolerancia_atraso_min: number
  tolerancia_extra_min: number
}

export type EspelhoPayload = {
  ano: number
  mes: number
  meta: EspelhoMeta
  dias: DiaEspelho[]
  resumo: ResumoEspelho
}

type EspelhoResponse = {
  success?: boolean
  data: EspelhoPayload
}

export async function fetchEspelho(
  ano: number,
  mes: number,
  funcionarioId?: number,
  signal?: AbortSignal,
): Promise<EspelhoPayload> {
  const qs = new URLSearchParams({ ano: String(ano), mes: String(mes) })
  if (funcionarioId != null) qs.set('funcionario_id', String(funcionarioId))
  const res = await apiRequest<EspelhoResponse>(`/api/marcacoes/espelho?${qs.toString()}`, { signal })
  return res.data
}
