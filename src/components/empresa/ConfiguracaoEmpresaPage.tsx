import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchEmpresa, updateEmpresaMunicipio, updateAprovacaoMobile, updateAprovacaoMobileAutomatica, type EmpresaInfo } from '../../services/empresaApi'
import { fetchMunicipios, type Municipio } from '../../services/municipiosApi'
import { fetchLotacoes } from '../../services/lotacoesApi'
import { fetchTurnos } from '../../services/turnosApi'
import { fetchFuncionarios } from '../../services/funcionariosApi'
import { fetchPodeImportarBancoHoras } from '../../services/bancoHorasApi'
import styles from './ConfiguracaoEmpresaPage.module.css'

export function ConfiguracaoEmpresaPage() {
  const [empresa, setEmpresa] = useState<EmpresaInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; msg: string } | null>(null)

  // Município selecionado
  const [municipioId, setMunicipioId] = useState<number | null>(null)
  const [municipioQuery, setMunicipioQuery] = useState('')
  const [municipioResults, setMunicipioResults] = useState<Municipio[]>([])
  const [municipioOpen, setMunicipioOpen] = useState(false)
  const [municipioFuso, setMunicipioFuso] = useState<string | null>(null)

  // Aprovação de batidas mobile
  const [aprovacaoAtiva, setAprovacaoAtiva] = useState(false)
  const [savingAprovacao, setSavingAprovacao] = useState(false)
  const [aprovacaoAutomatica, setAprovacaoAutomatica] = useState(false)
  const [savingAprovacaoAutomatica, setSavingAprovacaoAutomatica] = useState(false)

  // Import inicial: só oferece enquanto a empresa não tiver nenhuma lotação,
  // tabela de horários ou funcionário além do(s) admin(s) usado(s) para o
  // cadastro inicial — sempre existe pelo menos um admin (é quem está
  // logado vendo esta tela), então "vazio" não pode exigir zero
  // funcionários no total, só zero funcionários/gestores de verdade.
  const [podeImportar, setPodeImportar] = useState(false)

  // Import do banco de horas do Sirrus Ponto Velox: só oferece enquanto
  // a empresa não tiver nenhum lançamento no banco de horas do sistema web —
  // independente do estado do import de cadastro inicial acima, e nunca
  // volta a aparecer depois do primeiro lançamento (manual ou importado).
  const [podeImportarBancoHoras, setPodeImportarBancoHoras] = useState(false)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      fetchLotacoes(),
      fetchTurnos(),
      fetchFuncionarios({ page: 1, limit: 50 }),
    ])
      .then(([lotacoes, turnos, funcionarios]) => {
        if (cancelled) return
        const semFuncionariosReais =
          !funcionarios.pagination.hasNext &&
          funcionarios.data.every((f) => f.role === 'admin')
        setPodeImportar(lotacoes.length === 0 && turnos.length === 0 && semFuncionariosReais)
      })
      .catch(() => { if (!cancelled) setPodeImportar(false) })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    fetchPodeImportarBancoHoras()
      .then((pode) => { if (!cancelled) setPodeImportarBancoHoras(pode) })
      .catch(() => { if (!cancelled) setPodeImportarBancoHoras(false) })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    fetchEmpresa()
      .then((emp) => {
        if (cancelled) return
        setEmpresa(emp)
        setMunicipioId(emp.municipio_id)
        setMunicipioFuso(emp.municipio_fuso_horario)
        setAprovacaoAtiva(Number(emp.aprovacao_mobile_ativa) === 1)
        setAprovacaoAutomatica(Number(emp.aprovacao_mobile_automatica) === 1)
        if (emp.municipio_nome) {
          setMunicipioQuery(`${emp.municipio_nome} — ${emp.municipio_estado ?? ''}`)
        }
      })
      .catch(() => { if (!cancelled) setFeedback({ type: 'error', msg: 'Erro ao carregar dados da empresa.' }) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  // Busca debounced de municípios
  useEffect(() => {
    if (!municipioQuery.trim() || municipioQuery.includes('—')) return
    let cancelled = false
    const t = setTimeout(async () => {
      try {
        const res = await fetchMunicipios({ search: municipioQuery.trim(), limit: 10 })
        if (!cancelled) setMunicipioResults(res.rows)
      } catch { if (!cancelled) setMunicipioResults([]) }
    }, 300)
    return () => { cancelled = true; clearTimeout(t) }
  }, [municipioQuery])

  function selectMunicipio(m: Municipio) {
    setMunicipioId(m.CODMUNICIPIO)
    setMunicipioFuso(m.fuso_horario)
    setMunicipioQuery(`${m.NOMEMUNICIPIO} — ${m.ESTADO}`)
    setMunicipioResults([])
    setMunicipioOpen(false)
  }

  function clearMunicipio() {
    setMunicipioId(null)
    setMunicipioFuso(null)
    setMunicipioQuery('')
    setMunicipioResults([])
  }

  async function handleSave() {
    setFeedback(null)
    setSaving(true)
    try {
      await updateEmpresaMunicipio(municipioId)
      setFeedback({ type: 'ok', msg: 'Configuração salva com sucesso.' })
    } catch {
      setFeedback({ type: 'error', msg: 'Erro ao salvar. Tente novamente.' })
    } finally {
      setSaving(false)
    }
  }

  async function handleToggleAprovacao() {
    const novoValor = !aprovacaoAtiva
    setSavingAprovacao(true)
    setFeedback(null)
    try {
      await updateAprovacaoMobile(novoValor)
      setAprovacaoAtiva(novoValor)
      setFeedback({ type: 'ok', msg: 'Configuração salva com sucesso.' })
    } catch {
      setFeedback({ type: 'error', msg: 'Erro ao salvar. Tente novamente.' })
    } finally {
      setSavingAprovacao(false)
    }
  }

  async function handleToggleAprovacaoAutomatica() {
    const novoValor = !aprovacaoAutomatica
    setSavingAprovacaoAutomatica(true)
    setFeedback(null)
    try {
      await updateAprovacaoMobileAutomatica(novoValor)
      setAprovacaoAutomatica(novoValor)
      setFeedback({ type: 'ok', msg: 'Configuração salva com sucesso.' })
    } catch {
      setFeedback({ type: 'error', msg: 'Erro ao salvar. Tente novamente.' })
    } finally {
      setSavingAprovacaoAutomatica(false)
    }
  }

  if (loading) return <div className={styles.loading}>Carregando…</div>

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Configuração da Empresa</h1>
      <p className={styles.subtitle}>
        Vincule um município à empresa para definir o fuso horário padrão dos colaboradores
        que não possuem cidade cadastrada.
      </p>

      {/* Informações da empresa */}
      <div className={styles.card}>
        <p className={styles.sectionTitle}>Dados da empresa</p>
        <div className={styles.infoGrid}>
          <div className={styles.infoItem}>
            <span className={styles.infoLabel}>Razão Social</span>
            <span className={styles.infoValue}>{empresa?.razao_social ?? '—'}</span>
          </div>
          <div className={styles.infoItem}>
            <span className={styles.infoLabel}>CNPJ</span>
            <span className={styles.infoValue}>{empresa?.cnpj ?? '—'}</span>
          </div>
          {empresa?.cidade ? (
            <div className={styles.infoItem}>
              <span className={styles.infoLabel}>Cidade (cadastro)</span>
              <span className={styles.infoValue}>{empresa.cidade}{empresa.uf ? ` — ${empresa.uf}` : ''}</span>
            </div>
          ) : null}
        </div>
      </div>

      {/* Import inicial de cadastro */}
      {podeImportar && (
        <div className={styles.card}>
          <p className={styles.sectionTitle}>Importar cadastro inicial</p>
          <p className={styles.hint}>
            Esta empresa ainda não tem lotações, tabela de horários nem funcionários cadastrados.
            Popule tudo de uma vez a partir de uma planilha, em vez de cadastrar um por um.
          </p>
          <div className={styles.actions}>
            <Link
              to="/configuracoes/importar-cadastro"
              className={styles.btnPrimary}
              style={{ textDecoration: 'none', display: 'inline-block' }}
            >
              Importar cadastro inicial
            </Link>
          </div>
        </div>
      )}

      {/* Import do banco de horas do sistema antigo */}
      {podeImportarBancoHoras && (
        <div className={styles.card}>
          <p className={styles.sectionTitle}>Importar banco de horas</p>
          <p className={styles.hint}>
            Esta empresa ainda não tem nenhum lançamento no banco de horas. Se ela já usava banco de
            horas no Sirrus Ponto Velox, importe o saldo de uma vez a partir de uma planilha.
          </p>
          <div className={styles.actions}>
            <Link
              to="/configuracoes/importar-banco-horas"
              className={styles.btnPrimary}
              style={{ textDecoration: 'none', display: 'inline-block' }}
            >
              Importar banco de horas
            </Link>
          </div>
        </div>
      )}

      {/* Seletor de município */}
      <div className={styles.card}>
        <p className={styles.sectionTitle}>Município para fuso horário</p>

        {feedback ? (
          <p className={`${styles.feedback} ${feedback.type === 'ok' ? styles.feedbackOk : styles.feedbackError}`}>
            {feedback.msg}
          </p>
        ) : null}

        <div className={styles.field}>
          <label htmlFor="emp-municipio">Cidade / Município</label>
          <div className={styles.comboWrap}>
            <span className={styles.comboSearchIcon}>🔍</span>
            <input
              id="emp-municipio"
              autoComplete="off"
              placeholder="Digite para buscar…"
              value={municipioQuery}
              onChange={(e) => {
                setMunicipioQuery(e.target.value)
                setMunicipioOpen(true)
                if (!e.target.value.trim()) clearMunicipio()
              }}
              onFocus={() => setMunicipioOpen(true)}
              onBlur={() => setTimeout(() => setMunicipioOpen(false), 150)}
            />
            {municipioId != null && (
              <button type="button" className={styles.comboClear} onClick={clearMunicipio} aria-label="Limpar município">
                ✕
              </button>
            )}
            {municipioOpen && municipioResults.length > 0 && (
              <ul className={styles.comboList}>
                {municipioResults.map((m) => (
                  <li key={m.CODMUNICIPIO} className={styles.comboItem} onMouseDown={() => selectMunicipio(m)}>
                    <span className={styles.comboNome}>{m.NOMEMUNICIPIO}</span>
                    <span className={styles.comboUf}>{m.ESTADO}</span>
                    <span className={styles.comboFuso}>{m.fuso_horario}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {municipioFuso ? (
            <span className={styles.fusoTag}>🕐 {municipioFuso}</span>
          ) : (
            <p className={styles.hint}>define o fuso horário padrão da empresa</p>
          )}
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.btnPrimary}
            onClick={handleSave}
            disabled={saving}
          >
            {saving ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      </div>

      {/* Aprovação de batidas do app mobile */}
      <div className={styles.card}>
        <p className={styles.sectionTitle}>Ponto Mobile</p>
        <label className={styles.field} style={{ flexDirection: 'row', alignItems: 'center', gap: '0.6rem', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={aprovacaoAtiva}
            onChange={handleToggleAprovacao}
            disabled={savingAprovacao}
          />
          <span>Exigir aprovação de batidas do app mobile antes de entrarem no ponto</span>
        </label>
        <p className={styles.hint}>
          Com isso ligado, batidas do app ficam pendentes até serem aprovadas ou negadas em
          "Aprovação de Batidas" — a mesma aprovação usada no sistema desktop.
        </p>

        <label
          className={styles.field}
          style={{ flexDirection: 'row', alignItems: 'center', gap: '0.6rem', cursor: aprovacaoAtiva ? 'pointer' : 'not-allowed', marginTop: '0.8rem', opacity: aprovacaoAtiva ? 1 : 0.5 }}
        >
          <input
            type="checkbox"
            checked={aprovacaoAutomatica}
            onChange={handleToggleAprovacaoAutomatica}
            disabled={savingAprovacaoAutomatica || !aprovacaoAtiva}
          />
          <span>Aprovar automaticamente batidas dentro da cerca eletrônica e da tolerância do turno</span>
        </label>
        <p className={styles.hint}>
          Ao importar marcações, batidas pendentes que estiverem dentro da cerca eletrônica
          configurada (quando exigida) e dentro da tolerância de horário do turno do funcionário
          são aprovadas automaticamente. As demais continuam pendentes para revisão manual.
          {!aprovacaoAtiva && ' Requer a aprovação de batidas mobile ligada acima.'}
        </p>
      </div>
    </div>
  )
}
