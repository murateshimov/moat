import clsx from 'clsx'
import { BookOpen, Briefcase, Compass, Database, Landmark, LogOut, Search, SlidersHorizontal } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { STATIC, api } from '../lib/api'
import { PriceFreshness, TickerMark } from './bits'

const NAV = [
  { to: '/', label: 'Обзор', icon: Compass, end: true },
  { to: '/screener', label: 'Скринер', icon: SlidersHorizontal },
  { to: '/kse', label: 'КФБ', icon: Landmark },
  { to: '/portfolio', label: 'Портфель', icon: Briefcase },
  { to: '/method', label: 'Метод', icon: BookOpen },
]

export function Logo({ className }: { className?: string }) {
  // у каждого логотипа свой id градиента: скрытая копия в боковой панели иначе «гасит» его
  const gid = 'logo-g' + useId().replace(/:/g, '')
  return (
    <div className={clsx('flex items-center gap-2.5', className)}>
      <svg viewBox="0 0 32 32" className="h-8 w-8" aria-hidden>
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#9D8CFF" />
            <stop offset="1" stopColor="#5B47E8" />
          </linearGradient>
        </defs>
        <rect width="32" height="32" rx="10" fill={`url(#${gid})`} />
        <path d="M8 20.5h16M10 20.5V12.5l6-3.6 6 3.6v8" fill="none" stroke="#fff" strokeWidth="2.1" strokeLinejoin="round" strokeLinecap="round" />
        <path d="M6.5 24.5c2.4-1.5 4.3-1.5 6.4 0s4.3 1.5 6.4 0 4.3-1.5 6.4 0" fill="none" stroke="#fff" strokeOpacity=".7" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
      <span className="display text-lg font-semibold text-paper">Moat</span>
    </div>
  )
}

export default function Layout({ authRequired }: { authRequired: boolean }) {
  const [searchOpen, setSearchOpen] = useState(false)
  const loc = useLocation()
  const qc = useQueryClient()
  const status = useQuery({ queryKey: ['status'], queryFn: api.status, refetchInterval: 60_000 })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearchOpen(true)
      }
      if (e.key === '/' && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault()
        setSearchOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [loc.pathname])

  const demo = status.data?.demo
  const priceDate = status.data?.updated?.price_date

  const logout = async () => {
    await api.logout()
    qc.clear()
    window.location.reload()
  }

  return (
    <div className="min-h-screen lg:pl-60">
      {/* боковая панель */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-white/[0.06] bg-ink-950/70 px-4 py-6 backdrop-blur-xl lg:flex">
        <Logo className="px-2" />
        <button
          onClick={() => setSearchOpen(true)}
          className="mt-8 flex items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2.5 text-left text-sm muted hover:border-white/[0.14]"
        >
          <Search size={16} />
          <span className="flex-1">Поиск компании</span>
          <kbd className="rounded border border-ink-700 px-1.5 text-xs">/</kbd>
        </button>
        <nav className="mt-6 space-y-1">
          {[...NAV, { to: '/data', label: 'Данные', icon: Database }].map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={'end' in n ? n.end : false}
              className={({ isActive }) =>
                clsx(
                  'flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] transition-colors',
                  isActive ? 'bg-accent/15 text-paper [&>svg]:text-accent-soft' : 'text-mist hover:bg-white/[0.04] hover:text-paper',
                )
              }
            >
              <n.icon size={18} strokeWidth={1.8} />
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto space-y-3 px-2 text-sm">
          {demo && <div className="rounded-xl border border-amber/30 bg-amber/10 px-3 py-2 text-amber">Демо: компании США вымышленные, КФБ — реальный снимок на 9 октября</div>}
          {priceDate && <PriceFreshness updated={status.data?.updated} className="muted" />}
          {authRequired && !STATIC && (
            <button onClick={logout} className="flex items-center gap-2 muted hover:text-paper">
              <LogOut size={15} /> Выйти
            </button>
          )}
        </div>
      </aside>

      {/* верхняя панель на телефоне */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-white/[0.06] bg-ink-950/75 px-4 py-3 backdrop-blur-xl lg:hidden">
        <Logo />
        <div className="flex items-center gap-1">
          <button onClick={() => setSearchOpen(true)} className="rounded-xl p-2 text-paper-dim hover:bg-ink-800" aria-label="Поиск компании">
            <Search size={20} />
          </button>
          <NavLink to="/data" className="rounded-xl p-2 text-paper-dim hover:bg-ink-800" aria-label="Данные">
            <Database size={20} />
          </NavLink>
        </div>
      </header>
      {demo && <div className="border-b border-amber/25 bg-amber/10 px-4 py-2 text-center text-sm text-amber lg:hidden">Демо: компании США вымышленные, КФБ — реальный снимок на 9 октября</div>}

      <main className="mx-auto max-w-6xl px-4 pb-28 pt-6 sm:px-6 lg:px-10 lg:pb-16 lg:pt-10">
        <Outlet />
      </main>

      {/* нижние вкладки на телефоне */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-white/[0.06] bg-ink-950/80 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden">
        {NAV.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            className={({ isActive }) => clsx('flex flex-col items-center gap-1 py-2.5 text-[11px]', isActive ? 'text-accent' : 'text-mist')}
          >
            <n.icon size={21} strokeWidth={1.8} />
            {n.label}
          </NavLink>
        ))}
      </nav>

      {searchOpen && <SearchDialog onClose={() => setSearchOpen(false)} />}
    </div>
  )
}

function SearchDialog({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const nav = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  const { data } = useQuery({ queryKey: ['companies'], queryFn: api.companies, staleTime: 5 * 60_000 })
  useEffect(() => {
    input.current?.focus()
  }, [])

  const results = useMemo(() => {
    const items = data?.items ?? []
    const s = q.trim().toLowerCase()
    if (!s) return items.filter((i) => i.total !== null).sort((a, b) => (b.total ?? 0) - (a.total ?? 0)).slice(0, 8)
    return items
      .map((i) => {
        const t = i.ticker.toLowerCase()
        const n = i.name.toLowerCase()
        const rank = t === s ? 0 : t.startsWith(s) ? 1 : n.startsWith(s) ? 2 : n.includes(s) || t.includes(s) ? 3 : 9
        return { i, rank }
      })
      .filter((x) => x.rank < 9)
      .sort((a, b) => a.rank - b.rank)
      .slice(0, 8)
      .map((x) => x.i)
  }, [data, q])

  const go = (t: string) => {
    onClose()
    nav(`/c/${t}`)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-ink-950/70 p-4 pt-[12vh] backdrop-blur-sm" onClick={onClose}>
      <div className="panel w-full max-w-lg overflow-hidden shadow-2xl shadow-black/40" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-ink-700 px-4">
          <Search size={18} className="muted" />
          <input
            ref={input}
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setSel(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose()
              if (e.key === 'ArrowDown') setSel((s) => Math.min(s + 1, results.length - 1))
              if (e.key === 'ArrowUp') setSel((s) => Math.max(s - 1, 0))
              if (e.key === 'Enter' && results[sel]) go(results[sel].ticker)
            }}
            placeholder="Тикер или название компании"
            className="w-full bg-transparent py-4 text-paper outline-none placeholder:text-mist/70"
            aria-label="Поиск компании"
          />
        </div>
        <ul className="max-h-[50vh] overflow-y-auto p-2">
          {!q && <li className="px-3 pb-1 pt-2 text-sm muted">Лучшие по оценке</li>}
          {results.map((r, i) => (
            <li key={r.ticker}>
              <button
                onMouseEnter={() => setSel(i)}
                onClick={() => go(r.ticker)}
                className={clsx('flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left', i === sel && 'bg-ink-800')}
              >
                <TickerMark ticker={r.ticker} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-paper">{r.name}</div>
                  <div className="text-sm muted">{r.ticker}</div>
                </div>
              </button>
            </li>
          ))}
          {q && results.length === 0 && <li className="px-3 py-6 text-center text-sm muted">Ничего не нашлось. Компания может не входить в отслеживаемые индексы.</li>}
        </ul>
      </div>
    </div>
  )
}
