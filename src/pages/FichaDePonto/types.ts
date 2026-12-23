export type PunchSource = 'rep' | 'mobile' | 'manual';

export interface Punch {
  time: string; // HH:MM
  source: PunchSource;
}

export type DayStatus =
  | 'ok'
  | 'inconsistente'
  | 'falta'
  | 'abonado'
  | 'justificado'
  | 'pendente'
  | 'folga'
  | 'feriado';

export interface DayRow {
  day: number;
  month: number;
  year: number;
  dow: number; // 0=Dom..6=Sáb
  status: DayStatus;
  modifiers: string[];
  punches: (Punch | null)[]; // always length 8: E1 S1 E2 S2 E3 S3 E4 S4
  punchIds: number[];        // IDs das marcações existentes (ordem asc)
  punchMotivos: (string | null)[]; // motivo_edicao de cada marcação (mesma ordem que punchIds)
  horariosPrevistos: string[]; // horários esperados do turno/escala para justificativa automática (HH:MM)
  batidasEsperadas?: number | null; // quantidade de batidas esperadas conforme turno
  /** Turno usado no cálculo do dia. */
  turnoId?: number | null;
  turnoNome?: string | null;
  /** Dia dentro de um período de "Alterar turno" (não é o turno do cadastro). */
  turnoAlterado?: boolean;
  bloqueado: boolean;
  /** Mantido por compatibilidade — primeira ocorrência do dia. Ver `ocorrenciaIds` para todas. */
  ocorrenciaId?: number;
  /** Todas as ocorrências do dia — um dia pode ter mais de uma quando são de períodos diferentes (ex.: 1º e 2º período). */
  ocorrenciaIds: number[];
  /** Batidas do relógio/app desconsideradas (fora do cálculo) — dá para reconsiderar. */
  desconsideradas?: { id: number; time: string; source: PunchSource }[];
  /** Ocorrências do dia com nome do tipo e período, para o menu/confirmação de exclusão. */
  ocorrencias?: { id: number; nome: string; dataInicio?: string; dataFim?: string }[];
  note?: string;
  isToday?: boolean;
  holidayName?: string;
  /** Pendências do app mobile neste dia, ainda sem decisão — aprovar/negar antes de fechar o período. */
  pendenciaMobile?: { batidas: number; ocorrencias: number };
}

export interface MonthlySummary {
  carga: number;
  trabalhadas: number;
  extras50: number;
  extras100: number;
  debito: number;
  noturno: number;
  banco: number; // can be negative
  faltas: number;
  abonos: number;
}

export interface Employee {
  id: string;
  fullName: string;
  matricula: string;
  pis: string;
  initials: string;
  lotacao: string;
  company: string;
  role: string;
  workdayDescription: string;
  baseSchedule: string;
}

export type FolhaStatus = 'aberta' | 'calculada' | 'fechada';

export interface FichaDePontoData {
  employee: Employee;
  days: DayRow[];
  summary: MonthlySummary;
  folhaStatus: FolhaStatus;
  month: number;
  year: number;
  funcionarioId: number;
  turnoId: number | null;
  tzOffset: string | null; // ex: "-03:00", "-04:00"
  /** Lotação libera "Alterar turno" (parâmetro da lotação). */
  permiteAlterarTurno: boolean;
  /** Há dias com turno alterado no período exibido (aí a ação aparece mesmo sem o parâmetro, para poder desfazer). */
  temTurnoAlterado: boolean;
}
