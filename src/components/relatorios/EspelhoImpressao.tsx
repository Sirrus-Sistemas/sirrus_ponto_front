import type { DiaEspelho, EspelhoPayload, MarcacaoEspelho } from '../../services/espelhoApi'
import styles from './EspelhoImpressao.module.css'

// ─── Helpers ─────────────────────────────────────────────────────────────────

function pad2(n: number) {
  return String(n).padStart(2, '0')
}

function minToHHMM(min: number): string {
  const h = Math.floor(Math.abs(min) / 60)
  const m = Math.abs(min) % 60
  return `${String(h).padStart(2, '0')}:${pad2(m)}`
}

const TURNO_LABEL_CURTO: Record<string, string> = {
  integral: '',
  '1_periodo': '1º Período',
  '2_periodo': '2º Período',
  '3_periodo': '3º Período',
  '4_periodo': '4º Período',
}

function formatDataPrint(iso: string): string {
  // "YYYY-MM-DD" → "DD/MM/AA"
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`
}

function formatDataAdmissao(iso: string): string {
  // "YYYY-MM-DD" → "DD/MM/AAAA"
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
}

function horaMin(m: MarcacaoEspelho): string {
  // data_hora_local já está no fuso local (ou é a hora local do relógio para tipo='rep').
  // Extrair HH:MM direto da string evita dupla conversão pelo fuso do navegador.
  const iso = m.data_hora_local ?? m.data_hora
  return iso.slice(11, 16)
}

function fmtCpf(cpf: string | null): string {
  if (!cpf) return ''
  const d = cpf.replace(/\D/g, '')
  if (d.length === 11) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
  return cpf
}

/** Empresa pode ser CNPJ (14 dígitos) ou, mais raramente, CPF de pessoa física (11). */
function fmtDocumentoEmpresa(doc: string | null): { label: string; valor: string } {
  if (!doc) return { label: 'CNPJ', valor: '' }
  const d = doc.replace(/\D/g, '')
  if (d.length === 14) {
    return { label: 'CNPJ', valor: `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` }
  }
  if (d.length === 11) {
    return { label: 'CPF', valor: `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` }
  }
  return { label: 'CNPJ', valor: doc }
}

// ─── Per-day row logic ────────────────────────────────────────────────────────

const NUM_SLOTS = 8 // Ent1 Sai1 Ent2 Sai2 Ent3 Sai3 Ent4 Sai4

/** Aplica slot_override: posiciona batidas fixas e preenche lacunas em ordem cronológica. */
function applySlotOverride(sorted: MarcacaoEspelho[]): (MarcacaoEspelho | null)[] {
  const slots: (MarcacaoEspelho | null)[] = new Array(NUM_SLOTS).fill(null)
  const hasOverride = sorted.some(m => m.slot_override !== null && m.slot_override !== undefined)

  if (!hasOverride) {
    // Sem override: preenche sequencialmente
    sorted.forEach((m, i) => { if (i < NUM_SLOTS) slots[i] = m })
    return slots
  }

  const overridden = sorted
    .filter(m => m.slot_override !== null && m.slot_override !== undefined)
    .sort((a, b) => (a.slot_override ?? 0) - (b.slot_override ?? 0))
  const normal = sorted.filter(m => m.slot_override === null || m.slot_override === undefined)

  for (const m of overridden) {
    const pos = m.slot_override!
    if (pos < NUM_SLOTS && slots[pos] === null) slots[pos] = m
  }
  let ni = 0
  for (let i = 0; i < NUM_SLOTS && ni < normal.length; i++) {
    if (slots[i] === null) slots[i] = normal[ni++]
  }
  return slots
}

function buildSlots(
  marcacoes: MarcacaoEspelho[],
  desconsideradas: NonNullable<DiaEspelho['marcacoes_desconsideradas']> = [],
) {
  // Deduplica por HH:MM usando data_hora_local (já no fuso correto) — igual a useFichaDePonto.ts
  function deduplicateByHHMM(items: MarcacaoEspelho[]): MarcacaoEspelho[] {
    const seenTimes = new Set<string>()
    return items.filter(m => {
      const iso = m.data_hora_local ?? m.data_hora
      const key = iso.slice(11, 16) // "HH:MM"
      if (seenTimes.has(key)) return false
      seenTimes.add(key)
      return true
    })
  }

  // REP-only punches — coluna "Marcações REP" sempre em ordem cronológica (batidas originais).
  // Inclui as desconsideradas: saem do tratamento/cálculo, mas o registro
  // original do relógio continua aparecendo aqui.
  const originaisDesconsideradas = desconsideradas.map((d) => ({
    ...d, motivo_edicao: null, original: 1, slot_override: null,
  }) as MarcacaoEspelho)
  const repPunchesSorted = [...marcacoes, ...originaisDesconsideradas]
    .filter((m) => m.tipo === 'rep')
    .sort((a, b) => new Date(a.data_hora).getTime() - new Date(b.data_hora).getTime())

  // Deduplica REP por HH:MM para consistência com a tela
  const repPunches = deduplicateByHHMM(repPunchesSorted)

  // All treated punches — coluna "Tratamento Efetuado" respeita slot_override.
  // Ordena pela hora local verdadeira (data_hora_local), igual a useFichaDePonto:
  // o data_hora cru mistura hora local (rep) com UTC (online/manual), e uma
  // batida web às 12:16 local (16:16 UTC) ficava depois de uma rep às 13:58.
  const localTime = (m: MarcacaoEspelho) => m.data_hora_local ?? m.data_hora
  const allSorted = [...marcacoes].sort((a, b) => localTime(a).localeCompare(localTime(b)))

  // Deduplica todas as batidas por HH:MM para consistência com a tela
  const allDeduped = deduplicateByHHMM(allSorted)

  const repSlots: (MarcacaoEspelho | null)[] = Array.from({ length: NUM_SLOTS }, (_, i) => repPunches[i] ?? null)
  const allSlots = applySlotOverride(allDeduped)

  // Convenção do time: justificativa manual começando com "desconsiderad..."
  // (ex.: "Desconsiderada 10:56") marca a batida como descartada/ignorada —
  // some da lista de observações em vez de poluir a coluna com uma linha por
  // batida desconsiderada. A batida em si não muda (continua contando nas
  // horas); só este texto deixa de aparecer.
  const DESCONSIDERADA_RE = /^desconsiderad/i

  // Batida formalmente desconsiderada (ação "Desconsiderar" na Ficha de Ponto,
  // ver marcacoes_desconsideradas) tampouco entra na lista de observações —
  // mesma regra da convenção por texto acima, só que pra este outro mecanismo.
  // Continua aparecendo em "Marcações REP" (registro original do relógio),
  // só não polui mais a coluna de motivo/observação.
  const motivoParts: string[] = allDeduped
    .filter((all) => all.tipo !== 'rep')
    .filter((all) => !(all.tipo === 'manual' && all.motivo_edicao && DESCONSIDERADA_RE.test(all.motivo_edicao.trim())))
    .map((all) => (all.tipo === 'manual' && all.motivo_edicao) ? all.motivo_edicao : all.tipo_label)

  const motivoStr = [...new Set(motivoParts)].join(' / ')

  return { repSlots, allSlots, motivoStr }
}

// ─── Component ───────────────────────────────────────────────────────────────

type Props = {
  espelho: EspelhoPayload
  pageNum?: number
  inline?: boolean
}

export function EspelhoImpressao({ espelho, pageNum = 1, inline = false }: Props) {
  const { meta, resumo, dias } = espelho

  // Pré-calcula os slots de cada dia uma única vez — usado tanto pra saber se
  // o período inteiro tem alguma batida no 3º/4º período (Ent 3/Sai 3/Ent 4/
  // Sai 4) quanto pra renderizar as linhas, sem repetir o buildSlots.
  const diasComSlots = dias.map((dia) => ({ dia, ...buildSlots(dia.marcacoes, dia.marcacoes_desconsideradas) }))
  // Na grande maioria dos dias só os 2 primeiros períodos (4 colunas) são
  // usados — mostrar sempre as 8 colunas deixa a impressão apertada à toa.
  // Só exibe o 3º/4º período se alguma batida do mês realmente cair neles.
  const temPeriodos3e4 = diasComSlots.some(
    ({ repSlots, allSlots }) => repSlots.slice(4).some(Boolean) || allSlots.slice(4).some(Boolean),
  )
  const numColsTempo = temPeriodos3e4 ? 8 : 4

  const now = new Date()
  const emissao = `${pad2(now.getDate())}/${pad2(now.getMonth() + 1)}/${now.getFullYear()} ${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`

  const periodoInicio = dias[0]?.data ? formatDataPrint(dias[0].data) : ''
  const periodoFim = dias[dias.length - 1]?.data ? formatDataPrint(dias[dias.length - 1].data) : ''

  // Footer — usa exclusivamente os valores calculados pelo backend (resumo)
  const totalCargaMin = dias
    .filter((d) => d.minutos_previstos != null)
    .reduce((s, d) => s + d.minutos_previstos!, 0)

  const saldoMin       = resumo.saldo_mes_minutos ?? 0
  const totalDebitoMin = resumo.total_debito_minutos ?? 0

  const totalExtras100pctMin = resumo.total_extras_100pct_minutos ?? 0
  const totalDebito100Min    = resumo.total_debito_100pct_minutos ?? 0
  const totalExtras50pctMin  = resumo.total_extras_50pct_minutos ?? 0
  const totalNoturnoMin      = resumo.total_minutos_noturno ?? 0
  const totalOcorrenciaDebitoMin  = resumo.total_ocorrencia_debito_minutos ?? 0
  const totalOcorrenciaCreditoMin = resumo.total_ocorrencia_credito_minutos ?? 0

  // No sistema antigo, o bloco Banco de Horas só saía impresso pra quem tinha
  // esse parâmetro habilitado no cadastro — hora extra de quem não tem é
  // sempre paga em folha, não faz sentido mostrar saldo acumulado.
  const mostrarBancoHoras = meta.usa_banco_horas === true
  // Saldo transportado de meses anteriores: consolidado num único número,
  // já somando as carteiras 50%/100% — só as horas GERADAS neste mês
  // continuam detalhadas por percentual (padrão Ponto Velox).
  const bancoSaldoAnterior = resumo.banco_horas_saldo_anterior_minutos ?? 0
  const bancoSaldoAtual    = resumo.banco_horas_saldo_atual_minutos ?? 0
  // Lançamento manual feito para este mês (ex.: ajuste retroativo do RH) —
  // já entra no saldo atual acima; soma também aqui pra "Horas do Mês"
  // refletir o lançamento assim que feito, em vez de só aparecer no mês
  // seguinte (misturado, sem rastro) via saldo anterior.
  const bancoAjusteManual50  = resumo.banco_horas_ajuste_manual_50pct_minutos ?? 0
  const bancoAjusteManual100 = resumo.banco_horas_ajuste_manual_100pct_minutos ?? 0
  const fmtSaldo = (min: number) => (min >= 0 ? `(+) ${minToHHMM(min)}` : `(-) ${minToHHMM(Math.abs(min))}`)
  // CLT art. 73 §1: 52min30s = 1h noturna → acréscimo = round(noturno / 7)
  const totalAcrescimoMin       = Math.round(totalNoturnoMin / 7)
  const totalHorasEmAdicionalMin = totalNoturnoMin + totalAcrescimoMin

  const empresaEndereco = [meta.empresa_endereco, meta.empresa_cidade, meta.empresa_uf]
    .filter(Boolean)
    .join(' / ')

  const turnoLabel = [meta.turno_nome, meta.turno_horario].filter(Boolean).join(' ')

  return (
    <div className={inline ? styles.blockInline : styles.block}>
      {/* ── Cabeçalho ─────────────────────────────────────────────── */}
      <div className={styles.pageHeader}>
        <div className={styles.phRow1}>
          <span className={styles.phBrand}>Sirrus.Ponto - Sistema Gerenciador &amp; Ponto Eletrônico</span>
          <span className={styles.phEmissao}>Emissão:&nbsp;&nbsp;{emissao}</span>
        </div>
        <div className={styles.phRow2}>
          <span>Relatório de Espelho do Ponto Eletrônico</span>
          <span>Empresa Registro: {meta.empresa_razao_social ?? '—'}</span>
          <span>Página:&nbsp;&nbsp;{String(pageNum).padStart(4, '0')}</span>
        </div>
        <table className={styles.phTable}>
          <tbody>
            <tr>
              <td className={styles.phLeft}>
                Funcionário:&nbsp;{meta.funcionario_matricula ?? ''}&nbsp;&nbsp;
                {meta.funcionario_nome ?? ''}&nbsp;&nbsp;
                PIS:&nbsp;{meta.funcionario_pis ?? ''}&nbsp;&nbsp;
                Matrícula:&nbsp;{meta.funcionario_matricula ?? ''}
              </td>
              {/* "Cód. Siape" saiu: o sistema não tem esse dado, o rótulo ficava
                  sempre vazio e o CNPJ ao lado parecia ser o valor dele. */}
              <td className={styles.phRight}>
                {meta.empresa_cnpj
                  ? `${fmtDocumentoEmpresa(meta.empresa_cnpj).label}: ${fmtDocumentoEmpresa(meta.empresa_cnpj).valor}`
                  : ''}
              </td>
            </tr>
            <tr>
              <td className={styles.phLeft}>
                Função:&nbsp;{meta.funcionario_cargo ?? ''}&nbsp;&nbsp;
                Período:&nbsp;{periodoInicio}&nbsp;A&nbsp;{periodoFim}&nbsp;&nbsp;
                Admissão:&nbsp;
                {meta.funcionario_data_admissao
                  ? formatDataAdmissao(meta.funcionario_data_admissao)
                  : ''}
              </td>
              <td className={styles.phRight}>
                {meta.empresa_razao_social ?? ''}{empresaEndereco ? ` / ${empresaEndereco}` : ''}
              </td>
            </tr>
          </tbody>
        </table>
        <div className={styles.phTurno}>T.Horário:&nbsp;{turnoLabel || '—'}</div>
        {(meta.turnos_alterados?.length ?? 0) > 0 && (
          <div className={styles.phTurno}>
            Turno alterado (*):&nbsp;
            {meta.turnos_alterados!
              .map((t) => `${formatDataPrint(t.data_inicio)} a ${formatDataPrint(t.data_fim)}: ${t.turno_id} ${t.turno_nome}`)
              .join(' · ')}
          </div>
        )}
      </div>

      {/* ── Tabela principal ──────────────────────────────────────── */}
      <table className={styles.table}>
        <colgroup>
          <col className={styles.cData} />
          <col className={styles.cDia} />
          {/* REP — 4 colunas fixas, mais 4 do 3º/4º período só quando usadas */}
          {Array.from({ length: numColsTempo }).map((_, i) => <col key={`crep${i}`} className={styles.cTime} />)}
          {/* Jornada — mesma regra */}
          {Array.from({ length: numColsTempo }).map((_, i) => <col key={`cjrn${i}`} className={styles.cTime} />)}
          {/* CH / Horário / Ocor */}
          <col className={styles.cCh} />
          <col className={styles.cHorario} />
          <col className={styles.cOcor} />
          {/* Motivo */}
          <col className={styles.cMotivo} />
          {/* Right cols */}
          <col className={styles.cTotal} />
          <col className={styles.cTotal} />
          <col className={styles.cTotal} />
          <col className={styles.cTotal} />
          <col className={styles.cAdn} />
          <col className={styles.cNoc} />
          <col className={styles.cTotal} />
        </colgroup>
        <thead>
          <tr className={styles.thSection}>
            <th colSpan={2}></th>
            <th colSpan={numColsTempo} className={styles.thSectionLabel}>MARCAÇÕES REP</th>
            <th colSpan={numColsTempo + 3} className={styles.thSectionLabel}>Jornada Realizada</th>
            <th colSpan={1} className={styles.thSectionLabel}>Tratamento Efetuado Sobre os Dados Originais</th>
            <th colSpan={7}></th>
          </tr>
          <tr className={styles.thCols}>
            <th>Data</th>
            <th>Dia</th>
            <th>Ent 1</th><th>Sai 1</th><th>Ent 2</th><th>Sai 2</th>
            {temPeriodos3e4 && <><th>Ent 3</th><th>Sai 3</th><th>Ent 4</th><th>Sai 4</th></>}
            <th>Ent. 1</th><th>Sai. 1</th><th>Ent. 2</th><th>Sai. 2</th>
            {temPeriodos3e4 && <><th>Ent. 3</th><th>Sai. 3</th><th>Ent. 4</th><th>Sai. 4</th></>}
            <th title="Código do Horário (tabela de horários)">CH</th><th>Horário</th><th>Ocor.</th>
            <th>Motivo</th>
            <th>Total</th><th>Extras</th><th>100%</th><th>Débito</th>
            <th>ADN</th><th>N.OC.</th><th>Total</th>
          </tr>
        </thead>
        <tbody>
          {diasComSlots.map(({ dia, repSlots, allSlots, motivoStr: motivoMarcacao }) => {
            const isOcorrencia = dia.status === 'ocorrencia'
            const isFeriado = dia.modifiers?.includes('feriado') ?? false
            const isAnomalo = dia.modifiers?.includes('jornada_anomala') ?? false

            const diaLabel =
              isFeriado
                ? 'FERIADO'
                : dia.status === 'folga'
                ? `${dia.dia_semana_label.toUpperCase()} FOLGA`
                : dia.status === 'falta'
                ? `${dia.dia_semana_label.toUpperCase()} FALTA`
                : dia.dia_semana_label.toUpperCase()

            const extras50dia = dia.extras_50pct_minutos ?? 0
            const extras = extras50dia > 0
              ? extras50dia
              : dia.saldo_minutos != null && dia.saldo_minutos > 0 ? dia.saldo_minutos : 0
            const debito = dia.saldo_minutos != null && dia.saldo_minutos < 0 ? Math.abs(dia.saldo_minutos) : 0
            const extras100 = dia.extras_100pct_minutos ?? 0
            const noturno = dia.minutos_noturno ?? 0

            const trClass = [
              styles.trData,
              isFeriado ? styles.trFeriado : '',
              dia.status === 'falta' ? styles.trFalta : '',
              dia.status === 'folga' ? styles.trFolga : '',
              isOcorrencia ? styles.trOcorrencia : '',
              isAnomalo ? styles.trAnomalo : '',
            ]
              .filter(Boolean)
              .join(' ')

            // Collapse only folga/feriado/futuro without punches. Usa dia_trabalho em vez de
            // status !== 'falta' pra não colapsar também a falta integral convertida em débito
            // (lotação com converter_falta_folha_ponto: status fica 'presente', mas o dia
            // continua sendo um dia de trabalho com débito a mostrar).
            // Occurrences always render the full row (need to show minutos_previstos in Total).
            if (!isOcorrencia && !dia.dia_trabalho && dia.marcacoes.length === 0) {
              return (
                <tr key={dia.data} className={trClass}>
                  <td>{formatDataPrint(dia.data)}</td>
                  <td colSpan={28 - 2 * (8 - numColsTempo)} className={styles.tdDiaLabel}>{diaLabel}</td>
                </tr>
              )
            }

            // Com punches, usa o valor já ajustado por ocorrência de crédito/débito
            // no dia (minutos_trabalhados_ajustado) — plain minutos_trabalhados a
            // ignora. Sem punches (dia todo coberto por ocorrência, um ou mais
            // períodos): Total = previsto + saldo já cobre os dois casos — crédito
            // (saldo 0, mostra o previsto inteiro), débito (saldo = -previsto,
            // mostra 0, como falta) e o caso misto de período (só a fração
            // efetivamente coberta por crédito conta).
            const totalExibicao =
              dia.marcacoes.length > 0
                ? dia.minutos_trabalhados_ajustado
                : isOcorrencia
                  ? (dia.minutos_previstos != null && dia.saldo_minutos != null
                      ? dia.minutos_previstos + dia.saldo_minutos
                      : dia.minutos_previstos ?? null)
                  : null

            const ocorrenciaLabel = (dia.ocorrencias && dia.ocorrencias.length > 1)
              ? dia.ocorrencias
                  .map((o) => {
                    const texto = o.tipo_ocorrencia_descricao || o.descricao || 'OCORRÊNCIA'
                    const label = TURNO_LABEL_CURTO[o.turno ?? ''] || ''
                    return label ? `${label}: ${texto}` : texto
                  })
                  .join(' + ')
              : dia.ocorrencia?.tipo_ocorrencia_descricao ||
                dia.ocorrencia?.descricao ||
                'OCORRÊNCIA'
            const motivoStr = isOcorrencia
              ? [ocorrenciaLabel, motivoMarcacao].filter(Boolean).join(' — ')
              : motivoMarcacao

            return (
              <tr key={dia.data} className={trClass}>
                <td>{formatDataPrint(dia.data)}</td>
                <td className={styles.tdDiaLabel}>{diaLabel}</td>
                {/* REP */}
                {repSlots.slice(0, numColsTempo).map((p, i) => (
                  <td key={`rep${i}`} className={styles.tdTime}>
                    {p ? horaMin(p) : '-'}
                  </td>
                ))}
                {/* Jornada */}
                {allSlots.slice(0, numColsTempo).map((p, i) => (
                  <td key={`jrn${i}`} className={styles.tdTime}>
                    {p ? horaMin(p) : '-'}
                  </td>
                ))}
                <td
                  className={`${styles.tdCh} ${dia.turno_alterado ? styles.tdChAlterado : ''}`}
                  title={dia.turno_alterado ? `Turno alterado neste dia: ${dia.turno_nome ?? ''}` : 'Código da tabela de horários'}
                >
                  {(dia.turno_id !== undefined ? dia.turno_id : meta.turno_id) ?? '-'}{dia.turno_alterado ? '*' : ''}
                </td>
                <td className={styles.tdTime}>
                  {totalExibicao != null ? minToHHMM(totalExibicao) : '-'}
                </td>
                <td>-</td>
                <td className={styles.tdMotivo} style={isAnomalo ? { backgroundColor: '#ffe6e6' } : {}}>
                  {isAnomalo && <span style={{ color: '#dc2626', fontWeight: 'bold' }}>⚠ REVISAR</span>}
                  {isAnomalo && motivoStr && ' — '}
                  {motivoStr}
                </td>
                {/* Right totals */}
                <td className={styles.tdTime}>
                  {totalExibicao != null ? minToHHMM(totalExibicao) : '00:00'}
                </td>
                <td className={styles.tdTime}>{extras ? minToHHMM(extras) : '-'}</td>
                <td className={styles.tdTime}>{extras100 ? minToHHMM(extras100) : '-'}</td>
                <td className={styles.tdTime}>{debito ? minToHHMM(debito) : '-'}</td>
                <td className={styles.tdTime}>{noturno ? minToHHMM(noturno) : '-'}</td>
                <td>0</td>
                <td className={styles.tdTime}>
                  {totalExibicao != null ? minToHHMM(totalExibicao) : '00:00'}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>

      {/* ── Rodapé ────────────────────────────────────────────────── */}
      <table className={styles.footerTable}>
        <tbody>
          <tr className={styles.footerSection}>
            <td colSpan={2} className={styles.footerSectionLabel}>
              Total Dias:&nbsp;<strong>{dias.length}</strong>&nbsp;&nbsp;
              Carga Horária:&nbsp;<strong>{minToHHMM(totalCargaMin)}</strong>
            </td>
            <td className={styles.footerSectionLabel}>Resumo de Ocorrências</td>
            <td className={styles.footerSectionLabel}>Adicional Noturno</td>
            <td className={styles.footerSectionLabel}>{mostrarBancoHoras ? 'Banco de Horas' : ''}</td>
          </tr>
          <tr>
            <td>Total Faltas:&nbsp;<strong>{resumo.dias_falta}</strong></td>
            <td>Total Extras:&nbsp;50%:&nbsp;<strong>{minToHHMM(totalExtras50pctMin)}</strong></td>
            <td className={styles.footerOcor}>DÉBITOS (-)</td>
            <td>Adicional Noturno:&nbsp;{totalNoturnoMin ? minToHHMM(totalNoturnoMin) : '0:00'}</td>
            <td>{mostrarBancoHoras ? <>Saldo Anterior:&nbsp;{fmtSaldo(bancoSaldoAnterior)}</> : null}</td>
          </tr>
          <tr>
            <td>Total 1/2 Faltas:&nbsp;0</td>
            <td>Total Débito:&nbsp;50%:&nbsp;<strong>{minToHHMM(totalDebitoMin)}</strong></td>
            <td>Total de Débito:&nbsp;<strong>{minToHHMM(totalOcorrenciaDebitoMin)}</strong></td>
            <td>Acréscimo:&nbsp;{totalAcrescimoMin ? minToHHMM(totalAcrescimoMin) : '00:00'}</td>
            <td>{mostrarBancoHoras ? <>50% Horas do Mês:&nbsp;{fmtSaldo(totalExtras50pctMin - totalDebitoMin + bancoAjusteManual50)}</> : null}</td>
          </tr>
          <tr>
            <td>Total Feriados:&nbsp;<strong>{meta.dias_feriado_calendario}</strong></td>
            <td>Total Horas:&nbsp;50%:&nbsp;
              <strong>
                {saldoMin >= 0
                  ? `(+) ${minToHHMM(saldoMin)}`
                  : `(-) ${minToHHMM(Math.abs(saldoMin))}`}
              </strong>
            </td>
            <td className={styles.footerOcor}>CRÉDITOS (+)</td>
            <td>Horas em Adicional:&nbsp;{totalHorasEmAdicionalMin ? minToHHMM(totalHorasEmAdicionalMin) : '00:00'}</td>
            <td>{mostrarBancoHoras ? <>100% Horas do Mês:&nbsp;{fmtSaldo(totalExtras100pctMin - totalDebito100Min + bancoAjusteManual100)}</> : null}</td>
          </tr>
          <tr>
            <td>Horas Trabalhadas:&nbsp;<strong>{minToHHMM(resumo.minutos_trabalhados_mes)}</strong></td>
            <td>Total Extras 100%:&nbsp;<strong>{totalExtras100pctMin ? `(+) ${minToHHMM(totalExtras100pctMin)}` : '(+) 00:00'}</strong></td>
            <td>Total de Crédito:&nbsp;<strong>{minToHHMM(totalOcorrenciaCreditoMin)}</strong></td>
            <td></td>
            <td>{mostrarBancoHoras ? <>Saldo Atual:&nbsp;<strong>{fmtSaldo(bancoSaldoAtual)}</strong></> : null}</td>
          </tr>
        </tbody>
      </table>

      {/* ── Aviso de Jornada Anomala ─────────────────────────────── */}
      {dias.some(d => d.modifiers?.includes('jornada_anomala')) && (
        <div style={{
          backgroundColor: '#fef3c7',
          border: '2px solid #f59e0b',
          borderRadius: '4px',
          padding: '12px',
          marginTop: '12px',
          fontSize: '14px',
          color: '#92400e',
          fontWeight: 'bold'
        }}>
          ⚠ ATENÇÃO: Este espelho contém dias com jornada anomala. Revise os dados marcados com "⚠ REVISAR".
        </div>
      )}

      {/* ── Assinaturas ───────────────────────────────────────────── */}
      <div className={styles.signatures}>
        <div className={styles.sigBlock}>
          <div className={styles.sigLine}></div>
          <p>{meta.empresa_razao_social ?? ''}</p>
          <p>{fmtDocumentoEmpresa(meta.empresa_cnpj).label}:&nbsp;{fmtDocumentoEmpresa(meta.empresa_cnpj).valor}</p>
        </div>
        <div className={styles.sigBlock}>
          <div className={styles.sigLine}></div>
          <p>{meta.funcionario_nome ?? ''}</p>
          <p>CPF:&nbsp;{fmtCpf(meta.funcionario_cpf)}</p>
        </div>
      </div>

      {/* ── Nota legal ────────────────────────────────────────────── */}
      <p className={styles.legal}>
        De conformidade com a Portaria MTPS 3626/91, Art. 13, este relatório substitui, para todos
        os efeitos legais, o quadro de horário de trabalho, inclusive o de menores.
      </p>
    </div>
  )
}
