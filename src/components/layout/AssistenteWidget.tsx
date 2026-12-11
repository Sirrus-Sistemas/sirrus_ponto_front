import { useEffect } from 'react'
import { fetchAssistenteWidget } from '../../services/assistenteApi'

const SCRIPT_ID = 'myzap-widget-script'
const ROOT_ID = 'myzapai-widget-root'

declare global {
  interface Window {
    MyZapWidgetConfig?: Record<string, unknown>
    MyZapWidgetLoaded?: boolean
  }
}

function removerWidget() {
  document.getElementById(SCRIPT_ID)?.remove()
  // remover a raiz encerra a instância (o widget observa a remoção)
  document.getElementById(ROOT_ID)?.remove()
  delete window.MyZapWidgetConfig
  window.MyZapWidgetLoaded = false
}

/**
 * Assistente de suporte (widget do MyZap). Só aparece para os usuários liberados
 * no backend (ASSISTENTE_CPFS); para os demais não carrega nada.
 */
export function AssistenteWidget() {
  useEffect(() => {
    let cancelado = false
    fetchAssistenteWidget()
      .then((cfg) => {
        if (cancelado || !cfg.habilitado || document.getElementById(SCRIPT_ID)) return
        window.MyZapWidgetConfig = {
          visitanteId: cfg.visitanteId,
          usuarioExternoId: cfg.usuarioExternoId,
          usuarioExternoNome: cfg.usuarioExternoNome,
          nome: cfg.nome,
          contextoExterno: cfg.contextoExterno,
        }
        const s = document.createElement('script')
        s.id = SCRIPT_ID
        s.src = 'https://www.myzap.net/myzap-widget.js'
        s.async = true
        s.dataset.publicId = cfg.widgetId
        s.dataset.titulo = 'Assistente Sirrus'
        s.dataset.subtitulo = 'Dúvidas sobre o Ponto Web? Pergunte aqui.'
        s.dataset.apresentacaoBotao = 'compacto'
        s.dataset.posicao = 'right'
        s.dataset.tituloBotao = 'Ajuda'
        document.body.appendChild(s)
      })
      .catch(() => {
        /* sem assistente: segue sem widget */
      })
    return () => {
      cancelado = true
      removerWidget()
    }
  }, [])

  return null
}
