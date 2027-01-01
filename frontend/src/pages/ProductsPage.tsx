import { useEffect, useState, type FormEvent } from 'react'
import {
  IconAlert,
  IconEdit,
  IconHistory,
  IconPackage,
  IconPlus,
  IconSearch,
  IconTrash,
  IconUpload,
} from '../components/Icons'
import { Modal } from '../components/Modal'
import { PriceHistoryDrawer } from '../components/PriceHistoryDrawer'
import { useToast } from '../components/Toast'
import { apiFetch } from '../lib/api'
import { formatQty, formatXAF } from '../lib/format'
import type { Business, Product, ProductMeta } from '../types/api'

const PREDEFINED_CATEGORIES = [
  'Alimentation de base',
  'Céréales & légumineuses',
  'Farines & dérivés',
  'Huiles & condiments',
  'Sucre & confiseries',
  'Boissons',
  'Produits laitiers',
  'Fruits & légumes',
  'Viandes & poissons',
  'Épices & aromates',
  'Produits d’hygiène',
  'Entretien de la maison',
  'Alimentation pour enfants',
  'Produits locaux',
  'Autres produits',
]

interface ProductsPageProps {
  business: Business
  products: Product[]
  initialFilter?: string
  refreshKey: number
  onDataChanged: () => void
}

export function ProductsPage({ business, products, initialFilter, refreshKey, onDataChanged }: ProductsPageProps) {
  const { notify } = useToast()
  const [meta, setMeta] = useState<ProductMeta | null>(null)
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [lowStockOnly, setLowStockOnly] = useState(initialFilter === 'low_stock')
  const [historyProduct, setHistoryProduct] = useState<Product | null>(null)
  const [editing, setEditing] = useState<Product | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [bulkOpen, setBulkOpen] = useState(false)

  // Create form state
  const emptyForm = {
    name: '',
    category: 'Alimentation de base',
    unit: 'sac',
    purchase_price: '',
    sale_price: '',
    quantity: '0',
    low_stock_threshold: '5',
    price_change_note: '',
  }
  const [form, setForm] = useState(emptyForm)
  const [customCategory, setCustomCategory] = useState('')
  const [saving, setSaving] = useState(false)

  // Bulk import state
  const [bulkText, setBulkText] = useState(
    'Riz parfumé;Alimentaire;sac;18000;22000;15;5\nSucre en poudre;Alimentaire;kg;650;800;25.5;5'
  )
  const [bulkSaving, setBulkSaving] = useState(false)

  useEffect(() => {
    if (initialFilter === 'low_stock') setLowStockOnly(true)
  }, [initialFilter])

  useEffect(() => {
    apiFetch<ProductMeta>(`/api/v1/products/meta?business_id=${business.id}`)
      .then(setMeta)
      .catch(() => {})
  }, [business.id, refreshKey])

  const standardUnits = meta?.standard_units ?? [
    { unit: 'unité', allow_decimal_quantity: false },
    { unit: 'sac', allow_decimal_quantity: false },
    { unit: 'carton', allow_decimal_quantity: false },
    { unit: 'pièce', allow_decimal_quantity: false },
    { unit: 'bouteille', allow_decimal_quantity: false },
    { unit: 'bidon', allow_decimal_quantity: false },
    { unit: 'kg', allow_decimal_quantity: true },
    { unit: 'litre', allow_decimal_quantity: true },
  ]
  const currentUnitSpec = standardUnits.find((u) => u.unit.toLowerCase() === form.unit.toLowerCase())
  const isDecimalSelected = currentUnitSpec?.allow_decimal_quantity ?? false

  const categories = Array.from(
    new Set([
      ...PREDEFINED_CATEGORIES,
      ...(meta?.used_categories ?? []),
      ...products.map((p) => p.category).filter((c): c is string => Boolean(c && c.trim())),
    ])
  ).sort((a, b) => a.localeCompare(b))

  const filtered = products.filter((p) => {
    if (lowStockOnly && !p.is_low_stock) return false
    if (categoryFilter && (p.category ?? '') !== categoryFilter) return false
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      return p.name.toLowerCase().includes(q) || (p.category ?? '').toLowerCase().includes(q)
    }
    return true
  })

  function openCreate() {
    setEditing(null)
    setForm(emptyForm)
    setCustomCategory('')
    setCreateOpen(true)
  }

  function openEdit(product: Product) {
    setEditing(product)
    const savedCategory = product.category ?? ''
    const isPresetCategory = PREDEFINED_CATEGORIES.includes(savedCategory) || (meta?.used_categories ?? []).includes(savedCategory)
    setForm({
      name: product.name,
      category: isPresetCategory ? savedCategory : savedCategory ? '__custom__' : '',
      unit: product.unit,
      purchase_price: String(product.purchase_price),
      sale_price: String(product.sale_price),
      quantity: String(product.quantity),
      low_stock_threshold: String(product.low_stock_threshold),
      price_change_note: '',
    })
    setCustomCategory(isPresetCategory ? '' : savedCategory)
    setCreateOpen(true)
  }

  async function submitProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    const category = form.category === '__custom__' ? customCategory.trim() : form.category.trim()
    try {
      if (editing) {
        await apiFetch(`/api/v1/products/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: form.name.trim(),
            category: category || null,
            unit: form.unit.trim(),
            purchase_price: Number(form.purchase_price),
            sale_price: Number(form.sale_price),
            low_stock_threshold: Number(form.low_stock_threshold),
            price_change_note: form.price_change_note.trim() || null,
          }),
        })
        notify(`« ${form.name.trim()} » mis à jour.`, 'success')
      } else {
        await apiFetch('/api/v1/products', {
          method: 'POST',
          body: JSON.stringify({
            business_id: business.id,
            name: form.name.trim(),
            category: category || null,
            unit: form.unit.trim(),
            purchase_price: Number(form.purchase_price),
            sale_price: Number(form.sale_price),
            quantity: Number(form.quantity),
            low_stock_threshold: Number(form.low_stock_threshold),
          }),
        })
        notify(`« ${form.name.trim()} » ajouté au catalogue.`, 'success')
      }
      setCreateOpen(false)
      onDataChanged()
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  async function deactivateProduct(product: Product) {
    if (!window.confirm(`Désactiver « ${product.name} » ? Son historique sera conservé.`)) return
    try {
      await apiFetch(`/api/v1/products/${product.id}/deactivate`, { method: 'POST' })
      notify(`« ${product.name} » désactivé.`, 'info')
      onDataChanged()
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  async function submitBulk(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    if (lines.length === 0) {
      notify('Collez au moins une ligne de produit.', 'warning')
      return
    }
    setBulkSaving(true)
    try {
      const items = lines.map((line, idx) => {
        const parts = line.split(/[;,\t]/).map((s) => s.trim())
        if (parts.length < 5) {
          throw new Error(`Ligne ${idx + 1} incomplète (format : Nom;Catégorie;Unité;PrixAchat;PrixVente;Stock;Seuil).`)
        }
        return {
          name: parts[0],
          category: parts[1] || null,
          unit: parts[2] || 'unité',
          purchase_price: Number(parts[3]),
          sale_price: Number(parts[4]),
          quantity: parts[5] ? Number(parts[5].replace(',', '.')) : 0,
          low_stock_threshold: parts[6] ? Number(parts[6].replace(',', '.')) : 0,
        }
      })
      const res = await apiFetch<{ created_count: number; skipped_count: number }>('/api/v1/products/bulk', {
        method: 'POST',
        body: JSON.stringify({ business_id: business.id, items, skip_duplicates: true }),
      })
      notify(`${res.created_count} produit(s) importé(s), ${res.skipped_count} doublon(s) ignoré(s).`, 'success')
      setBulkOpen(false)
      onDataChanged()
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setBulkSaving(false)
    }
  }

  return (
    <div className="animate-fade-up">
      <div className="page-header">
        <div>
          <span className="eyebrow">Inventaire & tarifs</span>
          <h1>Catalogue</h1>
          <p>{products.length} produit(s) actif(s) · suivi des prix d’achat et de vente intégré.</p>
        </div>
        <div className="page-header-actions">
          <button type="button" className="btn-secondary" onClick={() => setBulkOpen(true)}>
            <IconUpload size={16} /> Import en lot
          </button>
          <button type="button" className="btn-primary" onClick={openCreate}>
            <IconPlus size={16} /> Ajouter un produit
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="filter-bar">
        <div className="search-wrap">
          <IconSearch size={18} />
          <input
            type="search"
            placeholder="Rechercher un produit ou une catégorie…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <select
          style={{ width: 'auto', minWidth: 165 }}
          value={categoryFilter}
          onChange={(event) => setCategoryFilter(event.target.value)}
        >
          <option value="">Toutes catégories</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={lowStockOnly ? 'btn-danger' : 'btn-secondary'}
          onClick={() => setLowStockOnly((v) => !v)}
        >
          <IconAlert size={16} /> Stock faible
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            <div className="empty-state-icon"><IconPackage size={24} /></div>
            <h3>{products.length === 0 ? 'Votre catalogue est vide' : 'Aucun produit ne correspond'}</h3>
            <p>
              {products.length === 0
                ? 'Ajoutez votre premier produit ou importez une liste depuis Google Sheets / Excel.'
                : 'Modifiez votre recherche ou vos filtres.'}
            </p>
            {products.length === 0 && (
              <button type="button" className="btn-primary" onClick={openCreate}>
                <IconPlus size={16} /> Ajouter un produit
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="card table-card desktop-table-wrap">
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Produit</th>
                    <th>Achat (CMP)</th>
                    <th>Vente</th>
                    <th>Marge unitaire</th>
                    <th>Stock</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((product) => (
                    <tr key={product.id}>
                      <td>
                        <span className="product-cell-title">{product.name}</span>
                        <span className="product-cell-meta">
                          <span>{product.category ?? 'Sans catégorie'}</span>
                          <span>·</span>
                          <span className="badge badge-neutral" style={{ padding: '0.15rem 0.5rem' }}>
                            {product.unit} {product.allow_decimal_quantity ? '(déc.)' : '(entier)'}
                          </span>
                        </span>
                      </td>
                      <td className="tabular">{formatXAF(product.purchase_price)}</td>
                      <td className="tabular"><strong>{formatXAF(product.sale_price)}</strong></td>
                      <td className="tabular">
                        <span className={product.unit_margin < 0 ? 'badge badge-clay' : 'badge badge-oasis'}>
                          {formatXAF(product.unit_margin)}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                          <strong className="tabular">
                            {formatQty(product.quantity)} {product.unit}
                          </strong>
                          {product.is_low_stock && <span className="badge badge-clay">Faible</span>}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.35rem' }}>
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            onClick={() => setHistoryProduct(product)}
                            title="Évolution des prix"
                          >
                            <IconHistory size={15} /> Prix
                          </button>
                          <button
                            type="button"
                            className="btn-ghost btn-icon"
                            onClick={() => openEdit(product)}
                            title="Modifier"
                            aria-label="Modifier"
                          >
                            <IconEdit size={16} />
                          </button>
                          <button
                            type="button"
                            className="btn-ghost btn-icon"
                            style={{ color: 'var(--clay)' }}
                            onClick={() => void deactivateProduct(product)}
                            title="Désactiver"
                            aria-label="Désactiver"
                          >
                            <IconTrash size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards */}
          <div className="mobile-product-list">
            {filtered.map((product) => (
              <article key={product.id} className="product-card-mobile">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                  <div>
                    <strong style={{ fontSize: '0.98rem' }}>{product.name}</strong>
                    <div className="product-cell-meta">
                      <span>{product.category ?? 'Sans catégorie'}</span>
                      <span>·</span>
                      <span>{product.unit}</span>
                    </div>
                  </div>
                  <span className={`badge ${product.is_low_stock ? 'badge-clay' : 'badge-oasis'}`}>
                    {product.is_low_stock ? 'Stock faible' : 'En stock'}
                  </span>
                </div>
                <div className="product-card-grid">
                  <div>
                    <small>Achat (CMP)</small>
                    <strong className="tabular">{formatXAF(product.purchase_price)}</strong>
                  </div>
                  <div>
                    <small>Vente</small>
                    <strong className="tabular">{formatXAF(product.sale_price)}</strong>
                  </div>
                  <div>
                    <small>Stock</small>
                    <strong className="tabular">{formatQty(product.quantity)}</strong>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <button type="button" className="btn-secondary btn-sm" onClick={() => setHistoryProduct(product)}>
                    <IconHistory size={15} /> Prix
                  </button>
                  <button type="button" className="btn-secondary btn-sm" onClick={() => openEdit(product)}>
                    <IconEdit size={15} /> Modifier
                  </button>
                  <button type="button" className="btn-danger btn-sm" onClick={() => void deactivateProduct(product)}>
                    Désactiver
                  </button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={createOpen}
        title={editing ? `Modifier « ${editing.name} »` : 'Ajouter un produit'}
        subtitle={
          isDecimalSelected
            ? 'Unité poids/volume : les quantités décimales (ex. 1,5 kg) sont autorisées.'
            : 'Unité discrète : les quantités doivent être des nombres entiers.'
        }
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={submitProduct}>
          <div className="modal-body">
            <div className="form-grid-2">
              <div className="field">
                <label>Nom du produit</label>
                <input
                  required
                  placeholder="Ex. Riz parfumé"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                />
              </div>
              <div className="field">
                <label>Catégorie</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                >
                  <option value="">Sans catégorie</option>
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                  <option value="__custom__">Autre catégorie…</option>
                </select>
                {form.category === '__custom__' && (
                  <input
                    autoFocus
                    required
                    placeholder="Saisir une catégorie personnalisée"
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value)}
                    style={{ marginTop: '0.5rem' }}
                  />
                )}
              </div>
              <div className="field">
                <label>
                  Unité{' '}
                  <span className="field-hint">{isDecimalSelected ? 'décimal OK' : 'entier'}</span>
                </label>
                <select value={form.unit} onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}>
                  {standardUnits.map((u) => (
                    <option key={u.unit} value={u.unit}>
                      {u.unit} {u.allow_decimal_quantity ? '(poids/volume)' : '(entier)'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Seuil d’alerte stock</label>
                <input
                  type="number"
                  min="0"
                  step={isDecimalSelected ? '0.001' : '1'}
                  value={form.low_stock_threshold}
                  onChange={(e) => setForm((f) => ({ ...f, low_stock_threshold: e.target.value }))}
                  required
                />
              </div>
              <div className="field">
                <label>
                  Prix d’achat (XAF) <span className="field-hint">entier</span>
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  required
                  placeholder="18000"
                  value={form.purchase_price}
                  onChange={(e) => setForm((f) => ({ ...f, purchase_price: e.target.value }))}
                />
              </div>
              <div className="field">
                <label>
                  Prix de vente (XAF) <span className="field-hint">entier</span>
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  required
                  placeholder="22000"
                  value={form.sale_price}
                  onChange={(e) => setForm((f) => ({ ...f, sale_price: e.target.value }))}
                />
              </div>
              {!editing ? (
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label>Stock initial</label>
                  <input
                    type="number"
                    min="0"
                    step={isDecimalSelected ? '0.001' : '1'}
                    value={form.quantity}
                    onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))}
                    required
                  />
                </div>
              ) : (
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label>Motif du changement de prix (opt.)</label>
                  <input
                    placeholder="Ex. Hausse fournisseur du mois"
                    value={form.price_change_note}
                    onChange={(e) => setForm((f) => ({ ...f, price_change_note: e.target.value }))}
                  />
                </div>
              )}
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn-secondary" onClick={() => setCreateOpen(false)}>
              Annuler
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <span className="spinner light" />}
              {editing ? 'Enregistrer' : 'Ajouter'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Bulk Import Modal (Google Sheets / CSV ready) */}
      <Modal
        open={bulkOpen}
        wide
        title="Import en lot (Google Sheets / Excel)"
        subtitle="Collez une ligne par produit au format : Nom;Catégorie;Unité;PrixAchat;PrixVente;Stock;Seuil"
        onClose={() => setBulkOpen(false)}
      >
        <form onSubmit={submitBulk}>
          <div className="modal-body">
            <div className="field">
              <label>Lignes à importer (séparateur point-virgule, virgule ou tabulation)</label>
              <textarea
                rows={7}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                style={{ fontFamily: 'ui-monospace, monospace', fontSize: '0.84rem' }}
              />
            </div>
            <div className="banner banner-info">
              Les produits déjà présents dans votre catalogue sont automatiquement ignorés (aucun doublon créé).
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn-secondary" onClick={() => setBulkOpen(false)}>
              Fermer
            </button>
            <button type="submit" className="btn-primary" disabled={bulkSaving}>
              {bulkSaving && <span className="spinner light" />}
              Importer maintenant
            </button>
          </div>
        </form>
      </Modal>

      {/* Price History Drawer */}
      <PriceHistoryDrawer product={historyProduct} onClose={() => setHistoryProduct(null)} />
    </div>
  )
}
