import { useState, type FormEvent } from 'react'
import type { User } from '@supabase/supabase-js'
import { IconChart, IconPackage, IconSparkles, SahelLogo } from '../components/Icons'
import { isSupabaseConfigured, supabase } from '../lib/supabase'

interface AuthPageProps {
  onLoggedIn: (user: User) => void
}

export function AuthPage({ onLoggedIn }: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setInfo('')
    if (!supabase) {
      setError('Supabase n’est pas encore configuré dans le fichier .env.')
      return
    }
    setLoading(true)
    const result =
      mode === 'login'
        ? await supabase.auth.signInWithPassword({ email: email.trim(), password })
        : await supabase.auth.signUp({
            email: email.trim(),
            password,
            options: { data: { full_name: fullName.trim() || undefined } },
          })
    setLoading(false)
    if (result.error) {
      setError(result.error.message)
      return
    }
    if (mode === 'signup' && !result.data.session) {
      setInfo('Compte créé ! Vérifiez votre boîte e-mail pour confirmer votre inscription.')
      return
    }
    if (result.data.user) {
      onLoggedIn(result.data.user)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-hero">
        <div className="auth-hero-pattern" aria-hidden="true" />
        <div className="brand-mark" style={{ position: 'relative', zIndex: 1, color: '#fff' }}>
          <SahelLogo size={38} />
          <span>SahelMarket AI</span>
        </div>

        <div className="auth-hero-content">
          <span className="eyebrow" style={{ color: '#F2B84B' }}>
            Grand Nord Cameroun · FCFA (XAF)
          </span>
          <h1>Votre boutique, claire et maîtrisée.</h1>
          <p>
            Enregistrez vos ventes en quelques secondes, suivez vos stocks et l'évolution des prix fournisseurs, et
            posez vos questions simplement en français.
          </p>

          <div className="auth-features">
            <div className="auth-feature-item">
              <div className="auth-feature-icon"><IconSparkles size={18} /></div>
              <span>Assistant IA gratuit qui propose avant d'enregistrer</span>
            </div>
            <div className="auth-feature-item">
              <div className="auth-feature-icon"><IconPackage size={18} /></div>
              <span>Stocks entiers (sacs, cartons) et décimaux (kg, litres)</span>
            </div>
            <div className="auth-feature-item">
              <div className="auth-feature-icon"><IconChart size={18} /></div>
              <span>Marges nettes réelles et historique des prix d'achat</span>
            </div>
          </div>
        </div>

        <div className="auth-hero-footer">
          Pensé pour les commerçants de Garoua, Maroua, Ngaoundéré et au-delà.
        </div>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <div className="sahel-stripe" />
          <div className="auth-card-body">
            <div className="brand-mark" style={{ marginBottom: '1rem' }}>
              <SahelLogo size={30} />
              <span>SahelMarket AI</span>
            </div>
            <h2>{mode === 'login' ? 'Bon retour' : 'Créer votre compte'}</h2>
            <p style={{ marginTop: '0.3rem', fontSize: '0.9rem' }}>
              {mode === 'login'
                ? 'Connectez-vous pour accéder à votre commerce.'
                : 'Ouvrez votre espace commerçant en moins d’une minute.'}
            </p>

            {!isSupabaseConfigured && (
              <div className="banner banner-warning" style={{ marginTop: '1rem' }}>
                Configurez <code>VITE_SUPABASE_URL</code> et <code>VITE_SUPABASE_ANON_KEY</code> dans <code>.env</code>.
              </div>
            )}

            <form onSubmit={handleSubmit} className="auth-form">
              {mode === 'signup' && (
                <div className="field">
                  <label htmlFor="auth-fullname">Nom complet</label>
                  <input
                    id="auth-fullname"
                    type="text"
                    placeholder="Ex. Aminatou Bello"
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                  />
                </div>
              )}

              <div className="field">
                <label htmlFor="auth-email">Adresse e-mail</label>
                <input
                  id="auth-email"
                  type="email"
                  placeholder="nom@exemple.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="auth-password">Mot de passe</label>
                <input
                  id="auth-password"
                  type="password"
                  placeholder="••••••••"
                  minLength={6}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
              </div>

              {error && <div className="banner banner-error">{error}</div>}
              {info && <div className="banner banner-success">{info}</div>}

              <button type="submit" className="btn-primary" style={{ marginTop: '0.3rem' }} disabled={loading}>
                {loading && <span className="spinner light" />}
                {loading ? 'Patientez…' : mode === 'login' ? 'Se connecter' : 'Créer mon compte'}
              </button>
            </form>

            <div style={{ textAlign: 'center', marginTop: '1.15rem' }}>
              <button
                type="button"
                className="btn-link"
                onClick={() => {
                  setMode(mode === 'login' ? 'signup' : 'login')
                  setError('')
                  setInfo('')
                }}
              >
                {mode === 'login' ? 'Nouveau ici ? Créer un compte' : 'J’ai déjà un compte · Se connecter'}
              </button>
            </div>
          </div>
        </div>
      </section>
    </main>
  )
}
