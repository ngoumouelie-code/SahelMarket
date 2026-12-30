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

function Dashboard({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const [business, setBusiness] = useState<Business | null>(null)
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    async function load() {
      if (!supabase) return
      const { error: profileError } = await supabase.from('profiles').upsert({ id: user.id, full_name: user.user_metadata.full_name ?? null, phone: user.user_metadata.phone ?? null }, { onConflict: 'id' })
      if (profileError) { setError(`Impossible d’initialiser votre profil : ${profileError.message}`); setLoading(false); return }
      const { data: businessData, error: businessError } = await supabase.from('businesses').select('id, name, currency').eq('owner_id', user.id).limit(1).maybeSingle()
      if (businessError) { setError(`Impossible de charger votre commerce : ${businessError.message}`); setLoading(false); return }
      setBusiness(businessData)
      if (businessData) {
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
        <div className="page-heading"><div><h1>Produits et stock</h1><p>Gérez votre catalogue en {business.currency}.</p></div><span className="count-badge">{products.length} produit{products.length > 1 ? 's' : ''}</span></div>
        <ProductForm businessId={business.id} onCreated={(product) => setProducts((current) => [...current, product].sort((a, b) => a.name.localeCompare(b.name)))} />
        <div className="operations-grid"><StockEntryForm businessId={business.id} products={products} onSaved={(productId, quantity, unitCost) => setProducts((current) => current.map((product) => product.id === productId ? { ...product, quantity: product.quantity + quantity, purchase_price: unitCost ?? product.purchase_price } : product))} /><SaleForm businessId={business.id} products={products} onSaved={(productId, quantity) => setProducts((current) => current.map((product) => product.id === productId ? { ...product, quantity: product.quantity - quantity } : product))} /></div>
        <section className="product-list"><h2>Catalogue</h2>{products.length === 0 ? <p className="empty-copy">Aucun produit enregistré pour le moment.</p> : <div className="table-wrap"><table><thead><tr><th>Produit</th><th>Unité</th><th>Prix de vente</th><th>Stock</th><th>État</th></tr></thead><tbody>{products.map((product) => <tr key={product.id}><td><strong>{product.name}</strong><small>{product.category ?? 'Sans catégorie'}</small></td><td>{product.unit}</td><td>{product.sale_price.toLocaleString('fr-FR')} {business.currency}</td><td>{product.quantity}</td><td><span className={product.quantity <= product.low_stock_threshold ? 'stock-low' : 'stock-ok'}>{product.quantity <= product.low_stock_threshold ? 'Stock faible' : 'Disponible'}</span></td></tr>)}</tbody></table></div>}</section>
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

