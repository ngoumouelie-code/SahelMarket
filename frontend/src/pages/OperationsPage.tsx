import { useEffect, useState, type FormEvent } from 'react'
import { IconAlert, IconCheck, IconPlus, IconTrash } from '../components/Icons'
import { useToast } from '../components/Toast'
import { apiFetch, makeIdempotencyKey } from '../lib/api'
import { EXPENSE_CATEGORY_LABELS, formatQty, formatXAF } from '../lib/format'
import type { Business, ExpenseCategory, Product } from '../types/api'

type OpTab = 'sale' | 'stock' | 'adjust' | 'expense'

interface OperationsPageProps {
  business: Business
  products: Product[]
  initialTab?: string
  onDataChanged: () => void
}

interface SaleLineState {
  productId: string
  quantity: string
  customPrice: string
}

export function OperationsPage({ business, products, initialTab, onDataChanged }: OperationsPageProps) {
  const { notify } = useToast()
  const [tab, setTab] = useState<OpTab>((initialTab as OpTab) || 'sale')

  useEffect(() => {
    if (initialTab && ['sale', 'stock', 'adjust', 'expense'].includes(initialTab)) {
      setTab(initialTab as OpTab)
    }
  }, [initialTab])

  // --- Sale state ---
  const [saleLines, setSaleLines] = useState<SaleLineState[]>([{ productId: '', quantity: '1', customPrice: '' }])
  const [saleSaving, setSaleSaving] = useState(false)
  const [saleFeedback, setSaleFeedback] = useState<{ warnings: string[]; alerts: string[]; total: number; margin: number } | null>(null)

  // --- Stock entry state ---
  const [stockProdId, setStockProdId] = useState('')
  const [stockQty, setStockQty] = useState('')
  const [stockCost, setStockCost] = useState('')
  const [stockNote, setStockNote] = useState('')
  const [stockSaving, setStockSaving] = useState(false)

  // --- Stock adjust state ---
  const [adjProdId, setAdjProdId] = useState('')
  const [adjType, setAdjType] = useState<'loss' | 'return' | 'adjustment'>('loss')
  const [adjDir, setAdjDir] = useState<'increase' | 'decrease'>('increase')
  const [adjQty, setAdjQty] = useState('')
  const [adjNote, setAdjNote] = useState('')
  const [adjSaving, setAdjSaving] = useState(false)

  // --- Expense state ---
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('transport')
  const [expAmount, setExpAmount] = useState('')
  const [expDesc, setExpDesc] = useState('')
  const [expSaving, setExpSaving] = useState(false)

  const productById = (id: string) => products.find((p) => p.id === id)

  // Live sale summary
  const saleTotals = saleLines.reduce(
    (acc, line) => {
      const prod = productById(line.productId)
      const qty = Number(line.quantity)
      if (!prod || !Number.isFinite(qty) || qty <= 0) return acc
      const unitSale = line.customPrice !== '' ? Number(line.customPrice) : prod.sale_price
      if (!Number.isFinite(unitSale) || unitSale < 0) return acc
      const rev = Math.round(qty * unitSale)
      const cost = Math.round(qty * prod.purchase_price)
      return { revenue: acc.revenue + rev, cost: acc.cost + cost, count: acc.count + 1 }
    },
    { revenue: 0, cost: 0, count: 0 }
  )

  async function submitSale(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaleFeedback(null)
    const items = saleLines.map((line) => {
      const qty = Number(line.quantity)
      if (!line.productId || !Number.isFinite(qty) || qty <= 0) {
        throw new Error('Sélectionnez un produit et une quantité valide sur chaque ligne.')
      }
      const item: Record<string, unknown> = { product_id: line.productId, quantity: qty }
      if (line.customPrice.trim() !== '') {
        item.unit_sale_price = Number(line.customPrice)
      }
      return item
    })

    setSaleSaving(true)
    try {
      const res = await apiFetch<{
        total_amount: number
        gross_margin: number
        low_stock_alerts?: Array<{ product_name: string; remaining_quantity: number; unit: string }>
        margin_warnings?: string[]
      }>('/api/v1/operations/sales', {
        method: 'POST',
        headers: { 'Idempotency-Key': makeIdempotencyKey('sale') },
        body: JSON.stringify({ business_id: business.id, items }),
      })
      const alerts = (res.low_stock_alerts ?? []).map(
        (a) => `${a.product_name} : ${formatQty(a.remaining_quantity)} ${a.unit} restant`
      )
      setSaleFeedback({
        warnings: res.margin_warnings ?? [],
        alerts,
        total: res.total_amount,
        margin: res.gross_margin,
      })
      notify(`Vente enregistrée (${formatXAF(res.total_amount)})`, 'success')
      setSaleLines([{ productId: '', quantity: '1', customPrice: '' }])
      onDataChanged()
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setSaleSaving(false)
    }
  }

  async function submitStockEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!stockProdId) {
      notify('Sélectionnez un produit.', 'warning')
      return
    }
    setStockSaving(true)
    try {
      const res = await apiFetch<{
        product_name: string
        new_quantity: number
        new_purchase_price: number
        price_history_recorded: boolean
        margin_warning: string | null
      }>('/api/v1/operations/stock', {
        method: 'POST',
        headers: { 'Idempotency-Key': makeIdempotencyKey('stock') },
        body: JSON.stringify({
          business_id: business.id,
          product_id: stockProdId,
          quantity: Number(stockQty),
          unit_cost: stockCost.trim() !== '' ? Number(stockCost) : null,
          note: stockNote.trim() || null,
        }),
      })
      notify(
        `Stock mis à jour pour ${res.product_name} (CMP : ${formatXAF(res.new_purchase_price)})`,
        res.margin_warning ? 'warning' : 'success'
      )
      if (res.margin_warning) notify(res.margin_warning, 'warning')
      setStockQty('')
      setStockCost('')
      setStockNote('')
      onDataChanged()
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setStockSaving(false)
    }
  }

  async function submitAdjust(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!adjProdId) {
      notify('Sélectionnez un produit.', 'warning')
      return
    }
    setAdjSaving(true)
    try {
      const res = await apiFetch<{ product_name: string; new_quantity: number }>(
        '/api/v1/operations/stock/adjust',
        {
          method: 'POST',
          headers: { 'Idempotency-Key': makeIdempotencyKey('adjust') },
          body: JSON.stringify({
            business_id: business.id,
            product_id: adjProdId,
            movement_type: adjType,
            direction: adjType === 'adjustment' ? adjDir : undefined,
            quantity: Number(adjQty),
            note: adjNote.trim() || null,
          }),
        }
      )
      notify(`Correction appliquée sur ${res.product_name} (stock : ${formatQty(res.new_quantity)})`, 'success')
      setAdjQty('')
      setAdjNote('')
      onDataChanged()
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setAdjSaving(false)
    }
  }

  async function submitExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setExpSaving(true)
    try {
      await apiFetch('/api/v1/operations/expenses', {
        method: 'POST',
        headers: { 'Idempotency-Key': makeIdempotencyKey('exp') },
        body: JSON.stringify({
          business_id: business.id,
          category: expCategory,
          amount: Number(expAmount),
          description: expDesc.trim() || null,
        }),
      })
      notify(`Dépense enregistrée (${formatXAF(expAmount)})`, 'success')
      setExpAmount('')
      setExpDesc('')
      onDataChanged()
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setExpSaving(false)
    }
  }

  const selectedStockProd = productById(stockProdId)
  const selectedAdjProd = productById(adjProdId)

  return (
    <div className="animate-fade-up">
      <div className="page-header">
        <div>
          <span className="eyebrow">Caisse & mouvements</span>
          <h1>Opérations</h1>
          <p>Enregistrez rapidement vos ventes, entrées de stock, corrections et dépenses en FCFA entiers.</p>
        </div>
        <div className="segmented">
          <button type="button" className={tab === 'sale' ? 'active' : ''} onClick={() => setTab('sale')}>
            Vente rapide
          </button>
          <button type="button" className={tab === 'stock' ? 'active' : ''} onClick={() => setTab('stock')}>
            Entrée stock
          </button>
          <button type="button" className={tab === 'adjust' ? 'active' : ''} onClick={() => setTab('adjust')}>
            Correction
          </button>
          <button type="button" className={tab === 'expense' ? 'active' : ''} onClick={() => setTab('expense')}>
            Dépense
          </button>
        </div>
      </div>

      {/* SALE TAB */}
      {tab === 'sale' && (
        <div className="ops-grid">
          <form
            className="card"
            onSubmit={(event) => {
              submitSale(event).catch((err) => notify((err as Error).message, 'error'))
            }}
          >
            <div className="card-header">
              <div>
                <h2 className="card-title">Nouvelle vente multi-produits</h2>
                <p className="card-subtitle">Le stock est vérifié et déduit automatiquement dans une transaction atomique.</p>
              </div>
            </div>

            <div className="list-stack">
              {saleLines.map((line, index) => {
                const prod = productById(line.productId)
                const isDec = prod?.allow_decimal_quantity ?? false
                return (
                  <div key={index} className="sale-line-card">
                    <div className="field">
                      <label>Produit</label>
                      <select
                        value={line.productId}
                        onChange={(event) =>
                          setSaleLines((prev) =>
                            prev.map((item, i) => (i === index ? { ...item, productId: event.target.value } : item))
                          )
                        }
                        required
                      >
                        <option value="">Choisir un produit…</option>
                        {products
                          .filter(
                            (p) => !saleLines.some((other, oi) => oi !== index && other.productId === p.id)
                          )
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} — {formatQty(p.quantity)} {p.unit} ({formatXAF(p.sale_price)})
                            </option>
                          ))}
                      </select>
                    </div>

                    <div className="field">
                      <label>
                        Quantité <span className="field-hint">{isDec ? 'décimal OK' : 'entier'}</span>
                      </label>
                      <input
                        type="number"
                        min={isDec ? '0.001' : '1'}
                        step={isDec ? '0.001' : '1'}
                        value={line.quantity}
                        onChange={(event) =>
                          setSaleLines((prev) =>
                            prev.map((item, i) => (i === index ? { ...item, quantity: event.target.value } : item))
                          )
                        }
                        required
                      />
                    </div>

                    <div className="field">
                      <label>
                        Prix négocié <span className="field-hint">opt.</span>
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        placeholder={prod ? String(prod.sale_price) : 'Catalogue'}
                        value={line.customPrice}
                        onChange={(event) =>
                          setSaleLines((prev) =>
                            prev.map((item, i) => (i === index ? { ...item, customPrice: event.target.value } : item))
                          )
                        }
                      />
                    </div>

                    {saleLines.length > 1 && (
                      <button
                        type="button"
                        className="btn-danger btn-icon"
                        onClick={() => setSaleLines((prev) => prev.filter((_, i) => i !== index))}
                        aria-label="Retirer la ligne"
                      >
                        <IconTrash size={16} />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>

            <div style={{ display: 'flex', gap: '0.7rem', marginTop: '1.15rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setSaleLines((prev) => [...prev, { productId: '', quantity: '1', customPrice: '' }])}
              >
                <IconPlus size={16} /> Ajouter un article
              </button>
              <button type="submit" className="btn-primary" disabled={saleSaving || products.length === 0}>
                {saleSaving ? <span className="spinner light" /> : <IconCheck size={17} />}
                {saleSaving ? 'Validation…' : 'Valider la vente'}
              </button>
            </div>

            {saleFeedback && (
              <div className="list-stack" style={{ marginTop: '1.1rem' }}>
                <div className="banner banner-success">
                  <IconCheck size={18} />
                  <span>
                    Vente validée : <strong>{formatXAF(saleFeedback.total)}</strong> (marge brute :{' '}
                    <strong>{formatXAF(saleFeedback.margin)}</strong>).
                  </span>
                </div>
                {saleFeedback.alerts.length > 0 && (
                  <div className="banner banner-warning">
                    <IconAlert size={18} />
                    <span>Stock faible : {saleFeedback.alerts.join(' · ')}</span>
                  </div>
                )}
                {saleFeedback.warnings.map((w, idx) => (
                  <div key={idx} className="banner banner-warning">
                    <IconAlert size={18} />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}
          </form>

          <aside className="summary-card">
            <span className="eyebrow">Résumé en direct</span>
            <h3 style={{ marginTop: '0.35rem', marginBottom: '1rem' }}>Ticket de vente</h3>
            <div className="summary-row">
              <span>Lignes valides</span>
              <strong className="tabular">{saleTotals.count}</strong>
            </div>
            <div className="summary-row">
              <span>Coût marchandises</span>
              <strong className="tabular">{formatXAF(saleTotals.cost)}</strong>
            </div>
            <div className="summary-row">
              <span>Marge brute estimée</span>
              <strong className="tabular" style={{ color: 'var(--brand)' }}>
                {formatXAF(saleTotals.revenue - saleTotals.cost)}
              </strong>
            </div>
            <div className="summary-row total">
              <span>Total à encaisser</span>
              <span className="tabular">{formatXAF(saleTotals.revenue)}</span>
            </div>
          </aside>
        </div>
      )}

      {/* STOCK ENTRY TAB */}
      {tab === 'stock' && (
        <form className="card" style={{ maxWidth: 680 }} onSubmit={submitStockEntry}>
          <div className="card-header">
            <div>
              <h2 className="card-title">Entrée de stock (réapprovisionnement)</h2>
              <p className="card-subtitle">
                Si le prix fournisseur change, le coût moyen pondéré (CMP) et l’historique des prix sont automatiquement enregistrés.
              </p>
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label>Produit</label>
              <select value={stockProdId} onChange={(e) => setStockProdId(e.target.value)} required>
                <option value="">Choisir…</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — stock : {formatQty(p.quantity)} {p.unit}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>
                Quantité reçue{' '}
                <span className="field-hint">
                  {selectedStockProd ? (selectedStockProd.allow_decimal_quantity ? 'décimal OK' : 'entier') : ''}
                </span>
              </label>
              <input
                type="number"
                min={selectedStockProd?.allow_decimal_quantity ? '0.001' : '1'}
                step={selectedStockProd?.allow_decimal_quantity ? '0.001' : '1'}
                value={stockQty}
                onChange={(e) => setStockQty(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>
                Coût unitaire fournisseur (XAF){' '}
                <span className="field-hint">entier, opt.</span>
              </label>
              <input
                type="number"
                min="0"
                step="1"
                placeholder={selectedStockProd ? String(selectedStockProd.purchase_price) : 'Ex. 19000'}
                value={stockCost}
                onChange={(e) => setStockCost(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Note / fournisseur (opt.)</label>
              <input
                type="text"
                placeholder="Ex. Marché central Garoua"
                value={stockNote}
                onChange={(e) => setStockNote(e.target.value)}
              />
            </div>
          </div>

          <button type="submit" className="btn-primary" style={{ marginTop: '1.15rem' }} disabled={stockSaving}>
            {stockSaving ? <span className="spinner light" /> : <IconCheck size={17} />}
            {stockSaving ? 'Enregistrement…' : 'Ajouter au stock'}
          </button>
        </form>
      )}

      {/* ADJUST TAB */}
      {tab === 'adjust' && (
        <form className="card" style={{ maxWidth: 680 }} onSubmit={submitAdjust}>
          <div className="card-header">
            <div>
              <h2 className="card-title">Correction de stock</h2>
              <p className="card-subtitle">Tracez les pertes, retours clients ou ajustements d’inventaire sans jamais créer de stock négatif.</p>
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label>Produit</label>
              <select value={adjProdId} onChange={(e) => setAdjProdId(e.target.value)} required>
                <option value="">Choisir…</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — stock : {formatQty(p.quantity)} {p.unit}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Type de mouvement</label>
              <select value={adjType} onChange={(e) => setAdjType(e.target.value as 'loss' | 'return' | 'adjustment')}>
                <option value="loss">Perte / casse / avarie (-)</option>
                <option value="return">Retour client (+)</option>
                <option value="adjustment">Correction d’inventaire</option>
              </select>
            </div>
            {adjType === 'adjustment' && (
              <div className="field">
                <label>Sens de la correction</label>
                <select value={adjDir} onChange={(e) => setAdjDir(e.target.value as 'increase' | 'decrease')}>
                  <option value="increase">Augmenter le stock (+)</option>
                  <option value="decrease">Diminuer le stock (-)</option>
                </select>
              </div>
            )}
            <div className="field">
              <label>
                Quantité{' '}
                <span className="field-hint">
                  {selectedAdjProd ? (selectedAdjProd.allow_decimal_quantity ? 'décimal OK' : 'entier') : ''}
                </span>
              </label>
              <input
                type="number"
                min={selectedAdjProd?.allow_decimal_quantity ? '0.001' : '1'}
                step={selectedAdjProd?.allow_decimal_quantity ? '0.001' : '1'}
                value={adjQty}
                onChange={(e) => setAdjQty(e.target.value)}
                required
              />
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label>Motif / note (opt.)</label>
              <input
                type="text"
                placeholder="Ex. 1 sac endommagé par la pluie"
                value={adjNote}
                onChange={(e) => setAdjNote(e.target.value)}
              />
            </div>
          </div>

          <button type="submit" className="btn-primary" style={{ marginTop: '1.15rem' }} disabled={adjSaving}>
            {adjSaving ? <span className="spinner light" /> : <IconCheck size={17} />}
            {adjSaving ? 'Application…' : 'Enregistrer la correction'}
          </button>
        </form>
      )}

      {/* EXPENSE TAB */}
      {tab === 'expense' && (
        <form className="card" style={{ maxWidth: 680 }} onSubmit={submitExpense}>
          <div className="card-header">
            <div>
              <h2 className="card-title">Dépense opérationnelle</h2>
              <p className="card-subtitle">
                Transport, loyer, électricité, main-d’œuvre… (Les achats de stock se font dans « Entrée stock » pour ne pas fausser vos marges.)
              </p>
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label>Catégorie</label>
              <select value={expCategory} onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}>
                {(Object.keys(EXPENSE_CATEGORY_LABELS) as ExpenseCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {EXPENSE_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>
                Montant (XAF) <span className="field-hint">entier</span>
              </label>
              <input
                type="number"
                min="1"
                step="1"
                placeholder="Ex. 5000"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                required
              />
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label>Description (opt.)</label>
              <input
                type="text"
                placeholder="Ex. Moto livraison marchandises"
                value={expDesc}
                onChange={(e) => setExpDesc(e.target.value)}
              />
            </div>
          </div>

          <button type="submit" className="btn-primary" style={{ marginTop: '1.15rem' }} disabled={expSaving}>
            {expSaving ? <span className="spinner light" /> : <IconCheck size={17} />}
            {expSaving ? 'Enregistrement…' : 'Ajouter la dépense'}
          </button>
        </form>
      )}
    </div>
  )
}
