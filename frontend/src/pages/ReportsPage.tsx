import { useEffect, useState } from 'react'
import { IconAlert, IconDownload, IconHistory } from '../components/Icons'
import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'
import { apiFetch, downloadExportFile } from '../lib/api'
import {
  formatDateTime,
  formatQty,
  formatXAF,
  MOVEMENT_TYPE_LABELS,
  PERIOD_LABELS,
  PRICE_REASON_LABELS,
} from '../lib/format'
import type {
  Business,
  ExportDataset,
  HistoryResponse,
  PeriodPreset,
  PriceChangeItem,
  SaleDetail,
} from '../types/api'

type ReportTab = 'sales' | 'expenses' | 'movements' | 'prices' | 'exports'

interface ReportsPageProps {
  business: Business
  refreshKey: number
  onDataChanged: () => void
}

const EXPORT_ITEMS: Array<{ dataset: ExportDataset; title: string; desc: string }> = [
  { dataset: 'products', title: 'Catalogue produits', desc: 'Prix CMP, vente, seuils et stocks' },
  { dataset: 'sales', title: 'Ventes', desc: 'Totals, coûts, marges et statuts' },
  { dataset: 'expenses', title: 'Dépenses', desc: 'Catégories et montants opérationnels' },
  { dataset: 'stock_movements', title: 'Mouvements de stock', desc: 'Entrées, sorties, pertes et extournes' },
  { dataset: 'price_history', title: 'Historique des prix', desc: 'Évolution fournisseur & CMP' },
]

export function ReportsPage({ business, refreshKey, onDataChanged }: ReportsPageProps) {
  const { notify } = useToast()
  const [period, setPeriod] = useState<PeriodPreset>('month')
  const [customStart, setCustomStart] = useState('')
  const [customEnd, setCustomEnd] = useState('')
  const [tab, setTab] = useState<ReportTab>('sales')
  const [history, setHistory] = useState<HistoryResponse | null>(null)
  const [priceChanges, setPriceChanges] = useState<PriceChangeItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [saleDetail, setSaleDetail] = useState<SaleDetail | null>(null)
  const [cancelling, setCancelling] = useState(false)

  function buildPeriodQuery(): string | null {
    if (period !== 'custom') return `period=${period}`
    if (!customStart || !customEnd) return null
    const startIso = new Date(`${customStart}T00:00:00`).toISOString()
    const endDate = new Date(`${customEnd}T00:00:00`)
    endDate.setDate(endDate.getDate() + 1)
    return `start=${encodeURIComponent(startIso)}&end=${encodeURIComponent(endDate.toISOString())}`
  }

  useEffect(() => {
    const pq = buildPeriodQuery()
    if (!pq) return
    let cancelled = false
    setLoading(true)
    setError('')
    Promise.all([
      apiFetch<HistoryResponse>(`/api/v1/reports/history?business_id=${business.id}&${pq}&include_cancelled=true&limit=60`),
      apiFetch<{ changes: PriceChangeItem[] }>(
        `/api/v1/reports/price-changes?business_id=${business.id}&price_type=purchase&${pq}&limit=60`
      ),
    ])
      .then(([histRes, pcRes]) => {
        if (cancelled) return
        setHistory(histRes)
        setPriceChanges(pcRes.changes)
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [business.id, period, customStart, customEnd, refreshKey])

  async function openSaleDetail(saleId: string) {
    try {
      const detail = await apiFetch<SaleDetail>(`/api/v1/reports/sales/${saleId}`)
      setSaleDetail(detail)
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  async function cancelSale() {
    if (!saleDetail) return
    const reason = window.prompt('Motif de l’annulation (extourne) :', 'Erreur de saisie')
    if (reason === null) return
    setCancelling(true)
    try {
      await apiFetch(`/api/v1/operations/sales/${saleDetail.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ business_id: business.id, reason: reason.trim() || null }),
      })
      notify('Vente annulée : le stock a été restauré par extourne.', 'success')
      setSaleDetail(null)
      onDataChanged()
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setCancelling(false)
    }
  }

  async function handleExport(dataset: ExportDataset, format: 'csv' | 'json') {
    const pq = buildPeriodQuery() ?? 'period=month'
    try {
      await downloadExportFile(
        `/api/v1/exports/${dataset}?business_id=${business.id}&${pq}&format=${format}`,
        `sahelmarket-${dataset}.${format}`
      )
      notify(`Export ${format.toUpperCase()} téléchargé (${dataset}).`, 'success')
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  return (
    <div className="animate-fade-up">
      <div className="page-header">
        <div>
          <span className="eyebrow">Audit & exports</span>
          <h1>Rapports</h1>
          <p>Historique complet, extournes, évolution des prix et exports CSV prêts pour Google Sheets.</p>
        </div>
        <div className="page-header-actions">
          <div className="segmented">
            {(['today', 'week', 'month', 'custom'] as PeriodPreset[]).map((p) => (
              <button key={p} type="button" className={period === p ? 'active' : ''} onClick={() => setPeriod(p)}>
                {PERIOD_LABELS[p]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {period === 'custom' && (
        <div className="card" style={{ marginBottom: '1rem' }}>
          <div className="form-grid-2" style={{ maxWidth: 480 }}>
            <div className="field">
              <label>Du</label>
              <input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} />
            </div>
            <div className="field">
              <label>Au</label>
              <input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} />
            </div>
          </div>
        </div>
      )}

      <div style={{ marginBottom: '1.15rem' }}>
        <div className="segmented">
          <button type="button" className={tab === 'sales' ? 'active' : ''} onClick={() => setTab('sales')}>
            Ventes ({history?.sales.length ?? 0})
          </button>
          <button type="button" className={tab === 'expenses' ? 'active' : ''} onClick={() => setTab('expenses')}>
            Dépenses ({history?.expenses.length ?? 0})
          </button>
          <button type="button" className={tab === 'movements' ? 'active' : ''} onClick={() => setTab('movements')}>
            Mouvements ({history?.movements.length ?? 0})
          </button>
          <button type="button" className={tab === 'prices' ? 'active' : ''} onClick={() => setTab('prices')}>
            Prix ({priceChanges.length})
          </button>
          <button type="button" className={tab === 'exports' ? 'active' : ''} onClick={() => setTab('exports')}>
            Exports
          </button>
        </div>
      </div>

      {error && (
        <div className="banner banner-error" style={{ marginBottom: '1rem' }}>
          <IconAlert size={18} />
          <span>{error}</span>
        </div>
      )}

      {loading && tab !== 'exports' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '1rem 0' }}>
          <span className="spinner" /> <span>Chargement des rapports…</span>
        </div>
      )}

      {!loading && tab === 'sales' && (
        <section className="card">
          {(!history || history.sales.length === 0) ? (
            <div className="empty-state">
              <div className="empty-state-icon"><IconHistory size={22} /></div>
              <p>Aucune vente sur cette période.</p>
            </div>
          ) : (
            <div className="list-stack">
              {history.sales.map((sale) => (
                <button
                  key={sale.id}
                  type="button"
                  className="list-row"
                  style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
                  onClick={() => void openSaleDetail(sale.id)}
                >
                  <div className="list-row-main">
                    <strong>{formatDateTime(sale.sold_at)}</strong>
                    <span>
                      Marge brute : <span className="tabular">{formatXAF(sale.gross_margin)}</span>
                    </span>
                  </div>
                  <div className="list-row-end" style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    {sale.status === 'cancelled' && <span className="badge badge-clay">Annulée</span>}
                    <strong
                      className="tabular"
                      style={{ textDecoration: sale.status === 'cancelled' ? 'line-through' : 'none' }}
                    >
                      {formatXAF(sale.total_amount)}
                    </strong>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {!loading && tab === 'expenses' && (
        <section className="card">
          {(!history || history.expenses.length === 0) ? (
            <div className="empty-state">
              <p>Aucune dépense opérationnelle sur cette période.</p>
            </div>
          ) : (
            <div className="list-stack">
              {history.expenses.map((exp) => (
                <div key={exp.id} className="list-row">
                  <div className="list-row-main">
                    <strong>{exp.label}</strong>
                    <span>
                      {formatDateTime(exp.occurred_at)}
                      {exp.description ? ` · ${exp.description}` : ''}
                    </span>
                  </div>
                  <div className="list-row-end">
                    <strong className="tabular" style={{ color: 'var(--clay)' }}>
                      -{formatXAF(exp.amount)}
                    </strong>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {!loading && tab === 'movements' && (
        <section className="card">
          {(!history || history.movements.length === 0) ? (
            <div className="empty-state">
              <p>Aucun mouvement de stock sur cette période.</p>
            </div>
          ) : (
            <div className="list-stack">
              {history.movements.map((mv) => {
                const delta = Number(mv.quantity_delta)
                return (
                  <div key={mv.id} className="list-row">
                    <div className="list-row-main">
                      <strong>{mv.product_name}</strong>
                      <span>
                        {MOVEMENT_TYPE_LABELS[mv.movement_type] ?? mv.movement_type} · {formatDateTime(mv.created_at)}
                        {mv.note ? ` · ${mv.note}` : ''}
                      </span>
                    </div>
                    <div className="list-row-end">
                      <span className={`badge ${delta < 0 ? 'badge-clay' : 'badge-oasis'} tabular`}>
                        {delta > 0 ? '+' : ''}
                        {formatQty(delta)} {mv.product_unit}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      )}

      {!loading && tab === 'prices' && (
        <section className="card">
          {priceChanges.length === 0 ? (
            <div className="empty-state">
              <p>Aucune variation de prix d’achat enregistrée sur cette période.</p>
            </div>
          ) : (
            <div className="list-stack">
              {priceChanges.map((ch) => (
                <div key={ch.id} className="list-row">
                  <div className="list-row-main">
                    <strong>{ch.product_name}</strong>
                    <span>
                      {PRICE_REASON_LABELS[ch.reason] ?? ch.reason} · {formatDateTime(ch.created_at)}
                    </span>
                  </div>
                  <div className="list-row-end">
                    <strong className="tabular">
                      {formatXAF(ch.old_price)} → {formatXAF(ch.new_price)}
                    </strong>
                    <span className={`badge ${ch.delta > 0 ? 'badge-clay' : 'badge-oasis'} tabular`}>
                      {ch.delta > 0 ? '+' : ''}
                      {ch.delta_percent !== null ? `${ch.delta_percent} %` : formatXAF(ch.delta)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'exports' && (
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Exports compatibles Google Sheets & Excel</h2>
              <p className="card-subtitle">
                Téléchargez vos fichiers CSV ou JSON sur la période sélectionnée ({PERIOD_LABELS[period].toLowerCase()}).
              </p>
            </div>
          </div>
          <div className="export-grid">
            {EXPORT_ITEMS.map((item) => (
              <div key={item.dataset} className="export-card">
                <div>
                  <strong style={{ fontSize: '0.94rem' }}>{item.title}</strong>
                  <p style={{ fontSize: '0.8rem', marginTop: '0.2rem' }}>{item.desc}</p>
                </div>
                <div style={{ display: 'flex', gap: '0.45rem' }}>
                  <button
                    type="button"
                    className="btn-primary btn-sm"
                    style={{ flex: 1 }}
                    onClick={() => void handleExport(item.dataset, 'csv')}
                  >
                    <IconDownload size={14} /> CSV
                  </button>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => void handleExport(item.dataset, 'json')}
                  >
                    JSON
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Sale Detail Modal */}
      <Modal
        open={Boolean(saleDetail)}
        title="Détail de la vente"
        subtitle={saleDetail ? formatDateTime(saleDetail.sold_at) : undefined}
        onClose={() => setSaleDetail(null)}
      >
        {saleDetail && (
          <>
            <div className="modal-body">
              {saleDetail.status === 'cancelled' && (
                <div className="banner banner-error">
                  Vente annulée{saleDetail.cancel_reason ? ` : ${saleDetail.cancel_reason}` : ''}.
                </div>
              )}
              <div className="list-stack">
                {saleDetail.items.map((item) => (
                  <div key={item.id} className="list-row">
                    <div className="list-row-main">
                      <strong>{item.product_name}</strong>
                      <span>
                        {formatQty(item.quantity)} {item.unit} × {formatXAF(item.unit_sale_price)}
                      </span>
                    </div>
                    <div className="list-row-end">
                      <strong className="tabular">{formatXAF(item.line_total)}</strong>
                      <span style={{ color: 'var(--brand)' }}>Marge {formatXAF(item.line_margin)}</span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="summary-row total" style={{ padding: '0.75rem 0 0' }}>
                <span>Total vente</span>
                <span className="tabular">{formatXAF(saleDetail.total_amount)}</span>
              </div>
            </div>
            <div className="modal-footer">
              {saleDetail.status === 'completed' && (
                <button type="button" className="btn-danger" disabled={cancelling} onClick={() => void cancelSale()}>
                  {cancelling ? 'Annulation…' : 'Annuler par extourne'}
                </button>
              )}
              <button type="button" className="btn-secondary" onClick={() => setSaleDetail(null)}>
                Fermer
              </button>
            </div>
          </>
        )}
      </Modal>
    </div>
  )
}
