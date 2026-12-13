import type { Verdict } from './types'

const nf = (d: number) => new Intl.NumberFormat('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d })
const n0 = nf(0)
const n1 = nf(1)
const n2 = nf(2)

export const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)

export function money(x: number | null | undefined, digits?: number) {
  if (!isNum(x)) return '—'
  const d = digits ?? (Math.abs(x) >= 1000 ? 0 : 2)
  const s = (d === 0 ? n0 : d === 1 ? n1 : n2).format(Math.abs(x))
  return `${x < 0 ? '−' : ''}$${s}`
}

export function big(x: number | null | undefined) {
  if (!isNum(x)) return '—'
  const a = Math.abs(x)
  const sign = x < 0 ? '−' : ''
  if (a >= 1e12) return `${sign}$${n1.format(a / 1e12)} трлн`
  if (a >= 1e9) return `${sign}$${n1.format(a / 1e9)} млрд`
  if (a >= 1e6) return `${sign}$${n0.format(a / 1e6)} млн`
  return `${sign}$${n0.format(a)}`
}

export function bigShort(x: number | null | undefined) {
  if (!isNum(x)) return ''
  const a = Math.abs(x)
  const s = x < 0 ? '−' : ''
  if (a >= 1e12) return `${s}${n1.format(a / 1e12)}T`
  if (a >= 1e11) return `${s}${n0.format(a / 1e9)}B`
  if (a >= 1e9) return `${s}${n1.format(a / 1e9)}B`
  if (a >= 1e6) return `${s}${n0.format(a / 1e6)}M`
  if (a >= 1e4) return `${s}${n0.format(a / 1e3)}K`
  return `${s}${n0.format(a)}`
}

export function pct(x: number | null | undefined, digits = 1, signed = false) {
  if (!isNum(x)) return '—'
  const v = x * 100
  const f = digits === 0 ? n0 : digits === 1 ? n1 : n2
  const s = f.format(Math.abs(v))
  const zero = Number(s.replace(/\s/g, '').replace(',', '.')) === 0
  const sign = zero ? '' : v < 0 ? '−' : signed && v > 0 ? '+' : ''
  return `${sign}${s}%`
}

export function num(x: number | null | undefined, digits = 1) {
  if (!isNum(x)) return '—'
  return (digits === 0 ? n0 : digits === 1 ? n1 : n2).format(x)
}

export function score(x: number | null | undefined) {
  return isNum(x) ? n0.format(Math.round(x)) : '—'
}

export function checkValue(value: unknown, unit: string) {
  if (value === null || value === undefined) return 'нет данных'
  if (typeof value === 'boolean') return value ? 'да' : 'нет'
  if (!isNum(value)) return '—'
  if (unit === 'pct') return pct(value)
  if (unit === 'pp') return `${num(value * 100)} п.п.`
  if (unit === 'x') return value >= 99 ? 'нет долга' : `${num(value)}×`
  if (unit === 'years') return `${num(value)} ${plural(value, 'год', 'года', 'лет')}`
  if (unit.startsWith('of:')) return `${value} из ${unit.slice(3)}`
  return num(value)
}

export function plural(n: number, one: string, few: string, many: string) {
  const a = Math.abs(Math.round(n)) % 100
  const b = a % 10
  if (a > 10 && a < 20) return many
  if (b > 1 && b < 5) return few
  if (b === 1) return one
  return many
}

export function dateRu(iso: string | null | undefined, withTime = false) {
  if (!iso) return '—'
  const d = new Date(iso.length <= 10 ? iso + 'T00:00:00' : iso.endsWith('Z') || iso.includes('+') ? iso : iso + 'Z')
  return d.toLocaleString('ru-RU', withTime ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'long', year: 'numeric' })
}

export const VERDICTS: Record<Verdict, { label: string; tone: string; dot: string; long: string }> = {
  strong: { label: 'Сильный кандидат', tone: 'text-gain', dot: 'bg-gain', long: 'Качественный бизнес по цене заметно ниже внутренней стоимости.' },
  fair: { label: 'Справедливая цена', tone: 'text-sky', dot: 'bg-sky', long: 'Качественный бизнес, но запас прочности меньше 25%. Можно ждать просадки.' },
  expensive: { label: 'Хорош, но дорог', tone: 'text-amber', dot: 'bg-amber', long: 'Бизнес проходит критерии, но цена выше оценки. Стоит добавить в избранное и ждать.' },
  cheap: { label: 'Дёшево, качество среднее', tone: 'text-accent-soft', dot: 'bg-accent-soft', long: 'Цена низкая, но бизнес не дотягивает до стандартов Баффета. Возможна «ловушка стоимости».' },
  average: { label: 'Средний бизнес', tone: 'text-mist', dot: 'bg-mist', long: 'Часть критериев не выполняется.' },
  weak: { label: 'Не по критериям', tone: 'text-loss', dot: 'bg-loss', long: 'Нестабильная прибыль, высокий долг или низкая доходность капитала.' },
  nodata: { label: 'Мало данных', tone: 'text-mist', dot: 'bg-ink-600', long: 'Меньше 4 лет отчётности в SEC — оценить нельзя.' },
}

export const SECTORS_RU: Record<string, string> = {
  'Information Technology': 'Технологии',
  'Health Care': 'Здравоохранение',
  Financials: 'Финансы',
  'Consumer Discretionary': 'Товары не первой необходимости',
  'Consumer Staples': 'Товары первой необходимости',
  Industrials: 'Промышленность',
  Energy: 'Энергетика',
  Materials: 'Материалы',
  Utilities: 'Коммунальные услуги',
  'Real Estate': 'Недвижимость',
  'Communication Services': 'Связь и медиа',
}
export const sectorRu = (s: string | null | undefined) => (s ? SECTORS_RU[s] ?? s : 'Другое')

export const INDEX_RU: Record<string, string> = {
  SP500: 'S&P 500',
  SP400: 'S&P 400',
  SP600: 'S&P 600',
  NDX: 'Nasdaq-100',
  DJIA: 'Dow 30',
}
