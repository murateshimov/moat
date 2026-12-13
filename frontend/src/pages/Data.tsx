import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { RefreshCw } from 'lucide-react'
import { ErrorBox, Skeleton, Stat } from '../components/bits'
import { STATIC, api } from '../lib/api'
import { dateRu } from '../lib/format'

const JOB_NAMES: Record<string, string> = {
  initial: 'Первая загрузка',
  prices: 'Цены',
  fundamentals: 'Отчётность',
  universe: 'Состав индексов',
  analysis: 'Пересчёт анализа',
  full: 'Полное обновление',
  demo: 'Демо-данные',
  quotes: 'Котировки во время торгов',
  kse: 'Кыргызская биржа',
}

const ACTIONS = [
  { kind: 'quotes', label: 'Обновить котировки', hint: 'текущие цены, 1–3 минуты' },
  { kind: 'prices', label: 'Обновить историю цен', hint: '5–15 минут' },
  { kind: 'kse', label: 'Обновить данные КФБ', hint: 'котировки, сделки, индекс' },
  { kind: 'fundamentals', label: 'Обновить отчётность', hint: 'только устаревшая, до 10 минут' },
  { kind: 'analysis', label: 'Пересчитать оценки', hint: 'меньше минуты' },
  { kind: 'full', label: 'Загрузить всё заново', hint: '30–60 минут' },
]

export default function Data() {
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['status'],
    queryFn: api.status,
    refetchInterval: (query) => (query.state.data?.busy ? 3000 : 30000),
  })
  const run = useMutation({
    mutationFn: api.refresh,
    onSuccess: () => setTimeout(() => qc.invalidateQueries({ queryKey: ['status'] }), 500),
  })

  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />
  const s = q.data
  const running = s?.jobs.find((j) => j.status === 'running')

  return (
    <div className="max-w-4xl">
      <h1 className="h-page">Данные</h1>
      <p className="mt-2 muted">
        {STATIC && !s?.demo
          ? 'Сайт обновляется автоматически раз в день после закрытия биржи США. Здесь видно, когда это было в последний раз.'
          : 'Сервер обновляет всё сам по расписанию. Здесь видно, когда это было в последний раз.'}
      </p>

      {!s ? (
        <Skeleton className="mt-8 h-40" />
      ) : (
        <>
          {s.demo && (
            <div className="mt-6 rounded-2xl border border-amber/30 bg-amber/10 p-5 text-amber">
              Включён демо-режим: компании и цифры вымышленные. Чтобы загрузить реальные данные, задайте DEMO_MODE=false на сервере.
            </div>
          )}
          <div className="panel mt-6 grid grid-cols-2 gap-6 p-5 sm:grid-cols-4 sm:p-6">
            <Stat label="Компаний" value={s.counts.companies} />
            <Stat label="С отчётностью" value={s.counts.with_fundamentals} />
            <Stat label="Оценено" value={s.counts.analyzed} />
            <Stat label="Цены на" value={s.updated.price_date ? dateRu(s.updated.price_date) : '—'} />
          </div>

          {running && (
            <div className="panel mt-6 p-5 sm:p-6">
              <div className="flex justify-between text-sm">
                <span className="text-paper">{JOB_NAMES[running.name] ?? running.name}</span>
                <span className="num muted">{Math.round(running.progress * 100)}%</span>
              </div>
              <div className="mt-3 h-1.5 rounded-full bg-ink-700">
                <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${Math.max(running.progress * 100, 3)}%` }} />
              </div>
              {running.message && <div className="mt-2 text-sm muted">{running.message}</div>}
            </div>
          )}

          {!STATIC && (
            <section className="mt-10">
              <h2 className="h-section">Обновить вручную</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {ACTIONS.filter((a) => !s.demo || a.kind === 'analysis').map((a) => (
                  <button key={a.kind} disabled={s.busy || run.isPending} onClick={() => run.mutate(a.kind)} className="panel flex items-center gap-3 p-4 text-left hover:border-ink-600 disabled:opacity-50">
                    <RefreshCw size={18} className={clsx('text-accent', s.busy && 'animate-spin')} />
                    <div>
                      <div className="text-paper">{a.label}</div>
                      <div className="text-sm muted">{a.hint}</div>
                    </div>
                  </button>
                ))}
              </div>
              {run.error && <div className="mt-3 text-sm text-loss">{(run.error as Error).message}</div>}
            </section>
          )}

          {Object.keys(s.next_runs).length > 0 && (
            <section className="mt-10">
              <h2 className="h-section">Следующие обновления</h2>
              <div className="panel mt-4 divide-y divide-ink-800">
                {Object.entries(s.next_runs).map(([k, v]) => (
                  <div key={k} className="flex justify-between px-5 py-3">
                    <span className="text-paper-dim">{JOB_NAMES[k] ?? k}</span>
                    <span className="num text-paper">{dateRu(v, true)}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="mt-10">
            <h2 className="h-section">Журнал</h2>
            <div className="panel mt-4 divide-y divide-ink-800">
              {s.jobs.length === 0 && <div className="p-5 text-sm muted">Обновлений ещё не было.</div>}
              {s.jobs.map((j) => (
                <div key={j.id} className="px-5 py-3.5">
                  <div className="flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2 text-paper">
                      <span className={clsx('h-2 w-2 rounded-full', j.status === 'ok' ? 'bg-gain' : j.status === 'error' ? 'bg-loss' : 'animate-pulse bg-accent')} />
                      {JOB_NAMES[j.name] ?? j.name}
                    </span>
                    <span className="num text-sm muted">{dateRu(j.started_at, true)}</span>
                  </div>
                  {j.message && <div className={clsx('mt-1 pl-4 text-sm', j.status === 'error' ? 'text-loss' : 'muted')}>{j.message}</div>}
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  )
}
