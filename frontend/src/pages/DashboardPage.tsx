import { useEffect, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import {
  IconAlert,
  IconPackage,
  IconPlus,
  IconShoppingBag,
  IconSparkles,
  IconTrendingUp,
  IconWallet,
} from '../components/Icons'
import { apiFetch } from '../lib/api'
import { formatQty, formatShortDate, formatXAF, getGreeting, PERIOD_LABELS } from '../lib/format'
import type { Business, DailySeriesPoint, DashboardMetrics, PeriodPreset, TopProduct } from '../types/api'

type PageKey = 'dashboard' | 'assistant' | 'products' | 'operations' | 'reports'

interface DashboardPageProps {
  business: Business
  firstName: string
  refreshKey: number
  onNavigate: (page: PageKey, subTab?: string) => void
}

export function DashboardPage({ business, firstName, refreshKey, onNavigate }: DashboardPageProps) {
  const [period, setPeriod] = useState<PeriodPreset>('today')
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null)
  const [series, setSeries] = useState<DailySeriesPoint[]>([])
  const [topProducts, setTopProducts] = useState<TopProduct[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    const chartPeriod = period === 'today' ? 'week' : period
    Promise.all([
      apiFetch<DashboardMetrics>(`/api/v1/reports/dashboard?business_id=${business.id}&period=${period}`),
      apiFetch<{ series: DailySeriesPoint[] }>(
        `/api/v1/reports/daily-series?business_id=${business.id}&period=${chartPeriod}`
      ),
      apiFetch<{ products: TopProduct[] }>(
        `/api/v1/reports/top-products?business_id=${business.id}&period=${period}&limit=5`
      ),
    ])
      .then(([dashData, seriesData, topData]) => {
        if (cancelled) return
        setMetrics(dashData)
        setSeries(seriesData.series)
        setTopProducts(topData.products)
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
  }, [business.id, period, refreshKey])

  const chartData = series.map((pt) => ({
    label: formatShortDate(pt.date),
    revenue: pt.revenue,
    expenses: pt.expenses,
    margin: pt.margin,
  }))

  return (
    <div className="animate-fade-up">
      <div className="page-header">
        <div>
          <span className="eyebrow">{business.name}</span>
          <h1>
            {getGreeting()}
            {firstName ? `, ${firstName}` : ''}
          </h1>
          <p>Voici l'essentiel de votre activité ({PERIOD_LABELS[period].toLowerCase()}).</p>
        </div>
        <div className="page-header-actions">
          <div className="segmented">
            {(['today', 'week', 'month'] as PeriodPreset[]).map((p) => (
              <button key={p} type="button" className={period === p ? 'active' : ''} onClick={() => setPeriod(p)}>
                {PERIOD_LABELS[p]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="banner banner-error" style={{ marginBottom: '1rem' }}>
          {error}
        </div>
      )}

      {metrics && metrics.low_stock_count > 0 && (
        <div className="alert-strip animate-fade-up">
          <div className="alert-strip-left">
            <span className="dot-pulse" />
            <IconAlert size={18} />
            <span>
              <strong>
                {metrics.low_stock_count} produit{metrics.low_stock_count > 1 ? 's' : ''}
              </strong>{' '}
              sous le seuil d'alerte :{' '}
              {metrics.low_stock_products
                .slice(0, 3)
                .map((p) => `${p.name} (${formatQty(p.quantity)} ${p.unit})`)
                .join(', ')}
              {metrics.low_stock_count > 3 ? '…' : ''}
            </span>
          </div>
          <button type="button" className="btn-danger btn-sm" onClick={() => onNavigate('products', 'low_stock')}>
            Voir les alertes
          </button>
        </div>
      )}

      {/* Quick Actions */}
      <div className="quick-actions">
        <button type="button" className="quick-action-btn ai-cta" onClick={() => onNavigate('assistant')}>
          <div className="kpi-icon gold"><IconSparkles size={18} /></div>
          <div className="quick-action-text">
            <strong>Assistant IA</strong>
            <span>Saisir en français</span>
          </div>
        </button>
        <button type="button" className="quick-action-btn" onClick={() => onNavigate('operations', 'sale')}>
          <div className="kpi-icon oasis"><IconShoppingBag size={18} /></div>
          <div className="quick-action-text">
            <strong>Nouvelle vente</strong>
            <span>Multi-produits rapide</span>
          </div>
        </button>
        <button type="button" className="quick-action-btn" onClick={() => onNavigate('operations', 'stock')}>
          <div className="kpi-icon oasis"><IconPackage size={18} /></div>
          <div className="quick-action-text">
            <strong>Entrée de stock</strong>
            <span>Avec suivi du prix</span>
          </div>
        </button>
        <button type="button" className="quick-action-btn" onClick={() => onNavigate('operations', 'expense')}>
          <div className="kpi-icon clay"><IconWallet size={18} /></div>
          <div className="quick-action-text">
            <strong>Dépense</strong>
            <span>Transport, loyer…</span>
          </div>
        </button>
      </div>

      {/* KPIs */}
      <div className="kpi-grid">
        <article className="kpi-card highlight animate-fade-up stagger-1">
          <div className="kpi-top">
            <span className="kpi-label">Chiffre d'affaires</span>
            <div className="kpi-icon light"><IconTrendingUp size={18} /></div>
          </div>
          <div className="kpi-value tabular">{loading && !metrics ? '—' : formatXAF(metrics?.revenue)}</div>
          <span className="kpi-meta">
            {metrics?.sales_count ?? 0} vente{(metrics?.sales_count ?? 0) > 1 ? 's' : ''} confirmée
            {(metrics?.sales_count ?? 0) > 1 ? 's' : ''}
          </span>
        </article>

        <article className="kpi-card animate-fade-up stagger-2">
          <div className="kpi-top">
            <span className="kpi-label">Marge brute</span>
            <div className="kpi-icon oasis"><IconTrendingUp size={18} /></div>
          </div>
          <div className="kpi-value tabular">{loading && !metrics ? '—' : formatXAF(metrics?.margin)}</div>
          <span className="kpi-meta">Avant dépenses d'exploitation</span>
        </article>

        <article className="kpi-card animate-fade-up stagger-3">
          <div className="kpi-top">
            <span className="kpi-label">Dépenses</span>
            <div className="kpi-icon clay"><IconWallet size={18} /></div>
          </div>
          <div className="kpi-value tabular">{loading && !metrics ? '—' : formatXAF(metrics?.expenses)}</div>
          <span className="kpi-meta">Hors achats de marchandises</span>
        </article>

        <article className="kpi-card animate-fade-up stagger-4">
          <div className="kpi-top">
            <span className="kpi-label">Résultat net estimé</span>
            <div className="kpi-icon gold"><IconPackage size={18} /></div>
          </div>
          <div
            className="kpi-value tabular"
            style={{
              color:
                (metrics?.net_estimated_result ?? 0) < 0 ? 'var(--clay)' : 'var(--brand)',
            }}
          >
            {loading && !metrics ? '—' : formatXAF(metrics?.net_estimated_result)}
          </div>
          <span className="kpi-meta">{metrics?.products_count ?? 0} produit(s) actif(s)</span>
        </article>
      </div>

      {/* Charts & Top products */}
      <div className="dashboard-grid">
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Activité récente</h2>
              <p className="card-subtitle">
                Ventes et dépenses {period === 'today' ? 'sur la semaine en cours' : PERIOD_LABELS[period].toLowerCase()}
              </p>
            </div>
            <button type="button" className="btn-secondary btn-sm" onClick={() => onNavigate('reports')}>
              Rapports
            </button>
          </div>
          {chartData.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon"><IconTrendingUp size={22} /></div>
              <h3>Pas encore de données sur cette période</h3>
              <p>Enregistrez une vente ou utilisez l'Assistant IA pour voir votre courbe d'activité apparaître.</p>
              <button type="button" className="btn-primary btn-sm" onClick={() => onNavigate('operations', 'sale')}>
                <IconPlus size={16} /> Enregistrer une vente
              </button>
            </div>
          ) : (
            <div className="chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EFE7DB" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#82918B' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#82918B' }} axisLine={false} tickLine={false} width={58} />
                  <Tooltip
                    formatter={(value) => formatXAF(Number(value))}
                    contentStyle={{ borderRadius: 12, border: '1px solid #E8DFD1', boxShadow: '0 8px 24px rgba(0,0,0,0.08)' }}
                  />
                  <Bar dataKey="revenue" name="Chiffre d'affaires" fill="#0E5A4F" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="expenses" name="Dépenses" fill="#D98A1C" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Produits les plus vendus</h2>
              <p className="card-subtitle">{PERIOD_LABELS[period]}</p>
            </div>
          </div>
          {topProducts.length === 0 ? (
            <div className="empty-state" style={{ padding: '1.5rem 1rem' }}>
              <div className="empty-state-icon"><IconShoppingBag size={22} /></div>
              <p>Aucune vente enregistrée sur cette période.</p>
            </div>
          ) : (
            <div className="list-stack">
              {topProducts.map((item, idx) => (
                <div key={item.product_id} className="list-row">
                  <div className="list-row-main">
                    <strong>
                      <span style={{ color: 'var(--gold-hover)', marginRight: '0.4rem' }}>#{idx + 1}</span>
                      {item.product_name}
                    </strong>
                    <span>
                      {formatQty(item.total_quantity)} {item.unit} vendu(s)
                    </span>
                  </div>
                  <div className="list-row-end">
                    <strong className="tabular">{formatXAF(item.total_revenue)}</strong>
                    <span className="tabular" style={{ color: 'var(--brand)' }}>
                      Marge {formatXAF(item.gross_margin)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {metrics && metrics.expenses_by_category.length > 0 && (
            <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid var(--border)' }}>
              <h3 style={{ fontSize: '0.9rem', marginBottom: '0.65rem' }}>Dépenses par catégorie</h3>
              <div className="list-stack">
                {metrics.expenses_by_category.map((cat) => (
                  <div key={cat.category} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem' }}>
                    <span style={{ color: 'var(--ink-secondary)' }}>{cat.label}</span>
                    <strong className="tabular">{formatXAF(cat.total)}</strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
