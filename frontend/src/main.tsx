import { FormEvent, StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { User } from '@supabase/supabase-js'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import './styles.css'

function LoginPage({ onLoggedIn }: { onLoggedIn: (user: User) => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (!supabase) {
      setError('Supabase n’est pas encore configuré dans le fichier .env.')
      return
    }
    setLoading(true)
    const { data, error: signInError } = await supabase.auth.signInWithPassword({ email, password })
    setLoading(false)
    if (signInError) {
      setError('Connexion impossible. Vérifiez votre adresse et votre mot de passe.')
      return
    }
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

function Dashboard({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const metrics = ['Chiffre d’affaires', 'Dépenses', 'Marge brute', 'Ventes']
  return <main className="dashboard-shell">
    <header className="topbar"><div><span className="eyebrow">SahelMarket AI</span><strong>Mon commerce</strong></div><div className="user-actions"><span>{user.email}</span><button className="button-secondary" onClick={onSignOut}>Se déconnecter</button></div></header>
    <section className="dashboard-content">
      <div className="page-heading"><div><h1>Tableau de bord</h1><p>Votre activité commerciale en un coup d’œil.</p></div><button>+ Nouvelle vente</button></div>
      <div className="metrics-grid">{metrics.map((label) => <article className="metric-card" key={label}><span>{label}</span><strong>—</strong><small>Aucune donnée enregistrée</small></article>)}</div>
      <section className="empty-panel"><h2>Votre commerce n’est pas encore configuré</h2><p>Ajoutez vos produits pour commencer à enregistrer les ventes et suivre votre stock.</p><button>Ajouter un produit</button></section>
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

