import type { Holding, PlanSettings, Summary } from './types'

/**
 * Пресеты брокеров. Данные MINVEST — из открытых источников (декабрь 2026):
 * комиссия — процент от сделки (в обзорах «от 0,1%»), покупка на сумму от 500 сом,
 * то есть дробные акции; в FAQ сказано, что пока доступны только акции, без ETF.
 * Точный процент нужно сверить в приложении.
 */
export const BROKERS: Record<string, { label: string; hint: string; patch: Partial<PlanSettings> }> = {
  minvest: {
    label: 'MINVEST (MBANK)',
    hint: 'Комиссия — процент от сделки (в обзорах «от 0,1%», сверьте в приложении). Покупка на сумму, то есть дробные акции. ETF пока нет, поэтому ядро — Berkshire Hathaway.',
    patch: { feeFixed: 0, feePct: 0.001, fractional: true, coreTicker: 'BRK-B', minOrder: 6, maxTrades: 3 },
  },
  custom: {
    label: 'Другой брокер',
    hint: 'Укажите комиссию, минимальную сделку и поддержку дробных акций вручную.',
    patch: {},
  },
}

export const DEFAULT_PLAN: PlanSettings = {
  monthly: 100,
  cash: 0,
  feeFixed: 0,
  feePct: 0.001,
  maxFeePct: 0.015,
  fractional: true,
  coreShare: 0.4,
  coreTicker: 'BRK-B',
  positions: 6,
  perSector: 2,
  minQuality: 70,
  minMos: 0.15,
  smallCapBias: true,
  broker: 'minvest',
  minOrder: 6,
  maxTrades: 3,
  onlyAvailable: true,
}

const isSmall = (s: Summary) => s.indices.length > 0 && s.indices.every((i) => i === 'SP600' || i === 'SP400')

/** Отбор кандидатов: качество + запас прочности + диверсификация по секторам. */
export function pickCandidates(all: Summary[], p: PlanSettings, available?: Set<string> | null): Summary[] {
  const useList = p.onlyAvailable && available && available.size > 0
  const pool = all
    .filter((s) => s.ticker !== p.coreTicker)
    .filter((s) => !useList || available!.has(s.ticker))
    .filter((s) => s.price && s.quality !== null && s.quality >= p.minQuality)
    .filter((s) => s.margin_of_safety !== null && s.margin_of_safety >= p.minMos)
    .filter((s) => s.verdict !== 'nodata')
    .map((s) => ({ s, rank: (s.total ?? 0) + (p.smallCapBias && isSmall(s) ? 5 : 0) }))
    .sort((a, b) => b.rank - a.rank)
  const perSector: Record<string, number> = {}
  const out: Summary[] = []
  for (const { s } of pool) {
    const k = s.sector ?? '—'
    if ((perSector[k] ?? 0) >= p.perSector) continue
    perSector[k] = (perSector[k] ?? 0) + 1
    out.push(s)
    if (out.length >= p.positions) break
  }
  return out
}

export interface Target {
  ticker: string
  name: string
  kind: 'core' | 'pick'
  weight: number
  price: number | null
  current: number
  currentWeight: number
  gap: number
}

export interface Trade {
  ticker: string
  name: string
  kind: 'core' | 'pick'
  shares: number
  price: number
  cost: number
  fee: number
  feePct: number
}

export interface Plan {
  available: number
  portfolioValue: number
  minTrade: number
  trades: Trade[]
  leftover: number
  saveFor: { need: number; months: number } | null
  unaffordable: { ticker: string; price: number }[]
  targets: Target[]
  offPlan: { ticker: string; value: number }[]
}

export const fee = (cost: number, p: PlanSettings) => (cost > 0 ? p.feeFixed + cost * p.feePct : 0)

export function buildPlan(
  p: PlanSettings,
  picks: Summary[],
  holdings: Holding[],
  prices: Record<string, number | null>,
  coreName = 'Индексный фонд S&P 500',
): Plan {
  const value: Record<string, number> = {}
  for (const h of holdings) value[h.ticker] = (value[h.ticker] ?? 0) + h.shares * (prices[h.ticker] ?? h.avg_price)
  const available = Math.max(p.cash + p.monthly, 0)
  const invested = Object.values(value).reduce((a, b) => a + b, 0)
  const V = invested + available

  const satShare = picks.length ? 1 - p.coreShare : 0
  const coreShare = picks.length ? p.coreShare : 1
  const targets: Target[] = []
  if (coreShare > 0)
    targets.push({ ticker: p.coreTicker, name: coreName, kind: 'core', weight: coreShare, price: prices[p.coreTicker] ?? null, current: 0, currentWeight: 0, gap: 0 })
  for (const s of picks)
    targets.push({ ticker: s.ticker, name: s.name, kind: 'pick', weight: satShare / picks.length, price: s.price, current: 0, currentWeight: 0, gap: 0 })
  for (const t of targets) {
    t.current = value[t.ticker] ?? 0
    t.currentWeight = V ? t.current / V : 0
    t.gap = t.weight * V - t.current
  }
  const inPlan = new Set(targets.map((t) => t.ticker))
  const offPlan = Object.entries(value)
    .filter(([t]) => !inPlan.has(t))
    .map(([ticker, v]) => ({ ticker, value: v }))

  const room = p.maxFeePct - p.feePct
  const feeMin = p.feeFixed <= 0 ? 1 : room > 0 ? p.feeFixed / room : Infinity
  const minTrade = Math.max(feeMin, p.minOrder || 0)
  const maxTrades = Math.max(1, p.maxTrades || 12)

  const trades: Trade[] = []
  const unaffordable: { ticker: string; price: number }[] = []
  const skipped = new Set<string>()
  let remaining = available

  if (remaining >= minTrade) {
    const gaps = new Map(targets.map((t) => [t.ticker, t.gap]))
    for (let guard = 0; guard < 20 && trades.length < maxTrades && remaining >= minTrade; guard++) {
      const order = targets
        .filter((t) => t.price && (gaps.get(t.ticker) ?? 0) > 0 && !skipped.has(t.ticker))
        .sort((a, b) => (gaps.get(b.ticker) ?? 0) - (gaps.get(a.ticker) ?? 0))
      if (!order.length) break
      const t = order[0]
      const price = t.price as number
      const gap = gaps.get(t.ticker) ?? 0
      // Одна крупная сделка лучше нескольких мелких — комиссия меньше в процентах
      let amount = Math.min(remaining, Math.max(gap, minTrade))
      // последняя разрешённая сделка забирает остаток, чтобы деньги не простаивали
      if (remaining - amount < minTrade || trades.length === maxTrades - 1) amount = remaining
      let shares = p.fractional ? Math.floor(((amount - fee(amount, p)) / price) * 1000) / 1000 : Math.floor((amount - fee(amount, p)) / price)
      if (shares <= 0) {
        unaffordable.push({ ticker: t.ticker, price })
        skipped.add(t.ticker)
        continue
      }
      let cost = shares * price
      while (cost + fee(cost, p) > remaining && shares > 0) {
        shares = p.fractional ? Math.round((shares - 0.001) * 1000) / 1000 : shares - 1
        cost = shares * price
      }
      if (shares <= 0) {
        unaffordable.push({ ticker: t.ticker, price })
        skipped.add(t.ticker)
        continue
      }
      const f = fee(cost, p)
      // Целых акций выходит слишком мало — комиссия в процентах больше допустимой
      if (f / cost > p.maxFeePct + 1e-9) {
        skipped.add(t.ticker)
        continue
      }
      trades.push({ ticker: t.ticker, name: t.name, kind: t.kind, shares, price, cost, fee: f, feePct: f / cost })
      remaining -= cost + f
      gaps.set(t.ticker, gap - cost)
    }
  }

  let saveFor: Plan['saveFor'] = null
  if (!trades.length) {
    const cheapest = targets.filter((t) => t.price && t.gap > 0).map((t) => t.price as number)
    const need = Math.max(minTrade, p.fractional ? 0 : Math.min(...(cheapest.length ? cheapest : [0])) + p.feeFixed) - available
    if (need > 0 && Number.isFinite(need)) saveFor = { need, months: p.monthly > 0 ? Math.ceil(need / p.monthly) : Infinity }
  }

  return { available, portfolioValue: V, minTrade, trades, leftover: remaining, saveFor, unaffordable, targets, offPlan }
}

/** Будущая стоимость при ежемесячных взносах. */
export function projection(initial: number, monthly: number, years: number, rates: number[]) {
  const rows: Record<string, number>[] = []
  const bal = rates.map(() => initial)
  let contributed = initial
  for (let m = 0; m <= years * 12; m++) {
    if (m % 12 === 0) {
      const row: Record<string, number> = { year: m / 12, contributed }
      rates.forEach((r, i) => (row[`r${i}`] = bal[i]))
      rows.push(row)
    }
    for (let i = 0; i < rates.length; i++) bal[i] = bal[i] * (1 + rates[i] / 12) + monthly
    contributed += monthly
  }
  return rows
}
