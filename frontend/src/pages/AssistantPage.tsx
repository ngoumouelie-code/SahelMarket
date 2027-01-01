import { useEffect, useRef, useState, type FormEvent } from 'react'
import { IconAlert, IconCheck, IconHistory, IconMic, IconSend, IconSparkles, IconX } from '../components/Icons'
import { useToast } from '../components/Toast'
import { apiFetch } from '../lib/api'
import {
  AI_INTENT_LABELS,
  AI_STATUS_LABELS,
  EXPENSE_CATEGORY_LABELS,
  formatDateTime,
  formatQty,
  formatXAF,
} from '../lib/format'
import type { AIHistoryItem, AIInterpretResponse, Business, Product } from '../types/api'

interface AssistantPageProps {
  business: Business
  products: Product[]
  refreshKey: number
  onDataChanged: () => void
}

const SUGGESTIONS = [
  'Quel est l’état du stock ?',
  'Combien ai-je vendu aujourd’hui ?',
  'Quels produits sont presque épuisés ?',
  'Quel produit ai-je le plus vendu ?',
  'J’ai dépensé 5 000 francs pour le transport',
  'J’ai vendu 2 sacs de riz',
  'J’ai reçu 10 cartons d’huile à 10 000',
]

interface SpeechRecognitionEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>
}

interface SpeechRecognitionLike {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  start: () => void
  stop: () => void
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike

function getSpeechRecognition(): SpeechRecognitionConstructor | null {
  const speechWindow = window as Window & {
    SpeechRecognition?: SpeechRecognitionConstructor
    webkitSpeechRecognition?: SpeechRecognitionConstructor
  }
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition ?? null
}

function providerLabel(provider: string | null): string {
  if (!provider) return 'IA'
  if (provider === 'local_parser') return 'Local · 0 FCFA'
  if (provider === 'primary_llm') return 'Gemini Flash'
  if (provider === 'fallback_llm') return 'Groq'
  return provider
}

export function AssistantPage({ business, products, refreshKey, onDataChanged }: AssistantPageProps) {
  const { notify } = useToast()
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<AIInterpretResponse | null>(null)
  const [history, setHistory] = useState<AIHistoryItem[]>([])
  const [useMentionedPrice, setUseMentionedPrice] = useState(false)
  const [selectedProducts, setSelectedProducts] = useState<Record<number, string>>({})
  const [overrideQuantities, setOverrideQuantities] = useState<Record<number, string>>({})
  const [isListening, setIsListening] = useState(false)
  const [voiceSupported, setVoiceSupported] = useState(false)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)

  function loadHistory() {
    apiFetch<AIHistoryItem[]>(`/api/v1/ai/history?business_id=${business.id}&limit=15`)
      .then(setHistory)
      .catch(() => {})
  }

  useEffect(() => {
    loadHistory()
    setVoiceSupported(Boolean(getSpeechRecognition()))
    return () => recognitionRef.current?.stop()
  }, [business.id, refreshKey])

  function toggleVoice() {
    if (isListening) {
      recognitionRef.current?.stop()
      return
    }
    const SpeechRecognition = getSpeechRecognition()
    if (!SpeechRecognition) {
      setError('La saisie vocale n’est pas disponible dans ce navigateur. Utilisez Chrome ou Edge, ou saisissez votre demande au clavier.')
      return
    }
    setError('')
    const recognition = new SpeechRecognition()
    recognition.lang = 'fr-FR'
    recognition.interimResults = false
    recognition.maxAlternatives = 1
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim()
      if (transcript) setMessage((current) => current ? `${current} ${transcript}` : transcript)
    }
    recognition.onerror = () => {
      setIsListening(false)
      setError('La commande vocale n’a pas pu être captée. Vérifiez l’autorisation du microphone et réessayez.')
    }
    recognition.onend = () => {
      setIsListening(false)
      recognitionRef.current = null
    }
    recognitionRef.current = recognition
    setIsListening(true)
    recognition.start()
  }

  async function runInterpret(textToAnalyze: string) {
    const cleaned = textToAnalyze.trim()
    if (!cleaned) return
    setError('')
    setResult(null)
    setUseMentionedPrice(false)
    setSelectedProducts({})
    setOverrideQuantities({})
    setLoading(true)
    try {
      const response = await apiFetch<AIInterpretResponse>('/api/v1/ai/interpret', {
        method: 'POST',
        body: JSON.stringify({ business_id: business.id, message: cleaned }),
      })
      setResult(response)
      if (response.proposal?.items) {
        const nextProducts: Record<number, string> = {}
        const nextQty: Record<number, string> = {}
        response.proposal.items.forEach((item, idx) => {
          if (item.product_id) nextProducts[idx] = item.product_id
          if (item.quantity !== null && item.quantity !== undefined) nextQty[idx] = String(item.quantity)
        })
        setSelectedProducts(nextProducts)
        setOverrideQuantities(nextQty)
      }
      loadHistory()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void runInterpret(message)
  }

  async function handleConfirm() {
    if (!result?.proposal) return
    setError('')
    setConfirming(true)
    try {
      const proposal = result.proposal
      const body: Record<string, unknown> = {
        interaction_id: result.interaction_id,
        use_mentioned_price: useMentionedPrice,
      }

      if (proposal.type === 'sale' || proposal.type === 'stock_entry' || proposal.type === 'stock_adjustment') {
        const overrides = proposal.items.map((item, idx) => {
          const chosenId = selectedProducts[idx] || item.product_id
          const chosenQty = Number(overrideQuantities[idx] ?? item.quantity)
          if (!chosenId) {
            throw new Error(`Choisissez le produit pour la ligne ${idx + 1}.`)
          }
          if (!Number.isFinite(chosenQty) || chosenQty <= 0) {
            throw new Error(`Quantité invalide pour la ligne ${idx + 1}.`)
          }
          const entry: Record<string, unknown> = {
            product_id: chosenId,
            quantity: chosenQty,
          }
          if (proposal.type === 'sale' && useMentionedPrice && item.mentioned_unit_price !== null) {
            entry.unit_sale_price = item.mentioned_unit_price
          }
          if (proposal.type === 'stock_entry' && item.mentioned_unit_price !== null) {
            entry.unit_cost = item.mentioned_unit_price
          }
          return entry
        })
        body.items_override = overrides
      }

      await apiFetch('/api/v1/ai/confirm', {
        method: 'POST',
        body: JSON.stringify(body),
      })
      notify('Opération confirmée et enregistrée !', 'success')
      setResult(null)
      setMessage('')
      onDataChanged()
      loadHistory()
    } catch (err) {
      setError((err as Error).message)
      notify((err as Error).message, 'error')
    } finally {
      setConfirming(false)
    }
  }

  async function handleCancel() {
    if (!result) return
    setError('')
    try {
      await apiFetch(`/api/v1/ai/${result.interaction_id}/cancel`, { method: 'POST' })
      notify('Proposition annulée.', 'info')
      setResult(null)
      loadHistory()
    } catch (err) {
      setResult(null)
      setError((err as Error).message)
    }
  }

  const proposal = result?.proposal
  const hasPriceMismatch = Boolean(
    proposal?.type === 'sale' &&
      proposal.items.some(
        (item) =>
          item.mentioned_unit_price !== null &&
          item.catalog_unit_price !== null &&
          item.mentioned_unit_price !== item.catalog_unit_price
      )
  )

  return (
    <div className="animate-fade-up">
      <div className="page-header">
        <div>
          <span className="eyebrow gold">
            <IconSparkles size={14} /> Assistant IA hybride
          </span>
          <h1>Parlez naturellement à votre boutique</h1>
          <p>Saisissez une vente, une dépense, un réapprovisionnement ou posez une question. Rien n’est enregistré sans votre validation.</p>
        </div>
      </div>

      <div className="ai-layout">
        <div>
          <section className="ai-hero-card">
            <div className="sahel-stripe" style={{ borderRadius: 999, marginBottom: '1rem', opacity: 0.9 }} />
            <span className="eyebrow" style={{ color: '#F2B84B' }}>
              Saisie rapide en français
            </span>
            <h2>Que s’est-il passé aujourd’hui ?</h2>
            <p>Ex. : « J’ai vendu 3 sacs de riz et 1 carton d’huile » ou « Comment a évolué le prix d’achat du riz ? »</p>

            <form onSubmit={handleSubmit} className="ai-composer">
              <textarea
                placeholder="Écrivez votre opération ou votre question ici…"
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                required
              />
              <div className="ai-composer-footer">
                <span className="ai-composer-hint">Parseur local gratuit + Gemini Flash / Groq en secours</span>
                <div className="ai-composer-actions">
                <button
                  type="button"
                  className={`voice-button ${isListening ? 'is-listening' : ''}`}
                  onClick={toggleVoice}
                  disabled={loading}
                  title={voiceSupported ? 'Parler à l’assistant' : 'Saisie vocale disponible avec Chrome ou Edge'}
                  aria-label={isListening ? 'Arrêter la saisie vocale' : 'Démarrer la saisie vocale'}
                >
                  <IconMic size={17} /> {isListening ? 'Écoute…' : 'Parler'}
                </button>
                <button type="submit" className="btn-gold" disabled={loading}>
                  {loading ? <span className="spinner" /> : <IconSend size={17} />}
                  {loading ? 'Analyse…' : 'Analyser'}
                </button>
                </div>
              </div>
            </form>

            <div className="chip-grid">
              {SUGGESTIONS.map((text) => (
                <button
                  key={text}
                  type="button"
                  className="suggestion-chip"
                  disabled={loading}
                  onClick={() => {
                    setMessage(text)
                    void runInterpret(text)
                  }}
                >
                  {text}
                </button>
              ))}
            </div>
          </section>

          {error && (
            <div className="banner banner-error" style={{ marginTop: '1rem' }}>
              <IconAlert size={18} />
              <span>{error}</span>
            </div>
          )}

          {/* Direct SQL-backed answer */}
          {result?.mode === 'answer' && result.answer && (
            <div className="ai-result-card ai-answer-bubble">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span className="badge badge-oasis">
                  <IconSparkles size={13} /> Réponse calculée depuis vos données
                </span>
                <span className="badge badge-neutral">
                  {providerLabel(result.provider)} · {result.latency_ms} ms
                </span>
              </div>
              <p>{result.answer}</p>
            </div>
          )}

          {/* Unknown */}
          {result?.mode === 'unknown' && (
            <div className="ai-result-card banner banner-warning">
              <IconAlert size={18} />
              <span>
                {result.proposal?.warnings?.[0] ??
                  'Je n’ai pas compris votre demande. Essayez une phrase plus courte avec la quantité et le produit.'}
              </span>
            </div>
          )}

          {/* Confirmation proposal */}
          {result?.mode === 'proposal' && proposal && (
            <section className="ai-result-card card" style={{ borderColor: 'var(--brand-border)', borderWidth: 1.5 }}>
              <div className="card-header">
                <div>
                  <span className="badge badge-gold">
                    {AI_INTENT_LABELS[proposal.type] ?? proposal.type} · À confirmer
                  </span>
                  <h3 className="card-title" style={{ marginTop: '0.45rem' }}>
                    Vérifiez avant d’enregistrer
                  </h3>
                </div>
                <span className="badge badge-neutral">
                  {providerLabel(result.provider)} · {result.latency_ms} ms
                </span>
              </div>

              {proposal.warnings.length > 0 && (
                <div className="list-stack" style={{ marginBottom: '0.9rem' }}>
                  {proposal.warnings.map((w, idx) => (
                    <div key={idx} className="banner banner-warning">
                      <IconAlert size={16} />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {proposal.type === 'expense' && (
                <div className="proposal-item-box">
                  <div className="proposal-item-top">
                    <strong>Dépense : {proposal.category ? EXPENSE_CATEGORY_LABELS[proposal.category] : 'Autre'}</strong>
                    <strong className="tabular" style={{ fontSize: '1.15rem', color: 'var(--clay)' }}>
                      {formatXAF(proposal.amount)}
                    </strong>
                  </div>
                  {proposal.note && <span style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>{proposal.note}</span>}
                </div>
              )}

              {(proposal.type === 'sale' || proposal.type === 'stock_entry' || proposal.type === 'stock_adjustment') && (
                <div className="list-stack">
                  {proposal.items.map((item, idx) => {
                    const needsChoice = item.match_status !== 'matched'
                    const candidateOptions =
                      item.candidates.length > 0
                        ? item.candidates.map((c) => ({ id: c.id, label: `${c.name} (${c.unit})` }))
                        : products.map((p) => ({ id: p.id, label: `${p.name} (${p.unit})` }))

                    return (
                      <div key={idx} className="proposal-item-box">
                        <div className="proposal-item-top">
                          <strong>{item.product_name ?? 'Produit à préciser'}</strong>
                          <span
                            className={`badge ${
                              item.match_status === 'matched'
                                ? 'badge-oasis'
                                : item.match_status === 'ambiguous'
                                ? 'badge-gold'
                                : 'badge-clay'
                            }`}
                          >
                            {item.match_status === 'matched'
                              ? 'Produit trouvé'
                              : item.match_status === 'ambiguous'
                              ? 'À préciser'
                              : 'Introuvable'}
                          </span>
                        </div>

                        <div className="form-grid-2">
                          <div className="field">
                            <label>Produit {needsChoice ? '(obligatoire)' : ''}</label>
                            <select
                              value={selectedProducts[idx] ?? item.product_id ?? ''}
                              onChange={(event) =>
                                setSelectedProducts((prev) => ({ ...prev, [idx]: event.target.value }))
                              }
                            >
                              <option value="">Choisir dans le catalogue…</option>
                              {candidateOptions.map((opt) => (
                                <option key={opt.id} value={opt.id}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="field">
                            <label>
                              Quantité {item.unit ? `(${item.unit})` : ''}
                            </label>
                            <input
                              type="number"
                              min={item.allow_decimal_quantity ? '0.001' : '1'}
                              step={item.allow_decimal_quantity ? '0.001' : '1'}
                              value={overrideQuantities[idx] ?? ''}
                              onChange={(event) =>
                                setOverrideQuantities((prev) => ({ ...prev, [idx]: event.target.value }))
                              }
                            />
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                          {item.available_stock !== null && (
                            <span>Stock dispo : <strong>{formatQty(item.available_stock)} {item.unit}</strong></span>
                          )}
                          {item.catalog_unit_price !== null && (
                            <span>Prix catalogue : <strong className="tabular">{formatXAF(item.catalog_unit_price)}</strong></span>
                          )}
                          {item.mentioned_unit_price !== null && (
                            <span>Prix mentionné : <strong className="tabular">{formatXAF(item.mentioned_unit_price)}</strong></span>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {hasPriceMismatch && (
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.6rem',
                    marginTop: '0.9rem',
                    fontSize: '0.86rem',
                    cursor: 'pointer',
                    color: 'var(--ink)',
                  }}
                >
                  <input
                    type="checkbox"
                    style={{ width: 18, height: 18 }}
                    checked={useMentionedPrice}
                    onChange={(event) => setUseMentionedPrice(event.target.checked)}
                  />
                  Appliquer le prix mentionné dans ma phrase (prix négocié) plutôt que le prix catalogue
                </label>
              )}

              {proposal.estimated_total !== null && proposal.type !== 'expense' && (
                <div className="proposal-summary-bar">
                  <span style={{ fontWeight: 600, color: 'var(--brand)' }}>Total estimé (catalogue)</span>
                  <strong className="tabular">{formatXAF(proposal.estimated_total)}</strong>
                </div>
              )}

              <div style={{ display: 'flex', gap: '0.7rem', marginTop: '1.15rem', flexWrap: 'wrap' }}>
                <button type="button" className="btn-primary" onClick={() => void handleConfirm()} disabled={confirming}>
                  {confirming ? <span className="spinner light" /> : <IconCheck size={17} />}
                  {confirming ? 'Enregistrement…' : 'Confirmer et enregistrer'}
                </button>
                <button type="button" className="btn-secondary" onClick={() => void handleCancel()} disabled={confirming}>
                  <IconX size={17} /> Annuler
                </button>
              </div>
            </section>
          )}
        </div>

        {/* History Sidebar */}
        <aside className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <IconHistory size={18} /> Dernières interactions
              </h3>
              <p className="card-subtitle">Historique de l’assistant IA</p>
            </div>
          </div>

          {history.length === 0 ? (
            <p style={{ fontSize: '0.86rem', color: 'var(--ink-muted)' }}>
              Vos analyses et questions récentes s’afficheront ici.
            </p>
          ) : (
            <div className="list-stack">
              {history.slice(0, 8).map((item) => (
                <div key={item.id} className="list-row" style={{ alignItems: 'flex-start' }}>
                  <div className="list-row-main">
                    <strong style={{ whiteSpace: 'normal', fontSize: '0.84rem' }}>{item.input_text}</strong>
                    <span style={{ marginTop: '0.2rem' }}>
                      {formatDateTime(item.created_at)} · {providerLabel(item.provider)}
                    </span>
                  </div>
                  <div className="list-row-end">
                    <span
                      className={`badge ${
                        item.status === 'confirmed' || item.status === 'answered'
                          ? 'badge-oasis'
                          : item.status === 'pending'
                          ? 'badge-gold'
                          : 'badge-neutral'
                      }`}
                    >
                      {AI_STATUS_LABELS[item.status] ?? item.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
