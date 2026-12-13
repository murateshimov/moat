import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowLeft, Check, ChevronDown, Minus, Plus, Star, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Change, ErrorBox, Skeleton, Stat, TickerMark, VerdictTag } from '../components/bits'
import { HistoryChart, Legend, PriceChart } from '../components/charts'
import { GroupRows, QualityBar } from '../components/QualityBar'
import { MosLabel, ValueBar } from '../components/ValueBar'
import { api } from '../lib/api'
import { INDEX_RU, VERDICTS, big, checkValue, dateRu, isNum, money, num, pct, score, sectorRu } from '../lib/format'
import type { Check as CheckT, CompanyDetail } from '../lib/types'

const GROUP_ORDER = ['returns', 'consistency', 'moat', 'debt', 'cash', 'capital', 'price']

export default function Company() {
  const { ticker = '' } = useParams()
  const nav = useNavigate()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['company', ticker], queryFn: () => api.company(ticker), refetchInterval: 3 * 60_000 })
  const broker = useQuery({ queryKey: ['broker'], queryFn: api.broker })
  const brokerList = broker.data?.tickers ?? []
  const watch = useMutation({
    mutationFn: (on: boolean) => api.watch(ticker, on),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['company', ticker] })
      qc.invalidateQueries({ queryKey: ['watchlist'] })
    },
  })

  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />
  const c = q.data
  if (!c)
    return (
      <div className="space-y-6">
        <Skeleton className="h-16 w-2/3" />
        <Skeleton className="h-72" />
        <Skeleton className="h-64" />
      </div>
    )

  return (
    <div>
      <button onClick={() => (history.length > 1 ? nav(-1) : nav('/screener'))} className="mb-6 inline-flex items-center gap-1.5 text-sm muted hover:text-paper">
        <ArrowLeft size={16} /> Назад
      </button>

      {/* Шапка */}
      <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-center gap-4">
          <TickerMark ticker={c.ticker} size="lg" />
          <div className="min-w-0">
            <h1 className="display text-[22px] leading-tight text-paper sm:text-[30px]">{c.name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm muted">
              <span className="text-paper-dim">{c.ticker}</span>
              <span>{sectorRu(c.sector)}</span>
              {c.indices.map((i) => (
                <span key={i} className="rounded-md border border-ink-700 px-1.5 py-px text-xs">
                  {INDEX_RU[i] ?? i}
                </span>
              ))}
              {brokerList.length > 0 &&
                (brokerList.includes(c.ticker) ? (
                  <span className="rounded-md border border-gain/40 px-1.5 py-px text-xs text-gain">есть у брокера</span>
                ) : (
                  <span className="rounded-md border border-ink-700 px-1.5 py-px text-xs">нет в списке брокера</span>
                ))}
            </div>
          </div>
        </div>
        <div className="flex items-end justify-between gap-6 sm:block sm:text-right">
          <div>
            <div className="display num text-[34px] leading-none text-paper sm:text-[40px]">{money(c.price)}</div>
            <div className="mt-2 text-sm">
              <Change value={c.change_1d} /> <span className="muted">за день</span>
            </div>
          </div>
          <div className="flex gap-2 sm:mt-4 sm:justify-end">
            <button onClick={() => watch.mutate(!c.watched)} className={clsx('btn-ghost', c.watched && 'border-accent/50 text-accent-soft')} disabled={watch.isPending}>
              <Star size={16} fill={c.watched ? 'currentColor' : 'none'} />
              {c.watched ? 'В избранном' : 'В избранное'}
            </button>
            <Link to={`/portfolio?add=${c.ticker}`} className="btn-ghost">
              <Plus size={16} /> <span className="hidden sm:inline">В портфель</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Вывод */}
      <section className="panel mt-8 grid gap-6 p-5 sm:p-6 lg:grid-cols-[1.3fr_1fr_1fr_1fr] lg:items-center">
        <div>
          <VerdictTag verdict={c.verdict} className="text-base" />
          <p className="mt-2 text-paper-dim">{VERDICTS[c.verdict].long}</p>
        </div>
        <div className="grid grid-cols-3 gap-4 lg:contents">
          <Stat label="Качество" value={<span className="display text-xl sm:text-2xl">{score(c.quality)}<span className="text-sm muted sm:text-base"> / 100</span></span>} />
          <Stat label="Запас прочности" value={<MosLabel mos={c.margin_of_safety} className="display text-xl sm:text-2xl" />} />
          <Stat label="Доходность" value={<span className="display text-xl sm:text-2xl">{isNum(c.expected_return) ? pct(c.expected_return, 1) : '—'}</span>} hint="в год на 10 лет" />
        </div>
      </section>

      <section className="panel mt-6 p-5 sm:p-6">
        <PriceChart prices={c.prices} iv={c.intrinsic_value} />
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.25fr_1fr]">
        <ValuationPanel c={c} />
        <section className="panel p-5 sm:p-6">
          <div className="flex items-baseline justify-between">
            <h2 className="h-section">Качество бизнеса</h2>
            <span className="display num text-2xl text-paper">{score(c.quality)}</span>
          </div>
          <QualityBar components={c.components} className="mt-4" />
          <div className="mt-6">
            <GroupRows components={c.components} />
          </div>
          <p className="mt-6 text-sm muted">
            {c.years} {c.years === 1 ? 'год' : c.years < 5 ? 'года' : 'лет'} отчётности SEC. Посчитано {dateRu(c.computed_at, true)}.
          </p>
        </section>
      </div>

      <Checklist checks={c.checks} />
      <History c={c} />
      <KeyMetrics c={c} />

      <p className="mt-12 max-w-2xl text-sm muted">
        Модель не оценивает менеджмент, понятность бизнеса и устойчивость конкурентного преимущества — это решает инвестор. Прочитайте последний отчёт 10-K
        {c.cik ? (
          <>
            {' '}
            на{' '}
            <a className="text-accent-soft underline underline-offset-4" href={`https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${c.cik}&type=10-K`} target="_blank" rel="noreferrer">
              сайте SEC
            </a>
          </>
        ) : null}
        .
      </p>
    </div>
  )
}

function ValuationPanel({ c }: { c: CompanyDetail }) {
  const v = c.valuation
  const sc = v.scenarios
  return (
    <section className="panel p-5 sm:p-6">
      <h2 className="h-section">Цена и внутренняя стоимость</h2>
      {isNum(v.intrinsic_value) ? (
        <>
          <ValueBar price={c.price} iv={v.intrinsic_value} bear={sc?.bear} bull={sc?.bull} buyBelow={v.buy_below} size="lg" className="mt-4" />
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-sm bg-accent/25" /> диапазон сценариев
            </span>
            {isNum(v.buy_below) && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-0 border-l border-dashed border-sky" /> цена для 15% в год
              </span>
            )}
          </div>
          <div className="mt-6 grid grid-cols-2 gap-5 sm:grid-cols-4">
            <Stat label="Пессимистично" value={money(sc?.bear)} />
            <Stat label="Базовая оценка" value={<span className="text-accent-soft">{money(sc?.base)}</span>} />
            <Stat label="Оптимистично" value={money(sc?.bull)} />
            <Stat label="Купить дешевле" value={<span className="text-sky">{money(v.buy_below)}</span>} hint="для 15% в год" />
          </div>
        </>
      ) : (
        <p className="mt-4 muted">
          Внутреннюю стоимость посчитать нельзя: доходы собственника за последние 3 года отрицательные или данных недостаточно. Баффет такие компании не оценивает — будущее
          слишком непредсказуемо.
        </p>
      )}
      <details className="group mt-6 rounded-xl bg-ink-850 p-4">
        <summary className="flex cursor-pointer list-none items-center justify-between text-sm text-paper-dim">
          Как посчитано
          <ChevronDown size={16} className="transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-3 space-y-2 text-sm muted">
          <p>
            База — средние «доходы собственника» за 3 года: чистая прибыль + амортизация − капвложения ={' '}
            <span className="num text-paper">${big(v.owner_earnings_base).replace('$', '')}</span>.
          </p>
          <p>
            Рост в модели <span className="num text-paper">{pct(v.growth)}</span> в год первые 5 лет, затем вдвое медленнее. Это медиана из:{' '}
            {v.growth_inputs.map((g, i) => (
              <span key={g.source}>
                {i > 0 && ', '}
                {g.source.toLowerCase()} {pct(g.value)}
              </span>
            ))}
            . Верхний предел — {pct(v.params.max_growth, 0)}.
          </p>
          <p>
            Ставка дисконтирования {pct(v.params.discount_rate, 0)}, рост после 10-го года {pct(v.params.terminal_growth, 0)}.
            {isNum(v.exit_pe) && (
              <>
                {' '}
                Ожидаемая доходность: прибыль на акцию через 10 лет ≈ {money(v.future_eps)}, умноженная на P/E {num(v.exit_pe)}, плюс дивиденды.
              </>
            )}
          </p>
        </div>
      </details>
    </section>
  )
}

function Checklist({ checks }: { checks: CheckT[] }) {
  const groups = useMemo(() => {
    const titles: Record<string, string> = {
      returns: 'Доходность капитала',
      consistency: 'Стабильная прибыль',
      moat: 'Экономический ров',
      debt: 'Долговая нагрузка',
      cash: 'Денежный поток',
      capital: 'Распоряжение капиталом',
      price: 'Цена',
    }
    return GROUP_ORDER.map((g) => ({ id: g, title: titles[g], items: checks.filter((c) => c.group === g) })).filter((g) => g.items.length)
  }, [checks])
  const passed = checks.filter((c) => c.pass === true).length
  const known = checks.filter((c) => c.pass !== null).length

  return (
    <section className="mt-12">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="h-section">Проверка по критериям Баффета</h2>
        <span className="num text-sm muted">
          выполнено {passed} из {known}
        </span>
      </div>
      <div className="mt-5 grid gap-6 md:grid-cols-2">
        {groups.map((g) => (
          <div key={g.id} className="panel p-2">
            <div className="px-3 pb-1 pt-3 text-sm muted">{g.title}</div>
            {g.items.map((c) => (
              <details key={c.id} className="group rounded-xl px-3 py-2.5 open:bg-ink-850">
                <summary className="flex cursor-pointer list-none items-center gap-3">
                  <PassIcon pass={c.pass} />
                  <span className="flex-1 text-paper-dim">{c.title}</span>
                  <span className="num text-right text-paper">{checkValue(c.value, c.unit)}</span>
                </summary>
                <div className="ml-8 mt-2 text-sm muted">
                  <div>Норма: {c.rule}</div>
                  <p className="mt-1">{c.why}</p>
                </div>
              </details>
            ))}
          </div>
        ))}
      </div>
    </section>
  )
}

function PassIcon({ pass }: { pass: boolean | null }) {
  if (pass === null)
    return (
      <span className="grid h-5 w-5 place-items-center rounded-full border border-ink-600 text-mist" aria-label="нет данных">
        <Minus size={12} />
      </span>
    )
  return pass ? (
    <span className="grid h-5 w-5 place-items-center rounded-full bg-gain/20 text-gain" aria-label="выполнено">
      <Check size={13} strokeWidth={3} />
    </span>
  ) : (
    <span className="grid h-5 w-5 place-items-center rounded-full bg-loss/15 text-loss" aria-label="не выполнено">
      <X size={13} strokeWidth={3} />
    </span>
  )
}

function History({ c }: { c: CompanyDetail }) {
  const rows = useMemo(
    () =>
      c.financials.map((f) => {
        const fcf = isNum(f.cfo) && isNum(f.capex) ? f.cfo - f.capex : null
        const oe = isNum(f.net_income) && isNum(f.dna) && isNum(f.capex) ? f.net_income + f.dna - f.capex : null
        return {
          year: f.fiscal_year,
          revenue: f.revenue,
          net_income: f.net_income,
          gm: isNum(f.gross_profit) && f.revenue ? f.gross_profit / f.revenue : null,
          nm: isNum(f.net_income) && f.revenue ? f.net_income / f.revenue : null,
          roe: isNum(f.net_income) && f.equity && f.equity > 0 ? f.net_income / f.equity : null,
          fcf,
          oe,
          eps: f.eps,
          debt: f.long_term_debt,
          shares: f.shares_diluted,
        }
      }),
    [c.financials],
  )
  if (!rows.length) return null
  const charts = [
    { title: 'Выручка и чистая прибыль', series: [{ key: 'revenue', name: 'Выручка', color: '#463F6B' }, { key: 'net_income', name: 'Чистая прибыль', color: '#3DDC97' }] },
    { title: 'Маржа и ROE', unit: 'pct' as const, series: [{ key: 'gm', name: 'Валовая маржа', color: '#8B7BFF', kind: 'line' as const }, { key: 'nm', name: 'Чистая маржа', color: '#3DDC97', kind: 'line' as const }, { key: 'roe', name: 'ROE', color: '#63B3FF', kind: 'line' as const }] },
    { title: 'Прибыль на акцию', unit: 'eps' as const, series: [{ key: 'eps', name: 'EPS', color: '#8B7BFF' }] },
    { title: 'Свободный денежный поток', series: [{ key: 'fcf', name: 'FCF', color: '#3DDC97' }, { key: 'oe', name: 'Доходы собственника', color: '#8B7BFF' }] },
    { title: 'Долгосрочный долг и прибыль', series: [{ key: 'debt', name: 'Долг', color: '#FF6B81' }, { key: 'net_income', name: 'Чистая прибыль', color: '#3DDC97' }] },
    { title: 'Акций в обращении', unit: 'shares' as const, series: [{ key: 'shares', name: 'Акций', color: '#63B3FF', kind: 'line' as const }] },
  ]
  return (
    <section className="mt-12">
      <h2 className="h-section">История за {rows.length} лет</h2>
      <div className="mt-5 grid gap-6 md:grid-cols-2">
        {charts.map((ch) => (
          <div key={ch.title} className="panel p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-paper">{ch.title}</h3>
              <Legend items={ch.series} />
            </div>
            <div className="mt-4">
              <HistoryChart data={rows} series={ch.series} unit={ch.unit} />
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

function KeyMetrics({ c }: { c: CompanyDetail }) {
  const m = c.metrics as Record<string, number | null>
  const items: [string, string][] = [
    ['Капитализация', big(c.market_cap)],
    ['P/E', num(m.pe)],
    ['P/B', num(m.pb)],
    ['P/S', num(m.ps)],
    ['Доходность по прибыли', pct(m.earnings_yield)],
    ['Доходность FCF', pct(m.fcf_yield)],
    ['Дивидендная доходность', pct(m.dividend_yield)],
    ['ROE за 5 лет', pct(m.roe_avg5)],
    ['ROIC за 5 лет', pct(m.roic_avg5)],
    ['Операционная маржа', pct(m.op_margin_avg5)],
    ['Рост выручки в год', pct(m.revenue_cagr)],
    ['Текущая ликвидность', num(m.current_ratio)],
    ['Чистый кэш', big(m.net_cash)],
    ['Доля выплат дивидендов', pct(m.payout_ratio, 0)],
    ['За год', pct(c.change_1y, 1, true)],
  ]
  return (
    <section className="mt-12">
      <h2 className="h-section">Показатели</h2>
      <div className="panel mt-5 grid grid-cols-2 gap-x-6 gap-y-5 p-5 sm:grid-cols-3 sm:p-6 lg:grid-cols-5">
        {items.map(([k, v]) => (
          <Stat key={k} label={k} value={v} />
        ))}
      </div>
    </section>
  )
}
