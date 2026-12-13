import '@fontsource-variable/onest'
import '@fontsource-variable/unbounded'
import './index.css'

import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query'
import { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, HashRouter, MemoryRouter, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import { HASH_ROUTER, STATIC, api } from './lib/api'
import Company from './pages/Company'
import Data from './pages/Data'
import Kse from './pages/Kse'
import KseSecurity from './pages/KseSecurity'
import Login from './pages/Login'
import Method from './pages/Method'
import Overview from './pages/Overview'
import Portfolio from './pages/Portfolio'
import Screener from './pages/Screener'

const qc = new QueryClient({
  defaultOptions: { queries: { staleTime: 60_000, retry: 1, refetchOnWindowFocus: false } },
})

function App() {
  const client = useQueryClient()
  const me = useQuery({ queryKey: ['me'], queryFn: api.me })
  useEffect(() => {
    const h = () => client.invalidateQueries({ queryKey: ['me'] })
    window.addEventListener('moat:unauthorized', h)
    return () => window.removeEventListener('moat:unauthorized', h)
  }, [client])

  if (me.isLoading) return <div className="min-h-screen bg-ink-950" />
  if (me.data && !me.data.authenticated) return <Login />
  const Router = HASH_ROUTER ? HashRouter : STATIC ? MemoryRouter : BrowserRouter
  return (
    <Router>
      <Routes>
        <Route element={<Layout authRequired={!!me.data?.auth_required} />}>
          <Route index element={<Overview />} />
          <Route path="screener" element={<Screener />} />
          <Route path="c/:ticker" element={<Company />} />
          <Route path="kse" element={<Kse />} />
          <Route path="kse/:symbol" element={<KseSecurity />} />
          <Route path="portfolio" element={<Portfolio />} />
          <Route path="method" element={<Method />} />
          <Route path="data" element={<Data />} />
          <Route path="*" element={<Overview />} />
        </Route>
      </Routes>
    </Router>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
)
