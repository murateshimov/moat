import clsx from 'clsx'
import { Link } from 'react-router-dom'
import { VERDICTS, dateRu, isNum, money, pct, score } from '../lib/format'
import type { Freshness, Summary, Verdict } from '../lib/types'

export function Change({ value, className, digits = 1 }: { value: number | null | undefined; className?: string; digits?: number }) {
  if (!isNum(value)) return <span className={clsx('muted', className)}>—</span>
  return <span className={clsx('num', value >= 0 ? 'text-gain' : 'text-loss', className)}>{pct(value, digits, true)}</span>
}

export function VerdictTag({ verdict, className }: { verdict: Verdict; className?: string }) {
  const v = VERDICTS[verdict] ?? VERDICTS.nodata
  return (
    <span className={clsx('inline-flex items-center gap-1.5 text-sm', v.tone, className)}>
      <span className={clsx('h-1.5 w-1.5 rounded-full', v.dot)} />
      {v.label}
    </span>
  )
}

/** Подпись-значение для сеток показателей */
export function Stat({ label, value, hint, className }: { label: string; value: React.ReactNode; hint?: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <div className="text-sm muted">{label}</div>
      <div className="num mt-0.5 text-lg text-paper">{value}</div>
      {hint && <div className="mt-0.5 text-xs muted">{hint}</div>}
    </div>
  )
}

export function ScoreNum({ value, className }: { value: number | null | undefined; className?: string }) {
  const tone = !isNum(value) ? 'text-mist' : value >= 70 ? 'text-gain' : value >= 50 ? 'text-paper' : 'text-loss'
  return <span className={clsx('num', tone, className)}>{score(value)}</span>
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('animate-pulse rounded-xl bg-ink-800/70', className)} />
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof Error ? error.message : 'Не удалось загрузить данные'
  return (
    <div className="panel p-6">
      <div className="text-paper">Данные не загрузились</div>
      <div className="mt-1 text-sm muted">{msg}. Проверьте, что сервер запущен, и обновите страницу.</div>
      {onRetry && (
        <button className="btn-ghost mt-4" onClick={onRetry}>
          Повторить
        </button>
      )}
    </div>
  )
}

export function CompanyLink({ s, sub }: { s: Pick<Summary, 'ticker' | 'name'>; sub?: React.ReactNode }) {
  return (
    <Link to={`/c/${s.ticker}`} className="group flex min-w-0 items-center gap-3">
      <TickerMark ticker={s.ticker} />
      <div className="min-w-0">
        <div className="truncate font-medium text-paper group-hover:text-accent-soft">{s.name}</div>
        <div className="truncate text-sm muted">
          {s.ticker}
          {sub}
        </div>
      </div>
    </Link>
  )
}

/** Монограмма тикера — вместо логотипов, которых у нас нет */
export function TickerMark({ ticker, size = 'md' }: { ticker: string; size?: 'md' | 'lg' }) {
  let h = 0
  for (const ch of ticker) h = (h * 31 + ch.charCodeAt(0)) % 360
  const hue = 225 + (h % 70) // от синего до фиолетового
  return (
    <div
      className={clsx(
        'grid shrink-0 place-items-center rounded-xl font-semibold tracking-tight text-white/90',
        size === 'lg' ? 'h-14 w-14 text-base' : 'h-10 w-10 text-[11px]',
      )}
      style={{ background: `linear-gradient(150deg, hsl(${hue} 45% 32%), hsl(${hue} 40% 18%))`, boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08)' }}
      aria-hidden
    >
      {ticker.slice(0, 4)}
    </div>
  )
}

export function Money({ value, className }: { value: number | null | undefined; className?: string }) {
  return <span className={clsx('num', className)}>{money(value)}</span>
}

/** Свежесть цен: во время торгов — «в реальном времени», иначе — цены закрытия. */
export function PriceFreshness({ updated, className }: { updated?: Freshness; className?: string }) {
  if (!updated) return null
  const at = updated.quotes
  const fresh = !!at && Date.now() - Date.parse(at) < 40 * 60_000
  if (updated.market_open && fresh) {
    const time = new Date(at!).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    return (
      <span className={clsx('inline-flex items-center gap-2', className)}>
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-gain opacity-60" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-gain" />
        </span>
        Биржа открыта, цены на {time}
      </span>
    )
  }
  if (!updated.price_date) return null
  return <span className={className}>Цены закрытия на {dateRu(updated.price_date)}</span>
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-ink-700 p-6 text-center">
      <div className="text-paper">{title}</div>
      {children && <div className="mx-auto mt-1 max-w-md text-sm muted">{children}</div>}
    </div>
  )
}
