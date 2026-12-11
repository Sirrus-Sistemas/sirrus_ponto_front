import { apiRequest } from '../lib/api'

/** Configuração do widget do assistente (MyZap), decidida pelo backend por usuário. */
export type AssistenteWidget =
  | { habilitado: false }
  | {
      habilitado: true
      widgetId: string
      visitanteId: string
      usuarioExternoId: string
      usuarioExternoNome: string
      nome: string
      contextoExterno: Record<string, string>
    }

export async function fetchAssistenteWidget(): Promise<AssistenteWidget> {
  const res = await apiRequest<{ data: AssistenteWidget }>('/api/assistente/widget')
  return res.data
}
