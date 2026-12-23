import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { DatePicker } from '../../../../components/ui/DatePicker';
import { ApiError } from '../../../../lib/api';
import {
  alterarTurnoPeriodo,
  fetchTurnos,
  fetchTurnosPeriodo,
  restaurarTurnoPeriodo,
  type Turno,
  type TurnoPeriodoResultado,
  type TurnosPeriodoMes,
} from '../../../../services/turnosApi';
import styles from './OcorrenciaModal.module.css';
import own from './AlterarTabelaHorarioModal.module.css';

interface AlterarTabelaHorarioModalProps {
  funcionarioId: number;
  funcionarioNome: string;
  /** Dia em que a ação foi aberta (YYYY-MM-DD): define o mês da folha e a data inicial sugerida. */
  dataInicio: string;
  onClose: () => void;
  onSuccess: (resultado: TurnoPeriodoResultado) => void;
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const br = (data: string) => data.split('-').reverse().join('/');

function ultimoDiaDoMes(data: string): string {
  const [y, m] = data.split('-').map(Number);
  return `${y}-${pad2(m)}-${pad2(new Date(y, m, 0).getDate())}`;
}

const NOMES_MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/**
 * "Alterar turno" da Ficha de Ponto (o "ALTERAR TABELA HORAS" do Ponto Velox):
 * nos dias do período a folha calcula com outro turno; o resto do mês continua
 * com o turno da folha e o cadastro do funcionário não muda. O espelho é
 * calculado na hora, então gravar já recalcula a folha.
 */
export function AlterarTabelaHorarioModal({
  funcionarioId,
  funcionarioNome,
  dataInicio,
  onClose,
  onSuccess,
}: AlterarTabelaHorarioModalProps) {
  const [ano, mes] = dataInicio.split('-').map(Number);
  const inicioMes = `${ano}-${pad2(mes)}-01`;
  const fimMes = ultimoDiaDoMes(dataInicio);

  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [situacao, setSituacao] = useState<TurnosPeriodoMes | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [turnoId, setTurnoId] = useState('');
  const [inicio, setInicio] = useState(dataInicio);
  const [fim, setFim] = useState(fimMes);
  const [submitting, setSubmitting] = useState(false);
  const [restaurandoId, setRestaurandoId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const carregarSituacao = useCallback(async () => {
    setSituacao(await fetchTurnosPeriodo(funcionarioId, ano, mes));
  }, [funcionarioId, ano, mes]);

  useEffect(() => {
    let cancelado = false;
    Promise.all([fetchTurnos(), fetchTurnosPeriodo(funcionarioId, ano, mes)])
      .then(([lista, s]) => {
        if (cancelado) return;
        setTurnos(lista);
        setSituacao(s);
      })
      .catch((err) => {
        if (!cancelado) setError(err instanceof ApiError ? err.message : 'Não foi possível carregar os turnos.');
      })
      .finally(() => { if (!cancelado) setCarregando(false); });
    return () => { cancelado = true; };
  }, [funcionarioId, ano, mes]);

  const ocupado = submitting || restaurandoId != null;
  const fechado = situacao?.fechado ?? false;
  // Parâmetro da lotação desligado: só dá para voltar ao turno original.
  const semPermissao = situacao != null && !situacao.permite_alterar;
  const formBloqueado = fechado || semPermissao || carregando;
  const original = situacao?.turno_original ?? null;
  const escolhidoEhOriginal = original != null && Number(turnoId) === original.id;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!turnoId) { setError('Selecione o turno.'); return; }
    if (!inicio) { setError('Informe a data inicial.'); return; }
    if (!fim) { setError('Informe a data final.'); return; }
    if (fim < inicio) { setError('A data final não pode ser anterior à data inicial.'); return; }
    if (inicio < inicioMes || fim > fimMes) {
      setError(`As datas precisam ficar dentro de ${NOMES_MES[mes - 1]}/${ano}, o mês da folha.`);
      return;
    }

    setSubmitting(true);
    try {
      const resultado = await alterarTurnoPeriodo({
        funcionario_id: funcionarioId,
        turno_id: Number(turnoId),
        data_inicio: inicio,
        data_fim: fim,
      });
      onSuccess(resultado);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível alterar o turno.');
    } finally {
      setSubmitting(false);
    }
  }

  async function restaurar(periodo: { id: number; data_inicio: string; data_fim: string }) {
    setError(null);
    setRestaurandoId(periodo.id);
    try {
      const resultado = await restaurarTurnoPeriodo({
        funcionario_id: funcionarioId,
        data_inicio: periodo.data_inicio,
        data_fim: periodo.data_fim,
      });
      onSuccess(resultado);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível voltar ao turno original.');
      void carregarSituacao().catch(() => {});
    } finally {
      setRestaurandoId(null);
    }
  }

  return (
    <div className={styles.overlay} onMouseDown={(e) => { if (e.target === e.currentTarget && !ocupado) onClose(); }}>
      <div className={styles.modal}>
        <div className={styles.modalHeader}>
          <h2 className={styles.modalTitle}>Alterar turno</h2>
          <button type="button" className={styles.closeBtn} onClick={onClose} disabled={ocupado} title="Fechar">
            <X size={18} />
          </button>
        </div>

        <div className={styles.funcRow}>
          <span className={styles.funcLabel}>Funcionário</span>
          <span className={styles.funcName}>{funcionarioNome}</span>
        </div>

        <div className={own.situacao}>
          <div className={own.linha}>
            <span className={own.rotulo}>Turno da folha</span>
            <span className={own.valor}>
              {carregando ? 'Carregando…' : original?.nome ?? 'Sem turno no cadastro'}
            </span>
          </div>

          {situacao && situacao.periodos.length > 0 && (
            <div className={own.alteracoes}>
              <span className={own.rotulo}>Turno alterado em {NOMES_MES[mes - 1]}</span>
              <ul className={own.lista}>
                {situacao.periodos.map((p) => (
                  <li key={p.id} className={own.item}>
                    <span className={own.itemTexto}>
                      <strong>{br(p.data_inicio).slice(0, 5)} a {br(p.data_fim).slice(0, 5)}</strong> · {p.turno_nome}
                      {p.alterado_por && <span className={own.autor}> · por {p.alterado_por}</span>}
                    </span>
                    {!fechado && (
                      <button
                        type="button"
                        className={own.btnRestaurar}
                        onClick={() => void restaurar(p)}
                        disabled={ocupado}
                        title="Volta estes dias ao turno da folha e recalcula"
                      >
                        <RotateCcw size={13} />
                        {restaurandoId === p.id ? 'Voltando…' : 'Voltar ao original'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {fechado && (
          <p className={styles.error} role="alert">
            A folha de {NOMES_MES[mes - 1]}/{ano} está fechada. Reabra o fechamento para alterar o turno.
          </p>
        )}
        {!fechado && semPermissao && (
          <p className={styles.error} role="alert">
            A lotação deste funcionário não permite alterar o turno na ficha de ponto. Para liberar, ligue
            "Permitir alterar turno na ficha de ponto" em Cadastro &gt; Lotações.
            {situacao!.periodos.length > 0 && ' As alterações já feitas continuam valendo e podem ser desfeitas acima.'}
          </p>
        )}
        {error && <p className={styles.error} role="alert">{error}</p>}

        <form onSubmit={handleSubmit} noValidate>
          <div className={styles.field}>
            <label htmlFor="ath-turno">Turno</label>
            <select
              id="ath-turno"
              value={turnoId}
              onChange={(e) => setTurnoId(e.target.value)}
              disabled={formBloqueado}
            >
              <option value="">Selecione…</option>
              {turnos.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nome}{original?.id === t.id ? ' (turno da folha)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.grid2}>
            <div className={styles.field}>
              <label htmlFor="ath-inicio">Data inicial</label>
              <DatePicker id="ath-inicio" value={inicio} min={inicioMes} max={fimMes} onChange={(e) => setInicio(e.target.value)} />
            </div>
            <div className={styles.field}>
              <label htmlFor="ath-fim">Data final</label>
              <DatePicker id="ath-fim" value={fim} min={inicioMes} max={fimMes} onChange={(e) => setFim(e.target.value)} />
            </div>
          </div>

          <p className={styles.helperText}>
            {escolhidoEhOriginal
              ? 'É o próprio turno da folha: os dias do período voltam ao turno original.'
              : 'Nos dias do período a folha passa a calcular com este turno (horários por dia, folgas, batidas/dia e tolerâncias). Os outros dias continuam com o turno da folha e o cadastro do funcionário não muda.'}
          </p>

          <div className={styles.actions}>
            <button type="submit" className={styles.btnPrimary} disabled={ocupado || formBloqueado}>
              {submitting ? 'Aplicando…' : 'Aplicar e recalcular'}
            </button>
            <button type="button" className={styles.btnGhost} onClick={onClose} disabled={ocupado}>
              Cancelar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
