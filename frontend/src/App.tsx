import { useCallback, useEffect, useMemo, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import {
  IconChart,
  IconHome,
  IconLogout,
  IconPackage,
  IconSettings,
  IconSparkles,
  IconSwap,
  SahelLogo,
} from './components/Icons'
import { ToastProvider } from './components/Toast'
import { apiFetch } from './lib/api'
import { supabase } from './lib/supabase'
import { AssistantPage } from './pages/AssistantPage'
import { AuthPage } from './pages/AuthPage'
import { BusinessSetupPage } from './pages/BusinessSetupPage'
import { DashboardPage } from './pages/DashboardPage'
import { OperationsPage } from './pages/OperationsPage'
import { ProductsPage } from './pages/ProductsPage'
import { ReportsPage } from './pages/ReportsPage'
import { SettingsModal } from './pages/SettingsModal'
import type { Business, Product, Profile } from './types/api'

type PageKey = 'dashboard' | 'assistant' | 'products' | 'operations' | 'reports'

const navigation: Array<{ key: PageKey; label: string; icon: typeof IconHome; accent?: boolean }> = [
  { key: 'dashboard', label: 'Tableau de bord', icon: IconHome },
  { key: 'assistant', label: 'Assistant IA', icon: IconSparkles, accent: true },
  { key: 'products', label: 'Produits & stock', icon: IconPackage },
  { key: 'operations', label: 'Opérations', icon: IconSwap },
  { key: 'reports', label: 'Rapports', icon: IconChart },
]

function LoadingScreen({ label = 'Préparation de votre espace…' }: { label?: string }) {
  return (
    <main className="loading-screen">
      <SahelLogo size={42} />
      <span className="spinner" aria-hidden="true" />
      <p>{label}</p>
    </main>
  )
}

function getFirstName(profile: Profile | null, user: User): string {
  const name = profile?.full_name || String(user.user_metadata?.full_name ?? '')
  return name.trim().split(/\s+/)[0] || 'Commerçant'
}

function AppContent() {
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [business, setBusiness] = useState<Business | null>(null)
  const [products, setProducts] = useState<Product[]>([])
  const [page, setPage] = useState<PageKey>('dashboard')
  const [subTab, setSubTab] = useState<string | undefined>()
  const [refreshKey, setRefreshKey] = useState(0)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [authLoading, setAuthLoading] = useState(true)
  const [workspaceLoading, setWorkspaceLoading] = useState(false)
  const [workspaceError, setWorkspaceError] = useState('')

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false)
      return
    }

    let mounted = true
    void supabase.auth.getUser().then(({ data }) => {
      if (mounted) {
        setUser(data.user)
        setAuthLoading(false)
      }
    })

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return
      setUser(session?.user ?? null)
      if (!session) {
        setProfile(null)
        setBusiness(null)
        setProducts([])
        setPage('dashboard')
      }
      setAuthLoading(false)
    })

    return () => {
      mounted = false
      listener.subscription.unsubscribe()
    }
  }, [])

  const loadWorkspace = useCallback(async (currentUser: User, keepPage = true) => {
    setWorkspaceLoading(true)
    setWorkspaceError('')
    try {
      const [profileData, businesses] = await Promise.all([
        apiFetch<Profile>('/api/v1/profile'),
        apiFetch<Business[]>('/api/v1/businesses'),
      ])
      const currentBusiness = businesses[0] ?? null
      setProfile(profileData)
      setBusiness(currentBusiness)
      if (currentBusiness) {
        const productData = await apiFetch<Product[]>(
          `/api/v1/products?business_id=${encodeURIComponent(currentBusiness.id)}`,
        )
        setProducts(productData)
        if (!keepPage) setPage('dashboard')
      } else {
        setProducts([])
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Impossible de charger votre espace.'
      setWorkspaceError(message)
      if (message.toLowerCase().includes('session') || message.toLowerCase().includes('jeton')) {
        setUser(null)
      }
    } finally {
      void currentUser
      setWorkspaceLoading(false)
    }
  }, [])

  useEffect(() => {
    if (user) void loadWorkspace(user)
  }, [user, loadWorkspace])

  const signOut = useCallback(async () => {
    await supabase?.auth.signOut()
  }, [])

  const refreshWorkspace = useCallback(() => {
    setRefreshKey((current) => current + 1)
    if (user) void loadWorkspace(user)
  }, [loadWorkspace, user])

  const navigate = useCallback((nextPage: PageKey, nextSubTab?: string) => {
    setPage(nextPage)
    setSubTab(nextSubTab)
    setMobileNavOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  const currentPage = useMemo(() => {
    if (!business) return null
    if (page === 'assistant') return <AssistantPage business={business} products={products} refreshKey={refreshKey} onDataChanged={refreshWorkspace} />
    if (page === 'products') return <ProductsPage business={business} products={products} initialFilter={subTab} refreshKey={refreshKey} onDataChanged={refreshWorkspace} />
    if (page === 'operations') return <OperationsPage business={business} products={products} initialTab={subTab} onDataChanged={refreshWorkspace} />
    if (page === 'reports') return <ReportsPage business={business} refreshKey={refreshKey} onDataChanged={refreshWorkspace} />
    return <DashboardPage business={business} firstName={getFirstName(profile, user!)} refreshKey={refreshKey} onNavigate={navigate} />
  }, [business, navigate, page, products, profile, refreshKey, refreshWorkspace, subTab, user])

  if (authLoading) return <LoadingScreen label="Connexion à SahelMarket…" />
  if (!user) return <AuthPage onLoggedIn={setUser} />
  if (workspaceLoading && !business) return <LoadingScreen />

  if (!business) {
    return (
      <>
        {workspaceError && <div className="startup-error banner banner-error">{workspaceError}</div>}
        <BusinessSetupPage onCreated={(created) => { setBusiness(created); setWorkspaceError(''); void loadWorkspace(user) }} onSignOut={() => void signOut()} />
      </>
    )
  }

  const initials = getFirstName(profile, user).slice(0, 2).toUpperCase()

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNavOpen ? 'mobile-open' : ''}`} aria-label="Navigation principale">
        <div className="sidebar-brand">
          <div className="brand-mark"><SahelLogo size={30} /><span>SahelMarket AI</span></div>
          <div className="sidebar-shop"><strong>{business.name}</strong><span>Commerce · {business.currency}</span></div>
        </div>
        <nav className="sidebar-nav">
          {navigation.map(({ key, label, icon: Icon, accent }) => (
            <button key={key} type="button" className={`nav-item ${page === key ? 'active' : ''} ${accent ? 'ai-nav' : ''}`} onClick={() => navigate(key)}>
              <Icon size={18} /><span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <button type="button" className="nav-item" onClick={() => { setSettingsOpen(true); setMobileNavOpen(false) }}><IconSettings size={18} /><span>Paramètres</span></button>
          <div className="user-chip">
            <div className="user-avatar" aria-hidden="true">{initials}</div>
            <div className="user-chip-text"><strong>{getFirstName(profile, user)}</strong><span>{user.email}</span></div>
            <button type="button" className="icon-button" aria-label="Se déconnecter" title="Se déconnecter" onClick={() => void signOut()}><IconLogout size={16} /></button>
          </div>
        </div>
      </aside>

      {mobileNavOpen && <button type="button" className="mobile-nav-backdrop" aria-label="Fermer le menu" onClick={() => setMobileNavOpen(false)} />}
      <main className="app-main">
        <header className="mobile-topbar">
          <div className="brand-mark"><SahelLogo size={28} /><span>SahelMarket</span></div>
          <button type="button" className="icon-button mobile-menu-button" aria-label="Ouvrir le menu" onClick={() => setMobileNavOpen(true)}><span aria-hidden="true">☰</span></button>
        </header>
        {workspaceError && <div className="page-container" style={{ paddingBottom: 0 }}><div className="banner banner-error">{workspaceError}</div></div>}
        <div className="page-container">{currentPage}</div>
      </main>
      <SettingsModal open={settingsOpen} business={business} profile={profile} onClose={() => setSettingsOpen(false)} onBusinessSaved={setBusiness} onProfileSaved={setProfile} />
    </div>
  )
}

export function App() {
  return <ToastProvider><AppContent /></ToastProvider>
}
