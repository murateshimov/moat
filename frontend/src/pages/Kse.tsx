import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts'
import { Empty, ErrorBox, Skeleton } from '../components/bits'
import { TIP } from '../components/charts'
import { api } from '../lib/api'
import { dateRu, num, pct } from '../lib/format'
import { qty, som } from '../lib/kse'
import type { KseSummary } from '../lib/types'

export default function Kse() {
  const q = useQuery({ queryKey: ['kse'], queryFn: api.kse, refetchInterval: 5 * 60_000 })
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />
  const d = q.data

  const series = d?.index.series ?? []
  const last = series[series.length - 1]
  const prev = series[series.length - 2]
  const idxChange = last && prev ? last[1] / prev[1] - 1 : null
  const quoteDate = d?.securities.find((s) => s.quote_date)?.quote_date
  const stocks = (d?.securities ?? []).filter((s) => !s.kind || s.kind.toLowerCase().includes('акци'))
  const bonds = (d?.securities ?? []).filter((s) => s.kind && !s.kind.toLowerCase().includes('акци'))

  return (
    <div>
      <h1 className="h-page">Кыргызская биржа</h1>
      <p className="mt-2 max-w-2xl muted">
        Котировки и сделки Кыргызской фондовой биржи (kse.kg). Цены в сомах.{quoteDate && <> Заявки на {dateRu(quoteDate)}</>}
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <section className="panel p-5 sm:p-6">
          <div className="text-sm muted">Индекс KSE</div>
          {d ? (
            <>
              <div className="display num mt-2 text-3xl text-paper">{last ? num(last[1], 2) : '—'}</div>
              <div className="mt-1 text-sm">
                {idxChange !== null && <span className={clsx('num', idxChange >= 0 ? 'text-gain' : 'text-loss')}>{pct(idxChange, 2, true)} </span>}
                <span className="muted">{last ? `на ${dateRu(last[0])}` : 'значения ещё не загружены'}</span>
              </div>
              {series.length > 1 && (
                <div className="mt-4 h-24">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={series.map(([date, v]) => ({ date, v }))} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                      <defs>
                        <linearGradient id="kseg" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#8B7BFF" stopOpacity={0.35} />
                          <stop offset="100%" stopColor="#8B7BFF" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <YAxis hide domain={['dataMin', 'dataMax']} />
                      <Tooltip {...TIP} formatter={(v) => [num(Number(v), 2), 'KSE']} labelFormatter={(l) => dateRu(String(l))} />
                      <Area dataKey="v" stroke="#8B7BFF" strokeWidth={1.6} fill="url(#kseg)" isAnimationActive={false} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </>
          ) : (
            <Skeleton className="mt-3 h-16" />
          )}
          <p className="mt-4 text-sm muted">
            Ликвидность низкая: заявки висят днями, сделок за день бывает несколько. Покупайте лимитной заявкой и смотрите на спред.
          </p>
        </section>

        <MyKse securities={d?.securities ?? []} />
      </div>

      <section className="mt-12">
        <h2 className="h-section">Акции</h2>
        <SecTable items={stocks} loading={!d} />
      </section>

      {bonds.length > 0 && (
        <section className="mt-12">
          <h2 className="h-section">Облигации</h2>
          <SecTable items={bonds} loading={false} />
        </section>
      )}

      <section className="mt-12">
        <h2 className="h-section">Сделки{d?.trades.date ? ` за ${dateRu(d.trades.date)}` : ''}</h2>
        {d && d.trades.items.length === 0 ? (
          <div className="mt-5">
            <Empty title="Сделок пока нет в базе">Итоги торгов загружаются с kse.kg каждые 30 минут в рабочее время. История копится с момента запуска сервера.</Empty>
          </div>
        ) : (
          <div className="panel mt-5 divide-y divide-white/[0.05]">
            {d?.trades.items.map((t) => (
              <Link key={t.symbol} to={`/kse/${t.symbol}`} className="flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-white/[0.03]">
                <div className="min-w-0">
                  <div className="truncate text-paper">{t.name}</div>
                  <div className="text-sm muted">
                    {t.symbol}
                    <span className="ml-2">
                      {qty(t.deals)} {t.deals === 1 ? 'сделка' : 'сделок'}, {qty(t.qty)} шт.
                    </span>
                  </div>
                </div>
                <div className="text-right text-sm">
                  <div className="num text-paper">{t.min_price === t.max_price ? som(t.max_price) : `${som(t.min_price)} – ${som(t.max_price)}`}</div>
                  <div className="num muted">{som(t.volume, 0)}</div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <p className="mt-12 max-w-2xl text-sm muted">
        Данные берутся со страниц kse.kg: у биржи нет открытого API. Отчётность эмитентов публикуется в PDF в Центре раскрытия информации на сайте биржи — ключевые цифры
        можно внести на странице бумаги, и приложение посчитает P/E, ROE и дивидендную доходность.
      </p>
    </div>
  )
}

function SecTable({ items, loading }: { items: KseSummary[]; loading: boolean }) {
  return (
    <div className="panel mt-5 overflow-hidden">
      <div className="hidden grid-cols-[minmax(0,2fr)_1fr_1fr_0.7fr] gap-4 border-b border-white/[0.06] px-5 py-3 text-sm muted md:grid">
        <div>Бумага</div>
        <div className="text-right">Продают</div>
        <div className="text-right">Покупают</div>
        <div className="text-right">Спред</div>
      </div>
      {loading &&
        Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="px-5 py-3">
            <Skeleton className="h-10" />
          </div>
        ))}
      {items.map((s) => (
        <Link
          key={s.symbol}
          to={`/kse/${s.symbol}`}
          className="grid grid-cols-2 gap-x-4 gap-y-2 border-b border-white/[0.05] px-5 py-3.5 last:border-0 hover:bg-white/[0.03] md:grid-cols-[minmax(0,2fr)_1fr_1fr_0.7fr] md:items-center"
        >
          <div className="col-span-2 flex min-w-0 items-center gap-3 md:col-span-1">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-accent/40 to-accent-deep/30 text-[10px] font-semibold text-white/90">
              {s.symbol.slice(0, 5)}
            </div>
            <div className="min-w-0">
              <div className="truncate text-paper">{s.issuer ?? s.name}</div>
              <div className="truncate text-sm muted">
                {s.symbol}
                <span className="ml-2">{s.kind}</span>
              </div>
            </div>
          </div>
          <div className="text-sm md:text-right">
            <span className="muted md:hidden">Продают </span>
            <span className="num text-paper">{som(s.ask_price)}</span>
            <div className="num text-xs muted">{s.ask_qty ? `${qty(s.ask_qty)} шт.` : 'нет заявок'}</div>
          </div>
          <div className="text-right text-sm">
            <span className="muted md:hidden">Покупают </span>
            <span className="num text-paper">{som(s.bid_price)}</span>
            <div className="num text-xs muted">{s.bid_qty ? `${qty(s.bid_qty)} шт.` : 'нет заявок'}</div>
          </div>
          <div className="hidden text-right text-sm md:block">
            <span className={clsx('num', s.spread === null ? 'muted' : s.spread > 0.2 ? 'text-amber' : 'text-paper')}>{s.spread === null ? '—' : pct(s.spread, 0)}</span>
          </div>
        </Link>
      ))}
      {!loading && items.length === 0 && <div className="p-6 text-center text-sm muted">Котировки ещё не загружены.</div>}
    </div>
  )
}

function MyKse({ securities }: { securities: KseSummary[] }) {
  const qc = useQueryClient()
  const h = useQuery({ queryKey: ['kseHoldings'], queryFn: api.kseHoldings })
  const [form, setForm] = useState({ symbol: '', qty: '', price: '' })
  const [err, setErr] = useState<string | null>(null)
  const prices = useMemo(() => Object.fromEntries(securities.map((s) => [s.symbol, s.price])), [securities])
  const names = useMemo(() => Object.fromEntries(securities.map((s) => [s.symbol, s.issuer ?? s.name])), [securities])
  const add = useMutation({
    mutationFn: () => api.kseAddHolding({ symbol: form.symbol, qty: Number(form.qty.replace(',', '.')), avg_price: Number(form.price.replace(',', '.')) }),
    onSuccess: () => {
      setForm({ symbol: '', qty: '', price: '' })
      setErr(null)
      qc.invalidateQueries({ queryKey: ['kseHoldings'] })
    },
    onError: (e) => setErr(e instanceof Error ? e.message : 'Не удалось добавить'),
  })
  const del = useMutation({ mutationFn: api.kseDeleteHolding, onSuccess: () => qc.invalidateQueries({ queryKey: ['kseHoldings'] }) })
  const rows = (h.data ?? []).map((x) => {
    const price = prices[x.symbol] ?? x.price ?? null
    const value = price != null ? price * x.qty : null
    return { ...x, price, value, cost: x.avg_price * x.qty }
  })
  const total = rows.reduce((a, r) => a + (r.value ?? r.cost), 0)
  const cost = rows.reduce((a, r) => a + r.cost, 0)
  const valid = form.symbol && Number(form.qty.replace(',', '.')) > 0 && Number(form.price.replace(',', '.')) > 0

  return (
    <section className="panel p-5 sm:p-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-paper">Мои бумаги на КФБ</h2>
        {rows.length > 0 && (
          <div className="text-right">
            <div className="display num text-xl text-paper">{som(total, 0)}</div>
            <div className={clsx('num text-sm', total - cost >= 0 ? 'text-gain' : 'text-loss')}>{pct(cost ? (total - cost) / cost : 0, 1, true)}</div>
          </div>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm muted">Добавьте купленные бумаги: стоимость будет считаться по последним сделкам и заявкам.</p>
      ) : (
        <ul className="mt-4 divide-y divide-white/[0.05]">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-2.5">
              <Link to={`/kse/${r.symbol}`} className="min-w-0 flex-1">
                <div className="truncate text-paper">{names[r.symbol] ?? r.name ?? r.symbol}</div>
                <div className="text-sm muted">
                  {r.symbol} <span className="ml-1">{qty(r.qty)} шт. по {som(r.avg_price)}</span>
                </div>
              </Link>
              <div className="text-right text-sm">
                <div className="num text-paper">{som(r.value, 0)}</div>
                <div className="muted">{r.price != null ? `по ${som(r.price)}` : 'цены нет'}</div>
              </div>
              <button onClick={() => del.mutate(r.id)} className="rounded-lg p-2 muted hover:bg-white/[0.05] hover:text-loss" aria-label={`Удалить ${r.symbol}`}>
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) add.mutate()
        }}
        className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-[1.4fr_1fr_1fr_auto]"
      >
        <select className="field col-span-2 sm:col-span-1" value={form.symbol} onChange={(e) => setForm({ ...form, symbol: e.target.value, price: form.price || String(prices[e.target.value] ?? '') })} aria-label="Бумага">
          <option value="">Бумага</option>
          {securities.map((s) => (
            <option key={s.symbol} value={s.symbol}>
              {s.symbol}: {s.issuer ?? s.name}
            </option>
          ))}
        </select>
        <input className="field num" inputMode="decimal" placeholder="Кол-во" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} aria-label="Количество" />
        <input className="field num" inputMode="decimal" placeholder="Цена, сом" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} aria-label="Цена покупки" />
        <button className="btn-primary col-span-2 sm:col-span-1" disabled={!valid || add.isPending}>
          Добавить
        </button>
        {err && <div className="col-span-2 text-sm text-loss sm:col-span-4">{err}</div>}
      </form>
      {rows.length === 0 && securities.length === 0 && (
        <div className="mt-4">
          <Empty title="Котировок ещё нет" />
        </div>
      )}
    </section>
  )
}
