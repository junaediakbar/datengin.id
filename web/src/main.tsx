import { lazy, StrictMode, Suspense, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes, useLocation } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './index.css'
import { Contact, FAQ, Home, Legal, Pricing, Templates } from './pages/public'
import { Invoice, Join, Login, NewSpace, Orders, Profile, Register, SpaceList } from './pages/client'
import { Loading, PublicLayout } from './ui'

// Heavy areas load on demand so the public pages stay light (WEB-01).
const SpacePage = lazy(() => import('./pages/space').then((m) => ({ default: m.SpacePage })))
const AdminLogin = lazy(() => import('./pages/admin').then((m) => ({ default: m.AdminLogin })))
const AdminPage = lazy(() => import('./pages/admin').then((m) => ({ default: m.AdminPage })))
const Checkin = lazy(() => import('./pages/checkin').then((m) => ({ default: m.Checkin })))

const qc = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } })

// BrowserRouter keeps the old scroll offset, so a CTA at the bottom of one page would land at the bottom of the next.
function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <ScrollToTop />
        <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/template" element={<Templates />} />
          <Route path="/harga" element={<Pricing />} />
          <Route path="/faq" element={<FAQ />} />
          <Route path="/kontak" element={<Contact />} />
          <Route path="/legal/:slug" element={<Legal />} />
          <Route path="/masuk" element={<Login />} />
          <Route path="/daftar" element={<Register />} />
          <Route path="/app" element={<SpaceList />} />
          <Route path="/app/baru" element={<NewSpace />} />
          <Route path="/app/profil" element={<Profile />} />
          <Route path="/app/pesanan" element={<Orders />} />
          <Route path="/app/pesanan/:id" element={<Invoice />} />
          <Route path="/app/join/:token" element={<Join />} />
          <Route path="/app/s/:id/:tab?" element={<SpacePage />} />
          <Route path="/admin/masuk" element={<AdminLogin />} />
          <Route path="/admin/:page?" element={<AdminPage />} />
          <Route path="/checkin/:key" element={<Checkin />} />
          <Route path="*" element={<PublicLayout><p className="py-20 text-center">Halaman tidak ditemukan.</p></PublicLayout>} />
        </Routes>
        </Suspense>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
