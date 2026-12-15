import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { DatePicker } from '../../../../components/ui/DatePicker';
import { ApiError } from '../../../../lib/api';
import { fetchLotacoes, type Lotacao } from '../../../../services/lotacoesApi';
import {
  createOcorrenciaLote,
  fetchTiposOcorrencia,
  TURNO_LABELS,
  TIPO_HORA_LABELS,
  type TipoHora,
  type TipoOcorrencia,
  type TurnoOcorrencia,
  type OcorrenciaLoteResultado,
} from '../../../../services/ocorrenciasApi';
import styles from './OcorrenciaModal.module.css';

interface OcorrenciaLoteModalProps {
  lotacaoIdInicial?: number | null;
  dataInicio: string; // YYYY-MM-DD
  dataFim: string;    // YYYY-MM-DD
  onClose: () => void;
  onSuccess: () => void;
}

const emptyForm = (dataInicio: string, dataFim: string, lotacaoIdInicial?: number | null) => ({
  lotacao_id: lotacaoIdInicial ? String(lotacaoIdInicial) : '',
  data_inicio: dataInicio,
  data_fim: dataFim,
  tipo_ocorrencia_id: '',
  turno: 'integral' as TurnoOcorrencia,
  tipo_hora: 'hora_50_60' as TipoHora,
  tem_quantidade: false,
  quantidade_horas_hhmm: '',
  informativa: false,
  descricao: '',
});

/** "HH:MM" → horas decimais (2 casas, mesma precisão do DECIMAL(5,2) da coluna quantidade_horas). */
function hhmmParaDecimal(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return Math.round(((h * 60 + m) / 60) * 100) / 100;
}

export function OcorrenciaLoteModal({
  lotacaoIdInicial,
  dataInicio,
  dataFim,
  onClose,
  onSuccess,
}: OcorrenciaLoteModalProps) {
  const [tipos, setTipos] = useState<TipoOcorrencia[]>([]);
  const [lotacoes, setLotacoes] = useState<Lotacao[]>([]);
  const [form, setForm] = useState(() => emptyForm(dataInicio, dataFim, lotacaoIdInicial));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<OcorrenciaLoteResultado | null>(null);

  useEffect(() => {
    fetchTiposOcorrencia()
      .then((data) => setTipos(data.filter((t) => t.ativo === 1)))
      .catch(() => {});
    fetchLotacoes()
      .then((data) => setLotacoes(data.filter((l) => l.ativo !== 0)))
      .catch(() => {});
  }, []);

  const setField = useCallback(<K extends keyof ReturnType<typeof emptyForm>>(
    field: K,
    value: ReturnType<typeof emptyForm>[K],
  ) => {
    setForm((f) => ({ ...f, [field]: value }));
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!form.lotacao_id) { setError('Selecione uma lotação.'); return; }
    if (!form.data_inicio) { setError('Informe a data inicial.'); return; }
    if (!form.data_fim)    { setError('Informe a data final.'); return; }
    if (form.data_fim < form.data_inicio) { setError('Data final não pode ser anterior à data inicial.'); return; }
    if (!form.tipo_ocorrencia_id) { setError('Selecione um tipo de ocorrência.'); return; }
    if (form.tem_quantidade && !form.quantidade_horas_hhmm) { setError('Informe a quantidade de horas.'); return; }

    setSubmitting(true);
    try {
      const res = await createOcorrenciaLote({
        lotacao_id: Number(form.lotacao_id),
        data_inicio: form.data_inicio,
        data_fim: form.data_fim,
        tipo_ocorrencia_id: Number(form.tipo_ocorrencia_id),
        turno: form.turno,
        tipo_hora: form.tipo_hora,
        quantidade_horas: form.tem_quantidade && form.quantidade_horas_hhmm
          ? hhmmParaDecimal(form.quantidade_horas_hhmm)
          : null,
        informativa: form.informativa ? 1 : 0,
        descricao: form.descricao || null,
      });
      setResultado(res);
      onSuccess();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível lançar.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className={styles.overlay} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={styles.modal}>
        <div className={styles.modalHeader}>
          <h2 className={styles.modalTitle}>Lançar Ocorrência por Lotação</h2>
          <button type="button" className={styles.closeBtn} onClick={onClose} title="Fechar">
            <X size={18} />
          </button>
        </div>

        <p className={styles.helperText}>
          Lança a mesma ocorrência para todos os funcionários ativos da lotação selecionada.
        </p>

        {error && <p className={styles.error} role="alert">{error}</p>}

        {resultado && (
          <div className={styles.resultBox}>
            <p className={styles.resultSummary}>
              {resultado.lancadas} de {resultado.total} funcionário(s) receberam a ocorrência.
            </p>
            {resultado.erros.length > 0 && (
              <ul className={styles.resultErrors}>
                {resultado.erros.map((e) => (
                  <li key={e.funcionario_id}>{e.funcionario_nome}: {e.error}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate>
          <div className={styles.field} style={{ marginBottom: '0.85rem' }}>
            <label htmlFor="olm-lotacao">Lotação</label>
            <select
              id="olm-lotacao"
              value={form.lotacao_id}
              onChange={(e) => setField('lotacao_id', e.target.value)}
              disabled={submitting}
            >
              <option value="">Selecione…</option>
              {lotacoes.map((l) => (
                <option key={l.id} value={l.id}>{l.nome}</option>
              ))}
            </select>
          </div>

          <div className={styles.grid2}>
            <div className={styles.field}>
              <label htmlFor="olm-inicio">Data inicial</label>
              <DatePicker
                id="olm-inicio"
                value={form.data_inicio}
                onChange={(e) => setField('data_inicio', e.target.value)}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="olm-fim">Data final</label>
              <DatePicker
                id="olm-fim"
                value={form.data_fim}
                onChange={(e) => setField('data_fim', e.target.value)}
              />
            </div>
          </div>

          <div className={styles.grid3}>
            <div className={styles.field}>
              <label htmlFor="olm-tipo">Tipo de ocorrência</label>
              <select
                id="olm-tipo"
                value={form.tipo_ocorrencia_id}
                onChange={(e) => setField('tipo_ocorrencia_id', e.target.value)}
              >
                <option value="">Selecione…</option>
                {tipos.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.descricao} ({t.tipo_lancamento === 'credito' ? 'Crédito' : 'Débito'})
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="olm-turno">Turno</label>
              <select
                id="olm-turno"
                value={form.turno}
                onChange={(e) => setField('turno', e.target.value as TurnoOcorrencia)}
              >
                {(Object.entries(TURNO_LABELS) as [TurnoOcorrencia, string][]).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="olm-tipohora">Tipo de hora</label>
              <select
                id="olm-tipohora"
                value={form.tipo_hora}
                onChange={(e) => setField('tipo_hora', e.target.value as TipoHora)}
              >
                {(Object.entries(TIPO_HORA_LABELS) as [TipoHora, string][]).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </div>
          </div>

          <div className={styles.checkRow}>
            <input
              id="olm-tem-qtd"
              type="checkbox"
              checked={form.tem_quantidade}
              onChange={(e) => setField('tem_quantidade', e.target.checked)}
            />
            <label htmlFor="olm-tem-qtd">Especificar quantidade de horas</label>
            {form.tem_quantidade && (
              <input
                id="olm-qtd-horas"
                type="time"
                className={styles.horasInput}
                value={form.quantidade_horas_hhmm}
                onChange={(e) => setField('quantidade_horas_hhmm', e.target.value)}
              />
            )}
          </div>

          <div className={styles.checkRow}>
            <input
              id="olm-informativa"
              type="checkbox"
              checked={form.informativa}
              onChange={(e) => setField('informativa', e.target.checked)}
            />
            <label
              htmlFor="olm-informativa"
              title="Crédito no dia inteiro sem batidas (férias, atestado…) abona o dia mesmo marcado como informativa."
            >
              Informativa (não soma nem subtrai horas)
            </label>
          </div>

          <div className={styles.field}>
            <label htmlFor="olm-obs">Observação (opcional)</label>
            <textarea
              id="olm-obs"
              placeholder="Detalhes adicionais sobre a ocorrência…"
              value={form.descricao}
              onChange={(e) => setField('descricao', e.target.value)}
            />
          </div>

          <div className={styles.actions}>
            <button type="submit" className={styles.btnPrimary} disabled={submitting}>
              {submitting ? 'Lançando…' : 'Lançar para a lotação'}
            </button>
            <button type="button" className={styles.btnGhost} onClick={onClose} disabled={submitting}>
              {resultado ? 'Fechar' : 'Cancelar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
