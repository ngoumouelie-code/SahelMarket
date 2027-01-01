import { useEffect, type ReactNode } from 'react'
import { IconX } from './Icons'

interface ModalProps {
  open: boolean
  title: string
  subtitle?: string
  wide?: boolean
  drawer?: boolean
  onClose: () => void
  children: ReactNode
}

export function Modal({ open, title, subtitle, wide, drawer, onClose, children }: ModalProps) {
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className={`overlay ${drawer ? 'drawer-overlay' : ''}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className={drawer ? 'drawer' : `modal ${wide ? 'wide' : ''}`}>
        <div className="modal-header">
          <div>
            <h3>{title}</h3>
            {subtitle && <p className="card-subtitle">{subtitle}</p>}
          </div>
          <button type="button" className="btn-ghost btn-icon" onClick={onClose} aria-label="Fermer">
            <IconX size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
