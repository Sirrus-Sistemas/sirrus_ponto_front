import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchEspelho, type EspelhoPayload, type StatusDia } from '../../services/espelhoApi';
import { fetchMe, type FuncionarioMe } from '../../services/userApi';
import { fetchFuncionarios, type FuncionarioListItem } from '../../services/funcionariosApi';
import { fetchFicha, bloquearDia, desbloquearDia, bloquearPeriodo as bloquearPeriodoApi, desbloquearPeriodo as desbloquearPeriodoApi, justificarPeriodo as justificarPeriodoApi, type HorariosManuais, type JustificarPeriodoResultado } from '../../services/fichaPontoApi';
import { deleteOcorrenciasEmMassa, type ExcluirOcorrenciasMassaResultado } from '../../services/ocorrenciasApi';
import { fetchPendentesAprovacao } from '../../services/aprovacaoMobileApi';
import { fetchOcorrenciasPendentesMobile } from '../../services/ocorrenciasMobileApi';
import { ApiError } from '../../lib/api';
import type { DayRow, DayStatus, Employee, FichaDePontoData, MonthlySummary, Punch, PunchSource } from './types';
import { minutosDaJornada, previstosSemBatida } from './batidaDataHora';

function mapStatus(s: StatusDia, modifiers: string[]): DayStatus {
  switch (s) {
    case 'presente':
      return modifiers.includes('incompleto') ? 'inconsistente' : 'ok';
    case 'falta': return 'falta';
    case 'folga': return 'folga';
    case 'sem_escala': return 'folga';
    case 'ocorrencia': return 'abonado';
    case 'futuro': return 'ok';
    default: return 'ok';
  }
}

function mapTipo(tipo: string): PunchSource {
  if (tipo === 'rep') return 'rep';
  if (tipo === 'manual') return 'manual';
  return 'mobile'; // geo, online
}

function initials(nome: string): string {
  const parts = nome.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function buildEmployee(payload: EspelhoPayload): Employee {
  const m = payload.meta;
  return {
    id: String(m.funcionario_id),
    fullName: m.funcionario_nome ?? '—',
    matricula: m.funcionario_matricula ?? '—',
    pis: m.funcionario_pis ?? '—',
    initials: initials(m.funcionario_nome ?? '?'),
    lotacao: '—',
    company: m.empresa_razao_social ?? '—',
    role: m.funcionario_cargo ?? '—',
    workdayDescription: m.minutos_previsto_dia_referencia
      ? `${Math.floor(m.minutos_previsto_dia_referencia / 60)}h/dia`
      : '—',
    baseSchedule: m.turno_horario ?? '—',
  };
}

type MarcacaoItem = EspelhoPayload['dias'][0]['marcacoes'][0];

/**
 * Distribui as marcações do dia em 8 slots posicionais (índice = coluna no grid).
 * Retorna array de tamanho 8 com null nos slots vazios — posições absolutas preservadas.
 *
 * Regras:
 *  - Marcações com slot_override definido ficam fixas na posição indicada.
 *  - As demais são casadas com o horário previsto mais próximo (mesmo algoritmo
 *    de distância da Justificativa Automática — ver previstosSemBatida), não
 *    simplesmente empilhadas na ordem cronológica. Sem isso, faltar uma batida
 *    do MEIO da jornada (ex.: 14:00) empurrava a última batida real (18:14)
 *    pra coluna anterior (E2 em vez de S2) — o rótulo da coluna ficava errado
 *    mesmo a batida estando certa.
 *  - Batidas sem previsto correspondente (dia sem jornada, ou mais batidas que
 *    o previsto — hora extra) caem nos slots livres restantes em ordem
 *    cronológica, igual ao comportamento antigo.
 */
function buildSlots(marcacoes: MarcacaoItem[], previstos: string[] = []): (MarcacaoItem | null)[] {
  // 1. Deduplica por ID — defesa contra o mesmo registro enviado duas vezes
  const seenIds = new Set<number>();
  const dedupById = marcacoes.filter(m => {
    if (seenIds.has(m.id)) return false;
    seenIds.add(m.id);
    return true;
  });

  // Hora local VERDADEIRA de cada batida. REP grava hora local crua (sem
  // conversão — migration 035); online/manual/geo gravam UTC verdadeiro. O
  // campo `data_hora` cru mistura as duas convenções — uma REP às 18:00 e uma
  // manual às 14:00 (fuso -04:00, portanto 18:00 UTC) ficam com o MESMO valor
  // cru após virar ISO, fazendo a dedupe abaixo tratar como a mesma batida e
  // descartar uma das duas (a que gerou a reclamação de batida "sumindo" ao
  // lançar justificativa). `data_hora_local` já vem corrigido por tipo do
  // backend — mesmo campo que a linha de exibição abaixo já usa.
  const localTime = (m: MarcacaoItem) => m.data_hora_local ?? m.data_hora;

  // 2. Ordena cronologicamente (hora local verdadeira) antes de deduplicar por horário
  const sorted = [...dedupById].sort(
    (a, b) => localTime(a).localeCompare(localTime(b)),
  );

  // 3. Deduplica por HH:MM (hora local verdadeira) — batidas no mesmo minuto exibem apenas uma
  const seenTimes = new Set<string>();
  const deduped = sorted.filter(m => {
    const key = localTime(m).slice(11, 16);
    if (seenTimes.has(key)) return false;
    seenTimes.add(key);
    return true;
  });

  const slots: (MarcacaoItem | null)[] = new Array(8).fill(null);

  const overridden = deduped
    .filter(m => m.slot_override !== null && m.slot_override !== undefined)
    .sort((a, b) => (a.slot_override ?? 0) - (b.slot_override ?? 0));

  // normal já está ordenada pelo sort acima — filtra sem re-ordenar
  const normal = deduped
    .filter(m => m.slot_override === null || m.slot_override === undefined);

  // 1. Posiciona as batidas com override fixo
  for (const m of overridden) {
    const pos = m.slot_override!;
    if (pos < 8 && slots[pos] === null) slots[pos] = m;
  }

  // 2. Casa as demais com o horário previsto mais próximo. `previstos[i]` é o
  // horário esperado da coluna i (E1,S1,E2,S2…, na mesma ordem — ver
  // `horarios_previstos` no backend), então o índice no array já É o slot.
  const availableIdx: number[] = [];
  for (let i = 0; i < previstos.length && i < 8; i++) {
    if (slots[i] === null) availableIdx.push(i);
  }

  const matchedGridSlot: (number | null)[] = normal.map(() => null);
  if (normal.length > 0 && availableIdx.length > 0) {
    const previstosMinFull = minutosDaJornada(previstos);
    const availablePrevistosMin = availableIdx.map((i) => previstosMinFull[i]);
    const normalMin = minutosDaJornada(normal.map((m) => localTime(m).slice(11, 16)));

    if (normal.length <= availableIdx.length) {
      // Menos batidas reais que previstos disponíveis (o caso do bug relatado:
      // falta uma batida do meio) — acha quais previstos NÃO têm batida; o
      // resto, em ordem, casa 1:1 com `normal` (também em ordem cronológica).
      const faltantes = new Set(previstosSemBatida(availablePrevistosMin, normalMin));
      let k = 0;
      for (let p = 0; p < availableIdx.length && k < normal.length; p++) {
        if (!faltantes.has(p)) matchedGridSlot[k++] = availableIdx[p];
      }
    } else {
      // Mais batidas reais que previstos disponíveis (hora extra) — inverte os
      // papéis: acha quais batidas reais SÃO extras (sem previsto correspondente);
      // o resto, em ordem, casa 1:1 com os previstos disponíveis.
      const extras = new Set(previstosSemBatida(normalMin, availablePrevistosMin));
      let p = 0;
      for (let k = 0; k < normal.length; k++) {
        if (!extras.has(k)) matchedGridSlot[k] = availableIdx[p++];
      }
    }
  }

  const leftover: MarcacaoItem[] = [];
  normal.forEach((m, k) => {
    const pos = matchedGridSlot[k];
    if (pos != null && slots[pos] === null) slots[pos] = m;
    else leftover.push(m);
  });

  // 3. Sobras (sem previsto pra casar, ou dia sem jornada configurada) —
  // preenche os slots livres restantes em ordem cronológica, como antes.
  let ni = 0;
  for (let i = 0; i < 8 && ni < leftover.length; i++) {
    if (slots[i] === null) slots[i] = leftover[ni++];
  }

  return slots;
}

type PendenciaMap = Record<string, { batidas: number; ocorrencias: number }>;

function adicionaPendencia(map: PendenciaMap, data: string, campo: 'batidas' | 'ocorrencias') {
  const atual = map[data] ?? { batidas: 0, ocorrencias: 0 };
  atual[campo] += 1;
  map[data] = atual;
}

/** "2026-11-05T13:00:00.000Z" + "-04:00" -> "2026-11-05" (data local, sem depender do fuso do navegador). */
function utcToLocalDate(utcIso: string, tzOffset: string | null): string {
  const utcMs = new Date(utcIso).getTime();
  if (Number.isNaN(utcMs)) return utcIso.slice(0, 10);
  const m = (tzOffset ?? '').match(/^([+-])(\d{2}):(\d{2})$/);
  const offsetMin = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
  return new Date(utcMs + offsetMin * 60000).toISOString().slice(0, 10);
}

/**
 * Batidas e ocorrências do mobile ainda pendentes de aprovação, pra marcar os
 * dias correspondentes na ficha — sem isso dava pra fechar o período inteiro
 * sem perceber que ainda tinha pendência esperando decisão do admin/gestor.
 */
async function fetchPendenciasMobile(
  funcionarioId: number,
  filialId: number,
  dataInicio: string,
  dataFim: string,
  tzOffset: string | null,
): Promise<PendenciaMap> {
  const [batidas, ocorrencias] = await Promise.all([
    fetchPendentesAprovacao({ filialId, dataInicio, dataFim, funcionarioId }).catch(() => []),
    fetchOcorrenciasPendentesMobile({ filialId, funcionarioId }).catch(() => []),
  ]);

  const map: PendenciaMap = {};
  for (const b of batidas) {
    adicionaPendencia(map, utcToLocalDate(b.data_hora_utc, tzOffset), 'batidas');
  }
  for (const o of ocorrencias) {
    // Marca só os dias que caem dentro do período exibido na ficha.
    let d = o.data_inicio < dataInicio ? dataInicio : o.data_inicio;
    const fim = o.data_fim > dataFim ? dataFim : o.data_fim;
    while (d <= fim) {
      adicionaPendencia(map, d, 'ocorrencias');
      const next = new Date(`${d}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      d = next.toISOString().slice(0, 10);
    }
  }
  return map;
}

function buildDays(payload: EspelhoPayload, bloqueadoMap: Record<string, boolean> = {}, pendenciaMap: PendenciaMap = {}): DayRow[] {
  return payload.dias.map((dia) => {
    // slots[i] = marcação que deve aparecer na coluna i (ou null se vazia)
    const slots = buildSlots(dia.marcacoes, dia.horarios_previstos ?? []);

    const punches: (Punch | null)[] = Array(8).fill(null);
    const punchIds: number[] = [];
    const punchMotivos: (string | null)[] = [];

    slots.forEach((m, i) => {
      if (m) {
        // data_hora_local já está no fuso do funcionário (CONVERT_TZ no SQL).
        // Extrair HH:MM direto da string evita qualquer conversão pelo fuso do navegador.
        const localStr = m.data_hora_local ?? m.data_hora;
        const timePart = localStr.slice(11, 16); // "HH:MM"
        punches[i] = { time: timePart, source: mapTipo(m.tipo) };
        punchIds[i] = m.id;          // índice = posição no grid
        punchMotivos[i] = m.motivo_edicao ?? null;
      }
    });

    return {
      day: parseInt(dia.data.slice(8, 10), 10),
      month: parseInt(dia.data.slice(5, 7), 10),
      year: parseInt(dia.data.slice(0, 4), 10),
      dow: dia.dia_semana,
      status: mapStatus(dia.status, dia.modifiers ?? []),
      modifiers: dia.modifiers ?? [],
      punches,
      punchIds,
      punchMotivos,
      horariosPrevistos: dia.horarios_previstos ?? [],
      batidasEsperadas: dia.batidas_esperadas ?? null,
      turnoId: dia.turno_id ?? null,
      turnoNome: dia.turno_nome ?? null,
      turnoAlterado: dia.turno_alterado ?? false,
      bloqueado: bloqueadoMap[dia.data] ?? dia.bloqueado ?? false,
      ocorrenciaId: dia.ocorrencia?.id,
      ocorrenciaIds: (dia.ocorrencias ?? []).map((o) => o.id),
      desconsideradas: (dia.marcacoes_desconsideradas ?? []).map((m) => ({
        id: m.id,
        time: (m.data_hora_local ?? m.data_hora).slice(11, 16),
        source: mapTipo(m.tipo),
      })),
      ocorrencias: (dia.ocorrencias ?? []).map((o) => ({
        id: o.id,
        nome: o.tipo_ocorrencia_descricao ?? o.tipo,
        dataInicio: o.data_inicio,
        dataFim: o.data_fim,
      })),
      holidayName: dia.feriado?.descricao,
      pendenciaMobile: pendenciaMap[dia.data],
    };
  });
}

function buildSummary(payload: EspelhoPayload): MonthlySummary {
  const r = payload.resumo;
  const carga = payload.dias.reduce((acc, d) => acc + (d.minutos_previstos ?? 0), 0);
  const banco = r.saldo_mes_minutos ?? 0;
  return {
    carga,
    trabalhadas: r.minutos_trabalhados_mes,
    extras50: r.total_extras_50pct_minutos,
    extras100: r.total_extras_100pct_minutos,
    debito: banco < 0 ? Math.abs(banco) : 0,
    noturno: r.total_minutos_noturno,
    banco,
    faltas: r.dias_falta,
    abonos: r.dias_ocorrencia,
  };
}

interface Params {
  employeeId?: number;
  startMonth: number;
  startYear: number;
  endMonth: number;
  endYear: number;
}

function mergeSummaries(a: MonthlySummary, b: MonthlySummary): MonthlySummary {
  return {
    carga:      a.carga      + b.carga,
    trabalhadas: a.trabalhadas + b.trabalhadas,
    extras50:   a.extras50   + b.extras50,
    extras100:  a.extras100  + b.extras100,
    debito:     a.debito     + b.debito,
    noturno:    a.noturno    + b.noturno,
    banco:      a.banco      + b.banco,
    faltas:     a.faltas     + b.faltas,
    abonos:     a.abonos     + b.abonos,
  };
}

export interface UseFichaDePontoResult {
  data: FichaDePontoData | null;
  loading: boolean;
  error: string | null;
  me: FuncionarioMe | null;
  funcionarios: FuncionarioListItem[];
  /** Checagem de pendências do mobile ainda em andamento (chamada externa, à parte do carregamento principal). */
  pendenciasLoading: boolean;
  reload: () => void;
  toggleBloqueio: (row: DayRow) => Promise<void>;
  bloquearPeriodo: (params: { data_inicio: string; data_fim: string; funcionario_ids?: number[] }) => Promise<{ funcionarios: number; dias: number; total: number }>;
  desbloquearPeriodo: (params: { data_inicio: string; data_fim: string; funcionario_ids?: number[] }) => Promise<{ removidos: number }>;
  justificarPeriodo: (params: {
    funcionario_id: number;
    data_inicio: string;
    data_fim: string;
    modo: 'manual' | 'automatico';
    horarios?: HorariosManuais;
    justificativa: string;
  }) => Promise<JustificarPeriodoResultado>;
  excluirOcorrenciasPeriodo: (params: {
    funcionario_id: number;
    data_inicio: string;
    data_fim: string;
  }) => Promise<ExcluirOcorrenciasMassaResultado>;
}

export function useFichaDePonto(params: Params): UseFichaDePontoResult {
  const { employeeId, startMonth, startYear, endMonth, endYear } = params;
  const [data, setData] = useState<FichaDePontoData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [me, setMe] = useState<FuncionarioMe | null>(null);
  const [meLoaded, setMeLoaded] = useState(false);
  const [funcionarios, setFuncionarios] = useState<FuncionarioListItem[]>([]);

  useEffect(() => {
    fetchMe()
      .then((m) => {
        setMe(m);
        if (m.role === 'admin' || m.role === 'gestor') {
          return fetchFuncionarios({ limit: 500, ativo: 1, controla_ponto: 1 });
        }
      })
      .then((res) => { if (res) setFuncionarios(res.data); })
      .catch(() => {})
      .finally(() => setMeLoaded(true));
  }, []);

  const makeBloqueadoMap = (dias: { data: string; bloqueado?: boolean }[]): Record<string, boolean> => {
    const map: Record<string, boolean> = {};
    dias.forEach(d => { if (d.bloqueado !== undefined) map[d.data] = d.bloqueado; });
    return map;
  };

  const podeEscolherFuncionario = me?.role === 'admin' || me?.role === 'gestor';

  const load = useCallback(async () => {
    // Admin/gestor sem funcionário selecionado: não existe "meu ponto" aqui —
    // esse usuário pode nem ter jornada (controla_ponto=0), então carregar a
    // própria ficha por padrão não faz sentido (era o que abria a tela errada
    // ao entrar em Ficha de Ponto). Só carrega quando alguém é escolhido no filtro.
    if (podeEscolherFuncionario && !employeeId) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const isSameMonth = startMonth === endMonth && startYear === endYear;

      if (isSameMonth) {
        const [payload1, ficha1] = await Promise.all([
          fetchEspelho(startYear, startMonth, employeeId),
          fetchFicha(startYear, startMonth, employeeId),
        ]);
        const bloqueadoMap1 = makeBloqueadoMap(ficha1.dias);
        setData({
          employee: buildEmployee(payload1),
          days: buildDays(payload1, bloqueadoMap1),
          summary: buildSummary(payload1),
          folhaStatus: 'aberta',
          month: payload1.mes,
          year: payload1.ano,
          funcionarioId: payload1.meta.funcionario_id,
          turnoId: payload1.meta.turno_id ?? null,
          tzOffset: payload1.meta.tz_offset ?? null,
          permiteAlterarTurno: payload1.meta.permite_alterar_turno ?? false,
          temTurnoAlterado: (payload1.meta.turnos_alterados?.length ?? 0) > 0,
        });
      } else {
        const [payload1, ficha1, payload2, ficha2] = await Promise.all([
          fetchEspelho(startYear, startMonth, employeeId),
          fetchFicha(startYear, startMonth, employeeId),
          fetchEspelho(endYear, endMonth, employeeId),
          fetchFicha(endYear, endMonth, employeeId),
        ]);
        const bloqueadoMap1 = makeBloqueadoMap(ficha1.dias);
        const bloqueadoMap2 = makeBloqueadoMap(ficha2.dias);
        setData({
          employee: buildEmployee(payload1),
          days: [...buildDays(payload1, bloqueadoMap1), ...buildDays(payload2, bloqueadoMap2)],
          summary: mergeSummaries(buildSummary(payload1), buildSummary(payload2)),
          folhaStatus: 'aberta',
          month: payload1.mes,
          year: payload1.ano,
          funcionarioId: payload1.meta.funcionario_id,
          turnoId: payload1.meta.turno_id ?? null,
          tzOffset: payload1.meta.tz_offset ?? null,
          permiteAlterarTurno: payload1.meta.permite_alterar_turno ?? false,
          temTurnoAlterado: (payload1.meta.turnos_alterados?.length ?? 0) + (payload2.meta.turnos_alterados?.length ?? 0) > 0,
        });
      }
    } catch (e) {
      setData(null);
      setError(e instanceof ApiError ? e.message : 'Não foi possível carregar a ficha.');
    } finally {
      setLoading(false);
    }
  }, [startYear, startMonth, endYear, endMonth, employeeId, podeEscolherFuncionario]);

  // Só carrega automaticamente depois de saber o role (evita disparar a busca
  // de "meu ponto" num primeiro instante em que `me` ainda não chegou).
  useEffect(() => { if (meLoaded) void load(); }, [load, meLoaded]);

  // ─── Pendências do mobile (passo à parte, não bloqueia a ficha) ──────────
  // Checar aprovação pendente do app mobile chama a API externa do Ponto
  // Mobile (rede, não é consulta local) — se isso entrasse no `load()` acima,
  // toda abertura de ficha ficava refém da latência (ou de um 429/retry) desse
  // serviço de terceiro. Em vez disso, a ficha aparece imediatamente com o que
  // já está no banco local, e o aviso "Pendente no mobile" só se soma por cima
  // quando (e se) essa checagem separada terminar.
  const [pendenciasLoading, setPendenciasLoading] = useState(false);
  useEffect(() => {
    if (!data || !podeEscolherFuncionario || !employeeId) return;
    const filialId = funcionarios.find((f) => f.id === employeeId)?.filial_id ?? null;
    if (!filialId) return;

    let cancelled = false;
    const pad = (n: number) => String(n).padStart(2, '0');
    const ultimoDia = (ano: number, mes: number) => new Date(ano, mes, 0).getDate();
    const dataInicioPendencia = `${startYear}-${pad(startMonth)}-01`;
    const dataFimPendencia = `${endYear}-${pad(endMonth)}-${pad(ultimoDia(endYear, endMonth))}`;
    const funcionarioId = data.funcionarioId;
    const tzOffset = data.tzOffset;

    setPendenciasLoading(true);
    fetchPendenciasMobile(funcionarioId, filialId, dataInicioPendencia, dataFimPendencia, tzOffset)
      .then((pendenciaMap) => {
        if (cancelled) return;
        setData((prev) => {
          if (!prev || prev.funcionarioId !== funcionarioId) return prev;
          return {
            ...prev,
            days: prev.days.map((d) => {
              const key = `${d.year}-${pad(d.month)}-${pad(d.day)}`;
              return { ...d, pendenciaMobile: pendenciaMap[key] };
            }),
          };
        });
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setPendenciasLoading(false); });

    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.funcionarioId, startYear, startMonth, endYear, endMonth, podeEscolherFuncionario, employeeId, funcionarios]);

  const desbloquearPeriodo = useCallback(async (params: {
    data_inicio: string;
    data_fim: string;
    funcionario_ids?: number[];
  }): Promise<{ removidos: number }> => {
    const result = await desbloquearPeriodoApi(params);
    void load();
    return result;
  }, [load]);

  const bloquearPeriodo = useCallback(async (params: {
    data_inicio: string;
    data_fim: string;
    funcionario_ids?: number[];
  }): Promise<{ funcionarios: number; dias: number; total: number }> => {
    const result = await bloquearPeriodoApi(params);
    void load();
    return result;
  }, [load]);

  const justificarPeriodo = useCallback(async (params: {
    funcionario_id: number;
    data_inicio: string;
    data_fim: string;
    modo: 'manual' | 'automatico';
    horarios?: HorariosManuais;
    justificativa: string;
  }): Promise<JustificarPeriodoResultado> => {
    const result = await justificarPeriodoApi(params);
    void load();
    return result;
  }, [load]);

  const excluirOcorrenciasPeriodo = useCallback(async (params: {
    funcionario_id: number;
    data_inicio: string;
    data_fim: string;
  }): Promise<ExcluirOcorrenciasMassaResultado> => {
    const result = await deleteOcorrenciasEmMassa(params);
    void load();
    return result;
  }, [load]);

  const toggleBloqueio = useCallback(async (row: DayRow) => {
    const funcId = data?.funcionarioId;
    if (!funcId) return;
    const pad = (n: number) => String(n).padStart(2, '0');
    const dateStr = `${row.year}-${pad(row.month)}-${pad(row.day)}`;
    if (row.bloqueado) {
      await desbloquearDia(funcId, dateStr);
    } else {
      await bloquearDia({ funcionario_id: funcId, data: dateStr });
    }
    setData(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        days: prev.days.map(d =>
          d.year === row.year && d.month === row.month && d.day === row.day
            ? { ...d, bloqueado: !d.bloqueado }
            : d
        ),
      };
    });
  }, [data?.funcionarioId]); // eslint-disable-line react-hooks/exhaustive-deps

  return useMemo(
    () => ({ data, loading, error, me, funcionarios, pendenciasLoading, reload: load, toggleBloqueio, bloquearPeriodo, desbloquearPeriodo, justificarPeriodo, excluirOcorrenciasPeriodo }),
    [data, loading, error, me, funcionarios, pendenciasLoading, load, toggleBloqueio, bloquearPeriodo, desbloquearPeriodo, justificarPeriodo, excluirOcorrenciasPeriodo],
  );
}
