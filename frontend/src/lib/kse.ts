import type { KseFund } from './types'

const n0 = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
const n2 = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Сумма в сомах: «1 234,50 с» */
export function som(x: number | null | undefined, digits?: number) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—'
  const d = digits ?? (Math.abs(x) >= 1000 ? 0 : 2)
  return `${(d === 0 ? n0 : n2).format(x)} с`
}

export function somBig(x: number | null | undefined) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—'
  const a = Math.abs(x)
  if (a >= 1e9) return `${n2.format(x / 1e9)} млрд с`
  if (a >= 1e6) return `${n2.format(x / 1e6)} млн с`
  return som(x, 0)
}

export function qty(x: number | null | undefined) {
  return x === null || x === undefined ? '—' : n0.format(x)
}

/** Мультипликаторы из отчётности, внесённой вручную */
export function kseRatios(price: number | null, f: KseFund) {
  const { net_income: ni, equity: eq, shares: sh, dps } = f
  const r: { eps?: number; pe?: number; bvps?: number; pb?: number; roe?: number; dividend_yield?: number; market_cap?: number } = {}
  if (ni != null && sh) {
    r.eps = ni / sh
    if (price && ni > 0) r.pe = price / r.eps
  }
  if (eq && sh) {
    r.bvps = eq / sh
    if (price && eq > 0) r.pb = price / r.bvps
  }
  if (ni != null && eq && eq > 0) r.roe = ni / eq
  if (dps != null && price) r.dividend_yield = dps / price
  if (price && sh) r.market_cap = price * sh
  return r
}
