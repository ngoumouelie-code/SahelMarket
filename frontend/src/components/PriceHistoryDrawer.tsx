import { useEffect, useState } from 'react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { apiFetch } from '../lib/api'
import { formatDateTime, formatShortDate, formatXAF, PRICE_REASON_LABELS } from '../lib/format'
import type { PriceHistoryResponse, Product } from '../types/api'
import { Modal } from './Modal'

interface PriceHistoryDrawerProps {
  product: Product | null
  onClose: () => void
}

export function PriceHistoryDrawer({ product, onClose }: PriceHistoryDrawerProps) {
  const [priceType, setPriceType] = useState<'purchase' | 'sale'>('purchase')
  const [data, setData] = useState<PriceHistoryResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!product) return
    let cancelled = false
    setLoading(true)
    setError('')
    apiFetch<PriceHistoryResponse>(`/api/v1/products/${product.id}/price-history?price_type=${priceType}`)
      .then((res) => {
        if (!cancelled) setData(res)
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
  }, [product, priceType])

  const chartData = (data?.history ?? []).map((entry) => ({
    label: formatShortDate(entry.created_at),
    price: priceType === 'purchase' && entry.effective_unit_cost !== null ? entry.effective_unit_cost : entry.new_price,
    cmp: entry.new_price,
  }))

  const summary = data?.summary

  return (
    <Modal
      open={Boolean(product)}
      drawer
      title={product ? `Historique des prix — ${product.name}` : 'Historique des prix'}
      subtitle={product ? `Unité : ${product.unit}` : undefined}
      onClose={onClose}
    >
      <div className="modal-body">
        <div className="segmented" style={{ alignSelf: 'start' }}>
          <button
            type="button"
            className={priceType === 'purchase' ? 'active' : ''}
            onClick={() => setPriceType('purchase')}
          >
            Prix d'achat
          </button>
          <button
            type="button"
            className={priceType === 'sale' ? 'active' : ''}
            onClick={() => setPriceType('sale')}
          >
            Prix de vente
          </button>
        </div>

        {loading && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '1rem 0' }}>
            <span className="spinner" /> <span>Chargement de l'évolution…</span>
          </div>
        )}

        {error && <div className="banner banner-error">{error}</div>}

        {!loading && data && summary && (
          <>
            <div className="stats-mini-grid">
              <div className="stat-mini">
                <small>{priceType === 'purchase' ? 'CMP actuel' : 'Prix actuel'}</small>
                <strong className="tabular">{formatXAF(summary.current_price)}</strong>
              </div>
              <div className="stat-mini">
                <small>Minimum</small>
                <strong className="tabular">{formatXAF(summary.min_price)}</strong>
              </div>
              <div className="stat-mini">
                <small>Maximum</small>
                <strong className="tabular">{formatXAF(summary.max_price)}</strong>
              </div>
            </div>

            {priceType === 'purchase' && summary.supplier_change !== null && (
              <div className={`banner ${summary.supplier_change > 0 ? 'banner-warning' : 'banner-success'}`}>
                <span>
                  Prix fournisseur : <strong>{formatXAF(summary.first_supplier_cost)}</strong> →{' '}
                  <strong>{formatXAF(summary.last_supplier_cost)}</strong>{' '}
                  ({summary.supplier_change > 0 ? '+' : ''}
                  {formatXAF(summary.supplier_change)}
                  {summary.supplier_change_percent !== null
                    ? `, soit ${summary.supplier_change > 0 ? '+' : ''}${summary.supplier_change_percent} %`
                    : ''}
                  )
                </span>
              </div>
            )}

            {chartData.length >= 2 ? (
              <div className="card" style={{ padding: '1rem' }}>
                <div className="chart-box" style={{ height: 210 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="priceGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={priceType === 'purchase' ? '#D98A1C' : '#0E5A4F'} stopOpacity={0.28} />
                          <stop offset="95%" stopColor={priceType === 'purchase' ? '#D98A1C' : '#0E5A4F'} stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#EDE5D8" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#82918B' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#82918B' }} axisLine={false} tickLine={false} width={58} />
                      <Tooltip
                        formatter={(value) => formatXAF(Number(value))}
                        contentStyle={{ borderRadius: 12, border: '1px solid #E8DFD1', boxShadow: '0 8px 24px rgba(0,0,0,0.08)' }}
                      />
                      <Area
                        type="monotone"
                        dataKey="price"
                        name={priceType === 'purchase' ? 'Prix fournisseur' : 'Prix de vente'}
                        stroke={priceType === 'purchase' ? '#D98A1C' : '#0E5A4F'}
                        strokeWidth={2.5}
                        fill="url(#priceGrad)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            ) : (
              <div className="banner banner-info">
                La courbe d'évolution s'affichera dès qu'au moins deux variations de prix seront enregistrées.
              </div>
            )}

            <div className="list-stack">
              {[...data.history].reverse().map((entry) => {
                const shownPrice =
                  priceType === 'purchase' && entry.effective_unit_cost !== null
                    ? entry.effective_unit_cost
                    : entry.new_price
                return (
                  <div key={entry.id} className="list-row">
                    <div className="list-row-main">
                      <strong>{PRICE_REASON_LABELS[entry.reason] ?? entry.reason}</strong>
                      <span>
                        {formatDateTime(entry.created_at)}
                        {entry.note ? ` · ${entry.note}` : ''}
                      </span>
                    </div>
                    <div className="list-row-end">
                      <strong className="tabular">{formatXAF(shownPrice)}</strong>
                      {entry.delta !== null && entry.delta !== 0 ? (
                        <span className={`badge ${entry.delta > 0 ? 'badge-clay' : 'badge-oasis'}`}>
                          {entry.delta > 0 ? '+' : ''}
                          {entry.delta_percent !== null ? `${entry.delta_percent} %` : formatXAF(entry.delta)}
                        </span>
                      ) : (
                        <span>{priceType === 'purchase' ? `CMP ${formatXAF(entry.new_price)}` : 'Initial'}</span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
