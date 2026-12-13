import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowLeft } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Empty, ErrorBox, Skeleton, Stat } from '../components/bits'
import { AX, TIP } from '../components/charts'
import { api } from '../lib/api'
import { dateRu, num, pct } from '../lib/format'
import { kseRatios, qty, som, somBig } from '../lib/kse'
import type { KseFund } from '../lib/types'

export default function KseSecurity() {
  const { symbol = '' } = useParams()
  const nav = useNavigate()
  const q = useQuery({ queryKey: ['kse', symbol], queryFn: () => api.kseSecurity(symbol) })
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />
  const s = q.data
  if (!s)
    return (
      <div className="space-y-6">
        <Skeleton className="h-16 w-2/3" />
        <Skeleton className="h-48" />
      </div>
    )

  const isStock = !s.kind || s.kind.toLowerCase().includes('акци')

  return (
    <div>
      <button onClick={() => (history.length > 1 ? nav(-1) : nav('/kse'))} className="mb-6 inline-flex items-center gap-1.5 text-sm muted hover:text-paper">
        <ArrowLeft size={16} /> Назад
      </button>
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="display text-[22px] leading-tight text-paper sm:text-[30px]">{s.issuer ?? s.name}</h1>
          <div className="mt-1 flex flex-wrap gap-x-3 text-sm muted">
            <span className="text-paper-dim">{s.symbol}</span>
            <span>{s.kind}</span>
            {s.isin && <span>{s.isin}</span>}
            {s.currency === 'USD' && <span className="text-amber">номинал в USD</span>}
          </div>
        </div>
        <div className="sm:text-right">
          <div className="display num text-[32px] leading-none text-paper">{som(s.price)}</div>
          <div className="mt-2 text-sm muted">{s.price_basis ? `ориентир: ${s.price_basis}` : 'цены нет'}</div>
        </div>
      </header>

      <section className="panel mt-8 grid grid-cols-2 gap-6 p-5 sm:grid-cols-4 sm:p-6">
        <Stat label="Продают" value={som(s.ask_price)} hint={s.ask_qty ? `${qty(s.ask_qty)} шт.` : 'нет заявок'} />
        <Stat label="Покупают" value={som(s.bid_price)} hint={s.bid_qty ? `${qty(s.bid_qty)} шт.` : 'нет заявок'} />
        <Stat label="Спред" value={s.spread === null ? '—' : pct(s.spread, 1)} hint="разница между заявками" />
        <Stat label="Последняя сделка" value={s.last_trade_date ? dateRu(s.last_trade_date) : 'нет в базе'} hint={s.last_trade_volume ? som(s.last_trade_volume, 0) : undefined} />
      </section>

      <History s={s} />
      {isStock && <Fundamentals symbol={s.symbol} price={s.price} initial={s.fundamentals} />}
    </div>
  )
}

function History({ s }: { s: NonNullable<Awaited<ReturnType<typeof api.kseSecurity>>> }) {
  const data = useMemo(() => {
    const m = new Map<string, { date: string; trade?: number; ask?: number; bid?: number }>()
    for (const q of s.quotes) m.set(q.date, { date: q.date, ask: q.ask_price ?? undefined, bid: q.bid_price ?? undefined })
    for (const t of s.trades) {
      const row = m.get(t.date) ?? { date: t.date }
      const hi = t.max_price ?? t.min_price
      const lo = t.min_price ?? t.max_price
      if (hi != null && lo != null) row.trade = (hi + lo) / 2
      m.set(t.date, row)
    }
    return [...m.values()].sort((a, b) => a.date.localeCompare(b.date))
  }, [s])

  return (
    <section className="panel mt-6 p-5 sm:p-6">
      <h2 className="h-section">История цен</h2>
      {data.length < 2 ? (
        <div className="mt-4">
          <Empty title="История только начинает копиться">
            Сервер сохраняет котировки и сделки с kse.kg каждые 30 минут в рабочее время. График появится после нескольких дней наблюдений.
          </Empty>
        </div>
      ) : (
        <div className="mt-4 h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="#221F2E" vertical={false} />
              <XAxis dataKey="date" tick={AX} tickLine={false} axisLine={false} minTickGap={40} tickFormatter={(d) => new Date(d + 'T00:00:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })} />
              <YAxis tick={AX} tickLine={false} axisLine={false} width={56} tickFormatter={(v) => num(v, 0)} />
              <Tooltip {...TIP} labelFormatter={(l) => dateRu(String(l))} formatter={(v, n) => [som(Number(v)), n === 'trade' ? 'Сделки' : n === 'ask' ? 'Продают' : 'Покупают']} />
              <Line dataKey="ask" stroke="#FF6B81" strokeWidth={1.4} strokeDasharray="4 3" dot={false} connectNulls isAnimationActive={false} />
              <Line dataKey="bid" stroke="#3DDC97" strokeWidth={1.4} strokeDasharray="4 3" dot={false} connectNulls isAnimationActive={false} />
              <Line dataKey="trade" stroke="#8B7BFF" strokeWidth={2.2} dot={{ r: 2.5, fill: '#8B7BFF' }} connectNulls isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  )
}

const FIELDS: { key: keyof KseFund; label: string; hint?: string }[] = [
  { key: 'year', label: 'Год отчёта' },
  { key: 'net_income', label: 'Чистая прибыль, сом', hint: 'за год' },
  { key: 'equity', label: 'Собственный капитал, сом', hint: 'на конец года' },
  { key: 'shares', label: 'Акций в обращении, шт.' },
  { key: 'dps', label: 'Дивиденд на акцию, сом', hint: 'последний за год' },
]

function Fundamentals({ symbol, price, initial }: { symbol: string; price: number | null; initial: KseFund }) {
  const qc = useQueryClient()
  const [f, setF] = useState<Record<string, string>>({})
  useEffect(() => {
    setF(Object.fromEntries(Object.entries(initial ?? {}).map(([k, v]) => [k, v == null ? '' : String(v)])))
  }, [initial])
  const parsed: KseFund = useMemo(() => {
    const n = (x?: string) => (x && x.trim() !== '' && Number.isFinite(Number(x.replace(/\s/g, '').replace(',', '.'))) ? Number(x.replace(/\s/g, '').replace(',', '.')) : null)
    return { year: n(f.year), net_income: n(f.net_income), equity: n(f.equity), shares: n(f.shares), dps: n(f.dps), note: f.note || null }
  }, [f])
  const r = kseRatios(price, parsed)
  const save = useMutation({
    mutationFn: () => api.kseSaveFund(symbol, parsed),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['kse'] }),
  })
  const checks = [
    { label: 'ROE', value: r.roe, fmt: pct(r.roe), ok: r.roe != null ? r.roe >= 0.15 : null, rule: 'от 15%' },
    { label: 'P/E', value: r.pe, fmt: r.pe != null ? num(r.pe) : '—', ok: r.pe != null ? r.pe <= 15 : null, rule: 'до 15' },
    { label: 'P/B', value: r.pb, fmt: r.pb != null ? num(r.pb, 2) : '—', ok: r.pb != null ? r.pb <= 1.5 : null, rule: 'до 1,5' },
    { label: 'Дивидендная доходность', value: r.dividend_yield, fmt: pct(r.dividend_yield), ok: r.dividend_yield != null ? r.dividend_yield >= 0.06 : null, rule: 'выше депозита в сомах' },
  ]

  return (
    <section className="mt-12">
      <h2 className="h-section">Отчётность и мультипликаторы</h2>
      <p className="mt-1 max-w-2xl muted">
        Эмитенты КФБ публикуют отчёты в PDF, поэтому ключевые цифры вносятся вручную из последнего годового отчёта (Центр раскрытия информации на kse.kg).
      </p>
      <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_1fr]">
        <form
          className="panel grid gap-4 p-5 sm:grid-cols-2 sm:p-6"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          {FIELDS.map((x) => (
            <label key={x.key} className="block">
              <span className="text-sm muted">{x.label}</span>
              <input className="field num mt-1.5" inputMode="decimal" value={f[x.key] ?? ''} onChange={(e) => setF({ ...f, [x.key]: e.target.value })} />
              {x.hint && <span className="mt-1 block text-xs muted">{x.hint}</span>}
            </label>
          ))}
          <label className="block sm:col-span-2">
            <span className="text-sm muted">Заметка</span>
            <input className="field mt-1.5" value={f.note ?? ''} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Например, откуда цифры" />
          </label>
          <div className="flex items-center gap-3 sm:col-span-2">
            <button className="btn-primary" disabled={save.isPending}>
              Сохранить отчётность
            </button>
            {save.isSuccess && <span className="text-sm text-gain">Сохранено</span>}
            {save.error && <span className="text-sm text-loss">{(save.error as Error).message}</span>}
          </div>
        </form>
        <div className="panel p-5 sm:p-6">
          <div className="grid grid-cols-2 gap-5">
            <Stat label="Капитализация" value={somBig(r.market_cap)} />
            <Stat label="Прибыль на акцию" value={som(r.eps)} />
            <Stat label="Балансовая стоимость акции" value={som(r.bvps)} />
            <Stat label="Цена для расчёта" value={som(price)} />
          </div>
          <ul className="mt-6 divide-y divide-white/[0.05]">
            {checks.map((c) => (
              <li key={c.label} className="flex items-center justify-between gap-3 py-3">
                <span className="text-paper-dim">
                  {c.label} <span className="text-sm muted">({c.rule})</span>
                </span>
                <span className={clsx('num', c.ok === null ? 'muted' : c.ok ? 'text-gain' : 'text-loss')}>{c.fmt}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm muted">Одного года отчётности мало для выводов по Баффету. Сверьте прибыль за 3–5 лет: она должна быть стабильной.</p>
        </div>
      </div>
    </section>
  )
}
