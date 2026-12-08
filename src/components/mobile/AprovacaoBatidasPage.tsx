import { useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider'
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs'
import { DatePicker as MuiDatePicker } from '@mui/x-date-pickers/DatePicker'
import dayjs from 'dayjs'
import type { Dayjs } from 'dayjs'
import 'dayjs/locale/pt-br'
import { ApiError } from '../../lib/api'
import type { AppShellOutletContext } from '../layout/appShellContext'
import { fetchMobileFiliais, type FilialMobileItem } from '../../services/mobileApi'
import { fetchEmpresa } from '../../services/empresaApi'
import { fetchFuncionarios, type FuncionarioListItem } from '../../services/funcionariosApi'
import { fetchLotacoes, type Lotacao } from '../../services/lotacoesApi'
import {
  fetchPendentesAprovacao,
  fetchHistoricoAprovacao,
  decidirMarcacoesMobile,
  desfazerDecisaoMobile,
  type MarcacaoPendente,
  type MarcacaoHistorico,
  type DecidirResult,
} from '../../services/aprovacaoMobileApi'
import styles from './AprovacaoBatidasPage.module.css'

dayjs.locale('pt-br')

function errMsg(e: unknown, fallback: string) {
  return e instanceof ApiError ? e.message : fallback
}

function formatDataHora(utcStr: string): string {
  // "2026-07-05 00:00:20" (UTC, sem fuso) — exibe em UTC mesmo (aproximação simples;
  // suficiente para o operador reconhecer o dia/horário da batida ao revisar).
  const d = new Date(utcStr.replace(' ', 'T') + 'Z')
  return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const STATUS_LABEL: Record<'A' | 'C' | 'N', string> = { A: 'Pendente', C: 'Aprovada', N: 'Negada' }

export function AprovacaoBatidasPage() {
  const { me, meReady } = useOutletContext<AppShellOutletContext>()

  const [filiais, setFiliais] = useState<FilialMobileItem[]>([])
  const [lotacoes, setLotacoes] = useState<Lotacao[]>([])
  const [funcionarios, setFuncionarios] = useState<FuncionarioListItem[]>([])

  const [filialId, setFilialId] = useState<number | ''>('')
  const [lotacaoId, setLotacaoId] = useState<number | ''>('')
  const [funcionarioId, setFuncionarioId] = useState<number | ''>('')
  const [dataInicio, setDataInicio] = useState<Dayjs | null>(() => dayjs().subtract(7, 'day'))
  const [dataFim, setDataFim] = useState<Dayjs | null>(() => dayjs())

  const [aba, setAba] = useState<'pendentes' | 'historico'>('pendentes')
  const [pendentes, setPendentes] = useState<MarcacaoPendente[]>([])
  const [historico, setHistorico] = useState<MarcacaoHistorico[]>([])
  const [selecionados, setSelecionados] = useState<Set<number>>(new Set())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [decidindo, setDecidindo] = useState(false)
  const [resultado, setResultado] = useState<DecidirResult | null>(null)
  const [erroDetalhes, setErroDetalhes] = useState<{ nome: string; dataHora: string; error: string }[]>([])
  const [rowLoadingId, setRowLoadingId] = useState<number | null>(null)

  const [aprovacaoAtiva, setAprovacaoAtiva] = useState<boolean | null>(null)

  useEffect(() => {
    fetchEmpresa()
      .then((emp) => setAprovacaoAtiva(Number(emp.aprovacao_mobile_ativa) === 1))
      .catch(() => setAprovacaoAtiva(false))
  }, [])

  useEffect(() => {
    fetchMobileFiliais().then(setFiliais).catch(() => {})
    fetchLotacoes().then(setLotacoes).catch(() => {})
  }, [])

  useEffect(() => {
    setFuncionarioId('')
    if (!filialId) { setFuncionarios([]); return }
    fetchFuncionarios({ limit: 1000, ativo: 1, controla_ponto: 1, filial_id: filialId, lotacao_id: lotacaoId || undefined })
      .then((r) => setFuncionarios(r.data))
      .catch(() => {})
  }, [filialId, lotacaoId])

  async function handleBuscar() {
    if (!filialId) return
    setLoading(true)
    setError(null)
    setResultado(null)
    setErroDetalhes([])
    const params = {
      filialId,
      dataInicio: dataInicio?.format('YYYY-MM-DD') ?? '',
      dataFim: dataFim?.format('YYYY-MM-DD') ?? '',
      lotacaoId: lotacaoId || undefined,
      funcionarioId: funcionarioId || undefined,
    }
    try {
      if (aba === 'historico') {
        const r = await fetchHistoricoAprovacao(params)
        setHistorico(r)
      } else {
        const r = await fetchPendentesAprovacao(params)
        setPendentes(r)
        setSelecionados(new Set(r.map((i) => i.mobile_id))) // tudo selecionado por padrão
      }
    } catch (e) {
      setError(errMsg(e, aba === 'historico' ? 'Erro ao buscar histórico.' : 'Erro ao buscar batidas pendentes.'))
      if (aba === 'historico') setHistorico([]); else setPendentes([])
    } finally {
      setLoading(false)
    }
  }

  function trocarAba(novaAba: 'pendentes' | 'historico') {
    setAba(novaAba)
    setError(null)
    setResultado(null)
    setErroDetalhes([])
    setPendentes([])
    setHistorico([])
    setSelecionados(new Set())
  }

  function toggleSelecionado(mobileId: number) {
    setSelecionados((prev) => {
      const next = new Set(prev)
      if (next.has(mobileId)) next.delete(mobileId); else next.add(mobileId)
      return next
    })
  }

  function toggleSelecionarTodos() {
    setSelecionados((prev) => (prev.size === pendentes.length ? new Set() : new Set(pendentes.map((i) => i.mobile_id))))
  }

  async function handleDecidir(itens: MarcacaoPendente[], status: 'C' | 'N') {
    if (itens.length === 0) return
    setDecidindo(true)
    setError(null)
    try {
      const r = await decidirMarcacoesMobile(itens, status)
      setResultado(r)
      const erroIds = new Set(r.erros.map((e) => e.mobile_id))
      setErroDetalhes(r.erros.map((e) => {
        const item = itens.find((i) => i.mobile_id === e.mobile_id)
        return {
          nome: item?.funcionario_nome ?? `#${e.mobile_id}`,
          dataHora: item ? formatDataHora(item.data_hora_utc) : '',
          error: e.error,
        }
      }))
      const removidosIds = new Set(itens.filter((i) => !erroIds.has(i.mobile_id)).map((i) => i.mobile_id))
      setPendentes((prev) => prev.filter((p) => !removidosIds.has(p.mobile_id)))
      setSelecionados((prev) => {
        const next = new Set(prev)
        removidosIds.forEach((id) => next.delete(id))
        return next
      })
    } catch (e) {
      setError(errMsg(e, 'Erro ao processar a decisão.'))
    } finally {
      setDecidindo(false)
      setRowLoadingId(null)
    }
  }

  async function handleDecidirLinha(item: MarcacaoPendente, status: 'C' | 'N') {
    setRowLoadingId(item.mobile_id)
    await handleDecidir([item], status)
  }

  async function handleDesfazer(item: MarcacaoHistorico) {
    if (item.status === 'C' && !window.confirm('Esta batida já foi aprovada e está gravada na ficha de ponto. Desfazer vai removê-la da ficha e deixá-la pendente de aprovação novamente. Continuar?')) {
      return
    }
    setRowLoadingId(item.mobile_id)
    setError(null)
    try {
      await desfazerDecisaoMobile(item)
      setHistorico((prev) => prev.map((h) => (h.mobile_id === item.mobile_id ? { ...h, status: 'A' } : h)))
    } catch (e) {
      setError(errMsg(e, 'Erro ao desfazer a decisão.'))
    } finally {
      setRowLoadingId(null)
    }
  }

  if (!meReady || aprovacaoAtiva === null) return <p className={styles.loading}>Carregando…</p>
  if (me?.role !== 'admin') {
    return <p className={styles.denied}>Acesso restrito a administradores.</p>
  }
  if (!aprovacaoAtiva) {
    return (
      <p className={styles.denied}>
        A aprovação de batidas do app mobile não está habilitada para esta empresa. Ative o
        parâmetro em Configuração da Empresa para usar esta tela.
      </p>
    )
  }

  const filiaisSincronizadas = filiais.filter((f) => f.pontomobile_id)
  const selecionadosItens = pendentes.filter((p) => selecionados.has(p.mobile_id))

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <div>
          <h1 className={styles.title}>Aprovação de Batidas</h1>
          <p className={styles.subtitle}>
            Revise as batidas do app mobile aguardando aprovação — confira foto e localização antes
            de aprovar ou negar.
          </p>
        </div>
      </div>

      <div className={styles.tabs}>
        <button
          type="button"
          className={`${styles.tabBtn} ${aba === 'pendentes' ? styles.tabBtnActive : ''}`}
          onClick={() => trocarAba('pendentes')}
        >
          Pendentes
        </button>
        <button
          type="button"
          className={`${styles.tabBtn} ${aba === 'historico' ? styles.tabBtnActive : ''}`}
          onClick={() => trocarAba('historico')}
        >
          Histórico
        </button>
      </div>

      <div className={styles.filterCard}>
        <div className={styles.fieldDark}>
          <label>FILIAL</label>
          <select value={filialId} onChange={(e) => setFilialId(e.target.value ? Number(e.target.value) : '')} className={styles.selectDark}>
            <option value="">Selecione a filial</option>
            {filiaisSincronizadas.map((f) => (
              <option key={f.id} value={f.id}>{f.nome}</option>
            ))}
          </select>
        </div>
        <div className={styles.fieldDark}>
          <label>LOTAÇÃO</label>
          <select value={lotacaoId} onChange={(e) => setLotacaoId(e.target.value ? Number(e.target.value) : '')} className={styles.selectDark}>
            <option value="">Todas as lotações</option>
            {lotacoes.map((l) => (
              <option key={l.id} value={l.id}>{l.nome}</option>
            ))}
          </select>
        </div>
        <div className={styles.fieldDark}>
          <label>COLABORADOR</label>
          <select value={funcionarioId} onChange={(e) => setFuncionarioId(e.target.value ? Number(e.target.value) : '')} className={styles.selectDark} disabled={!filialId}>
            <option value="">Todos os colaboradores</option>
            {funcionarios.map((f) => (
              <option key={f.id} value={f.id}>{f.nome}</option>
            ))}
          </select>
        </div>
        <LocalizationProvider dateAdapter={AdapterDayjs} adapterLocale="pt-br">
          <div className={styles.fieldDark}>
            <label>DATA INICIAL</label>
            <div className={styles.datepickerWrap}>
              <MuiDatePicker value={dataInicio} onChange={setDataInicio} format="DD/MM/YYYY" slotProps={{ textField: { size: 'small' } }} />
            </div>
          </div>
          <div className={styles.fieldDark}>
            <label>DATA FINAL</label>
            <div className={styles.datepickerWrap}>
              <MuiDatePicker value={dataFim} onChange={setDataFim} format="DD/MM/YYYY" slotProps={{ textField: { size: 'small' } }} />
            </div>
          </div>
        </LocalizationProvider>
        <button type="button" className={styles.btnBuscar} onClick={() => void handleBuscar()} disabled={loading || !filialId}>
          {loading ? 'Buscando…' : 'Buscar'}
        </button>
      </div>

      {error ? <p className={styles.error} role="alert">{error}</p> : null}

      {resultado ? (
        <div className={styles.resultPills}>
          <span className={styles.pillOk}>✓ {resultado.processados} processada(s)</span>
          {resultado.erros.length > 0 && <span className={styles.pillErr}>{resultado.erros.length} erro(s)</span>}
        </div>
      ) : null}

      {erroDetalhes.length > 0 && (
        <ul className={styles.errorList} role="alert">
          <li className={styles.errorListIntro}>
            {erroDetalhes.length === 1 ? 'Esta batida não foi processada e continua' : `Estas ${erroDetalhes.length} batidas não foram processadas e continuam`} na lista abaixo. Veja o motivo e o que fazer:
          </li>
          {erroDetalhes.map((e, idx) => (
            <li key={idx}>
              <strong>{e.nome}</strong>{e.dataHora ? ` (${e.dataHora})` : ''}: {e.error}
            </li>
          ))}
        </ul>
      )}

      {aba === 'pendentes' && pendentes.length > 0 && (
        <div className={styles.bulkBar}>
          <span className={styles.bulkCount}>{selecionados.size} de {pendentes.length} selecionada(s)</span>
          <button type="button" className={styles.btnAprovar} onClick={() => void handleDecidir(selecionadosItens, 'C')} disabled={decidindo || selecionadosItens.length === 0}>
            Aprovar selecionados
          </button>
          <button type="button" className={styles.btnNegar} onClick={() => void handleDecidir(selecionadosItens, 'N')} disabled={decidindo || selecionadosItens.length === 0}>
            Negar selecionados
          </button>
        </div>
      )}

      {aba === 'historico' ? (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Funcionário</th>
                <th>Data / Hora</th>
                <th>Turno</th>
                <th>Tipo</th>
                <th>Status</th>
                <th>Observação</th>
                <th>Foto</th>
                <th>Localização</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {historico.length === 0 ? (
                <tr>
                  <td colSpan={9} className={styles.emptyRow}>
                    {loading ? 'Buscando…' : 'Nenhuma batida encontrada para o filtro selecionado.'}
                  </td>
                </tr>
              ) : (
                historico.map((item) => (
                  <tr key={item.mobile_id}>
                    <td>{item.funcionario_nome}</td>
                    <td>{formatDataHora(item.data_hora_utc)}</td>
                    <td>{item.turno ?? '—'}</td>
                    <td>
                      <span className={`${styles.tipoBadge} ${item.tipo === 'E' ? styles.tipoEntrada : styles.tipoSaida}`}>
                        {item.tipo === 'E' ? 'Entrada' : 'Saída'}
                      </span>
                    </td>
                    <td>
                      <span className={`${styles.tipoBadge} ${
                        item.status === 'C' ? styles.statusAprovada
                        : item.status === 'N' ? styles.statusNegada
                        : styles.statusPendente}`}>
                        {STATUS_LABEL[item.status]}
                      </span>
                    </td>
                    <td>{item.observacao ?? '—'}</td>
                    <td>
                      {item.foto_url ? (
                        <a href={item.foto_url} target="_blank" rel="noreferrer">
                          <img src={item.foto_url} alt="Foto da batida" className={styles.thumb} />
                        </a>
                      ) : '—'}
                    </td>
                    <td>
                      {item.latitude != null && item.longitude != null ? (
                        <a
                          className={styles.mapLink}
                          href={`https://www.google.com/maps?q=${item.latitude},${item.longitude}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Ver no mapa
                        </a>
                      ) : '—'}
                    </td>
                    <td>
                      {item.status !== 'A' ? (
                        <button
                          type="button"
                          className={styles.btnRowNegar}
                          onClick={() => void handleDesfazer(item)}
                          disabled={rowLoadingId === item.mobile_id}
                        >
                          {rowLoadingId === item.mobile_id ? '…' : 'Desfazer'}
                        </button>
                      ) : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th><input type="checkbox" checked={pendentes.length > 0 && selecionados.size === pendentes.length} onChange={toggleSelecionarTodos} /></th>
              <th>Funcionário</th>
              <th>Data / Hora</th>
              <th>Turno</th>
              <th>Tipo</th>
              <th>Observação</th>
              <th>Foto</th>
              <th>Localização</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            {pendentes.length === 0 ? (
              <tr>
                <td colSpan={9} className={styles.emptyRow}>
                  {loading ? 'Buscando…' : 'Nenhuma batida pendente encontrada para o filtro selecionado.'}
                </td>
              </tr>
            ) : (
              pendentes.map((item) => (
                <tr key={item.mobile_id}>
                  <td><input type="checkbox" checked={selecionados.has(item.mobile_id)} onChange={() => toggleSelecionado(item.mobile_id)} /></td>
                  <td>{item.funcionario_nome}</td>
                  <td>{formatDataHora(item.data_hora_utc)}</td>
                  <td>{item.turno ?? '—'}</td>
                  <td>
                    <span className={`${styles.tipoBadge} ${item.tipo === 'E' ? styles.tipoEntrada : styles.tipoSaida}`}>
                      {item.tipo === 'E' ? 'Entrada' : 'Saída'}
                    </span>
                  </td>
                  <td>{item.observacao ?? '—'}</td>
                  <td>
                    {item.foto_url ? (
                      <a href={item.foto_url} target="_blank" rel="noreferrer">
                        <img src={item.foto_url} alt="Foto da batida" className={styles.thumb} />
                      </a>
                    ) : '—'}
                  </td>
                  <td>
                    {item.latitude != null && item.longitude != null ? (
                      <a
                        className={styles.mapLink}
                        href={`https://www.google.com/maps?q=${item.latitude},${item.longitude}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Ver no mapa
                      </a>
                    ) : '—'}
                  </td>
                  <td>
                    <div className={styles.rowActions}>
                      <button
                        type="button"
                        className={styles.btnRowAprovar}
                        onClick={() => void handleDecidirLinha(item, 'C')}
                        disabled={decidindo && rowLoadingId === item.mobile_id}
                      >
                        {decidindo && rowLoadingId === item.mobile_id ? '…' : 'Aprovar'}
                      </button>
                      <button
                        type="button"
                        className={styles.btnRowNegar}
                        onClick={() => void handleDecidirLinha(item, 'N')}
                        disabled={decidindo && rowLoadingId === item.mobile_id}
                      >
                        {decidindo && rowLoadingId === item.mobile_id ? '…' : 'Negar'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      )}
    </div>
  )
}
