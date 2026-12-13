import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts'
import { Change, CompanyLink, Empty, ErrorBox, PriceFreshness, ScoreNum, Skeleton, VerdictTag } from '../components/bits'
import { MosLabel, ValueBar } from '../components/ValueBar'
import { api } from '../lib/api'
import { dateRu, money, pct, plural, sectorRu } from '../lib/format'
import type { Summary } from '../lib/types'

export default function Overview() {
  const q = useQuery({ queryKey: ['overview'], queryFn: api.overview, refetchInterval: 3 * 60_000 })
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />
  const d = q.data

  if (d && d.counts.companies === 0) {
    return (
      <div className="max-w-xl">
        <h1 className="h-page">Данные загружаются</h1>
        <p className="mt-3 muted">
          Первая загрузка состава индексов, отчётности SEC и цен занимает 15–40 минут. Ход загрузки виден на странице{' '}
          <Link to="/data" className="text-accent-soft underline underline-offset-4">
            «Данные»
          </Link>
          .
        </p>
      </div>
    )
  }

  const strong = d?.counts.strong ?? 0
  const bench = d?.benchmark.series ?? []
  const benchChange = bench.length > 1 ? bench[bench.length - 1][1] / bench[0][1] - 1 : null

  return (
    <div>
      <section className="rise">
        <h1 className="h-page">Возможности сейчас</h1>
        {d ? (
          <p className="mt-3 max-w-2xl text-[17px] text-paper-dim">
            {strong > 0 ? (
              <>
                <span className="num text-paper">{strong}</span> из <span className="num">{d.counts.scored}</span>{' '}
                {plural(d.counts.scored, 'компании', 'компаний', 'компаний')} — качественный бизнес по цене минимум на четверть ниже оценки.
              </>
            ) : (
              <>Сейчас нет компаний, которые проходят критерии качества и стоят на 25% дешевле оценки. Ниже — ближайшие к этому.</>
            )}
            <PriceFreshness updated={d.updated} className="mt-2 block text-[15px] muted" />
          </p>
        ) : (
          <Skeleton className="mt-4 h-6 w-2/3" />
        )}
      </section>

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="panel overflow-hidden">
          <div className="hidden grid-cols-[minmax(0,2.2fr)_1fr_0.7fr_1.6fr_0.8fr] gap-4 border-b border-ink-700/70 px-5 py-3 text-sm muted md:grid">
            <div>Компания</div>
            <div className="text-right">Цена</div>
            <div className="text-right">Качество</div>
            <div>Цена и оценка</div>
            <div className="text-right">Запас</div>
          </div>
          {!d &&
            Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="border-b border-ink-800 px-5 py-4">
                <Skeleton className="h-10" />
              </div>
            ))}
          {d?.top.map((s) => <LedgerRow key={s.ticker} s={s} />)}
          {d && d.top.length === 0 && (
            <div className="p-5">
              <Empty title="Пока нечего показать">Анализ ещё не посчитан. Проверьте страницу «Данные».</Empty>
            </div>
          )}
          <Link to="/screener" className="block px-5 py-4 text-sm text-accent-soft hover:text-accent">
            Открыть все компании в скринере
          </Link>
        </section>

        <aside className="space-y-6">
          <section className="panel p-5">
            <div className="flex items-baseline justify-between">
              <h2 className="text-paper">S&P 500 за год</h2>
              <Change value={benchChange} />
            </div>
            <div className="mt-3 h-28">
              {bench.length > 1 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={bench.map(([date, close]) => ({ date, close }))} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                    <defs>
                      <linearGradient id="spx" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#63B3FF" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="#63B3FF" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <YAxis hide domain={['dataMin', 'dataMax']} />
                    <Tooltip
                      cursor={{ stroke: '#463F6B' }}
                      contentStyle={{ background: '#14131C', border: '1px solid #2C2A3B', borderRadius: 12, color: '#F2F0F8' }}
                      formatter={(v) => [money(Number(v)), 'SPY']}
                      labelFormatter={(l) => dateRu(String(l))}
                    />
                    <Area type="monotone" dataKey="close" stroke="#63B3FF" strokeWidth={1.6} fill="url(#spx)" isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <Skeleton className="h-full" />
              )}
            </div>
            <p className="mt-3 text-sm muted">Ориентир: индексный фонд на S&P 500 — то, что Баффет советует большинству инвесторов.</p>
          </section>

          <section className="panel p-5">
            <h2 className="text-paper">Где больше кандидатов</h2>
            <div className="mt-4 space-y-3">
              {(d?.sectors ?? []).filter((s) => s.strong > 0).slice(0, 6).map((s) => {
                const max = Math.max(...(d?.sectors ?? []).map((x) => x.strong), 1)
                return (
                  <Link key={s.sector} to={`/screener?sector=${encodeURIComponent(s.sector)}&preset=buffett`} className="block group">
                    <div className="flex justify-between text-sm">
                      <span className="text-paper-dim group-hover:text-paper">{sectorRu(s.sector)}</span>
                      <span className="num muted">
                        {s.strong} из {s.count}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 rounded-full bg-ink-700/60">
                      <div className="h-full rounded-full bg-gain/70" style={{ width: `${(s.strong / max) * 100}%` }} />
                    </div>
                  </Link>
                )
              })}
              {d && d.sectors.every((s) => s.strong === 0) && <div className="text-sm muted">Сильных кандидатов нет ни в одном секторе.</div>}
            </div>
          </section>
        </aside>
      </div>

      {d && d.affordable.length > 0 && (
        <section className="mt-12">
          <h2 className="h-section">До $60 за акцию</h2>
          <p className="mt-1 muted">Можно купить целую акцию даже при небольшом ежемесячном взносе.</p>
          <div className="scroll-thin -mx-4 mt-5 flex gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3">
            {d.affordable.map((s) => (
              <Link key={s.ticker} to={`/c/${s.ticker}`} className="panel block w-[78vw] max-w-[320px] shrink-0 p-5 hover:border-ink-600 sm:w-auto sm:max-w-none">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-paper">{s.name}</div>
                    <div className="text-sm muted">{s.ticker}</div>
                  </div>
                  <div className="display num text-2xl text-paper">{money(s.price)}</div>
                </div>
                <ValueBar price={s.price} iv={s.intrinsic_value} className="mt-5" />
                <div className="mt-3 flex justify-between text-sm">
                  <span className="muted">
                    Запас <MosLabel mos={s.margin_of_safety} />
                  </span>
                  <span className="muted">
                    Качество <ScoreNum value={s.quality} />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {d && d.great_expensive.length > 0 && (
        <section className="mt-12">
          <h2 className="h-section">Отличный бизнес, но дорого</h2>
          <p className="mt-1 muted">Компании проходят критерии качества. Добавьте в избранное и ждите просадки рынка.</p>
          <div className="panel mt-5 divide-y divide-ink-800">
            {d.great_expensive.map((s) => (
              <div key={s.ticker} className="flex items-center justify-between gap-4 px-5 py-3.5">
                <CompanyLink s={s} />
                <div className="shrink-0 text-right text-sm">
                  <div className="num text-paper">{money(s.price)}</div>
                  <div className="muted">
                    оценка <span className="num text-accent-soft">{money(s.intrinsic_value)}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <p className="mt-12 max-w-2xl text-sm muted">
        Оценки рассчитаны автоматически по отчётности SEC и не являются инвестиционной рекомендацией. Перед покупкой прочитайте годовой отчёт компании и убедитесь, что понимаете её бизнес.
      </p>
    </div>
  )
}

function LedgerRow({ s }: { s: Summary }) {
  return (
    <div className="border-b border-ink-800 px-5 py-4 last:border-b-0 md:grid md:grid-cols-[minmax(0,2.2fr)_1fr_0.7fr_1.6fr_0.8fr] md:items-center md:gap-4">
      <div className="flex items-center justify-between gap-3">
        <CompanyLink s={s} sub={<span className="ml-2 hidden opacity-80 sm:inline">{sectorRu(s.sector)}</span>} />
        <div className="shrink-0 text-right md:hidden">
          <div className="num text-paper">{money(s.price)}</div>
          <Change value={s.change_1d} className="text-sm" />
        </div>
      </div>
      <div className="hidden text-right md:block">
        <div className="num text-paper">{money(s.price)}</div>
        <Change value={s.change_1d} className="text-sm" />
      </div>
      <div className="hidden text-right md:block">
        <ScoreNum value={s.quality} className="text-lg" />
      </div>
      <div className="mt-3 md:mt-0">
        <ValueBar price={s.price} iv={s.intrinsic_value} />
      </div>
      <div className="mt-2 flex items-center justify-between text-sm md:mt-0 md:block md:text-right">
        <span className="md:hidden">
          <VerdictTag verdict={s.verdict} />
        </span>
        <span>
          <span className="muted md:hidden">запас </span>
          <MosLabel mos={s.margin_of_safety} className="md:text-base" />
          {s.expected_return !== null && (
            <span className="muted md:block">
              <span className="md:hidden">, </span>
              {pct(s.expected_return, 0)} в год
            </span>
          )}
        </span>
      </div>
    </div>
  )
}
