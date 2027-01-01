import { supabase } from './supabase'

const apiUrl = ((import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:8000').replace(/\/$/, '')

async function getAccessToken(): Promise<string> {
  if (!supabase) throw new Error('Supabase n’est pas configuré.')
  const { data } = await supabase.auth.getSession()
  if (!data.session) throw new Error('Session utilisateur expirée. Reconnectez-vous.')
  return data.session.access_token
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await getAccessToken()
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers ?? {}),
    },
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { detail?: string | Array<{ msg?: string }> } | null
    if (typeof body?.detail === 'string') {
      throw new Error(body.detail)
    }
    if (Array.isArray(body?.detail) && body.detail[0]?.msg) {
      throw new Error(body.detail[0].msg.replace(/^Value error,\s*/i, ''))
    }
    throw new Error(`Erreur API (${response.status})`)
  }
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T)
}

export async function downloadExportFile(path: string, filename: string): Promise<void> {
  const token = await getAccessToken()
  const response = await fetch(`${apiUrl}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!response.ok) {
    throw new Error(`Impossible de télécharger l'export (${response.status})`)
  }
  const blob = await response.blob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export function makeIdempotencyKey(prefix: string): string {
  const rand = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`
  return `${prefix}-${rand}`
}
