import { useMemo, useState } from 'react'
import clsx from 'clsx'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { bigShort, dateRu, isNum, money, pct } from '../lib/format'

export const AX = { fill: '#9590AD', fontSize: 12 }
export const TIP = {
  contentStyle: { background: '#14131C', border: '1px solid #2C2A3B', borderRadius: 12, color: '#F2F0F8', fontSize: 13 },
  itemStyle: { color: '#F2F0F8' },
  labelStyle: { color: '#9590AD' },
  cursor: { fill: 'rgba(143,166,173,0.08)', stroke: '#463F6B' },
}

const RANGES = [
  { id: '1m', label: '1М', days: 31 },
  { id: '6m', label: '6М', days: 183 },
  { id: '1y', label: '1Г', days: 366 },
  { id: '5y', label: '5Л', days: 99999 },
]

export function PriceChart({ prices, iv }: { prices: [string, number, number | null][]; iv: number | null }) {
  const [range, setRange] = useState('1y')
  const [compare, setCompare] = useState(false)
  const data = useMemo(() => {
    if (!prices.length) return []
    const last = new Date(prices[prices.length - 1][0])
    const days = RANGES.find((r) => r.id === range)!.days
    const from = new Date(last.getTime() - days * 86400000)
    const slice = prices.filter(([d]) => new Date(d) >= from)
    const p0 = slice[0]?.[1]
    const b0 = slice.find((x) => x[2])?.[2]
    const step = slice.length > 600 ? Math.ceil(slice.length / 400) : 1
    return slice
      .filter((_, i) => i % step === 0 || i === slice.length - 1)
      .map(([date, close, bench]) => ({
        date,
        close,
        rel: p0 ? close / p0 - 1 : null,
        bench: bench && b0 ? bench / b0 - 1 : null,
      }))
  }, [prices, range])

  if (!data.length) return <div className="grid h-64 place-items-center text-sm muted">Цен пока нет</div>
  const up = data[data.length - 1].close >= data[0].close
  const color = up ? '#3DDC97' : '#FF6B81'
  const change = data[data.length - 1].close / data[0].close - 1

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-xl bg-ink-850 p-1">
          {RANGES.map((r) => (
            <button
              key={r.id}
              onClick={() => setRange(r.id)}
              className={clsx('rounded-lg px-3 py-1 text-sm', range === r.id ? 'bg-ink-700 text-paper' : 'muted hover:text-paper')}
            >
              {r.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-4 text-sm">
          <span className={clsx('num', up ? 'text-gain' : 'text-loss')}>{pct(change, 1, true)} за период</span>
          <label className="flex cursor-pointer items-center gap-2 muted">
            <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} className="accent-[#63B3FF]" />
            vs S&P 500
          </label>
        </div>
      </div>
      <div className="mt-4 h-64 sm:h-72">
        <ResponsiveContainer width="100%" height="100%">
          {compare ? (
            <LineChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="#221F2E" vertical={false} />
              <XAxis dataKey="date" tick={AX} tickLine={false} axisLine={false} minTickGap={48} tickFormatter={(d) => shortDate(d, range)} />
              <YAxis tick={AX} tickLine={false} axisLine={false} width={48} tickFormatter={(v) => pct(v, 0)} />
              <Tooltip {...TIP} labelFormatter={(l) => dateRu(String(l))} formatter={(v, n) => [pct(Number(v), 1, true), n === 'rel' ? 'Акция' : 'S&P 500']} />
              <Line dataKey="rel" stroke={color} strokeWidth={1.8} dot={false} isAnimationActive={false} />
              <Line dataKey="bench" stroke="#63B3FF" strokeWidth={1.4} strokeDasharray="4 3" dot={false} isAnimationActive={false} />
            </LineChart>
          ) : (
            <AreaChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="px" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity={0.28} />
                  <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#221F2E" vertical={false} />
              <XAxis dataKey="date" tick={AX} tickLine={false} axisLine={false} minTickGap={48} tickFormatter={(d) => shortDate(d, range)} />
              <YAxis
                tick={AX}
                tickLine={false}
                axisLine={false}
                width={56}
                domain={[(min: number) => Math.min(min, iv ?? min) * 0.95, (max: number) => Math.max(max, iv && iv < max * 1.6 ? iv : max) * 1.03]}
                tickFormatter={(v) => money(v, 0)}
              />
              <Tooltip {...TIP} labelFormatter={(l) => dateRu(String(l))} formatter={(v) => [money(Number(v)), 'Цена']} />
              <Area type="monotone" dataKey="close" stroke={color} strokeWidth={1.8} fill="url(#px)" isAnimationActive={false} />
            </AreaChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  )
}

function shortDate(d: string, range: string) {
  const dt = new Date(d + 'T00:00:00')
  if (range === '5y') return dt.toLocaleDateString('ru-RU', { year: 'numeric' })
  if (range === '1m') return dt.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
  return dt.toLocaleDateString('ru-RU', { month: 'short' })
}

type Series = { key: string; name: string; color: string; kind?: 'bar' | 'line' }

export function HistoryChart({ data, series, unit = 'money', height = 200 }: { data: Record<string, number | null>[]; series: Series[]; unit?: 'money' | 'pct' | 'eps' | 'shares'; height?: number }) {
  const fmt = (v: number) => (unit === 'pct' ? pct(v, 0) : unit === 'eps' ? money(v, 2) : unit === 'shares' ? bigShort(v) : bigShort(v))
  const tipFmt = (v: number) => (unit === 'pct' ? pct(v, 1) : unit === 'eps' ? money(v, 2) : unit === 'shares' ? bigShort(v) : `$${bigShort(v)}`)
  const hasData = data.some((d) => series.some((s) => isNum(d[s.key])))
  if (!hasData) return <div className="grid place-items-center text-sm muted" style={{ height }}>Нет данных в отчётности</div>
  const lineOnly = series.every((s) => s.kind === 'line')
  const Chart = lineOnly ? LineChart : BarChart
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <Chart data={data} margin={{ top: 6, right: 4, bottom: 0, left: 0 }} barGap={2}>
          <CartesianGrid stroke="#221F2E" vertical={false} />
          <XAxis dataKey="year" tick={AX} tickLine={false} axisLine={false} tickFormatter={(y) => `’${String(y).slice(2)}`} />
          <YAxis tick={AX} tickLine={false} axisLine={false} width={52} tickFormatter={fmt} />
          <Tooltip {...TIP} formatter={(v, n) => [tipFmt(Number(v)), series.find((s) => s.key === n)?.name ?? n]} />
          {series.map((s) =>
            lineOnly ? (
              <Line key={s.key} dataKey={s.key} stroke={s.color} strokeWidth={2} dot={{ r: 2, fill: s.color }} isAnimationActive={false} connectNulls />
            ) : (
              <Bar key={s.key} dataKey={s.key} fill={s.color} radius={[3, 3, 0, 0]} isAnimationActive={false} maxBarSize={18} />
            ),
          )}
        </Chart>
      </ResponsiveContainer>
    </div>
  )
}

export function Legend({ items }: { items: { name: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm muted">
      {items.map((i) => (
        <span key={i.name} className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm" style={{ background: i.color }} />
          {i.name}
        </span>
      ))}
    </div>
  )
}
