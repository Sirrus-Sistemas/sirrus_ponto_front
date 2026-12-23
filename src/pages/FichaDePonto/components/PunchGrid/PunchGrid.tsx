import { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import type { DayRow, Punch } from '../../types';
import { PunchRow, type CellDragHandlers } from './PunchRow';
import { DayActionMenu, type DayActionMenuContext } from './DayActionMenu';
import { OcorrenciaModal } from './OcorrenciaModal';
import { OcorrenciaLoteModal } from './OcorrenciaLoteModal';
import { JustificativaManualModal } from './JustificativaManualModal';
import { AlterarTabelaHorarioModal } from './AlterarTabelaHorarioModal';
import { SidePanel } from './SidePanel';
import { excluirBatida, editarBatida, desconsiderarBatida, reconsiderarBatida } from '../../../../services/fichaPontoApi';
import { lancarBatida } from '../../../../services/fichaPontoApi';
import { deleteOcorrencia } from '../../../../services/ocorrenciasApi';
import styles from './PunchGrid.module.css';
import { minutosDaJornada, montarBatida, previstosSemBatida } from '../../batidaDataHora';

interface PunchGridProps {
  days: DayRow[];
  funcionarioId: number;
  funcionarioNome: string;
  turnoId: number | null;
  tzOffset: string | null;
  /** "Alterar turno" no menu do dia: lotação com o parâmetro ligado, ou mês que já tem turno alterado (para desfazer). */
  mostrarAlterarTurno?: boolean;
  lotacaoId?: number | null;
  onReload: () => void;
  reloading?: boolean;
  canEdit?: boolean;
  onToggleBloqueio?: (row: DayRow) => Promise<void>;
}

const COL_HEADERS = ['E1', 'S1', 'E2', 'S2', 'E3', 'S3', 'E4', 'S4'];
const SLOT_LABELS = ['E1', 'S1', 'E2', 'S2', 'E3', 'S3', 'E4', 'S4'];

const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

const LEGEND = [
  { label: 'REP',           color: '#2563EB' },
  { label: 'Mobile / Web',  color: '#9333EA' },
  { label: 'Manual',        color: '#64748B' },
  { label: 'Inconsistente', color: '#EF4444' },
];

interface OcorrenciaModalState {
  dataInicio: string;
  dataFim: string;
}

interface DragState {
  row: DayRow;
  slotIndex: number;
  punchId: number;
  time: string;
}

interface ConfirmMoveState {
  from: DragState;
  toRow: DayRow;
  toSlotIndex: number;
}

const makeCellKey = (row: DayRow, slotIndex: number) =>
  `${row.year}-${row.month}-${row.day}-${slotIndex}`;

const formatDay = (row: DayRow) =>
  `${String(row.day).padStart(2, '0')}/${String(row.month).padStart(2, '0')}`;

export function PunchGrid({ days, funcionarioId, funcionarioNome, turnoId, tzOffset, mostrarAlterarTurno = false, lotacaoId, onReload, reloading, canEdit, onToggleBloqueio }: PunchGridProps) {
  const [menuCtx, setMenuCtx] = useState<DayActionMenuContext | null>(null);
  const [ocorrenciaModal, setOcorrenciaModal] = useState<OcorrenciaModalState | null>(null);
  const [ocorrenciaLoteModal, setOcorrenciaLoteModal] = useState<OcorrenciaModalState | null>(null);
  const [tabelaHorarioModal, setTabelaHorarioModal] = useState<OcorrenciaModalState | null>(null);
  const [justManualCtx, setJustManualCtx] = useState<DayActionMenuContext | null>(null);
  const [actionMsg, setActionMsg] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [sidePanelOpen, setSidePanelOpen] = useState(false);
  const gridWrapRef = useRef<HTMLDivElement>(null);

  // Drag state (pointer-events based — sem HTML5 Drag API)
  const dragStateRef = useRef<DragState | null>(null);
  const pendingDragRef = useRef<(DragState & { startX: number; startY: number }) | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const daysRef = useRef<DayRow[]>(days);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [confirmMove, setConfirmMove] = useState<ConfirmMoveState | null>(null);
  const [moving, setMoving] = useState(false);

  // Mantém daysRef atualizado para usar dentro dos event listeners globais
  useEffect(() => { daysRef.current = days; }, [days]);

  useEffect(() => {
    if (gridWrapRef.current) {
      gridWrapRef.current.scrollTop = 0;
    }
  }, [funcionarioId]);

  const handleCellOpen = useCallback((dayLabel: string, slotLabel: string, row: DayRow, e: React.MouseEvent) => {
    if (row.bloqueado) return; // Dia bloqueado — não permite abrir menu de edição
    e.stopPropagation();
    setMenuCtx({ dayLabel, slotLabel, x: e.clientX + 8, y: e.clientY + 8, row, funcionarioId, turnoId });
  }, [funcionarioId, turnoId]);

  const handleMenuClose = useCallback(() => setMenuCtx(null), []);

  function showMsg(type: 'ok' | 'error', text: string) {
    setActionMsg({ type, text });
    // Mensagem longa (ex.: turno alterado + aviso de escala) precisa de mais tempo pra ser lida.
    setTimeout(() => setActionMsg(null), text.length > 120 ? 9000 : 4000);
  }

  // ── Drag com Pointer Events (confiável em tabelas com scroll) ─────────────

  const showGhost = useCallback((time: string, x: number, y: number) => {
    if (ghostRef.current) document.body.removeChild(ghostRef.current);
    const el = document.createElement('div');
    el.textContent = time;
    Object.assign(el.style, {
      position: 'fixed', left: `${x - 28}px`, top: `${y - 16}px`,
      background: '#fff', border: '2px solid #10B981', borderRadius: '8px',
      padding: '3px 10px', fontSize: '13px', fontWeight: '700',
      fontFamily: 'monospace', pointerEvents: 'none', zIndex: '9999',
      boxShadow: '0 4px 16px rgba(0,0,0,0.18)', color: '#0F172A',
    });
    document.body.appendChild(el);
    ghostRef.current = el;
  }, []);

  const removeGhost = useCallback(() => {
    if (ghostRef.current) { document.body.removeChild(ghostRef.current); ghostRef.current = null; }
  }, []);

  const findDropTarget = useCallback((x: number, y: number): { td: HTMLElement; key: string } | null => {
    const ghost = ghostRef.current;
    if (ghost) ghost.style.display = 'none';
    const el = document.elementFromPoint(x, y);
    if (ghost) ghost.style.display = '';
    const td = (el as HTMLElement)?.closest?.('[data-cellkey]') as HTMLElement | null;
    if (!td || td.dataset.filled !== 'false') return null;
    const key = td.dataset.cellkey ?? '';
    const srcKey = dragStateRef.current ? makeCellKey(dragStateRef.current.row, dragStateRef.current.slotIndex) : '';
    if (!key || key === srcKey) return null;
    return { td, key };
  }, []);

  // Listeners globais — registrados uma vez, usam refs para acesso ao estado
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      // Ainda não iniciou o drag: verifica se passou do threshold
      if (pendingDragRef.current && !dragStateRef.current) {
        const { startX, startY, ...state } = pendingDragRef.current;
        const dist = Math.hypot(e.clientX - startX, e.clientY - startY);
        if (dist >= 5) {
          pendingDragRef.current = null;
          dragStateRef.current = state;
          setDraggingKey(makeCellKey(state.row, state.slotIndex));
          showGhost(state.time, e.clientX, e.clientY);
        }
        return;
      }

      if (!dragStateRef.current) return;
      if (ghostRef.current) {
        ghostRef.current.style.left = `${e.clientX - 28}px`;
        ghostRef.current.style.top = `${e.clientY - 16}px`;
      }
      const hit = findDropTarget(e.clientX, e.clientY);
      // Não mostra highlight de drop em dias bloqueados
      let validHit = hit;
      if (hit) {
        const [hy, hm, hd] = hit.key.split('-').map(Number);
        const targetRow = daysRef.current.find(r => r.year === hy && r.month === hm && r.day === hd);
        if (targetRow?.bloqueado) validHit = null;
      }
      setDragOverKey(validHit ? validHit.key : null);
    };

    const onUp = (e: PointerEvent) => {
      // Soltar sem ter iniciado drag = click normal, apenas limpa o pending
      if (pendingDragRef.current) {
        pendingDragRef.current = null;
        return;
      }

      const src = dragStateRef.current;
      if (!src) return;

      const hit = findDropTarget(e.clientX, e.clientY);
      dragStateRef.current = null;
      removeGhost();
      setDraggingKey(null);
      setDragOverKey(null);

      if (!hit) return;
      const parts = hit.key.split('-').map(Number);
      const [year, month, day, slotIndex] = parts;
      const targetRow = daysRef.current.find(r => r.year === year && r.month === month && r.day === day);
      if (!targetRow || targetRow.bloqueado) return; // Dia destino bloqueado — não permite soltar
      setConfirmMove({ from: src, toRow: targetRow, toSlotIndex: slotIndex });
    };

    const onCancel = () => {
      pendingDragRef.current = null;
      if (!dragStateRef.current) return;
      dragStateRef.current = null;
      removeGhost();
      setDraggingKey(null);
      setDragOverKey(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
  }, [findDropTarget, removeGhost, showGhost]);

  const handleCellPointerDown = useCallback((row: DayRow, slotIndex: number, e: React.PointerEvent) => {
    if (row.bloqueado) return; // Dia bloqueado — não permite mover batidas
    const punchId = row.punchIds[slotIndex];
    const punch = row.punches[slotIndex];
    if (punchId == null || !punch) return;
    // Registra intenção de drag mas NÃO inicia ainda — aguarda movimento > threshold
    pendingDragRef.current = {
      row, slotIndex, punchId, time: punch.time,
      startX: e.clientX, startY: e.clientY,
    };
  }, []);

  const dragHandlers = useMemo<CellDragHandlers>(() => ({
    onPointerDown: handleCellPointerDown,
  }), [handleCellPointerDown]);

  // ── Confirm move ───────────────────────────────────────────────────────────

  async function handleConfirmMove() {
    if (!confirmMove) return;
    const { from, toRow } = confirmMove;

    const isSameDay = from.row.year === toRow.year &&
      from.row.month === toRow.month &&
      from.row.day === toRow.day;

    const pad = (n: number) => String(n).padStart(2, '0');

    setMoving(true);
    try {
      if (isSameDay) {
        // Mesmo dia: apenas reordena usando slot_override, mantém data_hora intacta
        await editarBatida(from.punchId, {
          slot_override: confirmMove.toSlotIndex,
          motivo: 'Reordenado no mesmo dia',
        });
      } else {
        // Dia diferente (turno noturno): mantém data_hora original intacta para cálculo
        // correto de horas no espelho. Usa dia_referencia para agrupar a batida no dia
        // destino na exibição da ficha.
        const dia_referencia = `${toRow.year}-${pad(toRow.month)}-${pad(toRow.day)}`;
        await editarBatida(from.punchId, {
          dia_referencia,
          motivo: 'Movido manualmente',
          slot_override: confirmMove.toSlotIndex,
        });
      }
      showMsg('ok', `Batida ${from.time} movida do dia ${formatDay(from.row)} para ${formatDay(toRow)} com sucesso.`);
      setConfirmMove(null);
      onReload();
    } catch {
      showMsg('error', 'Não foi possível mover a batida. Tente novamente.');
    } finally {
      setMoving(false);
    }
  }

  // ── Existing action handlers ───────────────────────────────────────────────

  // Batida lançada manualmente é excluída. Do relógio ou do aplicativo é o
  // registro original: nunca é apagada, só desconsiderada (sai do cálculo e
  // continua no espelho em "Marcações REP"; dá para reconsiderar).
  async function handleDesconsiderar(ctx: DayActionMenuContext) {
    const slotIndex = SLOT_LABELS.indexOf(ctx.slotLabel);
    const punchId = ctx.row.punchIds[slotIndex];
    const punch = ctx.row.punches[slotIndex];
    if (punchId == null || !punch) {
      showMsg('error', `Célula ${ctx.slotLabel} de ${ctx.dayLabel} não possui marcação.`);
      return;
    }
    const manual = punch.source === 'manual';
    const pergunta = manual
      ? `Excluir a batida lançada manualmente ${punch.time} (${ctx.slotLabel}) de ${ctx.dayLabel}?`
      : `Desconsiderar a batida ${punch.time} (${ctx.slotLabel}) de ${ctx.dayLabel}? Ela sai do cálculo, mas continua registrada e pode ser reconsiderada.`;
    if (!confirm(pergunta)) return;
    try {
      if (manual) await excluirBatida(punchId);
      else await desconsiderarBatida(punchId);
      showMsg('ok', manual
        ? `Batida ${punch.time} de ${ctx.dayLabel} excluída.`
        : `Batida ${punch.time} de ${ctx.dayLabel} desconsiderada.`);
      onReload();
    } catch (err) {
      showMsg('error', err instanceof Error ? err.message : 'Não foi possível desconsiderar a batida.');
    }
  }

  async function handleReconsiderar(ctx: DayActionMenuContext) {
    const desc = ctx.row.desconsideradas ?? [];
    if (desc.length === 0) return;
    if (!confirm(`Reconsiderar ${desc.map((d) => d.time).join(', ')} de ${ctx.dayLabel}? Volta(m) para o cálculo do dia.`)) return;
    try {
      await Promise.all(desc.map((d) => reconsiderarBatida(d.id)));
      showMsg('ok', `${desc.length} batida(s) de ${ctx.dayLabel} reconsiderada(s).`);
      onReload();
    } catch {
      showMsg('error', 'Não foi possível reconsiderar as batidas.');
    }
  }

  function handleLancarOcorrencia(ctx: DayActionMenuContext) {
    const { row } = ctx;
    const pad = (n: number) => String(n).padStart(2, '0');
    const date = `${row.year}-${pad(row.month)}-${pad(row.day)}`;
    setOcorrenciaModal({ dataInicio: date, dataFim: date });
  }

  function handleLancarOcorrenciaLote(ctx: DayActionMenuContext) {
    const { row } = ctx;
    const pad = (n: number) => String(n).padStart(2, '0');
    const date = `${row.year}-${pad(row.month)}-${pad(row.day)}`;
    setOcorrenciaLoteModal({ dataInicio: date, dataFim: date });
  }

  function handleAlterarTabelaHorario(ctx: DayActionMenuContext) {
    const { row } = ctx;
    const pad = (n: number) => String(n).padStart(2, '0');
    const date = `${row.year}-${pad(row.month)}-${pad(row.day)}`;
    setTabelaHorarioModal({ dataInicio: date, dataFim: date });
  }

  async function handleJustificativaAutomatica(ctx: DayActionMenuContext) {
    const { row, funcionarioId: funcId } = ctx;
    const times = row.horariosPrevistos;

    if (times.length === 0) {
      showMsg('error', 'Nenhum horário previsto configurado para este dia. Verifique o turno ou escala do funcionário.');
      return;
    }

    // Casa cada batida real com o horário previsto mais próximo (em ordem) e
    // lança só os previstos que sobram. Antes comparava o minuto exato: uma
    // entrada às 07:58 não era reconhecida como a das 08:00 e a jornada
    // inteira era lançada por cima das batidas reais.
    const minutosPrevistos = minutosDaJornada(times);
    const minutosReais = minutosDaJornada(row.punches.filter((p): p is Punch => p != null).map((p) => p.time));
    const indicesFaltantes = previstosSemBatida(minutosPrevistos, minutosReais);
    const timesToFill = indicesFaltantes.map((i) => times[i]);

    if (timesToFill.length === 0) {
      showMsg('error', 'Todos os horários previstos já estão preenchidos.');
      return;
    }

    // Dia de cada horário previsto conforme a sequência completa da jornada
    // (não só os que faltam preencher): 22:00 → 02:00 cruza a meia-noite.
    let batidas: { dataHoraUtc: string; diaRef: string }[];
    try {
      batidas = indicesFaltantes.map((i) => montarBatida(row, times[i], Math.floor(minutosPrevistos[i] / 1440), tzOffset));
    } catch (err) {
      showMsg('error', (err as Error).message); // fuso do funcionário ausente
      return;
    }

    try {
      await Promise.all(
        batidas.map(({ dataHoraUtc, diaRef }) => {
          return lancarBatida({
            funcionario_id: funcId,
            data_hora: dataHoraUtc,
            dia_referencia: diaRef,
            motivo: 'Justificativa automática',
          });
        })
      );
      showMsg('ok', `${timesToFill.length} batida(s) lançada(s) manualmente (${timesToFill.join(', ')}).`);
      onReload();
    } catch {
      showMsg('error', 'Não foi possível lançar as batidas automáticas.');
    }
  }

  function handleJustificativaManual(ctx: DayActionMenuContext) {
    const slotIndex = SLOT_LABELS.indexOf(ctx.slotLabel);
    if (ctx.row.punchIds[slotIndex] != null) {
      showMsg('error', `A célula ${ctx.slotLabel} de ${ctx.dayLabel} já possui uma batida. Abona a batida primeiro e depois lance a justificativa.`);
      return;
    }
    setJustManualCtx(ctx);
  }

  async function handleExcluirOcorrencia(ctx: DayActionMenuContext) {
    const { row } = ctx;
    const ids = row.ocorrenciaIds.length > 0 ? row.ocorrenciaIds : (row.ocorrenciaId != null ? [row.ocorrenciaId] : []);
    if (ids.length === 0) {
      showMsg('error', `Nenhuma ocorrência registrada em ${ctx.dayLabel}.`);
      return;
    }
    // Um dia pode ter mais de uma ocorrência (períodos diferentes, ex.: 1º e 2º
    // período) — este menu é por dia, não por período, então exclui todas.
    // A ocorrência é um registro único do período inteiro: excluir aqui apaga
    // todos os dias dela (ex.: férias de 15 dias), por isso a confirmação
    // mostra nome e período.
    const fmt = (iso?: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
    const descricoes = (row.ocorrencias ?? []).map((o) =>
      o.dataInicio && o.dataFim && o.dataInicio !== o.dataFim
        ? `"${o.nome}" (${fmt(o.dataInicio)} a ${fmt(o.dataFim)} — todos os dias do período)`
        : `"${o.nome}"`,
    );
    const alvo = descricoes.length > 0 ? descricoes.join(', ') : `${ids.length} ocorrência(s)`;
    if (!confirm(`Excluir abono/ocorrência ${alvo} de ${ctx.dayLabel}?`)) {
      return;
    }
    try {
      await Promise.all(ids.map((id) => deleteOcorrencia(id)));
      showMsg('ok', ids.length > 1
        ? `${ids.length} ocorrências de ${ctx.dayLabel} excluídas com sucesso.`
        : `Ocorrência de ${ctx.dayLabel} excluída com sucesso.`);
      onReload();
    } catch {
      showMsg('error', 'Não foi possível excluir a ocorrência.');
    }
  }

  async function handleExcluirJustificativaManual(ctx: DayActionMenuContext) {
    const slotIndex = SLOT_LABELS.indexOf(ctx.slotLabel);
    const punchId = ctx.row.punchIds[slotIndex];
    const motivo = ctx.row.punchMotivos[slotIndex];

    if (punchId == null) {
      showMsg('error', `Célula ${ctx.slotLabel} de ${ctx.dayLabel} não possui marcação.`);
      return;
    }
    const MOTIVOS_SISTEMA = ['Justificativa automática', 'Movido manualmente', 'ESQUECIMENTO'];
    if (!motivo || MOTIVOS_SISTEMA.includes(motivo)) {
      showMsg('error', `Célula ${ctx.slotLabel} de ${ctx.dayLabel} não possui justificativa manual.`);
      return;
    }
    try {
      await excluirBatida(punchId);
      showMsg('ok', `Justificativa manual da célula ${ctx.slotLabel} de ${ctx.dayLabel} excluída com sucesso.`);
      onReload();
    } catch {
      showMsg('error', 'Não foi possível excluir a justificativa manual.');
    }
  }

  async function handleExcluirJustificativaAutomatica(ctx: DayActionMenuContext) {
    const { row } = ctx;
    const idsParaExcluir = row.punchIds.filter(
      (_, i) => row.punchMotivos[i] === 'Justificativa automática'
    );
    if (idsParaExcluir.length === 0) {
      showMsg('error', `Nenhuma justificativa automática encontrada em ${ctx.dayLabel}.`);
      return;
    }
    try {
      await Promise.all(idsParaExcluir.map((id) => excluirBatida(id)));
      showMsg('ok', `${idsParaExcluir.length} batida(s) de justificativa automática excluída(s) em ${ctx.dayLabel}.`);
      onReload();
    } catch {
      showMsg('error', 'Não foi possível excluir as batidas da justificativa automática.');
    }
  }

  return (
    <div className={styles.outer}>
      {reloading && (
        <div style={{
          position: 'absolute', top: 0, left: 0, right: 0,
          height: 3, background: 'linear-gradient(90deg,#3B82F6 0%,#60A5FA 50%,#3B82F6 100%)',
          backgroundSize: '200% 100%',
          animation: 'sp-loading-bar 1.2s linear infinite',
          zIndex: 10,
        }} />
      )}

      {actionMsg && (
        <div style={{
          position: 'fixed', top: 16, right: 16, zIndex: 3000,
          padding: '0.65rem 1rem',
          borderRadius: 10,
          background: actionMsg.type === 'ok' ? '#ecfdf5' : '#fee2e2',
          color: actionMsg.type === 'ok' ? '#065f46' : '#991b1b',
          fontWeight: 600, fontSize: '0.88rem',
          boxShadow: '0 4px 16px rgba(0,0,0,0.12)',
        }}>
          {actionMsg.text}
        </div>
      )}

      <div ref={gridWrapRef} className={styles.gridWrap}>
        <div className={styles.legendBar}>
          {LEGEND.map((item) => (
            <span key={item.label} className={styles.legendItem}>
              <span className={styles.legendDot} style={{ background: item.color }} />
              {item.label}
            </span>
          ))}
        </div>
        <table className={styles.table}>
          <thead>
            <tr className={styles.headerRow}>
              <th className={styles.thDate}>Data</th>
              {COL_HEADERS.map((h) => (
                <th key={h} className={styles.thPunch}>{h}</th>
              ))}
              <th className={styles.thStatus}>Status do Dia</th>
              <th className={styles.thActions} />
            </tr>
          </thead>
          <tbody>
            {days.map((row, idx) => {
              const prevRow = days[idx - 1];
              const isNewMonth = !prevRow || prevRow.month !== row.month || prevRow.year !== row.year;
              const showSeparator = isNewMonth && idx > 0;
              return (
                <>
                  {showSeparator && (
                    <tr key={`sep-${row.year}-${row.month}`} className={styles.monthSepRow}>
                      <td colSpan={11} className={styles.monthSepCell}>
                        {MONTH_NAMES[row.month - 1]} {row.year}
                      </td>
                    </tr>
                  )}
                  <PunchRow
                    key={`${row.year}-${row.month}-${row.day}`}
                    row={row}
                    onCellOpen={handleCellOpen}
                    dragHandlers={dragHandlers}
                    draggingKey={draggingKey}
                    dragOverKey={dragOverKey}
                    canEdit={canEdit}
                    onToggleBloqueio={onToggleBloqueio}
                  />
                </>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className={`${styles.sidePanel} ${sidePanelOpen ? styles.sidePanelOpen : ''}`}>
        {sidePanelOpen ? (
          <SidePanel funcionarioId={funcionarioId} onReload={onReload} />
        ) : (
          <button
            type="button"
            className={styles.panelToggle}
            onClick={() => setSidePanelOpen(true)}
            title="Abrir painel de batidas bloqueadas"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M3 2v12M13 2v12M6 5h4M6 8h4M6 11h4" />
            </svg>
          </button>
        )}
        {sidePanelOpen && (
          <button
            type="button"
            className={styles.panelClose}
            onClick={() => setSidePanelOpen(false)}
            title="Fechar painel"
          >
            ✕
          </button>
        )}
      </div>

      {menuCtx && (
        <DayActionMenu
          ctx={menuCtx}
          onClose={handleMenuClose}
          onDesconsiderar={(ctx) => void handleDesconsiderar(ctx)}
          onReconsiderar={(ctx) => void handleReconsiderar(ctx)}
          onLancarOcorrencia={handleLancarOcorrencia}
          onLancarOcorrenciaLote={handleLancarOcorrenciaLote}
          mostrarAlterarTurno={mostrarAlterarTurno}
          onAlterarTabelaHorario={handleAlterarTabelaHorario}
          onJustificativaAutomatica={(ctx) => void handleJustificativaAutomatica(ctx)}
          onJustificativaManual={handleJustificativaManual}
          onExcluirOcorrencia={(ctx) => void handleExcluirOcorrencia(ctx)}
          onExcluirJustificativaAutomatica={(ctx) => void handleExcluirJustificativaAutomatica(ctx)}
          onExcluirJustificativaManual={(ctx) => void handleExcluirJustificativaManual(ctx)}
        />
      )}

      {ocorrenciaModal && (
        <OcorrenciaModal
          funcionarioId={funcionarioId}
          funcionarioNome={funcionarioNome}
          dataInicio={ocorrenciaModal.dataInicio}
          dataFim={ocorrenciaModal.dataFim}
          onClose={() => setOcorrenciaModal(null)}
          onSuccess={() => {
            setOcorrenciaModal(null);
            showMsg('ok', 'Ocorrência lançada com sucesso.');
            onReload();
          }}
        />
      )}

      {ocorrenciaLoteModal && (
        <OcorrenciaLoteModal
          lotacaoIdInicial={lotacaoId}
          dataInicio={ocorrenciaLoteModal.dataInicio}
          dataFim={ocorrenciaLoteModal.dataFim}
          onClose={() => setOcorrenciaLoteModal(null)}
          onSuccess={() => {
            onReload();
          }}
        />
      )}

      {tabelaHorarioModal && (
        <AlterarTabelaHorarioModal
          funcionarioId={funcionarioId}
          funcionarioNome={funcionarioNome}
          dataInicio={tabelaHorarioModal.dataInicio}
          onClose={() => setTabelaHorarioModal(null)}
          onSuccess={(resultado) => {
            setTabelaHorarioModal(null);
            showMsg('ok', [resultado.message, 'A folha foi recalculada.', resultado.aviso].filter(Boolean).join(' '));
            onReload();
          }}
        />
      )}

      {justManualCtx && (
        <JustificativaManualModal
          ctx={justManualCtx}
          funcionarioNome={funcionarioNome}
          tzOffset={tzOffset}
          onClose={() => setJustManualCtx(null)}
          onSuccess={() => {
            setJustManualCtx(null);
            showMsg('ok', 'Justificativa manual salva com sucesso.');
            onReload();
          }}
        />
      )}

      {/* Modal de confirmação de mover batida */}
      {confirmMove && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 4000,
        }}>
          <div style={{
            background: '#fff', borderRadius: 14, padding: '1.75rem 2rem',
            boxShadow: '0 24px 64px rgba(0,0,0,0.18)',
            maxWidth: 440, width: '90%',
          }}>
            <h3 style={{ margin: '0 0 0.75rem', fontSize: '1rem', fontWeight: 700, color: '#0F172A' }}>
              Mover batida
            </h3>

            <p style={{ margin: '0 0 1.5rem', fontSize: '0.875rem', color: '#475569', lineHeight: 1.7 }}>
              Mover a batida{' '}
              <strong style={{ color: '#0F172A', fontFamily: 'monospace' }}>{confirmMove.from.time}</strong>{' '}
              de{' '}
              <strong style={{ color: '#0F172A' }}>{SLOT_LABELS[confirmMove.from.slotIndex]}</strong>{' '}
              do dia{' '}
              <strong style={{ color: '#0F172A' }}>{formatDay(confirmMove.from.row)}</strong>{' '}
              para{' '}
              <strong style={{ color: '#10B981' }}>{SLOT_LABELS[confirmMove.toSlotIndex]}</strong>{' '}
              do dia{' '}
              <strong style={{ color: '#10B981' }}>{formatDay(confirmMove.toRow)}</strong>?
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                onClick={() => setConfirmMove(null)}
                disabled={moving}
                style={{
                  padding: '0.5rem 1.1rem', borderRadius: 8,
                  border: '1px solid #E2E8F0', background: '#fff',
                  color: '#475569', cursor: 'pointer', fontWeight: 500,
                  fontSize: '0.875rem', transition: 'background 0.1s',
                }}
              >
                Cancelar
              </button>
              <button
                onClick={() => void handleConfirmMove()}
                disabled={moving}
                style={{
                  padding: '0.5rem 1.25rem', borderRadius: 8,
                  border: 'none', background: moving ? '#6EE7B7' : '#10B981',
                  color: '#fff', cursor: moving ? 'not-allowed' : 'pointer',
                  fontWeight: 600, fontSize: '0.875rem', transition: 'background 0.15s',
                }}
              >
                {moving ? 'Movendo…' : 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
