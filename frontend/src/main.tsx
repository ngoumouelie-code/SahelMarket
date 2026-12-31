import { FormEvent, StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { User } from '@supabase/supabase-js'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import { apiFetch } from './lib/api'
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
type HistoryPeriod = 'today' | 'week' | 'month' | 'custom'
type HistoryData = { sales: Array<{ id: string; total_amount: number; total_cost: number; sold_at: string }>; expenses: Array<{ id: string; category: string; amount: number; description: string | null; occurred_at: string }>; movements: Array<{ id: string; movement_type: string; quantity_delta: number; unit_cost: number | null; created_at: string; product?: Array<{ name: string }> | null }> }

function LoginPage({ onLoggedIn }: { onLoggedIn: (user: User) => void }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (!supabase) { setError('Supabase n’est pas encore configuré dans le fichier .env.'); return }
    setLoading(true)
    const result = mode === 'login'
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password })
    setLoading(false)
    if (result.error) { setError(result.error.message); return }
    if (mode === 'signup' && !result.data.session) { setError('Compte créé. Vérifiez votre e-mail avant de vous connecter.'); return }
    if (result.data.user) onLoggedIn(result.data.user)
  }

  return <main className="auth-shell"><section className="auth-card">
    <span className="eyebrow">SahelMarket AI</span><h1>{mode === 'login' ? 'Bienvenue' : 'Créer un compte'}</h1><p>{mode === 'login' ? 'Connectez-vous pour gérer votre commerce.' : 'Créez votre compte commerçant.'}</p>
    {!isSupabaseConfigured && <div className="notice warning">Configurez VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY dans votre fichier .env.</div>}
    <form onSubmit={handleSubmit} className="form-stack">
      <label>Adresse e-mail<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
      <label>Mot de passe<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
      {error && <div className="notice error">{error}</div>}
      <button type="submit" disabled={loading}>{loading ? 'Patientez…' : mode === 'login' ? 'Se connecter' : 'Créer le compte'}</button>
    </form>
    <button type="button" className="link-button" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError('') }}>{mode === 'login' ? 'Créer un compte' : 'J’ai déjà un compte'}</button>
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

function BusinessProfileForm({ business, onSaved }: { business: Business; onSaved: (business: Business) => void }) {
  const [name, setName] = useState(business.name)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setSaving(true)
    if (!supabase) return
    const { data, error: updateError } = await supabase.from('businesses').update({ name: name.trim() }).eq('id', business.id).select('id, name, currency').single()
    setSaving(false)
    if (updateError) { setError(updateError.message); return }
    onSaved(data)
  }
  return <form onSubmit={submit} className="settings-form"><h3>Informations du commerce</h3><label>Nom du commerce<input value={name} onChange={(event) => setName(event.target.value)} required /></label>{error && <div className="notice error">{error}</div>}<button type="submit" disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</button></form>
}

function ProfileForm({ user }: { user: User }) {
  const [fullName, setFullName] = useState(String(user.user_metadata.full_name ?? ''))
  const [phone, setPhone] = useState(String(user.user_metadata.phone ?? ''))
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setMessage(''); setSaving(true)
    if (!supabase) return
    const { error: authError } = await supabase.auth.updateUser({ data: { full_name: fullName.trim(), phone: phone.trim() } })
    if (authError) { setSaving(false); setError(authError.message); return }
    const { error: profileError } = await supabase.from('profiles').update({ full_name: fullName.trim() || null, phone: phone.trim() || null }).eq('id', user.id)
    setSaving(false)
    if (profileError) { setError(profileError.message); return }
    setMessage('Profil enregistré.')
  }
  return <form onSubmit={submit} className="settings-form"><h3>Mon profil</h3><label>Nom complet<input value={fullName} onChange={(event) => setFullName(event.target.value)} /></label><label>Téléphone<input value={phone} onChange={(event) => setPhone(event.target.value)} /></label>{error && <div className="notice error">{error}</div>}{message && <div className="notice success">{message}</div>}<button type="submit" disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</button></form>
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

function StockAdjustmentForm({ businessId, products, onSaved }: { businessId: string; products: Product[]; onSaved: (productId: string, delta: number) => void }) {
  const [productId, setProductId] = useState('')
  const [movementType, setMovementType] = useState('loss')
  const [quantity, setQuantity] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('')
    if (!supabase || !productId) { setError('Sélectionnez un produit.'); return }
    const parsedQuantity = Number(quantity)
    if (!Number.isFinite(parsedQuantity) || parsedQuantity <= 0) { setError('La quantité doit être supérieure à zéro.'); return }
    setSaving(true)
    const { error: rpcError } = await supabase.rpc('adjust_stock', { p_business_id: businessId, p_product_id: productId, p_quantity: parsedQuantity, p_movement_type: movementType, p_note: note.trim() || null })
    setSaving(false)
    if (rpcError) { setError(rpcError.message); return }
    onSaved(productId, movementType === 'loss' ? -parsedQuantity : parsedQuantity); setQuantity(''); setNote('')
  }
  return <form onSubmit={submit} className="compact-form"><h3>Correction de stock</h3><div className="form-grid compact-grid"><label>Produit<select value={productId} onChange={(event) => setProductId(event.target.value)} required><option value="">Choisir…</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name} — stock : {product.quantity}</option>)}</select></label><label>Type<select value={movementType} onChange={(event) => setMovementType(event.target.value)}><option value="loss">Perte</option><option value="return">Retour</option><option value="adjustment">Correction positive</option></select></label><label>Quantité<input type="number" min="0.001" step="0.001" value={quantity} onChange={(event) => setQuantity(event.target.value)} required /></label><label>Note<input value={note} onChange={(event) => setNote(event.target.value)} /></label></div>{error && <div className="notice error">{error}</div>}<button type="submit" disabled={saving}>{saving ? 'Enregistrement…' : 'Appliquer la correction'}</button></form>
}

function SaleForm({ businessId, products, onSaved }: { businessId: string; products: Product[]; onSaved: (lines: Array<{ productId: string; quantity: number }>) => void }) {
  const [lines, setLines] = useState([{ productId: '', quantity: '' }])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  function updateLine(index: number, key: 'productId' | 'quantity', value: string) { setLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, [key]: value } : line)) }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('')
    if (!supabase) return
    const validLines = lines.map((line) => ({ productId: line.productId, quantity: Number(line.quantity) }))
    if (validLines.some((line) => !line.productId || !Number.isFinite(line.quantity) || line.quantity <= 0)) { setError('Chaque ligne doit avoir un produit et une quantité valide.'); return }
    if (new Set(validLines.map((line) => line.productId)).size !== validLines.length) { setError('Un même produit ne peut apparaître qu’une seule fois dans la vente.'); return }
    setSaving(true)
    const { error: rpcError } = await supabase.rpc('record_sale', { p_business_id: businessId, p_items: validLines.map((line) => ({ product_id: line.productId, quantity: line.quantity })), p_sold_at: new Date().toISOString() })
    setSaving(false)
    if (rpcError) { setError(rpcError.message); return }
    onSaved(validLines); setLines([{ productId: '', quantity: '' }])
  }
  return <form onSubmit={submit} className="compact-form"><h3>Enregistrer une vente</h3>{lines.map((line, index) => <div className="sale-line" key={index}><label>Produit<select value={line.productId} onChange={(event) => updateLine(index, 'productId', event.target.value)} required><option value="">Choisir…</option>{products.filter((product) => !lines.some((other, otherIndex) => otherIndex !== index && other.productId === product.id)).map((product) => <option key={product.id} value={product.id}>{product.name} — stock : {product.quantity}</option>)}</select></label><label>Quantité vendue<input type="number" min="0.001" step="0.001" value={line.quantity} onChange={(event) => updateLine(index, 'quantity', event.target.value)} required /></label>{lines.length > 1 && <button type="button" className="button-danger remove-line" onClick={() => setLines((current) => current.filter((_item, lineIndex) => lineIndex !== index))}>Retirer</button>}</div>)}<div className="form-actions"><button type="button" className="button-secondary" onClick={() => setLines((current) => [...current, { productId: '', quantity: '' }])}>+ Ajouter un produit</button><button type="submit" disabled={saving}>{saving ? 'Enregistrement…' : 'Valider la vente'}</button></div>{error && <div className="notice error">{error}</div>}</form>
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

type AIProposal = { type: 'sale' | 'expense' | 'stock_entry'; product_name: string | null; quantity: number | null; unit_price: number | null; amount: number | null; category: string | null; currency: string; requires_confirmation: true }

function AssistantPanel({ businessId }: { businessId: string }) {
  const [message, setMessage] = useState('')
  const [proposal, setProposal] = useState<AIProposal | null>(null)
  const [interactionId, setInteractionId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(false)
  async function interpret(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setNotice(''); setLoading(true)
    try { const result = await apiFetch<{ interaction_id: string; proposal: AIProposal }>('/api/v1/ai/interpret', { method: 'POST', body: JSON.stringify({ business_id: businessId, message }) }); setInteractionId(result.interaction_id); setProposal(result.proposal) }
    catch (apiError) { setError((apiError as Error).message) }
    setLoading(false)
  }
  async function confirm() {
    setError(''); setNotice(''); setLoading(true)
    try { await apiFetch(`/api/v1/ai/confirm`, { method: 'POST', body: JSON.stringify({ interaction_id: interactionId }) }); setNotice('Opération confirmée et enregistrée.'); setProposal(null); setInteractionId(''); setMessage('') }
    catch (apiError) { setError((apiError as Error).message) }
    setLoading(false)
  }
  return <section className="assistant-panel"><div><span className="eyebrow">Assistant IA</span><h2>Saisir en langage naturel</h2><p>Écrivez une vente, une dépense ou une entrée de stock. Rien ne sera enregistré sans votre confirmation.</p></div><form onSubmit={interpret} className="assistant-form"><textarea value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Ex. J’ai vendu 3 sacs de riz à 22 000 francs chacun." required /><button type="submit" disabled={loading}>{loading ? 'Analyse…' : 'Analyser'}</button></form>{proposal && <div className="proposal"><h3>Proposition à vérifier</h3><p><strong>Type :</strong> {proposal.type}</p>{proposal.product_name && <p><strong>Produit :</strong> {proposal.product_name}</p>}{proposal.quantity !== null && <p><strong>Quantité :</strong> {proposal.quantity}</p>}{proposal.unit_price !== null && <p><strong>Prix unitaire :</strong> {proposal.unit_price?.toLocaleString('fr-FR')} {proposal.currency}</p>}{proposal.amount !== null && <p><strong>Montant :</strong> {proposal.amount?.toLocaleString('fr-FR')} {proposal.currency}</p>}<div className="proposal-actions"><button type="button" onClick={() => void confirm()} disabled={loading}>Confirmer l’opération</button><button type="button" className="button-secondary" onClick={() => { setProposal(null); setInteractionId('') }}>Annuler</button></div></div>}{error && <div className="notice error">{error}</div>}{notice && <div className="notice success">{notice}</div>}</section>
}

function HistoryPanel({ businessId, currency }: { businessId: string; currency: string }) {
  const [period, setPeriod] = useState<HistoryPeriod>('today')
  const [customStart, setCustomStart] = useState('')
  const [customEnd, setCustomEnd] = useState('')
  const [data, setData] = useState<HistoryData>({ sales: [], expenses: [], movements: [] })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  function getRange(): { start: Date; end: Date } | null {
    const now = new Date(); const start = new Date(now); const end = new Date(now)
    if (period === 'today') { start.setHours(0, 0, 0, 0); end.setHours(24, 0, 0, 0) }
    if (period === 'week') { start.setHours(0, 0, 0, 0); const day = start.getDay() || 7; start.setDate(start.getDate() - day + 1); end.setTime(start.getTime()); end.setDate(end.getDate() + 7) }
    if (period === 'month') { start.setHours(0, 0, 0, 0); start.setDate(1); end.setTime(start.getTime()); end.setMonth(end.getMonth() + 1) }
    if (period === 'custom') {
      if (!customStart || !customEnd) return null
      const customStartDate = new Date(`${customStart}T00:00:00`); const customEndDate = new Date(`${customEnd}T00:00:00`); customEndDate.setDate(customEndDate.getDate() + 1)
      return { start: customStartDate, end: customEndDate }
    }
    return { start, end }
  }

  useEffect(() => {
    async function load() {
      if (!supabase) return
      const range = getRange()
      if (!range) return
      setLoading(true); setError('')
      const start = range.start.toISOString(); const end = range.end.toISOString()
      const [{ data: sales, error: salesError }, { data: expenses, error: expensesError }, { data: movements, error: movementsError }] = await Promise.all([
        supabase.from('sales').select('id, total_amount, total_cost, sold_at').eq('business_id', businessId).gte('sold_at', start).lt('sold_at', end).order('sold_at', { ascending: false }),
        supabase.from('expenses').select('id, category, amount, description, occurred_at').eq('business_id', businessId).gte('occurred_at', start).lt('occurred_at', end).order('occurred_at', { ascending: false }),
        supabase.from('stock_movements').select('id, movement_type, quantity_delta, unit_cost, created_at, product:products(name)').eq('business_id', businessId).gte('created_at', start).lt('created_at', end).order('created_at', { ascending: false }),
      ])
      setLoading(false)
      if (salesError || expensesError || movementsError) { setError('Impossible de charger l’historique.'); return }
      setData({ sales: sales ?? [], expenses: expenses ?? [], movements: (movements ?? []) as HistoryData['movements'] })
    }
    void load()
  }, [businessId, period, customStart, customEnd])

  const categoryLabels: Record<string, string> = { transport: 'Transport', rent: 'Loyer', electricity: 'Électricité', labor: 'Main-d’œuvre', other: 'Autre' }
  const movementLabels: Record<string, string> = { purchase: 'Entrée', sale: 'Vente', adjustment: 'Correction', loss: 'Perte', return: 'Retour' }
  return <section className="history-panel"><div className="history-heading"><div><h2>Historique</h2><p>Consultez les opérations de votre commerce.</p></div><div className="period-controls"><select value={period} onChange={(event) => setPeriod(event.target.value as HistoryPeriod)}><option value="today">Aujourd’hui</option><option value="week">Cette semaine</option><option value="month">Ce mois</option><option value="custom">Période personnalisée</option></select>{period === 'custom' && <><input type="date" value={customStart} onChange={(event) => setCustomStart(event.target.value)} /><input type="date" value={customEnd} onChange={(event) => setCustomEnd(event.target.value)} /></>}</div></div>{error && <div className="notice error">{error}</div>}{loading ? <p className="empty-copy">Chargement…</p> : <div className="history-grid"><div><h3>Ventes ({data.sales.length})</h3>{data.sales.length === 0 ? <p className="empty-copy">Aucune vente.</p> : <div className="history-list">{data.sales.map((sale) => <div className="history-row" key={sale.id}><span>{new Date(sale.sold_at).toLocaleString('fr-FR')}</span><strong>{Number(sale.total_amount).toLocaleString('fr-FR')} {currency}</strong></div>)}</div>}</div><div><h3>Dépenses ({data.expenses.length})</h3>{data.expenses.length === 0 ? <p className="empty-copy">Aucune dépense.</p> : <div className="history-list">{data.expenses.map((expense) => <div className="history-row" key={expense.id}><span>{categoryLabels[expense.category] ?? expense.category}<small>{expense.description ?? ''}</small></span><strong>{Number(expense.amount).toLocaleString('fr-FR')} {currency}</strong></div>)}</div>}</div><div><h3>Mouvements de stock ({data.movements.length})</h3>{data.movements.length === 0 ? <p className="empty-copy">Aucun mouvement.</p> : <div className="history-list">{data.movements.map((movement) => <div className="history-row" key={movement.id}><span>{movement.product?.[0]?.name ?? 'Produit'}<small>{movementLabels[movement.movement_type] ?? movement.movement_type}</small></span><strong className={Number(movement.quantity_delta) < 0 ? 'stock-low' : 'stock-ok'}>{Number(movement.quantity_delta) > 0 ? '+' : ''}{movement.quantity_delta}</strong></div>)}</div>}</div></div>}</section>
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
      {business && <details className="settings-panel"><summary>Paramètres du compte et du commerce</summary><div className="settings-grid"><ProfileForm user={user} /><BusinessProfileForm business={business} onSaved={setBusiness} /></div></details>}
      {!business ? <BusinessSetup user={user} onCreated={setBusiness} /> : <>
        <div className="page-heading"><div><h1>Tableau de bord</h1><p>Votre activité du jour, en {business.currency}.</p></div><span className="count-badge">{products.length} produit{products.length > 1 ? 's' : ''}</span></div>
        <div className="metrics-grid"><article className="metric-card"><span>Chiffre d’affaires</span><strong>{metrics.revenue.toLocaleString('fr-FR')} {business.currency}</strong><small>Aujourd’hui</small></article><article className="metric-card"><span>Dépenses</span><strong>{metrics.expenses.toLocaleString('fr-FR')} {business.currency}</strong><small>Aujourd’hui</small></article><article className="metric-card"><span>Marge brute</span><strong>{metrics.margin.toLocaleString('fr-FR')} {business.currency}</strong><small>Avant dépenses opérationnelles</small></article><article className="metric-card"><span>Ventes</span><strong>{metrics.salesCount}</strong><small>Transaction{metrics.salesCount > 1 ? 's' : ''} aujourd’hui</small></article></div>
        <AssistantPanel businessId={business.id} />
        <ProductForm businessId={business.id} onCreated={(product) => setProducts((current) => [...current, product].sort((a, b) => a.name.localeCompare(b.name)))} />
        <div className="operations-grid"><StockEntryForm businessId={business.id} products={products} onSaved={(productId, quantity, unitCost) => setProducts((current) => current.map((product) => product.id === productId ? { ...product, quantity: product.quantity + quantity, purchase_price: unitCost ?? product.purchase_price } : product))} /><StockAdjustmentForm businessId={business.id} products={products} onSaved={(productId, delta) => setProducts((current) => current.map((product) => product.id === productId ? { ...product, quantity: product.quantity + delta } : product))} /><SaleForm businessId={business.id} products={products} onSaved={(lines) => { setProducts((current) => current.map((product) => { const line = lines.find((item) => item.productId === product.id); return line ? { ...product, quantity: product.quantity - line.quantity } : product })); void loadMetrics(business.id) }} /><ExpenseForm businessId={business.id} onSaved={() => void loadMetrics(business.id)} /></div>
        {editingProduct && <ProductEditForm product={editingProduct} onSaved={(updated) => { setProducts((current) => current.map((item) => item.id === updated.id ? updated : item)); setEditingProduct(null) }} onCancel={() => setEditingProduct(null)} />}
        <section className="product-list"><h2>Catalogue</h2>{products.length === 0 ? <p className="empty-copy">Aucun produit enregistré pour le moment.</p> : <div className="table-wrap"><table><thead><tr><th>Produit</th><th>Unité</th><th>Prix de vente</th><th>Stock</th><th>État</th><th>Actions</th></tr></thead><tbody>{products.map((product) => <tr key={product.id}><td><strong>{product.name}</strong><small>{product.category ?? 'Sans catégorie'}</small></td><td>{product.unit}</td><td>{product.sale_price.toLocaleString('fr-FR')} {business.currency}</td><td>{product.quantity}</td><td><span className={product.quantity <= product.low_stock_threshold ? 'stock-low' : 'stock-ok'}>{product.quantity <= product.low_stock_threshold ? 'Stock faible' : 'Disponible'}</span></td><td><div className="row-actions"><button className="button-secondary" onClick={() => setEditingProduct(product)}>Modifier</button><button className="button-danger" onClick={() => void deactivateProduct(product)}>Désactiver</button></div></td></tr>)}</tbody></table></div>}</section>
        <HistoryPanel businessId={business.id} currency={business.currency} />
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

