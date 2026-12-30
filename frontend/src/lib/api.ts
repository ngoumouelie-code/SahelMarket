import { supabase } from './supabase'

const apiUrl = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:8000'

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (!supabase) throw new Error('Supabase n’est pas configuré.')
  const { data } = await supabase.auth.getSession()
  if (!data.session) throw new Error('Session utilisateur absente.')
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}`, ...(options.headers ?? {}) },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { detail?: string } | null
    throw new Error(body?.detail ?? `Erreur API (${response.status})`)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

