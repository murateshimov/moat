import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { ChevronDown, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CompanyLink, Empty, ErrorBox, ScoreNum, Skeleton, VerdictTag } from '../components/bits'
import { AX, TIP } from '../components/charts'
import { MosLabel, ValueBar } from '../components/ValueBar'
import { api } from '../lib/api'
import { bigShort, isNum, money, num, pct, plural } from '../lib/format'
import { BROKERS, DEFAULT_PLAN, buildPlan, pickCandidates, projection } from '../lib/planner'
import type { PlanSettings, Summary } from '../lib/types'

export default function Portfolio() {
  const qc = useQueryClient()
  const companies = useQuery({ queryKey: ['companies'], queryFn: api.companies, staleTime: 5 * 60_000 })
  const overview = useQuery({ queryKey: ['overview'], queryFn: api.overview })
  const holdings = useQuery({ queryKey: ['holdings'], queryFn: api.holdings })
  const watch = useQuery({ queryKey: ['watchlist'], queryFn: api.watchlist })
  const planQ = useQuery({ queryKey: ['plan'], queryFn: api.plan })
  const broker = useQuery({ queryKey: ['broker'], queryFn: api.broker })
  const available = useMemo(() => new Set(broker.data?.tickers ?? []), [broker.data])
  const [plan, setPlan] = useState<PlanSettings | null>(null)
  const save = useMutation({ mutationFn: api.savePlan })
  const timer = useRef<number>()

  useEffect(() => {
    if (planQ.data && overview.data && !plan) {
      // в демо нет реальной Berkshire — ядром служит SPY
      const demoCore = overview.data.demo && !planQ.data.coreTicker ? { coreTicker: 'SPY' } : {}
      setPlan({ ...DEFAULT_PLAN, ...demoCore, ...planQ.data })
    }
  }, [planQ.data, overview.data, plan])

  const set = (patch: Partial<PlanSettings>) => {
    setPlan((p) => {
      const next = { ...(p ?? DEFAULT_PLAN), ...patch }
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => save.mutate(next), 600)
      return next
    })
  }

  const byTicker = useMemo(() => Object.fromEntries((companies.data?.items ?? []).map((c) => [c.ticker, c])), [companies.data])
  const prices = useMemo(() => {
    const p: Record<string, number | null> = {}
    for (const c of companies.data?.items ?? []) p[c.ticker] = c.price
    const b = overview.data?.benchmark
    if (b?.series.length) p[b.ticker] = b.series[b.series.length - 1][1]
    Object.assign(p, companies.data?.extra_prices ?? {})
    return p
  }, [companies.data, overview.data])

  const picks = useMemo(() => (plan ? pickCandidates(companies.data?.items ?? [], plan, available) : []), [companies.data, plan, available])
  const result = useMemo(
    () => (plan ? buildPlan(plan, picks, holdings.data ?? [], prices, byTicker[plan.coreTicker]?.name ?? 'Индексный фонд S&P 500') : null),
    [plan, picks, holdings.data, prices, byTicker],
  )

  if (companies.error) return <ErrorBox error={companies.error} onRetry={() => companies.refetch()} />
  const loading = !plan || !result || companies.isLoading || holdings.isLoading

  return (
    <div>
      <h1 className="h-page">Портфель</h1>
      <p className="mt-2 max-w-2xl muted">
        План для небольших сумм: часть идёт в ядро (индексный фонд или Berkshire), остальное — в несколько качественных компаний со скидкой. Число сделок и комиссия под контролем.
      </p>

      {loading ? (
        <Skeleton className="mt-8 h-56" />
      ) : (
        <>
          <NextStep plan={plan} result={result} byTicker={byTicker} />
          <Settings plan={plan} set={set} saving={save.isPending} listSize={available.size} />
          <Targets result={result} byTicker={byTicker} picksCount={picks.length} plan={plan} />
          <Holdings byTicker={byTicker} prices={prices} onChange={() => qc.invalidateQueries({ queryKey: ['holdings'] })} />
          <Watchlist tickers={watch.data ?? []} byTicker={byTicker} />
          <BrokerTickers tickers={broker.data?.tickers ?? []} byTicker={byTicker} />
          <Growth plan={plan} invested={result.portfolioValue - result.available} />
        </>
      )}
    </div>
  )
}

type Result = ReturnType<typeof buildPlan>

function NextStep({ plan, result, byTicker }: { plan: PlanSettings; result: Result; byTicker: Record<string, Summary> }) {
  return (
    <section className="relative mt-8 overflow-hidden rounded-3xl border border-accent/30 bg-[radial-gradient(120%_140%_at_0%_0%,rgba(139,123,255,0.22),transparent_55%),linear-gradient(180deg,#1C1A29,#15141E)] shadow-glow">
      <div className="p-5 sm:p-7">
        <h2 className="display text-2xl text-paper">Покупка в этом месяце</h2>
        <p className="mt-1 text-sm muted">
          Доступно <span className="num text-paper">{money(result.available)}</span>: взнос {money(plan.monthly)}
          {plan.cash > 0 && <> и свободные {money(plan.cash)}</>}. Сделка от <span className="num">{money(result.minTrade, 0)}</span> — тогда комиссия не больше {pct(plan.maxFeePct)}.
        </p>

        {result.trades.length > 0 ? (
          <ul className="mt-6 space-y-3">
            {result.trades.map((t) => (
              <li key={t.ticker} className="flex flex-col gap-2 rounded-2xl border border-white/[0.06] bg-ink-950/50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-baseline gap-3">
                  <span className="display num text-3xl text-accent-soft">{num(t.shares, plan.fractional ? 3 : 0)}</span>
                  <div>
                    <div className="text-paper">
                      {Number.isInteger(t.shares) ? plural(t.shares, 'акция', 'акции', 'акций') : 'акции'}{' '}
                      {byTicker[t.ticker] ? (
                        <Link to={`/c/${t.ticker}`} className="font-medium underline decoration-ink-600 underline-offset-4 hover:text-accent-soft">
                          {t.ticker}
                        </Link>
                      ) : (
                        <span className="font-medium">{t.ticker}</span>
                      )}
                    </div>
                    <div className="text-sm muted">
                      {t.name}
                      {t.kind === 'core' && ' (ядро портфеля)'}
                    </div>
                  </div>
                </div>
                <div className="text-sm sm:text-right">
                  <div className="num text-paper">
                    {money(t.cost)} <span className="muted">по {money(t.price)}</span>
                  </div>
                  <div className={clsx('num', t.feePct > plan.maxFeePct ? 'text-loss' : 'muted')}>
                    комиссия {money(t.fee)} ({pct(t.feePct)})
                  </div>
                </div>
              </li>
            ))}
            {result.leftover > 0.5 && (
              <li className="px-1 text-sm muted">
                Останется <span className="num text-paper">{money(result.leftover)}</span> — перейдёт на следующий месяц.
              </li>
            )}
          </ul>
        ) : result.saveFor ? (
          <div className="mt-6 rounded-xl bg-ink-950/40 p-4">
            <div className="text-paper">Пока копим</div>
            <p className="mt-1 text-sm muted">
              Не хватает <span className="num text-paper">{money(result.saveFor.need)}</span>
              {Number.isFinite(result.saveFor.months) && (
                <>
                  {' '}
                  — это примерно {result.saveFor.months} {plural(result.saveFor.months, 'месяц', 'месяца', 'месяцев')} взносов
                </>
              )}
              . Мелкие покупки сейчас отдали бы слишком большую долю на комиссию. Укажите накопленную сумму в поле «Свободные деньги», когда она соберётся.
            </p>
          </div>
        ) : (
          <div className="mt-6 rounded-xl bg-ink-950/40 p-4 text-sm muted">Портфель совпадает с целевым. Новые деньги можно оставить до следующего месяца.</div>
        )}

        {result.unaffordable.length > 0 && (
          <p className="mt-4 text-sm muted">
            Слишком дорогие для текущей суммы: {result.unaffordable.map((u) => `${u.ticker} (${money(u.price)})`).join(', ')}.
            {!plan.fractional && ' Если брокер поддерживает дробные акции, включите их в настройках.'}
            {result.unaffordable.some((u) => u.ticker === plan.coreTicker) &&
              ' Для ядра можно выбрать другой фонд на S&P 500 с паем дешевле месячного взноса — укажите его тикер в настройках.'}
          </p>
        )}
        {!result.targets.find((t) => t.kind === 'core')?.price && plan.coreShare > 0 && (
          <p className="mt-4 text-sm text-amber">
            Цены фонда {plan.coreTicker} пока нет в базе. Она появится после ближайшего обновления цен.
          </p>
        )}
      </div>
    </section>
  )
}

function Settings({ plan, set, saving, listSize }: { plan: PlanSettings; set: (p: Partial<PlanSettings>) => void; saving: boolean; listSize: number }) {
  const b = BROKERS[plan.broker] ?? BROKERS.custom
  const n = (s: string) => {
    const v = Number(s.replace(',', '.'))
    return Number.isFinite(v) ? v : 0
  }
  return (
    <details className="panel group mt-6" open={false}>
      <summary className="flex cursor-pointer list-none items-center justify-between p-5 sm:px-7">
        <span className="text-paper">Настройки плана</span>
        <span className="flex items-center gap-3 text-sm muted">
          {saving ? 'Сохраняем…' : `${money(plan.monthly, 0)} в месяц`}
          <ChevronDown size={18} className="transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <div className="grid gap-5 border-t border-ink-800 p-5 sm:grid-cols-2 sm:px-7 lg:grid-cols-3">
        <div className="sm:col-span-2 lg:col-span-3">
          <span className="text-sm muted">Брокер</span>
          <div className="mt-2 flex flex-wrap gap-2">
            {Object.entries(BROKERS).map(([id, br]) => (
              <button key={id} type="button" onClick={() => set({ broker: id, ...br.patch })} className={clsx('chip', plan.broker === id && 'chip-on')}>
                {br.label}
              </button>
            ))}
          </div>
          <p className="mt-2 max-w-2xl text-sm muted">{b.hint}</p>
        </div>
        <Num label="Взнос в месяц, $" value={plan.monthly} onChange={(v) => set({ monthly: n(v) })} />
        <Num label="Свободные деньги на счёте, $" value={plan.cash} onChange={(v) => set({ cash: n(v) })} />
        <Num label="Комиссия за сделку, $" value={plan.feeFixed} onChange={(v) => set({ feeFixed: n(v) })} hint="фиксированная часть" />
        <Num label="Комиссия, % от суммы" value={+(plan.feePct * 100).toFixed(3)} onChange={(v) => set({ feePct: n(v) / 100 })} />
        <Num label="Допустимая комиссия, %" value={+(plan.maxFeePct * 100).toFixed(2)} onChange={(v) => set({ maxFeePct: Math.max(n(v), 0.1) / 100 })} hint="из неё считается минимальная сделка" />
        <Num label="Минимальная сделка, $" value={plan.minOrder} onChange={(v) => set({ minOrder: n(v) })} hint="ограничение брокера, если есть" />
        <Num label="Ядро портфеля (тикер)" value={plan.coreTicker} text onChange={(v) => set({ coreTicker: v.toUpperCase().replace('.', '-').slice(0, 8) })} hint="фонд на S&P 500 или BRK-B, если ETF у брокера нет" />
        <Slider label="Сделок в месяц не больше" value={plan.maxTrades} min={1} max={8} step={1} fmt={String} onChange={(v) => set({ maxTrades: v })} />
        <Slider label="Доля индексного фонда" value={plan.coreShare * 100} min={0} max={100} step={10} fmt={(v) => `${v}%`} onChange={(v) => set({ coreShare: v / 100 })} />
        <Slider label="Компаний в портфеле" value={plan.positions} min={3} max={12} step={1} fmt={String} onChange={(v) => set({ positions: v })} />
        <Slider label="Не больше из одного сектора" value={plan.perSector} min={1} max={4} step={1} fmt={String} onChange={(v) => set({ perSector: v })} />
        <Slider label="Качество не ниже" value={plan.minQuality} min={50} max={90} step={5} fmt={String} onChange={(v) => set({ minQuality: v })} />
        <Slider label="Запас прочности от" value={plan.minMos * 100} min={0} max={50} step={5} fmt={(v) => `${v}%`} onChange={(v) => set({ minMos: v / 100 })} />
        <div className="space-y-3">
          <Toggle label="Брокер продаёт дробные акции" on={plan.fractional} onChange={(v) => set({ fractional: v })} />
          <Toggle label="Предпочитать малые компании" on={plan.smallCapBias} onChange={(v) => set({ smallCapBias: v })} />
          <Toggle label={listSize ? `Только акции из списка брокера (${listSize})` : 'Только акции из списка брокера'} on={plan.onlyAvailable} onChange={(v) => set({ onlyAvailable: v })} />
          {plan.onlyAvailable && !listSize && <p className="text-xs muted">Список пуст, поэтому план берёт все компании. Заполните его в разделе ниже.</p>}
        </div>
      </div>
    </details>
  )
}

function Targets({ result, byTicker, picksCount, plan }: { result: Result; byTicker: Record<string, Summary>; picksCount: number; plan: PlanSettings }) {
  return (
    <section className="mt-12">
      <h2 className="h-section">Целевой портфель</h2>
      <p className="mt-1 muted">
        {picksCount < plan.positions
          ? `Под условия подходит ${picksCount} ${plural(picksCount, 'компания', 'компании', 'компаний')} из ${plan.positions}. Остальное идёт в ядро портфеля, пока не появятся новые кандидаты.`
          : 'Состав пересчитывается вместе с ценами. Уже купленные позиции не продаются автоматически.'}
      </p>
      <div className="panel mt-5 divide-y divide-ink-800">
        {result.targets.map((t) => {
          const s = byTicker[t.ticker]
          return (
            <div key={t.ticker} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-5 py-3.5 sm:grid-cols-[minmax(0,1.6fr)_1fr_120px_110px]">
              {s ? (
                <CompanyLink s={s} />
              ) : (
                <div>
                  <div className="text-paper">{t.ticker}</div>
                  <div className="text-sm muted">{t.name}</div>
                </div>
              )}
              <div className="hidden sm:block">{s ? <ValueBar price={s.price} iv={s.intrinsic_value} /> : <span className="text-sm muted">ядро портфеля</span>}</div>
              <div className="text-right text-sm sm:text-base">
                <div className="num text-paper">{pct(t.weight, 0)}</div>
                <div className="num text-sm muted">сейчас {pct(t.currentWeight, 0)}</div>
              </div>
              <div className="col-span-2 flex items-center justify-between text-sm sm:col-span-1 sm:block sm:text-right">
                {s ? <MosLabel mos={s.margin_of_safety} /> : <span className="muted">—</span>}
                <div className="muted sm:mt-0.5">{money(t.price)}</div>
              </div>
            </div>
          )
        })}
      </div>
      {result.offPlan.length > 0 && (
        <p className="mt-3 text-sm muted">
          Вне плана: {result.offPlan.map((o) => o.ticker).join(', ')}. Держите их, пока бизнес хороший, но не докупайте.
        </p>
      )}
    </section>
  )
}

function Holdings({ byTicker, prices, onChange }: { byTicker: Record<string, Summary>; prices: Record<string, number | null>; onChange: () => void }) {
  const [params, setParams] = useSearchParams()
  const holdings = useQuery({ queryKey: ['holdings'], queryFn: api.holdings })
  const [form, setForm] = useState({ ticker: params.get('add') ?? '', shares: '', price: '' })
  const [err, setErr] = useState<string | null>(null)
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    const t = params.get('add')
    if (t) {
      setForm((f) => ({ ...f, ticker: t, price: prices[t] ? String(prices[t]) : f.price }))
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [params, prices])

  const add = useMutation({
    mutationFn: () => api.addHolding({ ticker: form.ticker.trim(), shares: Number(form.shares.replace(',', '.')), avg_price: Number(form.price.replace(',', '.')) }),
    onSuccess: () => {
      setForm({ ticker: '', shares: '', price: '' })
      setErr(null)
      setParams({}, { replace: true })
      onChange()
    },
    onError: (e) => setErr(e instanceof Error ? e.message : 'Не удалось добавить'),
  })
  const del = useMutation({ mutationFn: api.deleteHolding, onSuccess: onChange })

  const rows = (holdings.data ?? []).map((h) => {
    const price = prices[h.ticker] ?? null
    const value = isNum(price) ? price * h.shares : null
    const cost = h.avg_price * h.shares
    return { h, price, value, cost, pl: isNum(value) ? value - cost : null, s: byTicker[h.ticker] }
  })
  const total = rows.reduce((a, r) => a + (r.value ?? 0), 0)
  const cost = rows.reduce((a, r) => a + r.cost, 0)
  const valid = form.ticker.trim() && Number(form.shares.replace(',', '.')) > 0 && Number(form.price.replace(',', '.')) > 0

  return (
    <section className="mt-12">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="h-section">Мои позиции</h2>
        {rows.length > 0 && (
          <div className="text-sm">
            <span className="num text-paper">{money(total)}</span>{' '}
            <span className={clsx('num', total - cost >= 0 ? 'text-gain' : 'text-loss')}>
              {total - cost >= 0 ? '+' : '−'}
              {money(Math.abs(total - cost))} ({pct(cost ? (total - cost) / cost : 0, 1, true)})
            </span>
          </div>
        )}
      </div>
      <div className="panel mt-5">
        {rows.length === 0 ? (
          <div className="p-5">
            <Empty title="Позиций пока нет">Добавьте купленные акции — план будет учитывать их при следующей покупке.</Empty>
          </div>
        ) : (
          <ul className="divide-y divide-ink-800">
            {rows.map((r) => (
              <li key={r.h.id} className="flex items-center gap-4 px-5 py-3.5">
                <div className="min-w-0 flex-1">
                  {r.s ? (
                    <CompanyLink s={r.s} sub={<span className="ml-2">{num(r.h.shares, r.h.shares % 1 ? 3 : 0)} шт. по {money(r.h.avg_price)}</span>} />
                  ) : (
                    <div>
                      <div className="text-paper">{r.h.ticker}</div>
                      <div className="text-sm muted">
                        {num(r.h.shares, r.h.shares % 1 ? 3 : 0)} шт. по {money(r.h.avg_price)}
                      </div>
                    </div>
                  )}
                  {r.s && (r.s.verdict === 'weak' || (isNum(r.s.quality) && r.s.quality < 55)) && (
                    <div className="mt-1 text-sm text-loss">Качество бизнеса снизилось — стоит пересмотреть позицию</div>
                  )}
                  {r.s && isNum(r.s.margin_of_safety) && r.s.margin_of_safety < -0.5 && (
                    <div className="mt-1 text-sm text-amber">Цена намного выше оценки — можно не докупать</div>
                  )}
                </div>
                <div className="text-right">
                  <div className="num text-paper">{money(r.value)}</div>
                  <div className={clsx('num text-sm', (r.pl ?? 0) >= 0 ? 'text-gain' : 'text-loss')}>{isNum(r.pl) ? pct(r.pl / r.cost, 1, true) : '—'}</div>
                </div>
                <button onClick={() => del.mutate(r.h.id)} className="rounded-lg p-2 muted hover:bg-ink-800 hover:text-loss" aria-label={`Удалить ${r.h.ticker}`}>
                  <Trash2 size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          ref={formRef}
          onSubmit={(e) => {
            e.preventDefault()
            if (valid) add.mutate()
          }}
          className="grid grid-cols-2 gap-3 border-t border-ink-800 p-5 sm:grid-cols-[1fr_1fr_1fr_auto]"
        >
          <input className="field col-span-2 uppercase sm:col-span-1" placeholder="Тикер" value={form.ticker} onChange={(e) => setForm({ ...form, ticker: e.target.value.toUpperCase() })} aria-label="Тикер" />
          <input className="field num" inputMode="decimal" placeholder="Количество" value={form.shares} onChange={(e) => setForm({ ...form, shares: e.target.value })} aria-label="Количество акций" />
          <input className="field num" inputMode="decimal" placeholder="Цена покупки, $" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} aria-label="Цена покупки" />
          <button className="btn-primary col-span-2 sm:col-span-1" disabled={!valid || add.isPending}>
            Добавить позицию
          </button>
          {err && <div className="col-span-2 text-sm text-loss sm:col-span-4">{err}</div>}
        </form>
      </div>
    </section>
  )
}

function Watchlist({ tickers, byTicker }: { tickers: string[]; byTicker: Record<string, Summary> }) {
  const items = tickers.map((t) => byTicker[t]).filter(Boolean)
  return (
    <section className="mt-12">
      <h2 className="h-section">Избранное</h2>
      <p className="mt-1 muted">Хорошие компании, за которыми вы следите в ожидании нужной цены.</p>
      {items.length === 0 ? (
        <div className="mt-5">
          <Empty title="Список пуст">Отмечайте звёздочкой компании на их странице. Например, из раздела «Отличный бизнес, но дорого» на обзоре.</Empty>
        </div>
      ) : (
        <div className="panel mt-5 divide-y divide-ink-800">
          {items.map((s) => (
            <div key={s.ticker} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-5 py-3.5 sm:grid-cols-[minmax(0,1.6fr)_1fr_auto]">
              <CompanyLink s={s} />
              <div className="order-last col-span-2 sm:order-none sm:col-span-1">
                <ValueBar price={s.price} iv={s.intrinsic_value} />
              </div>
              <div className="text-right text-sm">
                <VerdictTag verdict={s.verdict} />
                <div className="muted">
                  кач. <ScoreNum value={s.quality} />, запас <MosLabel mos={s.margin_of_safety} />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function BrokerTickers({ tickers, byTicker }: { tickers: string[]; byTicker: Record<string, Summary> }) {
  const qc = useQueryClient()
  const [text, setText] = useState<string | null>(null)
  const save = useMutation({
    mutationFn: (list: string[]) => api.saveBroker({ tickers: list, updated: new Date().toISOString() }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['broker'] })
      setText(null)
    },
  })
  const parse = (t: string) => [...new Set(t.toUpperCase().split(/[\s,;]+/).map((x) => x.trim().replace('.', '-')).filter((x) => /^[A-Z0-9-]{1,10}$/.test(x)))]
  const parsed = text !== null ? parse(text) : tickers
  const known = parsed.filter((t) => byTicker[t]).length
  const strong = parsed.filter((t) => byTicker[t]?.verdict === 'strong')

  return (
    <section className="mt-12">
      <h2 className="h-section">Акции, доступные у брокера</h2>
      <p className="mt-1 max-w-2xl muted">
        В MINVEST продаются не все американские компании. Скопируйте тикеры из приложения брокера: тогда план и скринер будут предлагать только то, что можно купить.
      </p>
      <div className="panel mt-5 p-5">
        {text === null ? (
          <>
            {tickers.length ? (
              <>
                <div className="text-paper">
                  В списке {tickers.length} {plural(tickers.length, 'тикер', 'тикера', 'тикеров')}, из них {known} есть в базе приложения
                  {strong.length > 0 && (
                    <>
                      , сильных кандидатов: <span className="text-gain">{strong.map((s) => s).join(', ')}</span>
                    </>
                  )}
                  .
                </div>
                <div className="scroll-thin mt-3 max-h-24 overflow-y-auto text-sm muted">{tickers.join(', ')}</div>
              </>
            ) : (
              <div className="text-sm muted">Список пока пуст.</div>
            )}
            <button className="btn-ghost mt-4" onClick={() => setText(tickers.join(', '))}>
              {tickers.length ? 'Изменить список' : 'Добавить тикеры'}
            </button>
          </>
        ) : (
          <>
            <textarea
              className="field min-h-[140px] font-sans uppercase"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="AAPL, KO, BRK-B, MSFT…"
              aria-label="Тикеры, доступные у брокера"
            />
            <div className="mt-2 text-sm muted">
              Распознано {parsed.length}, из них в базе {known}. Разделители — пробел, запятая или новая строка.
            </div>
            <div className="mt-4 flex gap-2">
              <button className="btn-primary" disabled={save.isPending} onClick={() => save.mutate(parsed)}>
                Сохранить список
              </button>
              <button className="btn-ghost" onClick={() => setText(null)}>
                Отмена
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

function Growth({ plan, invested }: { plan: PlanSettings; invested: number }) {
  const [years, setYears] = useState(20)
  const rates = [0.07, 0.1, 0.13]
  const data = useMemo(() => projection(invested + plan.cash, plan.monthly, years, rates), [invested, plan.cash, plan.monthly, years])
  const last = data[data.length - 1]
  const names = ['7% — консервативно', '10% — как S&P 500 в среднем', '13% — если отбор работает']
  const colors = ['#63B3FF', '#8B7BFF', '#3DDC97']
  return (
    <section className="mt-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="h-section">Сложный процент</h2>
          <p className="mt-1 muted">
            Взнос {money(plan.monthly, 0)} в месяц. Вложено за {years} {plural(years, 'год', 'года', 'лет')}: <span className="num text-paper">{money(last.contributed, 0)}</span>.
          </p>
        </div>
        <div className="flex gap-1 rounded-xl bg-ink-850 p-1">
          {[10, 20, 30].map((y) => (
            <button key={y} onClick={() => setYears(y)} className={clsx('rounded-lg px-3 py-1 text-sm', years === y ? 'bg-ink-700 text-paper' : 'muted hover:text-paper')}>
              {y} лет
            </button>
          ))}
        </div>
      </div>
      <div className="panel mt-5 p-5 sm:p-6">
        <div className="grid gap-4 sm:grid-cols-3">
          {rates.map((r, i) => (
            <div key={r}>
              <div className="text-sm muted">{names[i]}</div>
              <div className="display num mt-1 text-2xl" style={{ color: colors[i] }}>
                {money(last[`r${i}`], 0)}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-6 h-64">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="#221F2E" vertical={false} />
              <XAxis dataKey="year" tick={AX} tickLine={false} axisLine={false} tickFormatter={(y) => `${y} г.`} minTickGap={24} />
              <YAxis tick={AX} tickLine={false} axisLine={false} width={56} tickFormatter={(v) => `$${bigShort(v)}`} />
              <Tooltip {...TIP} labelFormatter={(y) => `Через ${y} ${plural(Number(y), 'год', 'года', 'лет')}`} formatter={(v, n) => [money(Number(v), 0), n === 'contributed' ? 'Вложено' : names[Number(String(n).slice(1))]]} />
              <Area dataKey="contributed" stroke="#463F6B" fill="#221F2E" fillOpacity={0.9} isAnimationActive={false} />
              {rates.map((_, i) => (
                <Line key={i} dataKey={`r${i}`} stroke={colors[i]} strokeWidth={2} dot={false} isAnimationActive={false} />
              ))}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <p className="mt-4 text-sm muted">Без учёта налогов, инфляции и комиссий. Доходность акций не гарантирована, в отдельные годы портфель может падать на 30–50%.</p>
      </div>
    </section>
  )
}

function Num({ label, value, onChange, hint, text }: { label: string; value: number | string; onChange: (v: string) => void; hint?: string; text?: boolean }) {
  const [local, setLocal] = useState(String(value))
  useEffect(() => {
    setLocal(String(value))
  }, [value])
  return (
    <label className="block">
      <span className="text-sm muted">{label}</span>
      <input
        className={clsx('field mt-1.5', !text && 'num')}
        inputMode={text ? 'text' : 'decimal'}
        value={local}
        onChange={(e) => {
          setLocal(e.target.value)
          onChange(e.target.value)
        }}
      />
      {hint && <span className="mt-1 block text-xs muted">{hint}</span>}
    </label>
  )
}

function Slider({ label, value, min, max, step, fmt, onChange }: { label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <div className="flex justify-between text-sm">
        <span className="muted">{label}</span>
        <span className="num text-paper">{fmt(Math.round(value))}</span>
      </div>
      <input type="range" className="mt-3 w-full" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex w-full items-center justify-between gap-3 text-left text-sm">
      <span className="text-paper-dim">{label}</span>
      <span className={clsx('relative h-6 w-10 shrink-0 rounded-full transition-colors', on ? 'bg-accent' : 'bg-ink-700')}>
        <span className={clsx('absolute top-0.5 h-5 w-5 rounded-full bg-paper transition-transform', on ? 'translate-x-[18px]' : 'translate-x-0.5')} />
      </span>
    </button>
  )
}
