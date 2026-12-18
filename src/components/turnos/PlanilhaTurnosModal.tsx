import { useEffect, useState } from 'react'
import { CircleCheck, LoaderCircle, TriangleAlert, X } from 'lucide-react'
import { ApiError } from '../../lib/api'
import {
  conferirPlanilhaTurnos,
  errosDaPlanilha,
  gravarPlanilhaTurnos,
  type PlanilhaConferencia,
  type PlanilhaErro,
  type PlanilhaGravada,
} from '../../services/turnosApi'
import styles from './PlanilhaTurnosModal.module.css'

type Etapa =
  | { tipo: 'conferindo' }
  | { tipo: 'erros'; erros: PlanilhaErro[] }
  | { tipo: 'falha'; mensagem: string }
  | { tipo: 'conferencia'; dados: PlanilhaConferencia }
  | { tipo: 'gravando'; dados: PlanilhaConferencia }
  | { tipo: 'gravado'; resultado: PlanilhaGravada }

interface PlanilhaTurnosModalProps {
  arquivo: File
  onClose: () => void
  /** Chamado depois de gravar, para a tela recarregar os turnos. */
  onGravado: () => void
}

function plural(n: number, um: string, varios: string) {
  return `${n} ${n === 1 ? um : varios}`
}

function resumoConferencia(d: PlanilhaConferencia) {
  const partes: string[] = []
  if (d.total.novos > 0) partes.push(plural(d.total.novos, 'turno novo', 'turnos novos'))
  if (d.total.alteracoes > 0) {
    partes.push(
      `${plural(d.total.alteracoes, 'alteração', 'alterações')} em ${plural(d.total.turnos_alterados, 'turno', 'turnos')}`,
    )
  }
  return partes.join(' e ')
}

/**
 * Importar a planilha de tabelas de horários: confere (nada é gravado), mostra
 * os problemas ou a lista do que vai mudar, e só grava quando o usuário clica
 * em "Gravar alterações".
 */
export function PlanilhaTurnosModal({ arquivo, onClose, onGravado }: PlanilhaTurnosModalProps) {
  const [etapa, setEtapa] = useState<Etapa>({ tipo: 'conferindo' })
  const ocupado = etapa.tipo === 'conferindo' || etapa.tipo === 'gravando'

  useEffect(() => {
    let ativo = true
    conferirPlanilhaTurnos(arquivo)
      .then((dados) => { if (ativo) setEtapa({ tipo: 'conferencia', dados }) })
      .catch((err) => {
        if (!ativo) return
        const erros = errosDaPlanilha(err)
        if (erros) setEtapa({ tipo: 'erros', erros })
        else setEtapa({ tipo: 'falha', mensagem: err instanceof ApiError ? err.message : 'Não foi possível ler a planilha.' })
      })
    return () => { ativo = false }
  }, [arquivo])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !ocupado) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, ocupado])

  async function gravar(dados: PlanilhaConferencia) {
    setEtapa({ tipo: 'gravando', dados })
    try {
      const resultado = await gravarPlanilhaTurnos(arquivo, dados.assinatura)
      setEtapa({ tipo: 'gravado', resultado })
      onGravado()
    } catch (err) {
      const erros = errosDaPlanilha(err)
      if (erros) setEtapa({ tipo: 'erros', erros })
      else setEtapa({ tipo: 'falha', mensagem: err instanceof ApiError ? err.message : 'Não foi possível gravar a planilha.' })
    }
  }

  const dados = etapa.tipo === 'conferencia' || etapa.tipo === 'gravando' ? etapa.dados : null
  const semAlteracao = dados != null && dados.novos.length === 0 && dados.alteracoes.length === 0

  return (
    <div className={styles.overlay} onMouseDown={(e) => { if (e.target === e.currentTarget && !ocupado) onClose() }}>
      <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="planilha-turnos-titulo">
        <div className={styles.modalHeader}>
          <div>
            <h2 id="planilha-turnos-titulo" className={styles.modalTitle}>Importar planilha</h2>
            <p className={styles.modalSub}>{arquivo.name}</p>
          </div>
          <button type="button" className={styles.closeBtn} onClick={onClose} disabled={ocupado} title="Fechar">
            <X size={18} />
          </button>
        </div>

        <div className={styles.body}>
          {etapa.tipo === 'conferindo' && (
            <p className={styles.carregando}>
              <LoaderCircle size={18} className={styles.spin} /> Conferindo a planilha…
            </p>
          )}

          {etapa.tipo === 'falha' && (
            <div className={`${styles.banner} ${styles.bannerErro}`} role="alert">
              <TriangleAlert size={18} />
              <span>{etapa.mensagem}</span>
            </div>
          )}

          {etapa.tipo === 'erros' && (
            <>
              <div className={`${styles.banner} ${styles.bannerErro}`} role="alert">
                <TriangleAlert size={18} />
                <span>
                  {plural(etapa.erros.length, 'problema encontrado', 'problemas encontrados')}. Nada foi gravado:
                  corrija a planilha e importe de novo.
                </span>
              </div>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Linha</th>
                      <th>Campo</th>
                      <th>Problema</th>
                    </tr>
                  </thead>
                  <tbody>
                    {etapa.erros.map((e, i) => (
                      <tr key={i}>
                        <td className={styles.mono}>{e.linha > 0 ? e.linha : '—'}</td>
                        <td className={styles.campo}>{e.campo}</td>
                        <td>{e.mensagem}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {dados && semAlteracao && (
            <div className={`${styles.banner} ${styles.bannerInfo}`}>
              <CircleCheck size={18} />
              <span>Nenhuma alteração encontrada: a planilha está igual ao que já está no sistema.</span>
            </div>
          )}

          {dados && !semAlteracao && (
            <>
              <p className={styles.resumo}>
                <strong>{resumoConferencia(dados)}.</strong> Confira e clique em “Gravar alterações”.
              </p>

              {dados.novos.length > 0 && (
                <section className={styles.secao}>
                  <h3 className={styles.secaoTitulo}>Turnos novos (serão cadastrados)</h3>
                  {dados.novos.map((n) => (
                    <div key={n.linhas} className={`${styles.card} ${styles.cardNovo}`}>
                      <div className={styles.cardHeader}>
                        <span className={styles.cardNome}>{n.nome}</span>
                        <span className={styles.cardMeta}>
                          linhas {n.linhas} · {n.horas_semanais} semanais
                        </span>
                      </div>
                      <ul className={styles.detalhes}>
                        {n.detalhes.map((d, i) => <li key={i}>{d}</li>)}
                      </ul>
                    </div>
                  ))}
                </section>
              )}

              {dados.alteracoes.length > 0 && (
                <section className={styles.secao}>
                  <h3 className={styles.secaoTitulo}>Alterações em turnos que já existem</h3>
                  {dados.alteracoes.map((a) => (
                    <div key={a.codigo} className={styles.card}>
                      <div className={styles.cardHeader}>
                        <span className={styles.cardNome}>
                          <span className={styles.codigo}>{a.codigo}</span> {a.nome}
                        </span>
                        <span className={styles.cardMeta}>
                          {plural(a.colaboradores, 'colaborador', 'colaboradores')} · linha {a.linha}
                        </span>
                      </div>
                      <table className={styles.tabelaAlteracoes}>
                        <thead>
                          <tr>
                            <th>Campo</th>
                            <th>Antes</th>
                            <th>Depois</th>
                          </tr>
                        </thead>
                        <tbody>
                          {a.itens.map((it, i) => (
                            <tr key={i}>
                              <td className={styles.campo}>{it.campo}</td>
                              <td className={styles.antes}>{it.de}</td>
                              <td className={styles.depois}>{it.para}</td>
                            </tr>
                          ))}
                          {a.horas_semanais && (
                            <tr className={styles.linhaCalculada}>
                              <td className={styles.campo}>Horas semanais</td>
                              <td className={styles.antes}>{a.horas_semanais.de}</td>
                              <td className={styles.depois}>{a.horas_semanais.para}</td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                      {a.avisos.length > 0 && (
                        <ul className={styles.avisos}>
                          {a.avisos.map((av, i) => (
                            <li key={i}><TriangleAlert size={14} /> {av}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </section>
              )}
            </>
          )}

          {etapa.tipo === 'gravado' && (
            <>
              <div className={`${styles.banner} ${styles.bannerOk}`} role="status">
                <CircleCheck size={18} />
                <span>
                  Planilha importada com sucesso
                  {etapa.resultado.alteracoes > 0 &&
                    `: ${plural(etapa.resultado.alteracoes, 'alteração', 'alterações')} em ${plural(etapa.resultado.turnos_alterados, 'turno', 'turnos')}`}
                  {etapa.resultado.novos.length > 0 &&
                    `${etapa.resultado.alteracoes > 0 ? ' e ' : ': '}${plural(etapa.resultado.novos.length, 'turno novo', 'turnos novos')}`}
                  .
                </span>
              </div>
              {etapa.resultado.novos.length > 0 && (
                <section className={styles.secao}>
                  <h3 className={styles.secaoTitulo}>Turnos cadastrados</h3>
                  <ul className={styles.detalhes}>
                    {etapa.resultado.novos.map((n) => (
                      <li key={n.codigo}><span className={styles.codigo}>{n.codigo}</span> {n.nome}</li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>

        <div className={styles.actions}>
          {dados && !semAlteracao ? (
            <>
              <button type="button" className={styles.btnGhost} onClick={onClose} disabled={ocupado}>
                Cancelar
              </button>
              <button type="button" className={styles.btnPrimary} onClick={() => void gravar(dados)} disabled={ocupado}>
                {etapa.tipo === 'gravando' ? 'Gravando…' : 'Gravar alterações'}
              </button>
            </>
          ) : (
            <button type="button" className={styles.btnGhost} onClick={onClose} disabled={ocupado}>
              Fechar
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
