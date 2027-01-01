import { useState, type FormEvent } from 'react'
import { SahelLogo } from '../components/Icons'
import { apiFetch } from '../lib/api'
import type { Business } from '../types/api'

interface BusinessSetupPageProps {
  onCreated: (business: Business) => void
  onSignOut: () => void
}

export function BusinessSetupPage({ onCreated, onSignOut }: BusinessSetupPageProps) {
  const [name, setName] = useState('')
  const [timezone, setTimezone] = useState('Africa/Douala')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setSaving(true)
    try {
      const created = await apiFetch<Business>('/api/v1/businesses', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), timezone }),
      })
      onCreated(created)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="loading-screen" style={{ padding: '1.5rem' }}>
      <div className="auth-card" style={{ width: 'min(480px, 100%)' }}>
        <div className="sahel-stripe" />
        <div className="auth-card-body">
          <div className="brand-mark" style={{ marginBottom: '1rem' }}>
            <SahelLogo size={34} />
            <span>SahelMarket AI</span>
          </div>
          <span className="eyebrow gold">Première étape</span>
          <h2 style={{ marginTop: '0.35rem' }}>Créez votre boutique</h2>
          <p style={{ marginTop: '0.35rem', fontSize: '0.92rem' }}>
            Vos produits, ventes, dépenses et historiques de prix seront associés à ce commerce (devise : FCFA / XAF).
          </p>

          <form onSubmit={submit} className="auth-form">
            <div className="field">
              <label htmlFor="biz-name">Nom du commerce</label>
              <input
                id="biz-name"
                type="text"
                placeholder="Ex. Boutique Étoile du Nord"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="biz-tz">Fuseau horaire</label>
              <select id="biz-tz" value={timezone} onChange={(event) => setTimezone(event.target.value)}>
                <option value="Africa/Douala">Africa/Douala (Cameroun, UTC+1)</option>
                <option value="Africa/Ndjamena">Africa/Ndjamena (UTC+1)</option>
                <option value="Africa/Lagos">Africa/Lagos (UTC+1)</option>
              </select>
            </div>

            {error && <div className="banner banner-error">{error}</div>}

            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <span className="spinner light" />}
              {saving ? 'Création…' : 'Ouvrir mon tableau de bord'}
            </button>
          </form>

          <div style={{ textAlign: 'center', marginTop: '1rem' }}>
            <button type="button" className="btn-link" onClick={onSignOut}>
              Se déconnecter
            </button>
          </div>
        </div>
      </div>
    </main>
  )
}
