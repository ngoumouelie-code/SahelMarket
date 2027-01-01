import type { ExpenseCategory, MovementType } from '../types/api'

export function formatXAF(amount: number | string | null | undefined, currency = 'XAF'): string {
  const num = Number(amount ?? 0)
  const rounded = Number.isFinite(num) ? Math.round(num) : 0
  return `${rounded.toLocaleString('fr-FR')} ${currency}`
}

export function formatNumber(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0)
  return Number.isFinite(num) ? num.toLocaleString('fr-FR') : '0'
}

export function formatQty(value: number | string | null | undefined): string {
  const num = Number(value ?? 0)
  if (!Number.isFinite(num)) return '0'
  if (Number.isInteger(num)) return num.toLocaleString('fr-FR')
  return num.toLocaleString('fr-FR', { maximumFractionDigits: 3 })
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('fr-FR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatShortDate(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })
}

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  transport: 'Transport',
  rent: 'Loyer',
  electricity: 'Électricité',
  labor: "Main-d'œuvre",
  other: 'Autre',
}

export const MOVEMENT_TYPE_LABELS: Record<MovementType, string> = {
  initial: 'Stock initial',
  purchase: 'Entrée stock',
  sale: 'Vente',
  adjustment: 'Correction',
  loss: 'Perte',
  return: 'Retour client',
  reversal: 'Extourne',
}

export const PRICE_REASON_LABELS: Record<string, string> = {
  initial: 'Prix initial',
  manual_update: 'Modification manuelle',
  restock: 'Réapprovisionnement',
  ai_restock: 'Réappro via IA',
}

export const AI_INTENT_LABELS: Record<string, string> = {
  sale: 'Vente',
  expense: 'Dépense',
  stock_entry: 'Entrée de stock',
  stock_adjustment: 'Correction de stock',
  query: 'Question',
  unknown: 'Non reconnu',
}

export const AI_STATUS_LABELS: Record<string, string> = {
  pending: 'En attente',
  confirmed: 'Confirmée',
  cancelled: 'Annulée',
  expired: 'Expirée',
  answered: 'Répondue',
  failed: 'Échec',
}

export const PERIOD_LABELS: Record<string, string> = {
  today: "Aujourd'hui",
  week: 'Cette semaine',
  month: 'Ce mois',
  custom: 'Personnalisée',
}

export function getGreeting(): string {
  const hour = new Date().getHours()
  if (hour < 12) return 'Bonjour'
  if (hour < 18) return 'Bon après-midi'
  return 'Bonsoir'
}
