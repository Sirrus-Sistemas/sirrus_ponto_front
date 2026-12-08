import { useCallback, useEffect, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import type { AppShellOutletContext } from '../layout/appShellContext'
import { fetchFuncionarios, type FuncionarioListItem } from '../../services/funcionariosApi'
import { fetchMobileFiliais, type FilialMobileItem } from '../../services/mobileApi'
import { fetchLotacoes, type Lotacao } from '../../services/lotacoesApi'
import { fetchEmpresa } from '../../services/empresaApi'
import { fetchHistoricoAprovacao, type MarcacaoHistorico } from '../../services/aprovacaoMobileApi'
import { RelatorioPrintLayout } from './RelatorioPrintLayout'
import styles from './RelatoriosPage.module.css'

// ─── Helpers ─────────────────────────────────────────────────────────────────

function labelMes(m: number) {
  return new Date(2000, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long' })
}

function fmtCpf(cpf: string | null): string {
  if (!cpf) return ''
  const d = cpf.replace(/\D/g, '')
  if (d.length === 11) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
  return cpf
}

function formatDataHora(utcStr: string): string {
  const d = new Date(utcStr.replace(' ', 'T') + 'Z')
  return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function ultimoDia(ano: number, mes: number): number {
  return new Date(ano, mes, 0).getDate()
}

type NegadaRow = MarcacaoHistorico & {
  matricula: string | null
  cpf: string | null
  filial_nome: string | null
}

// ─── Component ────────────────────────────────────────────────────────────────

export function RelatorioBatidasNegadasTab() {
  const { me } = useOutletContext<AppShellOutletContext>()
  const now = new Date()
  const [mes, setMes] = useState(now.getMonth() + 1)
  const [ano, setAno] = useState(now.getFullYear())
  const [filialId, setFilialId] = useState<number | ''>('')
  const [lotacaoId, setLotacaoId] = useState<number | ''>('')
  const [funcionarioId, setFuncionarioId] = useState<number | ''>('')

  const [aprovacaoAtiva, setAprovacaoAtiva] = useState<boolean | null>(null)
  const [filiais, setFiliais] = useState<FilialMobileItem[]>([])
  const [lotacoes, setLotacoes] = useState<Lotacao[]>([])
  const [funcionarios, setFuncionarios] = useState<FuncionarioListItem[]>([])

  const [rows, setRows] = useState<NegadaRow[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchEmpresa()
      .then((emp) => setAprovacaoAtiva(Number(emp.aprovacao_mobile_ativa) === 1))
      .catch(() => setAprovacaoAtiva(false))
    fetchMobileFiliais().then(setFiliais).catch(() => {})
    fetchLotacoes().then(setLotacoes).catch(() => {})
    fetchFuncionarios({ limit: 1000, ativo: 1, controla_ponto: 1 }).then((r) => setFuncionarios(r.data)).catch(() => {})
  }, [])

  const filiaisSincronizadas = useMemo(() => filiais.filter((f) => f.pontomobile_id), [filiais])

  const funcionariosPorId = useMemo(() => {
    const m = new Map<number, FuncionarioListItem>()
    for (const f of funcionarios) m.set(f.id, f)
    return m
  }, [funcionarios])

  const anos = useMemo(() => {
    const y = now.getFullYear()
    return Array.from({ length: 5 }, (_, i) => y - 2 + i)
  }, [])

  const meses = useMemo(
    () => Array.from({ length: 12 }, (_, i) => ({ v: i + 1, l: labelMes(i + 1) })),
    [],
  )

  const printCompanyName = useMemo(() => {
    if (filialId !== '') return filiaisSincronizadas.find((f) => f.id === filialId)?.nome ?? 'Empresa'
    return filiaisSincronizadas.length === 1 ? filiaisSincronizadas[0].nome : 'Empresa'
  }, [filialId, filiaisSincronizadas])

  const gerar = useCallback(async () => {
    setError(null)
    setRows(null)

    const alvo = filialId !== '' ? filiaisSincronizadas.filter((f) => f.id === filialId) : filiaisSincronizadas
    if (alvo.length === 0) {
      setError('Nenhuma filial sincronizada com o Ponto Mobile encontrada.')
      return
    }

    setLoading(true)
    const dataInicio = `${ano}-${String(mes).padStart(2, '0')}-01`
    const dataFim = `${ano}-${String(mes).padStart(2, '0')}-${String(ultimoDia(ano, mes)).padStart(2, '0')}`

    const result: NegadaRow[] = []
    for (const filial of alvo) {
      try {
        const historico = await fetchHistoricoAprovacao({
          filialId: filial.id,
          dataInicio,
          dataFim,
          lotacaoId: lotacaoId || undefined,
          funcionarioId: funcionarioId || undefined,
        })
        for (const item of historico) {
          if (item.status !== 'N') continue
          const func = funcionariosPorId.get(item.funcionario_id)
          result.push({
            ...item,
            matricula: func?.matricula ?? null,
            cpf: func?.cpf ?? null,
            filial_nome: filial.nome,
          })
        }
      } catch {
        // pula filial com erro (ex.: não sincronizada no momento) e segue com as demais
      }
    }

    result.sort((a, b) => a.data_hora_utc.localeCompare(b.data_hora_utc));
    setLoading(false)
    setRows(result)
  }, [filialId, filiaisSincronizadas, lotacaoId, funcionarioId, ano, mes, funcionariosPorId])

  if (me?.role !== 'admin') {
    return <p className={styles.errorMsg}>Acesso restrito a administradores.</p>
  }
  if (aprovacaoAtiva === false) {
    return (
      <p className={styles.errorMsg}>
        A aprovação de batidas do app mobile não está habilitada para esta empresa. Ative o
        parâmetro em Configuração da Empresa para gerar este relatório.
      </p>
    )
  }

  return (
    <>
      {/* ── Screen ────────────────────────────────────────────────── */}
      <div className={styles.screenSection}>
        <div className={styles.filterBar}>
          <div className={styles.field}>
            <label>Mês</label>
            <select value={mes} onChange={(e) => setMes(Number(e.target.value))}>
              {meses.map((m) => (
                <option key={m.v} value={m.v}>{m.l}</option>
              ))}
            </select>
          </div>
          <div className={styles.field}>
            <label>Ano</label>
            <select value={ano} onChange={(e) => setAno(Number(e.target.value))}>
              {anos.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </div>
          <div className={styles.field}>
            <label>Filial</label>
            <select value={filialId} onChange={(e) => setFilialId(e.target.value === '' ? '' : Number(e.target.value))}>
              <option value="">Todas</option>
              {filiaisSincronizadas.map((f) => (
                <option key={f.id} value={f.id}>{f.nome}</option>
              ))}
            </select>
          </div>
          <div className={styles.field}>
            <label>Lotação</label>
            <select value={lotacaoId} onChange={(e) => setLotacaoId(e.target.value === '' ? '' : Number(e.target.value))}>
              <option value="">Todas</option>
              {lotacoes.map((l) => (
                <option key={l.id} value={l.id}>{l.nome}</option>
              ))}
            </select>
          </div>
          <div className={styles.field}>
            <label>Colaborador</label>
            <select value={funcionarioId} onChange={(e) => setFuncionarioId(e.target.value === '' ? '' : Number(e.target.value))}>
              <option value="">Todos</option>
              {funcionarios.map((f) => (
                <option key={f.id} value={f.id}>{f.nome}</option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className={styles.btnGerar}
            onClick={() => void gerar()}
            disabled={loading}
          >
            {loading ? 'Carregando…' : 'Gerar'}
          </button>
          {rows && rows.length > 0 ? (
            <button type="button" className={styles.btnImprimir} onClick={() => window.print()}>
              Imprimir / PDF
            </button>
          ) : null}
        </div>

        {error ? <p className={styles.errorMsg}>{error}</p> : null}

        {rows !== null ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Matrícula</th>
                  <th>Nome</th>
                  <th>CPF</th>
                  <th>Filial</th>
                  <th>Data / Hora</th>
                  <th>Tipo</th>
                  <th>Observação</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={7} className={styles.tableEmpty}>Nenhuma batida negada encontrada no período.</td></tr>
                ) : rows.map((r, i) => (
                  <tr key={`${r.mobile_id}-${i}`}>
                    <td>{r.matricula ?? '—'}</td>
                    <td>{r.funcionario_nome}</td>
                    <td>{fmtCpf(r.cpf)}</td>
                    <td>{r.filial_nome ?? '—'}</td>
                    <td>{formatDataHora(r.data_hora_utc)}</td>
                    <td>{r.tipo === 'E' ? 'Entrada' : 'Saída'}</td>
                    <td>{r.observacao ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {/* ── Print ─────────────────────────────────────────────────── */}
      {rows && rows.length > 0 ? (
        <div className={styles.printSection}>
          <RelatorioPrintLayout
            reportNum={7}
            reportTitle={`Batidas Negadas (App Mobile) — ${labelMes(mes)} de ${ano}`}
            companyName={printCompanyName}
            pageNum={1}
          >
            <table className={styles.printTable}>
              <thead>
                <tr>
                  <th>Matrícula</th>
                  <th>Nome</th>
                  <th>CPF</th>
                  <th>Filial</th>
                  <th>Data / Hora</th>
                  <th>Tipo</th>
                  <th>Observação</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={`${r.mobile_id}-${i}`}>
                    <td>{r.matricula ?? ''}</td>
                    <td>{r.funcionario_nome}</td>
                    <td>{fmtCpf(r.cpf)}</td>
                    <td>{r.filial_nome ?? ''}</td>
                    <td>{formatDataHora(r.data_hora_utc)}</td>
                    <td>{r.tipo === 'E' ? 'Entrada' : 'Saída'}</td>
                    <td>{r.observacao ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </RelatorioPrintLayout>
        </div>
      ) : null}
    </>
  )
}
