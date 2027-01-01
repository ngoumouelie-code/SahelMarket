import { useEffect, useState, type FormEvent } from 'react'
import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'
import { apiFetch } from '../lib/api'
import type { Business, Profile } from '../types/api'

interface SettingsModalProps {
  open: boolean
  business: Business
  profile: Profile | null
  onClose: () => void
  onBusinessSaved: (business: Business) => void
  onProfileSaved: (profile: Profile) => void
}

export function SettingsModal({
  open,
  business,
  profile,
  onClose,
  onBusinessSaved,
  onProfileSaved,
}: SettingsModalProps) {
  const { notify } = useToast()
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [bizName, setBizName] = useState(business.name)
  const [timezone, setTimezone] = useState(business.timezone)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setFullName(profile?.full_name ?? '')
    setPhone(profile?.phone ?? '')
    setBizName(business.name)
    setTimezone(business.timezone)
  }, [open, profile, business])

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    try {
      const [savedProfile, savedBiz] = await Promise.all([
        apiFetch<Profile>('/api/v1/profile', {
          method: 'PATCH',
          body: JSON.stringify({ full_name: fullName.trim() || null, phone: phone.trim() || null }),
        }),
        apiFetch<Business>(`/api/v1/businesses/${business.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: bizName.trim(), timezone }),
        }),
      ])
      onProfileSaved(savedProfile)
      onBusinessSaved(savedBiz)
      notify('Paramètres enregistrés.', 'success')
      onClose()
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} title="Paramètres" subtitle="Profil commerçant et informations de la boutique" onClose={onClose}>
      <form onSubmit={handleSave}>
        <div className="modal-body">
          <div className="form-grid-2">
            <div className="field">
              <label>Nom complet</label>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Ex. Aminatou Bello" />
            </div>
            <div className="field">
              <label>Téléphone</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Ex. +237 6XX XXX XXX" />
            </div>
            <div className="field">
              <label>Nom du commerce</label>
              <input required value={bizName} onChange={(e) => setBizName(e.target.value)} />
            </div>
            <div className="field">
              <label>Fuseau horaire</label>
              <select value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                <option value="Africa/Douala">Africa/Douala (UTC+1)</option>
                <option value="Africa/Ndjamena">Africa/Ndjamena (UTC+1)</option>
                <option value="Africa/Lagos">Africa/Lagos (UTC+1)</option>
              </select>
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving && <span className="spinner light" />}
            Enregistrer
          </button>
        </div>
      </form>
    </Modal>
  )
}
