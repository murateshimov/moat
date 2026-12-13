import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowDown, ArrowUp, Search, SlidersHorizontal, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Change, ErrorBox, ScoreNum, Skeleton, TickerMark, VerdictTag } from '../components/bits'
import { MosLabel, ValueBar } from '../components/ValueBar'
import { api } from '../lib/api'
import { INDEX_RU, big, isNum, money, num, pct, plural, sectorRu } from '../lib/format'
import type { Summary } from '../lib/types'

interface Filters {
  q: string
  indices: string[]
  sector: string
  minQuality: number
  minMos: number
  maxPe: string
  maxPrice: string
  minRoe: string
  maxDebt: string
  minDiv: string
}
const BASE: Filters = { q: '', indices: [], sector: '', minQuality: 0, minMos: -100, maxPe: '', maxPrice: '', minRoe: '', maxDebt: '', minDiv: '' }

const PRESETS: { id: string; label: string; hint: string; f: Partial<Filters>; sort: SortKey }[] = [
  { id: 'buffett', label: 'Качество и цена', hint: 'Качество от 70 и запас прочности от 25% — основной фильтр Баффета', f: { minQuality: 70, minMos: 25 }, sort: 'total' },
  { id: 'quality', label: 'Лучший бизнес', hint: 'Самые качественные компании независимо от цены — список для ожидания', f: { minQuality: 75 }, sort: 'quality' },
  { id: 'small', label: 'Малые компании', hint: 'S&P 400 и 600: крупные фонды сюда почти не заходят, а у небольшого инвестора есть преимущество', f: { indices: ['SP600', 'SP400'], minQuality: 65, minMos: 10 }, sort: 'total' },
  { id: 'affordable', label: 'До $50 за акцию', hint: 'Целая акция по карману при небольшом взносе', f: { maxPrice: '50', minQuality: 65, minMos: 0 }, sort: 'total' },
  { id: 'dividend', label: 'Дивиденды', hint: 'Дивидендная доходность от 2% у качественных компаний', f: { minDiv: '2', minQuality: 65 }, sort: 'total' },
  { id: 'all', label: 'Все компании', hint: 'Без фильтров', f: {}, sort: 'total' },
]

type SortKey = 'total' | 'quality' | 'margin_of_safety' | 'expected_return' | 'pe' | 'roe' | 'price' | 'market_cap' | 'change_1y' | 'debt_years'
const ASC_DEFAULT: SortKey[] = ['pe', 'price', 'debt_years']

export default function Screener() {
  const [params, setParams] = useSearchParams()
  const initPreset = PRESETS.find((p) => p.id === params.get('preset')) ?? PRESETS[0]
  const [preset, setPreset] = useState(initPreset.id)
  const [f, setF] = useState<Filters>({ ...BASE, ...initPreset.f, sector: params.get('sector') ?? '' })
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: initPreset.sort, asc: false })
  const [open, setOpen] = useState(false)
  const [limit, setLimit] = useState(60)
  const q = useQuery({ queryKey: ['companies'], queryFn: api.companies, staleTime: 3 * 60_000, refetchInterval: 3 * 60_000 })
  const broker = useQuery({ queryKey: ['broker'], queryFn: api.broker })
  const avail = useMemo(() => new Set(broker.data?.tickers ?? []), [broker.data])
  const [onlyBroker, setOnlyBroker] = useState(false)

  const items = q.data?.items ?? []
  const sectors = useMemo(() => [...new Set(items.map((i) => i.sector).filter(Boolean) as string[])].sort((a, b) => sectorRu(a).localeCompare(sectorRu(b), 'ru')), [items])

  const filtered = useMemo(() => {
    const s = f.q.trim().toLowerCase()
    const n = (x: string) => (x.trim() === '' ? null : Number(x.replace(',', '.')))
    const maxPe = n(f.maxPe)
    const maxPrice = n(f.maxPrice)
    const minRoe = n(f.minRoe)
    const maxDebt = n(f.maxDebt)
    const minDiv = n(f.minDiv)
    const out = items.filter((i) => {
      if (onlyBroker && avail.size && !avail.has(i.ticker)) return false
      if (s && !i.ticker.toLowerCase().includes(s) && !i.name.toLowerCase().includes(s)) return false
      if (f.indices.length && !i.indices.some((x) => f.indices.includes(x))) return false
      if (f.sector && i.sector !== f.sector) return false
      if (f.minQuality > 0 && !(isNum(i.quality) && i.quality >= f.minQuality)) return false
      if (f.minMos > -100 && !(isNum(i.margin_of_safety) && i.margin_of_safety * 100 >= f.minMos)) return false
      if (maxPe !== null && !(isNum(i.pe) && i.pe <= maxPe)) return false
      if (maxPrice !== null && !(isNum(i.price) && i.price <= maxPrice)) return false
      if (minRoe !== null && !(isNum(i.roe) && i.roe * 100 >= minRoe)) return false
      if (maxDebt !== null && !(isNum(i.debt_years) && i.debt_years <= maxDebt)) return false
      if (minDiv !== null && !(isNum(i.dividend_yield) && i.dividend_yield * 100 >= minDiv)) return false
      return true
    })
    const k = sort.key
    out.sort((a, b) => {
      const av = a[k] as number | null
      const bv = b[k] as number | null
      if (!isNum(av) && !isNum(bv)) return 0
      if (!isNum(av)) return 1
      if (!isNum(bv)) return -1
      return sort.asc ? av - bv : bv - av
    })
    return out
  }, [items, f, sort, onlyBroker, avail])

  const applyPreset = (id: string) => {
    const p = PRESETS.find((x) => x.id === id)!
    setPreset(id)
    setF({ ...BASE, ...p.f, q: f.q })
    setSort({ key: p.sort, asc: false })
    setLimit(60)
    setParams(id === 'buffett' ? {} : { preset: id }, { replace: true })
  }
  const upd = (patch: Partial<Filters>) => {
    setF((x) => ({ ...x, ...patch }))
    setPreset('')
    setLimit(60)
  }
  const sortBy = (key: SortKey) => setSort((s) => (s.key === key ? { key, asc: !s.asc } : { key, asc: ASC_DEFAULT.includes(key) }))
  const activePreset = PRESETS.find((p) => p.id === preset)
  const extra = [f.sector, f.maxPe, f.maxPrice, f.minRoe, f.maxDebt, f.minDiv].filter(Boolean).length + f.indices.length

  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />

  return (
    <div>
      <h1 className="h-page">Скринер</h1>
      <p className="mt-2 max-w-2xl muted">{activePreset ? activePreset.hint : 'Свои условия отбора.'}</p>

      <div className="scroll-thin -mx-4 mt-6 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
        {PRESETS.map((p) => (
          <button key={p.id} onClick={() => applyPreset(p.id)} className={clsx('chip shrink-0', preset === p.id && 'chip-on')}>
            {p.label}
          </button>
        ))}
        {avail.size > 0 && (
          <button onClick={() => setOnlyBroker((v) => !v)} className={clsx('chip shrink-0 border-dashed', onlyBroker && 'chip-on')} aria-pressed={onlyBroker}>
            Есть у брокера
          </button>
        )}
      </div>

      <div className="mt-4 flex gap-2">
        <label className="relative flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 muted" />
          <input className="field pl-9" placeholder="Тикер или название" value={f.q} onChange={(e) => upd({ q: e.target.value })} aria-label="Поиск" />
        </label>
        <button onClick={() => setOpen((o) => !o)} className={clsx('btn-ghost shrink-0', open && 'border-accent/60')} aria-expanded={open}>
          <SlidersHorizontal size={16} />
          <span className="hidden sm:inline">Условия</span>
          {extra > 0 && <span className="num rounded-full bg-accent px-1.5 text-xs text-white">{extra}</span>}
        </button>
      </div>

      {open && (
        <div className="panel mt-3 grid gap-5 p-5 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2 lg:col-span-3">
            <div className="text-sm muted">Индексы</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {Object.entries(INDEX_RU).map(([k, v]) => (
                <button
                  key={k}
                  onClick={() => upd({ indices: f.indices.includes(k) ? f.indices.filter((x) => x !== k) : [...f.indices, k] })}
                  className={clsx('chip', f.indices.includes(k) && 'chip-on')}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
          <label className="block">
            <span className="text-sm muted">Сектор</span>
            <select className="field mt-1.5" value={f.sector} onChange={(e) => upd({ sector: e.target.value })}>
              <option value="">Все секторы</option>
              {sectors.map((s) => (
                <option key={s} value={s}>
                  {sectorRu(s)}
                </option>
              ))}
            </select>
          </label>
          <Range label="Качество не ниже" value={f.minQuality} min={0} max={95} step={5} fmt={(v) => (v ? String(v) : 'любое')} onChange={(v) => upd({ minQuality: v })} />
          <Range label="Запас прочности от" value={f.minMos} min={-100} max={60} step={5} fmt={(v) => (v <= -100 ? 'любой' : `${v}%`)} onChange={(v) => upd({ minMos: v })} />
          <NumField label="P/E не выше" value={f.maxPe} onChange={(v) => upd({ maxPe: v })} placeholder="например, 20" />
          <NumField label="Цена акции до, $" value={f.maxPrice} onChange={(v) => upd({ maxPrice: v })} placeholder="например, 50" />
          <NumField label="ROE от, %" value={f.minRoe} onChange={(v) => upd({ minRoe: v })} placeholder="например, 15" />
          <NumField label="Долг / прибыль до, лет" value={f.maxDebt} onChange={(v) => upd({ maxDebt: v })} placeholder="например, 4" />
          <NumField label="Дивиденды от, %" value={f.minDiv} onChange={(v) => upd({ minDiv: v })} placeholder="например, 2" />
          <div className="flex items-end">
            <button className="btn-ghost w-full" onClick={() => applyPreset('all')}>
              <X size={16} /> Сбросить условия
            </button>
          </div>
        </div>
      )}

      <div className="mt-6 flex items-baseline justify-between gap-3">
        <div className="whitespace-nowrap text-sm muted">
          {q.isLoading ? 'Загрузка…' : `${filtered.length} ${plural(filtered.length, 'компания', 'компании', 'компаний')}`}
        </div>
        <label className="flex items-center gap-2 text-sm muted md:hidden">
          Сортировка
          <select className="rounded-lg border border-ink-700 bg-ink-900 px-2 py-1 text-paper" value={sort.key} onChange={(e) => setSort({ key: e.target.value as SortKey, asc: ASC_DEFAULT.includes(e.target.value as SortKey) })}>
            <option value="total">Итоговая оценка</option>
            <option value="quality">Качество</option>
            <option value="margin_of_safety">Запас прочности</option>
            <option value="expected_return">Ожидаемая доходность</option>
            <option value="pe">P/E</option>
            <option value="price">Цена акции</option>
          </select>
        </label>
      </div>

      <div className="panel mt-3 overflow-hidden">
        <div className="scroll-thin hidden overflow-x-auto md:block">
          <table className="w-full min-w-[960px] text-left">
            <thead>
              <tr className="border-b border-ink-700/70 text-sm muted">
                <th className="px-5 py-3 font-normal">Компания</th>
                <Th k="price" sort={sort} onSort={sortBy} right>Цена</Th>
                <Th k="change_1y" sort={sort} onSort={sortBy} right>За год</Th>
                <Th k="quality" sort={sort} onSort={sortBy} right>Качество</Th>
                <Th k="margin_of_safety" sort={sort} onSort={sortBy}>Запас прочности</Th>
                <Th k="expected_return" sort={sort} onSort={sortBy} right>Доходн./год</Th>
                <Th k="pe" sort={sort} onSort={sortBy} right>P/E</Th>
                <Th k="roe" sort={sort} onSort={sortBy} right>ROE</Th>
                <Th k="debt_years" sort={sort} onSort={sortBy} right>Долг, лет</Th>
                <Th k="total" sort={sort} onSort={sortBy} right>Итог</Th>
              </tr>
            </thead>
            <tbody>
              {q.isLoading &&
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={10} className="px-5 py-3">
                      <Skeleton className="h-9" />
                    </td>
                  </tr>
                ))}
              {filtered.slice(0, limit).map((s) => (
                <Row key={s.ticker} s={s} />
              ))}
            </tbody>
          </table>
        </div>
        <ul className="divide-y divide-ink-800 md:hidden">
          {filtered.slice(0, limit).map((s) => (
            <MobileRow key={s.ticker} s={s} />
          ))}
        </ul>
        {!q.isLoading && filtered.length === 0 && (
          <div className="p-8 text-center">
            <div className="text-paper">Под условия не подошла ни одна компания</div>
            <div className="mt-1 text-sm muted">Ослабьте фильтр запаса прочности или качества.</div>
          </div>
        )}
        {filtered.length > limit && (
          <button onClick={() => setLimit((l) => l + 60)} className="w-full border-t border-ink-800 py-4 text-sm text-accent-soft hover:bg-ink-850">
            Показать ещё {Math.min(60, filtered.length - limit)}
          </button>
        )}
      </div>
    </div>
  )
}

function Th({ k, sort, onSort, right, children }: { k: SortKey; sort: { key: SortKey; asc: boolean }; onSort: (k: SortKey) => void; right?: boolean; children: React.ReactNode }) {
  const on = sort.key === k
  return (
    <th className={clsx('whitespace-nowrap px-3 py-3 font-normal', right && 'text-right')} aria-sort={on ? (sort.asc ? 'ascending' : 'descending') : 'none'}>
      <button onClick={() => onSort(k)} className={clsx('inline-flex items-center gap-1 hover:text-paper', on && 'text-paper')}>
        {children}
        {on && (sort.asc ? <ArrowUp size={13} /> : <ArrowDown size={13} />)}
      </button>
    </th>
  )
}

function Row({ s }: { s: Summary }) {
  return (
    <tr className="group border-b border-ink-800 last:border-0 hover:bg-ink-850">
      <td className="max-w-[260px] px-5 py-3">
        <Link to={`/c/${s.ticker}`} className="flex items-center gap-3">
          <TickerMark ticker={s.ticker} />
          <div className="min-w-0">
            <div className="truncate text-paper group-hover:text-accent-soft">{s.name}</div>
            <div className="truncate text-sm muted">
              {s.ticker}
              <span className="ml-2 opacity-80">{sectorRu(s.sector)}</span>
            </div>
          </div>
        </Link>
      </td>
      <td className="num px-3 text-right text-paper">{money(s.price)}</td>
      <td className="px-3 text-right">
        <Change value={s.change_1y} digits={0} />
      </td>
      <td className="px-3 text-right">
        <ScoreNum value={s.quality} />
      </td>
      <td className="w-[200px] px-3">
        <div className="flex items-center gap-3">
          <ValueBar price={s.price} iv={s.intrinsic_value} className="flex-1" />
          <MosLabel mos={s.margin_of_safety} className="w-11 text-right text-sm" />
        </div>
      </td>
      <td className="num px-3 text-right">{pct(s.expected_return, 0)}</td>
      <td className="num px-3 text-right">{num(s.pe)}</td>
      <td className="num px-3 text-right">{pct(s.roe, 0)}</td>
      <td className="num px-3 text-right">{isNum(s.debt_years) ? num(s.debt_years) : '—'}</td>
      <td className="px-5 text-right">
        <ScoreNum value={s.total} className="font-medium" />
      </td>
    </tr>
  )
}

function MobileRow({ s }: { s: Summary }) {
  return (
    <li>
      <Link to={`/c/${s.ticker}`} className="block px-4 py-4 active:bg-ink-850">
        <div className="flex items-center gap-3">
          <TickerMark ticker={s.ticker} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-paper">{s.name}</div>
            <div className="text-sm muted">
              {s.ticker} <span className="ml-1">{big(s.market_cap)}</span>
            </div>
          </div>
          <div className="text-right">
            <div className="num text-paper">{money(s.price)}</div>
            <div className="text-sm">
              <span className="muted">кач. </span>
              <ScoreNum value={s.quality} />
            </div>
          </div>
        </div>
        <ValueBar price={s.price} iv={s.intrinsic_value} className="mt-3" />
        <div className="mt-1.5 flex items-center justify-between text-sm">
          <VerdictTag verdict={s.verdict} />
          <span className="muted">
            запас <MosLabel mos={s.margin_of_safety} />
          </span>
        </div>
      </Link>
    </li>
  )
}

function Range({ label, value, min, max, step, fmt, onChange }: { label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <div className="flex justify-between text-sm">
        <span className="muted">{label}</span>
        <span className="num text-paper">{fmt(value)}</span>
      </div>
      <input type="range" className="mt-3 w-full" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}

function NumField({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <label className="block">
      <span className="text-sm muted">{label}</span>
      <input className="field mt-1.5 num" inputMode="decimal" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ''))} />
    </label>
  )
}
