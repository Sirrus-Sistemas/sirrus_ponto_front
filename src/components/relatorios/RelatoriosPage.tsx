import { useState } from 'react'
import { Link } from 'react-router-dom'
import { RelatorioFuncionariosTab } from './RelatorioFuncionariosTab'
import { RelatorioFaltasTab } from './RelatorioFaltasTab'
import { RelatorioAtrasosTab } from './RelatorioAtrasosTab'
import { RelatorioOcorrenciasTab } from './RelatorioOcorrenciasTab'
import { RelatorioBancoHorasTab } from './RelatorioBancoHorasTab'
import { RelatorioHorasExtrasTab } from './RelatorioHorasExtrasTab'
import { RelatorioAuditoriaTab } from './RelatorioAuditoriaTab'
import { RelatorioBatidasNegadasTab } from './RelatorioBatidasNegadasTab'
import { RelatorioPontualidadeTab } from './RelatorioPontualidadeTab'
import styles from './RelatoriosPage.module.css'

// ─── Tab definitions ──────────────────────────────────────────────────────────

type TabId = 'espelho' | 'funcionarios' | 'faltas' | 'atrasos' | 'ocorrencias' | 'banco_horas' | 'horas_extras' | 'pontualidade' | 'batidas_negadas' | 'auditoria'

const TABS: { id: TabId; label: string }[] = [
  { id: 'espelho',      label: 'Folha de Ponto' },
  { id: 'funcionarios', label: 'Funcionários' },
  { id: 'faltas',       label: 'Faltas' },
  { id: 'atrasos',      label: 'Atrasos' },
  { id: 'ocorrencias',  label: 'Ocorrências' },
  { id: 'banco_horas',  label: 'Banco de Horas' },
  { id: 'horas_extras', label: 'Horas Extras' },
  { id: 'pontualidade', label: 'Pontualidade' },
  { id: 'batidas_negadas', label: 'Batidas Negadas (Mobile)' },
  { id: 'auditoria',    label: 'Auditoria' },
]

// ─── "Folha de Ponto" redirect tab ───────────────────────────────────────────

function EspelhoRedirectTab() {
  return (
    <div className={styles.redirectBox}>
      <p>
        O Espelho de Ponto é um relatório detalhado por funcionário. Clique abaixo para
        acessar a página de geração e impressão.
      </p>
      <Link to="/relatorios/espelho" className={styles.btnLink}>
        Ir para Espelho de Ponto
      </Link>
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export function RelatoriosPage() {
  const [activeTab, setActiveTab] = useState<TabId>('espelho')

  return (
    <div className={styles.wrap}>
      <h1 className={styles.pageTitle}>Relatórios</h1>
      <p className={styles.pageSubtitle}>Gere e imprima relatórios de ponto, funcionários, faltas, atrasos e ocorrências.</p>

      {/* ── Tab bar ─────────────────────────────────────────────── */}
      <div className={styles.tabBar} role="tablist">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`${styles.tabBtn} ${activeTab === tab.id ? styles.tabBtnActive : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ── Tab content ─────────────────────────────────────────── */}
      <div className={styles.tabContent} role="tabpanel">
        {activeTab === 'espelho'      && <EspelhoRedirectTab />}
        {activeTab === 'funcionarios' && <RelatorioFuncionariosTab />}
        {activeTab === 'faltas'       && <RelatorioFaltasTab />}
        {activeTab === 'atrasos'      && <RelatorioAtrasosTab />}
        {activeTab === 'ocorrencias'  && <RelatorioOcorrenciasTab />}
        {activeTab === 'banco_horas'  && <RelatorioBancoHorasTab />}
        {activeTab === 'horas_extras' && <RelatorioHorasExtrasTab />}
        {activeTab === 'pontualidade' && <RelatorioPontualidadeTab />}
        {activeTab === 'batidas_negadas' && <RelatorioBatidasNegadasTab />}
        {activeTab === 'auditoria'    && <RelatorioAuditoriaTab />}
      </div>
    </div>
  )
}
