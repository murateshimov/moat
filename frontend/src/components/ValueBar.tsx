import clsx from 'clsx'
import { isNum, money, pct } from '../lib/format'

interface Props {
  price: number | null | undefined
  iv: number | null | undefined
  bear?: number | null
  bull?: number | null
  buyBelow?: number | null
  size?: 'sm' | 'lg'
  className?: string
}

/**
 * Главный визуальный элемент приложения: где цена стоит относительно
 * внутренней стоимости. Зелёный отрезок — запас прочности, коралловый — переплата.
 */
export function ValueBar({ price, iv, bear, bull, buyBelow, size = 'sm', className }: Props) {
  if (!isNum(price) || !isNum(iv) || iv <= 0) {
    return <div className={clsx('text-sm muted', className)}>оценки нет</div>
  }
  const vals = [price, iv, bear, bull, buyBelow].filter(isNum).filter((v) => v > 0)
  const lo = Math.min(...vals) * (size === 'lg' ? 0.7 : 0.6)
  const hi = Math.max(...vals) * 1.08
  const x = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`
  const under = price < iv
  const mos = 1 - price / iv
  const a = Math.min(price, iv)
  const b = Math.max(price, iv)
  const lg = size === 'lg'

  return (
    <div
      className={clsx('relative', lg ? 'pb-12 pt-9' : 'py-1', className)}
      role="img"
      aria-label={`Цена ${money(price)}, внутренняя стоимость ${money(iv)}, ${under ? 'запас прочности' : 'переплата'} ${pct(Math.abs(mos), 0)}`}
    >
      <div className={clsx('relative rounded-full bg-ink-700/70', lg ? 'h-3' : 'h-1.5')}>
        {isNum(bear) && isNum(bull) && (
          <div className="absolute inset-y-0 rounded-full bg-accent/15" style={{ left: x(bear), width: `calc(${x(bull)} - ${x(bear)})` }} />
        )}
        <div
          className={clsx('absolute inset-y-0 rounded-full', under ? 'bg-gain/70' : 'bg-loss/60')}
          style={{ left: x(a), width: `calc(${x(b)} - ${x(a)})` }}
        />
        {isNum(buyBelow) && buyBelow > 0 && lg && (
          <div className="absolute -inset-y-1.5 w-px border-l border-dashed border-sky" style={{ left: x(buyBelow) }} />
        )}
        <div className={clsx('absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-sm bg-accent', lg ? 'h-6 w-1' : 'h-3.5 w-[3px]')} style={{ left: x(iv) }} />
        <div
          className={clsx('absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink-950 bg-paper', lg ? 'h-5 w-5' : 'h-3 w-3')}
          style={{ left: x(price) }}
        />
      </div>
      {lg && (
        <>
          <div className="absolute top-0 -translate-x-1/2 whitespace-nowrap text-sm" style={{ left: clampPos(x(price)) }}>
            <span className="muted">Цена </span>
            <span className="num text-paper">{money(price)}</span>
          </div>
          <div className="absolute bottom-3 -translate-x-1/2 whitespace-nowrap text-sm" style={{ left: clampPos(x(iv)) }}>
            <span className="muted">Оценка </span>
            <span className="num text-accent-soft">{money(iv)}</span>
          </div>
        </>
      )}
    </div>
  )
}

function clampPos(p: string) {
  return `clamp(4.5rem, ${p}, calc(100% - 4.5rem))`
}

/** Короткая подпись запаса прочности, цветом */
export function MosLabel({ mos, className }: { mos: number | null | undefined; className?: string }) {
  if (!isNum(mos)) return <span className={clsx('muted', className)}>—</span>
  return (
    <span className={clsx('num', mos >= 0.25 ? 'text-gain' : mos >= 0 ? 'text-sky' : 'text-loss', className)}>
      {mos >= 0 ? pct(mos, 0) : `−${pct(-mos, 0)}`}
    </span>
  )
}
