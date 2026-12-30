import { FormEvent, StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { User } from '@supabase/supabase-js'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import './styles.css'

type Business = { id: string; name: string; currency: string }
type Product = {
  id: string
  name: string
  category: string | null
  unit: string
  purchase_price: number
  sale_price: number
  quantity: number
  low_stock_threshold: number
}

function LoginPage({ onLoggedIn }: { onLoggedIn: (user: User) => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (!supabase) { setError('Supabase n’est pas encore configuré dans le fichier .env.'); return }
    setLoading(true)
    const { data, error: signInError } = await supabase.auth.signInWithPassword({ email, password })
    setLoading(false)
    if (signInError) { setError('Connexion impossible. Vérifiez votre adresse et votre mot de passe.'); return }
    if (data.user) onLoggedIn(data.user)
  }

  return <main className="auth-shell"><section className="auth-card">
    <span className="eyebrow">SahelMarket AI</span><h1>Bienvenue</h1><p>Connectez-vous pour gérer votre commerce.</p>
    {!isSupabaseConfigured && <div className="notice warning">Configurez VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY dans votre fichier .env.</div>}
    <form onSubmit={handleSubmit} className="form-stack">
      <label>Adresse e-mail<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
      <label>Mot de passe<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
      {error && <div className="notice error">{error}</div>}
      <button type="submit" disabled={loading}>{loading ? 'Connexion…' : 'Se connecter'}</button>
    </form>
  </section></main>
}

function BusinessSetup({ user, onCreated }: { user: User; onCreated: (business: Business) => void }) {
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function createBusiness(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    setSaving(true); setError('')
    const { data, error: insertError } = await supabase.from('businesses').insert({ owner_id: user.id, name: name.trim() }).select('id, name, currency').single()
    setSaving(false)
    if (insertError) { setError(`Impossible de créer le commerce : ${insertError.message}`); return }
    onCreated(data)
  }

  return <section className="empty-panel setup-panel"><span className="eyebrow">Première configuration</span><h2>Créez votre commerce</h2><p>Cette information sera associée à vos produits, ventes et dépenses.</p><form onSubmit={createBusiness} className="inline-form"><input aria-label="Nom du commerce" placeholder="Nom du commerce" value={name} onChange={(event) => setName(event.target.value)} required /><button type="submit" disabled={saving}>{saving ? 'Enregistrement…' : 'Créer le commerce'}</button></form>{error && <div className="notice error">{error}</div>}</section>
}

function ProductForm({ businessId, onCreated }: { businessId: string; onCreated: (product: Product) => void }) {
  const empty = { name: '', category: '', unit: 'unité', purchase_price: '', sale_price: '', quantity: '', low_stock_threshold: '' }
  const [form, setForm] = useState(empty)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const update = (key: keyof typeof empty, value: string) => setForm((current) => ({ ...current, [key]: value }))

  async function createProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    setSaving(true); setError('')
    const payload = { business_id: businessId, name: form.name.trim(), category: form.category.trim() || null, unit: form.unit.trim() || 'unité', purchase_price: Number(form.purchase_price), sale_price: Number(form.sale_price), quantity: Number(form.quantity), low_stock_threshold: Number(form.low_stock_threshold) }
    if ([payload.purchase_price, payload.sale_price, payload.quantity, payload.low_stock_threshold].some((value) => !Number.isFinite(value) || value < 0)) { setSaving(false); setError('Les montants et quantités doivent être des nombres positifs.'); return }
    const { data, error: insertError } = await supabase.from('products').insert(payload).select('id, name, category, unit, purchase_price, sale_price, quantity, low_stock_threshold').single()
    setSaving(false)
    if (insertError) { setError('Impossible d’ajouter le produit. Vérifiez les champs et les permissions.'); return }
    setForm(empty); onCreated(data)
  }

  return <form onSubmit={createProduct} className="product-form"><h3>Ajouter un produit</h3><div className="form-grid">
    <label>Nom<input value={form.name} onChange={(event) => update('name', event.target.value)} required /></label>
    <label>Catégorie<input value={form.category} onChange={(event) => update('category', event.target.value)} /></label>
    <label>Unité<input value={form.unit} onChange={(event) => update('unit', event.target.value)} required /></label>
    <label>Prix d’achat<input type="number" min="0" step="0.01" value={form.purchase_price} onChange={(event) => update('purchase_price', event.target.value)} required /></label>
    <label>Prix de vente<input type="number" min="0" step="0.01" value={form.sale_price} onChange={(event) => update('sale_price', event.target.value)} required /></label>
    <label>Stock initial<input type="number" min="0" step="0.001" value={form.quantity} onChange={(event) => update('quantity', event.target.value)} required /></label>
    <label>Seuil d’alerte<input type="number" min="0" step="0.001" value={form.low_stock_threshold} onChange={(event) => update('low_stock_threshold', event.target.value)} required /></label>
  </div>{error && <div className="notice error">{error}</div>}<button type="submit" disabled={saving}>{saving ? 'Enregistrement…' : 'Ajouter le produit'}</button></form>
}

function ProductEditForm({ product, onSaved, onCancel }: { product: Product; onSaved: (product: Product) => void; onCancel: () => void }) {
  const [form, setForm] = useState({ name: product.name, category: product.category ?? '', unit: product.unit, purchase_price: String(product.purchase_price), sale_price: String(product.sale_price), low_stock_threshold: String(product.low_stock_threshold) })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const update = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }))

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('')
    if (!supabase) return
    const purchasePrice = Number(form.purchase_price); const salePrice = Number(form.sale_price); const threshold = Number(form.low_stock_threshold)
    if (!form.name.trim() || !form.unit.trim() || [purchasePrice, salePrice, threshold].some((value) => !Number.isFinite(value) || value < 0)) { setError('Vérifiez le nom, l’unité et les montants.'); return }
    setSaving(true)
    const { data, error: updateError } = await supabase.from('products').update({ name: form.name.trim(), category: form.category.trim() || null, unit: form.unit.trim(), purchase_price: purchasePrice, sale_price: salePrice, low_stock_threshold: threshold }).eq('id', product.id).select('id, name, category, unit, purchase_price, sale_price, quantity, low_stock_threshold').single()
    setSaving(false)
    if (updateError) { setError(updateError.message); return }
    onSaved(data)
  }

  return <div className="edit-panel"><h3>Modifier le produit</h3><form onSubmit={submit} className="form-grid"><label>Nom<input value={form.name} onChange={(event) => update('name', event.target.value)} required /></label><label>Catégorie<input value={form.category} onChange={(event) => update('category', event.target.value)} /></label><label>Unité<input value={form.unit} onChange={(event) => update('unit', event.target.value)} required /></label><label>Prix d’achat<input type="number" min="0" step="0.01" value={form.purchase_price} onChange={(event) => update('purchase_price', event.target.value)} required /></label><label>Prix de vente<input type="number" min="0" step="0.01" value={form.sale_price} onChange={(event) => update('sale_price', event.target.value)} required /></label><label>Seuil d’alerte<input type="number" min="0" step="0.001" value={form.low_stock_threshold} onChange={(event) => update('low_stock_threshold', event.target.value)} required /></label><div className="edit-actions"><button type="submit" disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</button><button type="button" className="button-secondary" onClick={onCancel}>Annuler</button></div></form>{error && <div className="notice error">{error}</div>}</div>
}

function StockEntryForm({ businessId, products, onSaved }: { businessId: string; products: Product[]; onSaved: (productId: string, quantity: number, unitCost: number | null) => void }) {
  const [productId, setProductId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [unitCost, setUnitCost] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('')
    if (!supabase || !productId) { setError('Sélectionnez un produit.'); return }
    const parsedQuantity = Number(quantity); const parsedCost = unitCost ? Number(unitCost) : null
    if (!Number.isFinite(parsedQuantity) || parsedQuantity <= 0 || (parsedCost !== null && (!Number.isFinite(parsedCost) || parsedCost < 0))) { setError('La quantité et le coût doivent être valides.'); return }
    setSaving(true)
    const { error: rpcError } = await supabase.rpc('add_stock', { p_business_id: businessId, p_product_id: productId, p_quantity: parsedQuantity, p_unit_cost: parsedCost, p_note: note.trim() || null })
    setSaving(false)
    if (rpcError) { setError(rpcError.message); return }
    onSaved(productId, parsedQuantity, parsedCost); setQuantity(''); setUnitCost(''); setNote('')
  }

  return <form onSubmit={submit} className="compact-form"><h3>Entrée de stock</h3><div className="form-grid compact-grid"><label>Produit<select value={productId} onChange={(event) => setProductId(event.target.value)} required><option value="">Choisir…</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label><label>Quantité<input type="number" min="0.001" step="0.001" value={quantity} onChange={(event) => setQuantity(event.target.value)} required /></label><label>Coût unitaire (optionnel)<input type="number" min="0" step="0.01" value={unitCost} onChange={(event) => setUnitCost(event.target.value)} /></label><label>Note (optionnel)<input value={note} onChange={(event) => setNote(event.target.value)} /></label></div>{error && <div className="notice error">{error}</div>}<button type="submit" disabled={saving}>{saving ? 'Enregistrement…' : 'Ajouter au stock'}</button></form>
}

function SaleForm({ businessId, products, onSaved }: { businessId: string; products: Product[]; onSaved: (productId: string, quantity: number) => void }) {
  const [productId, setProductId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('')
    if (!supabase || !productId) { setError('Sélectionnez un produit.'); return }
    const parsedQuantity = Number(quantity)
    if (!Number.isFinite(parsedQuantity) || parsedQuantity <= 0) { setError('La quantité doit être supérieure à zéro.'); return }
    setSaving(true)
    const { error: rpcError } = await supabase.rpc('record_sale', { p_business_id: businessId, p_items: [{ product_id: productId, quantity: parsedQuantity }], p_sold_at: new Date().toISOString() })
    setSaving(false)
    if (rpcError) { setError(rpcError.message); return }
    onSaved(productId, parsedQuantity); setQuantity('')
  }

  return <form onSubmit={submit} className="compact-form"><h3>Enregistrer une vente</h3><div className="form-grid compact-grid"><label>Produit<select value={productId} onChange={(event) => setProductId(event.target.value)} required><option value="">Choisir…</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name} — stock : {product.quantity}</option>)}</select></label><label>Quantité vendue<input type="number" min="0.001" step="0.001" value={quantity} onChange={(event) => setQuantity(event.target.value)} required /></label></div>{error && <div className="notice error">{error}</div>}<button type="submit" disabled={saving}>{saving ? 'Enregistrement…' : 'Valider la vente'}</button></form>
}

function ExpenseForm({ businessId, onSaved }: { businessId: string; onSaved: () => void }) {
  const [category, setCategory] = useState('transport')
  const [amount, setAmount] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('')
    if (!supabase) return
    const parsedAmount = Number(amount)
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) { setError('Le montant doit être supérieur à zéro.'); return }
    setSaving(true)
    const { error: insertError } = await supabase.from('expenses').insert({ business_id: businessId, category, amount: parsedAmount, description: description.trim() || null, created_by: (await supabase.auth.getUser()).data.user?.id })
    setSaving(false)
    if (insertError) { setError(insertError.message); return }
    setAmount(''); setDescription(''); onSaved()
  }

  return <form onSubmit={submit} className="compact-form"><h3>Enregistrer une dépense</h3><div className="form-grid compact-grid"><label>Catégorie<select value={category} onChange={(event) => setCategory(event.target.value)}><option value="transport">Transport</option><option value="rent">Loyer</option><option value="electricity">Électricité</option><option value="labor">Main-d’œuvre</option><option value="other">Autre</option></select></label><label>Montant (XAF)<input type="number" min="1" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} required /></label><label>Description<input value={description} onChange={(event) => setDescription(event.target.value)} /></label></div>{error && <div className="notice error">{error}</div>}<button type="submit" disabled={saving}>{saving ? 'Enregistrement…' : 'Ajouter la dépense'}</button></form>
}

function Dashboard({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const [business, setBusiness] = useState<Business | null>(null)
  const [products, setProducts] = useState<Product[]>([])
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [metrics, setMetrics] = useState({ revenue: 0, expenses: 0, margin: 0, salesCount: 0 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  async function loadMetrics(businessId: string) {
    if (!supabase) return
    const start = new Date(); start.setHours(0, 0, 0, 0)
    const end = new Date(start); end.setDate(end.getDate() + 1)
    const [{ data: salesData, error: salesError }, { data: expensesData, error: expensesError }] = await Promise.all([
      supabase.from('sales').select('total_amount, total_cost').eq('business_id', businessId).gte('sold_at', start.toISOString()).lt('sold_at', end.toISOString()),
      supabase.from('expenses').select('amount').eq('business_id', businessId).gte('occurred_at', start.toISOString()).lt('occurred_at', end.toISOString()),
    ])
    if (salesError || expensesError) { setError('Impossible de charger les indicateurs du jour.'); return }
    const revenue = (salesData ?? []).reduce((sum, sale) => sum + Number(sale.total_amount), 0)
    const cost = (salesData ?? []).reduce((sum, sale) => sum + Number(sale.total_cost), 0)
    const expenses = (expensesData ?? []).reduce((sum, expense) => sum + Number(expense.amount), 0)
    setMetrics({ revenue, expenses, margin: revenue - cost, salesCount: salesData?.length ?? 0 })
  }

  async function deactivateProduct(product: Product) {
    if (!supabase || !window.confirm(`Désactiver « ${product.name} » ? Le produit sera retiré du catalogue, sans supprimer son historique.`)) return
    const { error: updateError } = await supabase.from('products').update({ is_active: false }).eq('id', product.id)
    if (updateError) { setError(`Impossible de désactiver le produit : ${updateError.message}`); return }
    setProducts((current) => current.filter((item) => item.id !== product.id))
  }

  useEffect(() => {
    async function load() {
      if (!supabase) return
      const { error: profileError } = await supabase.from('profiles').upsert({ id: user.id, full_name: user.user_metadata.full_name ?? null, phone: user.user_metadata.phone ?? null }, { onConflict: 'id' })
      if (profileError) { setError(`Impossible d’initialiser votre profil : ${profileError.message}`); setLoading(false); return }
      const { data: businessData, error: businessError } = await supabase.from('businesses').select('id, name, currency').eq('owner_id', user.id).limit(1).maybeSingle()
      if (businessError) { setError(`Impossible de charger votre commerce : ${businessError.message}`); setLoading(false); return }
      setBusiness(businessData)
      if (businessData) {
        void loadMetrics(businessData.id)
        const { data: productData, error: productsError } = await supabase.from('products').select('id, name, category, unit, purchase_price, sale_price, quantity, low_stock_threshold').eq('business_id', businessData.id).eq('is_active', true).order('name')
        if (productsError) setError('Impossible de charger les produits.')
        else setProducts(productData ?? [])
      }
      setLoading(false)
    }
    void load()
  }, [user.id])

  if (loading) return <main className="loading-shell">Chargement…</main>
  return <main className="dashboard-shell">
    <header className="topbar"><div><span className="eyebrow">SahelMarket AI</span><strong>{business?.name ?? 'Mon commerce'}</strong></div><div className="user-actions"><span>{user.email}</span><button className="button-secondary" onClick={onSignOut}>Se déconnecter</button></div></header>
    <section className="dashboard-content">
      {error && <div className="notice error">{error}</div>}
      {!business ? <BusinessSetup user={user} onCreated={setBusiness} /> : <>
        <div className="page-heading"><div><h1>Tableau de bord</h1><p>Votre activité du jour, en {business.currency}.</p></div><span className="count-badge">{products.length} produit{products.length > 1 ? 's' : ''}</span></div>
        <div className="metrics-grid"><article className="metric-card"><span>Chiffre d’affaires</span><strong>{metrics.revenue.toLocaleString('fr-FR')} {business.currency}</strong><small>Aujourd’hui</small></article><article className="metric-card"><span>Dépenses</span><strong>{metrics.expenses.toLocaleString('fr-FR')} {business.currency}</strong><small>Aujourd’hui</small></article><article className="metric-card"><span>Marge brute</span><strong>{metrics.margin.toLocaleString('fr-FR')} {business.currency}</strong><small>Avant dépenses opérationnelles</small></article><article className="metric-card"><span>Ventes</span><strong>{metrics.salesCount}</strong><small>Transaction{metrics.salesCount > 1 ? 's' : ''} aujourd’hui</small></article></div>
        <ProductForm businessId={business.id} onCreated={(product) => setProducts((current) => [...current, product].sort((a, b) => a.name.localeCompare(b.name)))} />
        <div className="operations-grid"><StockEntryForm businessId={business.id} products={products} onSaved={(productId, quantity, unitCost) => setProducts((current) => current.map((product) => product.id === productId ? { ...product, quantity: product.quantity + quantity, purchase_price: unitCost ?? product.purchase_price } : product))} /><SaleForm businessId={business.id} products={products} onSaved={(productId, quantity) => { setProducts((current) => current.map((product) => product.id === productId ? { ...product, quantity: product.quantity - quantity } : product)); void loadMetrics(business.id) }} /><ExpenseForm businessId={business.id} onSaved={() => void loadMetrics(business.id)} /></div>
        {editingProduct && <ProductEditForm product={editingProduct} onSaved={(updated) => { setProducts((current) => current.map((item) => item.id === updated.id ? updated : item)); setEditingProduct(null) }} onCancel={() => setEditingProduct(null)} />}
        <section className="product-list"><h2>Catalogue</h2>{products.length === 0 ? <p className="empty-copy">Aucun produit enregistré pour le moment.</p> : <div className="table-wrap"><table><thead><tr><th>Produit</th><th>Unité</th><th>Prix de vente</th><th>Stock</th><th>État</th><th>Actions</th></tr></thead><tbody>{products.map((product) => <tr key={product.id}><td><strong>{product.name}</strong><small>{product.category ?? 'Sans catégorie'}</small></td><td>{product.unit}</td><td>{product.sale_price.toLocaleString('fr-FR')} {business.currency}</td><td>{product.quantity}</td><td><span className={product.quantity <= product.low_stock_threshold ? 'stock-low' : 'stock-ok'}>{product.quantity <= product.low_stock_threshold ? 'Stock faible' : 'Disponible'}</span></td><td><div className="row-actions"><button className="button-secondary" onClick={() => setEditingProduct(product)}>Modifier</button><button className="button-danger" onClick={() => void deactivateProduct(product)}>Désactiver</button></div></td></tr>)}</tbody></table></div>}</section>
      </>}
    </section>
  </main>
}

function App() {
  const [user, setUser] = useState<User | null>(null)
  useEffect(() => {
    if (!supabase) return
    supabase.auth.getUser().then(({ data }) => setUser(data.user))
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => setUser(session?.user ?? null))
    return () => listener.subscription.unsubscribe()
  }, [])
  if (!user) return <LoginPage onLoggedIn={setUser} />
  return <Dashboard user={user} onSignOut={() => { void supabase?.auth.signOut() }} />
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

