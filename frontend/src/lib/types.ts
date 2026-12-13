export type Verdict = 'strong' | 'fair' | 'expensive' | 'cheap' | 'average' | 'weak' | 'nodata'

export interface Summary {
  ticker: string
  name: string
  sector: string | null
  indices: string[]
  price: number | null
  change_1d: number | null
  change_1y: number | null
  market_cap: number | null
  quality: number | null
  value: number | null
  total: number | null
  intrinsic_value: number | null
  margin_of_safety: number | null
  expected_return: number | null
  buy_below: number | null
  verdict: Verdict
  years: number
  pe: number | null
  roe: number | null
  gross_margin: number | null
  net_margin: number | null
  debt_years: number | null
  dividend_yield: number | null
  fcf_yield: number | null
  eps_cagr: number | null
}

export interface Check {
  id: string
  group: string
  title: string
  value: number | boolean | null
  unit: string
  score: number | null
  weight: number
  pass: boolean | null
  rule: string
  why: string
}

export interface Valuation {
  growth: number | null
  growth_inputs: { source: string; value: number }[]
  owner_earnings_base: number | null
  scenarios?: { bear: number; base: number; bull: number }
  intrinsic_value: number | null
  margin_of_safety: number | null
  expected_return: number | null
  buy_below: number | null
  future_eps?: number
  future_price?: number
  exit_pe?: number
  params: { discount_rate: number; terminal_growth: number; max_growth: number; target_return: number; exit_pe: number }
}

export interface FinRow {
  fiscal_year: number
  revenue: number | null
  gross_profit: number | null
  operating_income: number | null
  net_income: number | null
  eps: number | null
  shares_diluted: number | null
  equity: number | null
  long_term_debt: number | null
  total_debt: number | null
  cash: number | null
  cfo: number | null
  capex: number | null
  dna: number | null
  dividends: number | null
  buybacks: number | null
}

export interface CompanyDetail extends Summary {
  industry: string | null
  cik: number | null
  shares_outstanding: number | null
  metrics: Record<string, number | boolean | null>
  components: Record<string, { title: string; score: number | null }>
  checks: Check[]
  valuation: Valuation
  computed_at: string | null
  financials: FinRow[]
  prices: [string, number, number | null][]
  watched: boolean
}

export interface Overview {
  demo: boolean
  counts: { companies: number; scored: number; strong: number; verdicts: Record<string, number> }
  median_mos_quality: number | null
  top: Summary[]
  affordable: Summary[]
  great_expensive: Summary[]
  sectors: { sector: string; count: number; strong: number; avg_quality: number | null }[]
  benchmark: { ticker: string; series: [string, number][] }
  updated: Freshness
}

export type Freshness = Record<string, string | null> & { market_open?: boolean | null }

export interface Holding {
  id: number
  ticker: string
  shares: number
  avg_price: number
}

export interface Job {
  id: number
  name: string
  status: 'running' | 'ok' | 'error'
  progress: number
  message: string | null
  started_at: string | null
  finished_at: string | null
}

export interface Status {
  demo: boolean
  busy: boolean
  next_runs: Record<string, string | null>
  counts: { companies: number; with_fundamentals: number; analyzed: number }
  updated: Freshness
  jobs: Job[]
}

export interface PlanSettings {
  monthly: number
  cash: number
  feeFixed: number
  feePct: number
  maxFeePct: number
  fractional: boolean
  coreShare: number
  coreTicker: string
  positions: number
  perSector: number
  minQuality: number
  minMos: number
  smallCapBias: boolean
  broker: string
  minOrder: number
  maxTrades: number
  onlyAvailable: boolean
}

export interface BrokerList {
  tickers: string[]
  updated?: string
}

// ---------- Кыргызская фондовая биржа
export interface KseFund {
  year?: number | null
  net_income?: number | null
  equity?: number | null
  shares?: number | null
  dps?: number | null
  note?: string | null
}

export interface KseSummary {
  symbol: string
  isin: string | null
  name: string
  issuer: string | null
  kind: string | null
  currency: string
  quote_date: string | null
  ask_price: number | null
  ask_qty: number | null
  bid_price: number | null
  bid_qty: number | null
  spread: number | null
  last_trade_date: string | null
  last_trade_volume: number | null
  price: number | null
  price_basis: string | null
  has_fundamentals: boolean
}

export interface KseOverview {
  securities: KseSummary[]
  index: { series: [string, number][] }
  trades: { date: string | null; items: { symbol: string; name: string; max_price: number | null; min_price: number | null; volume: number | null; deals: number | null; qty: number | null }[] }
  updated: string | null
}

export interface KseDetail extends KseSummary {
  fundamentals: KseFund
  quotes: { date: string; ask_price: number | null; ask_qty: number | null; bid_price: number | null; bid_qty: number | null }[]
  trades: { date: string; max_price: number | null; min_price: number | null; volume: number | null; deals: number | null; qty: number | null }[]
}

export interface KseHolding {
  id: number
  symbol: string
  qty: number
  avg_price: number
  name?: string | null
  price?: number | null
}
