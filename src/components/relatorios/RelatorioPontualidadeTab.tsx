import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchFuncionarios, type FuncionarioListItem } from '../../services/funcionariosApi'
import { fetchLotacoes, type Lotacao } from '../../services/lotacoesApi'
import { fetchEspelho } from '../../services/espelhoApi'
import { minutosDaJornada, casarPrevistosComReais } from '../../pages/FichaDePonto/batidaDataHora'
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

function fmtDate(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
}

/** Dias inteiros entre duas datas "YYYY-MM-DD" (b − a). */
function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000)
}

function formatMinutosDelta(min: number): string {
  const h = Math.floor(Math.abs(min) / 60)
  const m = Math.abs(min) % 60
  const sign = min < 0 ? '-' : '+'
  if (h === 0) return `${sign}${m}min`
  if (m === 0) return `${sign}${h}h`
  return `${sign}${h}h${String(m).padStart(2, '0')}min`
}

type FilialOption = { id: number; nome: string }

type Categoria = 'ausente' | 'cedo' | 'tarde'

const CATEGORIA_LABEL: Record<Categoria, string> = {
  ausente: 'Não bateu ponto',
  cedo: 'Bateu cedo',
  tarde: 'Bateu tarde',
}

type PontualidadeRow = {
  funcionario: FuncionarioListItem
  data: string
  diaSemana: string
  horarioPrevisto: string
  horarioReal: string | null
  deltaMin: number | null
  categoria: Categoria
}

// ─── Component ────────────────────────────────────────────────────────────────

export function RelatorioPontualidadeTab() {
  const now = new Date()
  const [mes, setMes] = useState(now.getMonth() + 1)
  const [ano, setAno] = useState(now.getFullYear())
  const [filialId, setFilialId] = useState<number | ''>('')
  const [lotacaoId, setLotacaoId] = useState<number | ''>('')
  const [funcionarioId, setFuncionarioId] = useState<number | ''>('')
  const [lotacoes, setLotacoes] = useState<Lotacao[]>([])
  const [categoria, setCategoria] = useState<Categoria>('ausente')
  const [todos, setTodos] = useState<FuncionarioListItem[]>([])
  const [allRows, setAllRows] = useState<PontualidadeRow[] | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef(false)

  useEffect(() => {
    fetchFuncionarios({ limit: 1000, ativo: 1, controla_ponto: 1 })
      .then((r) => setTodos(r.data))
      .catch(() => {})
    fetchLotacoes().then(setLotacoes).catch(() => {})
  }, [])

  // Lista de funcionários restrita pela filial/lotação já escolhidas.
  const funcionariosFiltrados = useMemo(() => {
    return todos
      .filter((f) => (filialId === '' || f.filial_id === filialId) && (lotacaoId === '' || f.lotacao_id === lotacaoId))
      .sort((a, b) => a.nome.localeCompare(b.nome))
  }, [todos, filialId, lotacaoId])

  useEffect(() => {
    if (funcionarioId !== '' && !funcionariosFiltrados.some((f) => f.id === funcionarioId)) {
      setFuncionarioId('')
    }
  }, [funcionariosFiltrados, funcionarioId])

  const filiais = useMemo<FilialOption[]>(() => {
    const seen = new Map<number, string>()
    for (const f of todos) {
      if (f.filial_id != null && f.filial_nome) seen.set(f.filial_id, f.filial_nome)
    }
    return Array.from(seen.entries())
      .map(([id, nome]) => ({ id, nome }))
      .sort((a, b) => a.nome.localeCompare(b.nome))
  }, [todos])

  const printCompanyName = useMemo(() => {
    if (filialId !== '') return filiais.find((f) => f.id === filialId)?.nome ?? 'Empresa'
    return filiais.length === 1 ? filiais[0].nome : 'Empresa'
  }, [filialId, filiais])

  const anos = useMemo(() => {
    const y = now.getFullYear()
    return Array.from({ length: 5 }, (_, i) => y - 2 + i)
  }, [])

  const meses = useMemo(
    () => Array.from({ length: 12 }, (_, i) => ({ v: i + 1, l: labelMes(i + 1) })),
    [],
  )

  const gerar = useCallback(async () => {
    setError(null)
    setAllRows(null)
    abortRef.current = false

    const lista = funcionarioId !== ''
      ? todos.filter((f) => f.id === funcionarioId)
      : funcionariosFiltrados

    if (!lista.length) {
      setError('Nenhum funcionário encontrado.')
      return
    }

    setProgress({ done: 0, total: lista.length })
    const result: PontualidadeRow[] = []

    for (const func of lista) {
      if (abortRef.current) break
      try {
        const espelho = await fetchEspelho(ano, mes, func.id)
        const toleranciaAtraso = espelho.meta.tolerancia_atraso_min
        const toleranciaExtra = espelho.meta.tolerancia_extra_min
        for (const dia of espelho.dias) {
          if (dia.status === 'futuro' || dia.horarios_previstos.length === 0) continue

          const previstosMin = minutosDaJornada(dia.horarios_previstos)
          const existentes = dia.marcacoes
            .map((m) => {
              if (!m.data_hora_local) return null
              const datePart = m.data_hora_local.slice(0, 10)
              const hh = Number(m.data_hora_local.slice(11, 13))
              const mm = Number(m.data_hora_local.slice(14, 16))
              return { min: diasEntre(dia.data, datePart) * 1440 + hh * 60 + mm, hhmm: m.data_hora_local.slice(11, 16) }
            })
            .filter((e): e is { min: number; hhmm: string } => e !== null)
            .sort((a, b) => a.min - b.min)
          const existentesMin = existentes.map((e) => e.min)

          const pares = casarPrevistosComReais(previstosMin, existentesMin)
          const casadosIdx = new Set(pares.map((p) => p.previstoIdx))

          dia.horarios_previstos.forEach((horarioPrevisto, i) => {
            if (!casadosIdx.has(i)) {
              result.push({
                funcionario: func,
                data: dia.data,
                diaSemana: dia.dia_semana_label,
                horarioPrevisto,
                horarioReal: null,
                deltaMin: null,
                categoria: 'ausente',
              })
            }
          })

          for (const { previstoIdx, realIdx } of pares) {
            const delta = existentesMin[realIdx] - previstosMin[previstoIdx]
            let cat: Categoria | null = null
            if (delta > toleranciaAtraso) cat = 'tarde'
            else if (delta < -toleranciaExtra) cat = 'cedo'
            if (cat) {
              result.push({
                funcionario: func,
                data: dia.data,
                diaSemana: dia.dia_semana_label,
                horarioPrevisto: dia.horarios_previstos[previstoIdx],
                horarioReal: existentes[realIdx].hhmm,
                deltaMin: delta,
                categoria: cat,
              })
            }
          }
        }
      } catch {
        // skip on error
      }
      setProgress((p) => p ? { done: p.done + 1, total: p.total } : null)
    }

    setProgress(null)
    result.sort((a, b) => a.data === b.data ? a.funcionario.nome.localeCompare(b.funcionario.nome) : a.data.localeCompare(b.data))
    setAllRows(result)
  }, [todos, funcionariosFiltrados, funcionarioId, ano, mes])

  const rows = useMemo(() => allRows?.filter((r) => r.categoria === categoria) ?? null, [allRows, categoria])
  const progressPct = progress ? Math.round((progress.done / progress.total) * 100) : 0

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
              {filiais.map((f) => (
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
            <label>Funcionário</label>
            <select value={funcionarioId} onChange={(e) => setFuncionarioId(e.target.value === '' ? '' : Number(e.target.value))}>
              <option value="">Todos</option>
              {funcionariosFiltrados.map((f) => (
                <option key={f.id} value={f.id}>{f.nome}</option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className={styles.btnGerar}
            onClick={() => void gerar()}
            disabled={progress !== null}
          >
            {progress ? `Carregando… ${progress.done}/${progress.total}` : 'Gerar'}
          </button>
          {rows && rows.length > 0 ? (
            <button type="button" className={styles.btnImprimir} onClick={() => window.print()}>
              Imprimir / PDF
            </button>
          ) : null}
        </div>

        {allRows !== null && (
          <div className={styles.tabBar} role="tablist" style={{ marginTop: '0.5rem' }}>
            {(Object.keys(CATEGORIA_LABEL) as Categoria[]).map((c) => (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={categoria === c}
                className={`${styles.tabBtn} ${categoria === c ? styles.tabBtnActive : ''}`}
                onClick={() => setCategoria(c)}
              >
                {CATEGORIA_LABEL[c]} ({allRows.filter((r) => r.categoria === c).length})
              </button>
            ))}
          </div>
        )}

        {progress !== null ? (
          <div>
            <div className={styles.progressBar}>
              <div className={styles.progressFill} style={{ width: `${progressPct}%` }} />
            </div>
            <p className={styles.progressLabel}>{progress.done} de {progress.total} funcionários processados</p>
          </div>
        ) : null}

        {error ? <p className={styles.errorMsg}>{error}</p> : null}

        {rows !== null ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Matrícula</th>
                  <th>Nome</th>
                  <th>CPF</th>
                  <th>Data</th>
                  <th>Dia</th>
                  <th>Previsto</th>
                  <th>Real</th>
                  <th>Diferença</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={8} className={styles.tableEmpty}>Nenhum registro encontrado no período.</td></tr>
                ) : rows.map((r, i) => (
                  <tr key={`${r.funcionario.id}-${r.data}-${i}`}>
                    <td>{r.funcionario.matricula ?? '—'}</td>
                    <td>{r.funcionario.nome}</td>
                    <td>{fmtCpf(r.funcionario.cpf)}</td>
                    <td>{fmtDate(r.data)}</td>
                    <td>{r.diaSemana}</td>
                    <td>{r.horarioPrevisto}</td>
                    <td>{r.horarioReal ?? '—'}</td>
                    <td>{r.deltaMin !== null ? formatMinutosDelta(r.deltaMin) : '—'}</td>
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
            reportNum={8}
            reportTitle={`${CATEGORIA_LABEL[categoria]} — ${labelMes(mes)} de ${ano}`}
            companyName={printCompanyName}
            pageNum={1}
          >
            <table className={styles.printTable}>
              <thead>
                <tr>
                  <th>Matrícula</th>
                  <th>Nome</th>
                  <th>CPF</th>
                  <th>Data</th>
                  <th>Dia</th>
                  <th>Previsto</th>
                  <th>Real</th>
                  <th>Diferença</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={`${r.funcionario.id}-${r.data}-${i}`}>
                    <td>{r.funcionario.matricula ?? ''}</td>
                    <td>{r.funcionario.nome}</td>
                    <td>{fmtCpf(r.funcionario.cpf)}</td>
                    <td>{fmtDate(r.data)}</td>
                    <td>{r.diaSemana}</td>
                    <td>{r.horarioPrevisto}</td>
                    <td>{r.horarioReal ?? ''}</td>
                    <td>{r.deltaMin !== null ? formatMinutosDelta(r.deltaMin) : ''}</td>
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
