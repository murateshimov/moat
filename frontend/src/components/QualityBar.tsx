import clsx from 'clsx'
import { isNum, score } from '../lib/format'

const ORDER = ['returns', 'consistency', 'moat', 'debt', 'cash', 'capital']

function tone(v: number | null | undefined) {
  if (!isNum(v)) return 'bg-ink-700'
  if (v >= 75) return 'bg-gain'
  if (v >= 55) return 'bg-gain/45'
  if (v >= 35) return 'bg-amber/70'
  return 'bg-loss/70'
}

/** Шесть сегментов — шесть групп критериев качества. */
export function QualityBar({ components, className }: { components: Record<string, { title: string; score: number | null }>; className?: string }) {
  return (
    <div className={clsx('flex gap-1', className)}>
      {ORDER.map((k) => {
        const c = components[k]
        return (
          <div key={k} className={clsx('h-2 flex-1 rounded-sm', tone(c?.score))} title={c ? `${c.title}: ${score(c.score)}` : undefined} />
        )
      })}
    </div>
  )
}

export function GroupRows({ components }: { components: Record<string, { title: string; score: number | null }> }) {
  return (
    <div className="space-y-3">
      {ORDER.map((k) => {
        const c = components[k]
        if (!c) return null
        return (
          <div key={k} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5">
            <div className="text-sm text-paper-dim">{c.title}</div>
            <div className="num text-sm text-paper">{score(c.score)}</div>
            <div className="col-span-2 h-1.5 rounded-full bg-ink-700/70">
              <div className={clsx('h-full rounded-full', tone(c.score))} style={{ width: `${Math.max(c.score ?? 0, 2)}%` }} />
            </div>
          </div>
        )
      })}
    </div>
  )
}
