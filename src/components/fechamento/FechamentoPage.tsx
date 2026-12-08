import { useCallback, useEffect, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import type { AppShellOutletContext } from '../layout/appShellContext'
import { fetchFuncionarios, type FuncionarioListItem } from '../../services/funcionariosApi'
import { fetchLotacoes, type Lotacao } from '../../services/lotacoesApi'
import {
  fetchFechamentos, fetchResumoPendencias, fecharPeriodo, reabrirPeriodo,
  type EscopoFechamento, type Fechamento, type ResumoPendencias,
} from '../../services/fechamentosApi'
import { ApiError } from '../../lib/api'
import styles from './FechamentoPage.module.css'

function labelMes(m: number) {
  return new Date(2000, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long' })
}

type Passo = {
  numero: number
  titulo: string
  descricao: string
  rota: string
  pendentes: number | null
}

export function FechamentoPage() {
  const { me } = useOutletContext<AppShellOutletContext>()
  const podeFechar = me?.role === 'admin' || me?.role === 'gestor'
  const podeReabrir = me?.role === 'admin'

  const now = new Date()
  const [mes, setMes] = useState(now.getMonth() + 1)
  const [ano, setAno] = useState(now.getFullYear())
  const [escopo, setEscopo] = useState<EscopoFechamento>('funcionario')
  const [lotacaoId, setLotacaoId] = useState<number | null>(null)
  const [funcId, setFuncId] = useState<number | null>(null)

  const [lotacoes, setLotacoes] = useState<Lotacao[]>([])
  const [funcionarios, setFuncionarios] = useState<FuncionarioListItem[]>([])

  const [resumo, setResumo] = useState<ResumoPendencias | null>(null)
  const [fechamentos, setFechamentos] = useState<Fechamento[]>([])
  const [loading, setLoading] = useState(false)
  const [acting, setActing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchLotacoes().then(setLotacoes).catch(() => {})
    fetchFuncionarios({ limit: 1000, ativo: 1 }).then((r) => setFuncionarios(r.data)).catch(() => {})
  }, [])

  const anos = useMemo(() => {
    const y = now.getFullYear()
    return Array.from({ length: 5 }, (_, i) => y - 2 + i)
  }, [])
  const meses = useMemo(() => Array.from({ length: 12 }, (_, i) => ({ v: i + 1, l: labelMes(i + 1) })), [])
  const mesReferencia = `${ano}-${String(mes).padStart(2, '0')}`

  const escopoValido = escopo === 'empresa' || (escopo === 'lotacao' ? lotacaoId != null : funcId != null)
  const escopoIdAtual = escopo === 'lotacao' ? lotacaoId : escopo === 'funcionario' ? funcId : null

  const verificar = useCallback(async () => {
    if (!escopoValido) {
      setError('Selecione o escopo antes de verificar.')
      return
    }
    setLoading(true)
    setError(null)
    try {
      const [res, fech] = await Promise.all([
        fetchResumoPendencias({ mesReferencia, escopoTipo: escopo, escopoId: escopoIdAtual }),
        fetchFechamentos(mesReferencia),
      ])
      setResumo(res)
      setFechamentos(fech)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Não foi possível verificar o período.')
    } finally {
      setLoading(false)
    }
  }, [mesReferencia, escopo, escopoIdAtual, escopoValido])

  // Fechamento que cobre exatamente o escopo selecionado (não a cascata inteira —
  // só pra saber se ESTE escopo específico já tem uma trava própria).
  const fechamentoDesteEscopo = fechamentos.find(
    (f) => f.escopo_tipo === escopo && (escopo === 'empresa' || f.escopo_id === escopoIdAtual),
  ) ?? null

  const passos: Passo[] = resumo ? [
    { numero: 1, titulo: 'Aprovação de Batidas', descricao: 'Batidas do mobile aguardando aprovação.', rota: '/mobile/aprovacao', pendentes: resumo.batidas_pendentes },
    { numero: 2, titulo: 'Aprovação de Ocorrências', descricao: 'Ocorrências enviadas pelo mobile aguardando aprovação.', rota: '/mobile/aprovacao-ocorrencias', pendentes: resumo.ocorrencias_pendentes },
    { numero: 3, titulo: 'Marcações Pendentes', descricao: 'Batidas do relógio ainda sem funcionário vinculado (empresa toda).', rota: '/relogios/marcacoes-pendentes', pendentes: resumo.marcacoes_pendentes_vinculo },
    { numero: 4, titulo: 'Manutenção das Inconsistências', descricao: 'Dias incompletos (batida ímpar ou faltando) no espelho do período.', rota: '/ficha-ponto', pendentes: resumo.dias_inconsistentes },
    { numero: 5, titulo: 'Impressão do Espelho', descricao: 'Confira e imprima o espelho antes de fechar.', rota: '/relatorios/espelho', pendentes: null },
  ] : []

  const totalPendencias = resumo
    ? resumo.batidas_pendentes + resumo.ocorrencias_pendentes + resumo.marcacoes_pendentes_vinculo + resumo.dias_inconsistentes
    : null

  async function onFechar() {
    setActing(true)
    setError(null)
    try {
      await fecharPeriodo({ escopoTipo: escopo, escopoId: escopoIdAtual, mesReferencia })
      await verificar()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Não foi possível fechar o período.')
    } finally {
      setActing(false)
    }
  }

  async function onReabrir() {
    if (!fechamentoDesteEscopo) return
    setActing(true)
    setError(null)
    try {
      await reabrirPeriodo(fechamentoDesteEscopo.id)
      await verificar()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Não foi possível reabrir o período.')
    } finally {
      setActing(false)
    }
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.header}>
        <h1 className={styles.title}>Fechamento do Período</h1>
        <p className={styles.subtitle}>
          Siga os passos em ordem — aprove o que está pendente, confira o espelho e só então feche o período.
          Pode ser feito por funcionário, por lotação ou pra empresa inteira.
        </p>
      </div>

      <div className={styles.formRow}>
        <div className={styles.field}>
          <label>Mês</label>
          <select value={mes} onChange={(e) => setMes(Number(e.target.value))}>
            {meses.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}
          </select>
        </div>
        <div className={styles.field}>
          <label>Ano</label>
          <select value={ano} onChange={(e) => setAno(Number(e.target.value))}>
            {anos.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>
        <div className={styles.field}>
          <label>Escopo</label>
          <div className={styles.radioGroup}>
            {(['funcionario', 'lotacao', 'empresa'] as EscopoFechamento[]).map((s) => (
              <label key={s} className={styles.radioLabel}>
                <input type="radio" name="escopo" value={s} checked={escopo === s} onChange={() => setEscopo(s)} />
                {s === 'empresa' ? 'Toda a empresa' : s === 'lotacao' ? 'Por lotação' : 'Por funcionário'}
              </label>
            ))}
          </div>
        </div>
        {escopo === 'lotacao' ? (
          <div className={styles.field}>
            <label>Lotação</label>
            <select value={lotacaoId ?? ''} onChange={(e) => setLotacaoId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Selecione…</option>
              {lotacoes.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
            </select>
          </div>
        ) : escopo === 'funcionario' ? (
          <div className={styles.field}>
            <label>Funcionário</label>
            <select value={funcId ?? ''} onChange={(e) => setFuncId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Selecione…</option>
              {funcionarios.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
            </select>
          </div>
        ) : null}
        <button type="button" className={styles.btnVerificar} onClick={() => void verificar()} disabled={loading}>
          {loading ? 'Verificando…' : 'Verificar período'}
        </button>
      </div>

      {error ? <p className={styles.errorMsg}>{error}</p> : null}

      {resumo ? (
        <div className={styles.steps}>
          {passos.map((p) => {
            const concluido = p.pendentes === 0
            return (
              <div key={p.numero} className={`${styles.step} ${concluido ? styles.stepDone : ''}`}>
                <div className={styles.stepNum}>{concluido ? '✓' : p.numero}</div>
                <div className={styles.stepBody}>
                  <div className={styles.stepTitle}>{p.numero}º — {p.titulo}</div>
                  <div className={styles.stepDesc}>{p.descricao}</div>
                </div>
                <div className={styles.stepStatus}>
                  {p.pendentes != null ? (
                    <span className={concluido ? styles.badgeOk : styles.badgeWarn}>
                      {concluido ? 'Nada pendente' : `${p.pendentes} pendente(s)`}
                    </span>
                  ) : null}
                  <a href={p.rota} className={styles.stepLink}>Abrir tela →</a>
                </div>
              </div>
            )
          })}

          <div className={`${styles.step} ${fechamentoDesteEscopo ? styles.stepDone : ''}`}>
            <div className={styles.stepNum}>{fechamentoDesteEscopo ? '✓' : 6}</div>
            <div className={styles.stepBody}>
              <div className={styles.stepTitle}>6º — Fechar o Período</div>
              <div className={styles.stepDesc}>
                {fechamentoDesteEscopo
                  ? `Fechado em ${new Date(fechamentoDesteEscopo.created_at).toLocaleString('pt-BR')}${fechamentoDesteEscopo.fechado_por_nome ? ` por ${fechamentoDesteEscopo.fechado_por_nome}` : ''}. Enquanto fechado, ninguém lança, edita ou aprova batida/ocorrência pra este escopo+mês.`
                  : totalPendencias && totalPendencias > 0
                    ? 'Ainda há pendências nos passos acima — revise antes de fechar (você ainda pode fechar mesmo assim, se quiser).'
                    : 'Sem pendências. Pronto para fechar.'}
              </div>
            </div>
            <div className={styles.stepStatus}>
              {fechamentoDesteEscopo ? (
                podeReabrir ? (
                  <button type="button" className={styles.btnReabrir} onClick={() => void onReabrir()} disabled={acting}>
                    {acting ? 'Reabrindo…' : 'Reabrir período'}
                  </button>
                ) : (
                  <span className={styles.badgeOk}>Fechado</span>
                )
              ) : podeFechar ? (
                <button type="button" className={styles.btnFechar} onClick={() => void onFechar()} disabled={acting}>
                  {acting ? 'Fechando…' : 'Fechar período'}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {fechamentos.length > 0 ? (
        <div className={styles.fechamentosAtivos}>
          <h2 className={styles.fechamentosTitle}>Fechamentos ativos em {labelMes(mes)}/{ano}</h2>
          <ul className={styles.fechamentosList}>
            {fechamentos.map((f) => (
              <li key={f.id}>
                {f.escopo_tipo === 'empresa' ? 'Toda a empresa' : f.escopo_tipo === 'lotacao' ? `Lotação: ${f.escopo_nome}` : `Funcionário: ${f.escopo_nome}`}
                {f.fechado_por_nome ? ` — fechado por ${f.fechado_por_nome}` : ''}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
