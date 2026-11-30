import { useCallback, useEffect, useMemo, useState } from 'react'
import { ApiError } from '../../lib/api'
import { fetchFiliais, type Filial } from '../../services/filiaisApi'
import { fetchLotacoes, type Lotacao } from '../../services/lotacoesApi'
import { fetchFuncionarios, type FuncionarioListItem } from '../../services/funcionariosApi'
import {
  fetchRelatorioHorasExtras,
  type EscopoHorasExtras,
  type RelatorioHorasExtras,
} from '../../services/horasExtrasApi'
import { RelatorioPrintLayout } from './RelatorioPrintLayout'
import styles from './RelatoriosPage.module.css'

// ─── Helpers ─────────────────────────────────────────────────────────────────

function minToHHMM(min: number): string {
  const sinal = min < 0 ? '-' : ''
  const abs = Math.abs(min)
  const h = Math.floor(abs / 60)
  const m = abs % 60
  return `${sinal}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

function pad2(n: number) {
  return String(n).padStart(2, '0')
}

function primeiroDiaMesAtual(): string {
  const d = new Date()
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01`
}

function hojeIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

// ─── Component ────────────────────────────────────────────────────────────────

export function RelatorioHorasExtrasTab() {
  const [filiais, setFiliais] = useState<Filial[]>([])
  const [lotacoes, setLotacoes] = useState<Lotacao[]>([])
  const [funcionarios, setFuncionarios] = useState<FuncionarioListItem[]>([])

  const [escopo, setEscopo] = useState<EscopoHorasExtras>('empresa')
  const [filialId, setFilialId] = useState<number | ''>('')
  const [lotacaoId, setLotacaoId] = useState<number | ''>('')
  const [funcionarioId, setFuncionarioId] = useState<number | ''>('')
  const [inicio, setInicio] = useState(primeiroDiaMesAtual())
  const [fim, setFim] = useState(hojeIso())

  const [relatorio, setRelatorio] = useState<RelatorioHorasExtras | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchFiliais().then(setFiliais).catch(() => {})
    fetchLotacoes().then(setLotacoes).catch(() => {})
    fetchFuncionarios({ limit: 500, ativo: 1, controla_ponto: 1 })
      .then((r) => setFuncionarios(r.data))
      .catch(() => {})
  }, [])

  const printCompanyName = useMemo(() => {
    if (filialId !== '') return filiais.find((f) => f.id === filialId)?.nome ?? 'Empresa'
    return filiais.length === 1 ? filiais[0].nome : 'Empresa'
  }, [filialId, filiais])

  const gerar = useCallback(async () => {
    setError(null)
    if (inicio > fim) { setError('A data de início deve ser anterior à data fim.'); return }
    if (escopo === 'lotacao' && !lotacaoId) { setError('Selecione uma lotação.'); return }
    if (escopo === 'funcionario' && !funcionarioId) { setError('Selecione um funcionário.'); return }

    setLoading(true)
    try {
      const data = await fetchRelatorioHorasExtras({
        escopo,
        inicio,
        fim,
        filialId: filialId || undefined,
        lotacaoId: escopo === 'lotacao' ? (lotacaoId || undefined) : undefined,
        funcionarioId: escopo === 'funcionario' ? (funcionarioId || undefined) : undefined,
      })
      setRelatorio(data)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Erro ao gerar o relatório.')
      setRelatorio(null)
    } finally {
      setLoading(false)
    }
  }, [escopo, filialId, lotacaoId, funcionarioId, inicio, fim])

  // Modo "individual": um único colaborador — mostra detalhamento por data
  // em vez da lista resumida por colaborador.
  const colaboradorIndividual = escopo === 'funcionario' && relatorio?.colaboradores.length === 1
    ? relatorio.colaboradores[0]
    : null

  const reportTitle = `Horas Extras — ${formatDate(inicio)} a ${formatDate(fim)}`

  return (
    <>
      {/* ── Screen ────────────────────────────────────────────────── */}
      <div className={styles.screenSection}>
        <div className={styles.filterBar}>
          <div className={styles.field}>
            <label>Consulta</label>
            <select value={escopo} onChange={(e) => setEscopo(e.target.value as EscopoHorasExtras)}>
              <option value="empresa">Por empresa</option>
              <option value="lotacao">Por lotação</option>
              <option value="funcionario">Individual</option>
            </select>
          </div>

          {escopo !== 'funcionario' ? (
            <div className={styles.field}>
              <label>Filial</label>
              <select value={filialId} onChange={(e) => setFilialId(e.target.value === '' ? '' : Number(e.target.value))}>
                <option value="">Todas</option>
                {filiais.map((f) => (
                  <option key={f.id} value={f.id}>{f.nome}</option>
                ))}
              </select>
            </div>
          ) : null}

          {escopo === 'lotacao' ? (
            <div className={styles.field}>
              <label>Lotação</label>
              <select value={lotacaoId} onChange={(e) => setLotacaoId(e.target.value === '' ? '' : Number(e.target.value))}>
                <option value="">Selecione…</option>
                {lotacoes.map((l) => (
                  <option key={l.id} value={l.id}>{l.nome}</option>
                ))}
              </select>
            </div>
          ) : null}

          {escopo === 'funcionario' ? (
            <div className={styles.field}>
              <label>Funcionário</label>
              <select value={funcionarioId} onChange={(e) => setFuncionarioId(e.target.value === '' ? '' : Number(e.target.value))}>
                <option value="">Selecione…</option>
                {funcionarios.map((f) => (
                  <option key={f.id} value={f.id}>{f.nome}</option>
                ))}
              </select>
            </div>
          ) : null}

          <div className={styles.field}>
            <label>Início</label>
            <input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} />
          </div>
          <div className={styles.field}>
            <label>Fim</label>
            <input type="date" value={fim} onChange={(e) => setFim(e.target.value)} />
          </div>

          <button type="button" className={styles.btnGerar} onClick={() => void gerar()} disabled={loading}>
            {loading ? 'Gerando…' : 'Gerar'}
          </button>
          {relatorio && relatorio.colaboradores.length > 0 ? (
            <button type="button" className={styles.btnImprimir} onClick={() => window.print()}>
              Imprimir / PDF
            </button>
          ) : null}
        </div>

        {error ? <p className={styles.errorMsg}>{error}</p> : null}

        {relatorio ? (
          colaboradorIndividual ? (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Extra 50%</th>
                    <th>Extra 100%</th>
                  </tr>
                </thead>
                <tbody>
                  {colaboradorIndividual.dias.length === 0 ? (
                    <tr><td colSpan={3} className={styles.tableEmpty}>Nenhuma hora extra no período selecionado.</td></tr>
                  ) : colaboradorIndividual.dias.map((d) => (
                    <tr key={d.data}>
                      <td>{formatDate(d.data)}</td>
                      <td>{minToHHMM(d.extras_50pct_minutos)}</td>
                      <td>{minToHHMM(d.extras_100pct_minutos)}</td>
                    </tr>
                  ))}
                </tbody>
                {colaboradorIndividual.dias.length > 0 ? (
                  <tfoot>
                    <tr>
                      <td><strong>Total do período</strong></td>
                      <td><strong>{minToHHMM(colaboradorIndividual.total_extras_50pct_minutos)}</strong></td>
                      <td><strong>{minToHHMM(colaboradorIndividual.total_extras_100pct_minutos)}</strong></td>
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </div>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Matrícula</th>
                    <th>Nome</th>
                    <th>Filial</th>
                    <th>Lotação</th>
                    <th>Extra 50%</th>
                    <th>Extra 100%</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {relatorio.colaboradores.length === 0 ? (
                    <tr><td colSpan={7} className={styles.tableEmpty}>Nenhum colaborador encontrado para o filtro selecionado.</td></tr>
                  ) : relatorio.colaboradores.map((c) => (
                    <tr key={c.funcionario_id}>
                      <td>{c.matricula ?? '—'}</td>
                      <td>{c.nome}</td>
                      <td>{c.filial_nome ?? '—'}</td>
                      <td>{c.lotacao_nome ?? '—'}</td>
                      <td>{minToHHMM(c.total_extras_50pct_minutos)}</td>
                      <td>{minToHHMM(c.total_extras_100pct_minutos)}</td>
                      <td>{minToHHMM(c.total_extras_minutos)}</td>
                    </tr>
                  ))}
                </tbody>
                {relatorio.colaboradores.length > 0 ? (
                  <tfoot>
                    <tr>
                      <td colSpan={4}><strong>Total geral</strong></td>
                      <td><strong>{minToHHMM(relatorio.total_geral.extras_50pct_minutos)}</strong></td>
                      <td><strong>{minToHHMM(relatorio.total_geral.extras_100pct_minutos)}</strong></td>
                      <td><strong>{minToHHMM(relatorio.total_geral.extras_minutos)}</strong></td>
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </div>
          )
        ) : null}
      </div>

      {/* ── Print ─────────────────────────────────────────────────── */}
      {relatorio && relatorio.colaboradores.length > 0 ? (
        <div className={styles.printSection}>
          <RelatorioPrintLayout reportNum={6} reportTitle={reportTitle} companyName={printCompanyName} pageNum={1}>
            {colaboradorIndividual ? (
              <table className={styles.printTable}>
                <thead>
                  <tr><th>Data</th><th>Extra 50%</th><th>Extra 100%</th></tr>
                </thead>
                <tbody>
                  {colaboradorIndividual.dias.map((d) => (
                    <tr key={d.data}>
                      <td>{formatDate(d.data)}</td>
                      <td>{minToHHMM(d.extras_50pct_minutos)}</td>
                      <td>{minToHHMM(d.extras_100pct_minutos)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total do período</td>
                    <td>{minToHHMM(colaboradorIndividual.total_extras_50pct_minutos)}</td>
                    <td>{minToHHMM(colaboradorIndividual.total_extras_100pct_minutos)}</td>
                  </tr>
                </tfoot>
              </table>
            ) : (
              <table className={styles.printTable}>
                <thead>
                  <tr>
                    <th>Matrícula</th><th>Nome</th><th>Filial</th><th>Lotação</th>
                    <th>Extra 50%</th><th>Extra 100%</th><th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {relatorio.colaboradores.map((c) => (
                    <tr key={c.funcionario_id}>
                      <td>{c.matricula ?? ''}</td>
                      <td>{c.nome}</td>
                      <td>{c.filial_nome ?? ''}</td>
                      <td>{c.lotacao_nome ?? ''}</td>
                      <td>{minToHHMM(c.total_extras_50pct_minutos)}</td>
                      <td>{minToHHMM(c.total_extras_100pct_minutos)}</td>
                      <td>{minToHHMM(c.total_extras_minutos)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={4}>Total geral</td>
                    <td>{minToHHMM(relatorio.total_geral.extras_50pct_minutos)}</td>
                    <td>{minToHHMM(relatorio.total_geral.extras_100pct_minutos)}</td>
                    <td>{minToHHMM(relatorio.total_geral.extras_minutos)}</td>
                  </tr>
                </tfoot>
              </table>
            )}
          </RelatorioPrintLayout>
        </div>
      ) : null}
    </>
  )
}
