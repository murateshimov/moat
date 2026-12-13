import type { BrokerList, CompanyDetail, Holding, KseDetail, KseFund, KseHolding, KseOverview, Overview, PlanSettings, Status, Summary } from './types'

declare const __STATIC__: boolean
declare const __HASH_ROUTER__: boolean
export const STATIC = __STATIC__
export const HASH_ROUTER = __HASH_ROUTER__

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

async function http<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, {
    credentials: 'same-origin',
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    ...init,
  })
  if (!r.ok) {
    let msg = `Ошибка ${r.status}`
    try {
      const j = await r.json()
      if (j.detail) msg = typeof j.detail === 'string' ? j.detail : msg
    } catch {
      /* ignore */
    }
    if (r.status === 401 && !path.startsWith('/api/auth')) window.dispatchEvent(new Event('moat:unauthorized'))
    throw new ApiError(r.status, msg)
  }
  return r.json()
}

// ---------- автономное демо: данные из JSON, изменения — в localStorage
const mem: Record<string, unknown> = {}
function lsGet<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem('moat:' + key)
    return v ? (JSON.parse(v) as T) : ((mem[key] as T) ?? fallback)
  } catch {
    return (mem[key] as T) ?? fallback
  }
}
function lsSet(key: string, v: unknown) {
  mem[key] = v
  try {
    localStorage.setItem('moat:' + key, JSON.stringify(v))
  } catch {
    /* хранилище недоступно — остаёмся в памяти */
  }
}
const sj = <T,>(file: string) => http<T>(`./demo-data/${file}`)

export const api = {
  me: () => (STATIC ? Promise.resolve({ auth_required: false, authenticated: true }) : http<{ auth_required: boolean; authenticated: boolean }>('/api/auth/me')),
  login: (password: string) => http('/api/auth/login', { method: 'POST', body: JSON.stringify({ password }) }),
  logout: () => http('/api/auth/logout', { method: 'POST' }),

  overview: () => (STATIC ? sj<Overview>('overview.json') : http<Overview>('/api/overview')),
  companies: () => (STATIC ? sj<{ items: Summary[]; extra_prices?: Record<string, number> }>('companies.json') : http<{ items: Summary[]; extra_prices?: Record<string, number> }>('/api/companies')),
  company: async (t: string) => {
    if (!STATIC) return http<CompanyDetail>(`/api/companies/${encodeURIComponent(t)}`)
    const d = await sj<CompanyDetail>(`company/${t}.json`)
    return { ...d, watched: lsGet<string[]>('watch', []).includes(t) }
  },

  watchlist: () => (STATIC ? Promise.resolve(lsGet<string[]>('watch', [])) : http<string[]>('/api/watchlist')),
  watch: async (t: string, on: boolean) => {
    if (STATIC) {
      const w = lsGet<string[]>('watch', []).filter((x) => x !== t)
      lsSet('watch', on ? [...w, t] : w)
      return { ok: true }
    }
    return http(`/api/watchlist/${t}`, { method: on ? 'PUT' : 'DELETE' })
  },

  holdings: () => (STATIC ? Promise.resolve(lsGet<Holding[]>('holdings', [])) : http<Holding[]>('/api/holdings')),
  addHolding: async (h: Omit<Holding, 'id'>) => {
    if (STATIC) {
      const all = lsGet<Holding[]>('holdings', [])
      lsSet('holdings', [...all, { ...h, ticker: h.ticker.toUpperCase(), id: Date.now() }])
      return { id: 0 }
    }
    return http<{ id: number }>('/api/holdings', { method: 'POST', body: JSON.stringify(h) })
  },
  updateHolding: async (h: Holding) => {
    if (STATIC) {
      lsSet('holdings', lsGet<Holding[]>('holdings', []).map((x) => (x.id === h.id ? h : x)))
      return { ok: true }
    }
    return http(`/api/holdings/${h.id}`, { method: 'PUT', body: JSON.stringify(h) })
  },
  deleteHolding: async (id: number) => {
    if (STATIC) {
      lsSet('holdings', lsGet<Holding[]>('holdings', []).filter((x) => x.id !== id))
      return { ok: true }
    }
    return http(`/api/holdings/${id}`, { method: 'DELETE' })
  },

  plan: () => (STATIC ? Promise.resolve(lsGet<Partial<PlanSettings>>('plan', {})) : http<Partial<PlanSettings>>('/api/kv/plan')),
  savePlan: async (p: PlanSettings) => {
    if (STATIC) {
      lsSet('plan', p)
      return { ok: true }
    }
    return http('/api/kv/plan', { method: 'PUT', body: JSON.stringify(p) })
  },

  broker: () => (STATIC ? Promise.resolve(lsGet<BrokerList>('broker', { tickers: [] })) : http<Partial<BrokerList>>('/api/kv/broker').then((b) => ({ tickers: b.tickers ?? [], updated: b.updated }))),
  saveBroker: async (b: BrokerList) => {
    if (STATIC) {
      lsSet('broker', b)
      return { ok: true }
    }
    return http('/api/kv/broker', { method: 'PUT', body: JSON.stringify(b) })
  },

  kse: () => (STATIC ? sj<KseOverview>('kse.json') : http<KseOverview>('/api/kse')),
  kseSecurity: async (sym: string) => {
    if (!STATIC) return http<KseDetail>(`/api/kse/${encodeURIComponent(sym)}`)
    const d = await sj<KseDetail>(`kse/${sym}.json`)
    return { ...d, fundamentals: lsGet<Record<string, KseFund>>('kseFund', {})[sym] ?? d.fundamentals }
  },
  kseSaveFund: async (sym: string, f: KseFund) => {
    if (STATIC) {
      lsSet('kseFund', { ...lsGet<Record<string, KseFund>>('kseFund', {}), [sym]: f })
      return { ok: true }
    }
    return http(`/api/kse/${encodeURIComponent(sym)}/fundamentals`, { method: 'PUT', body: JSON.stringify(f) })
  },
  kseHoldings: () => (STATIC ? Promise.resolve(lsGet<KseHolding[]>('kseHoldings', [])) : http<KseHolding[]>('/api/kse/holdings')),
  kseAddHolding: async (h: Omit<KseHolding, 'id'>) => {
    if (STATIC) {
      lsSet('kseHoldings', [...lsGet<KseHolding[]>('kseHoldings', []), { ...h, id: Date.now() }])
      return { id: 0 }
    }
    return http<{ id: number }>('/api/kse/holdings', { method: 'POST', body: JSON.stringify(h) })
  },
  kseDeleteHolding: async (id: number) => {
    if (STATIC) {
      lsSet('kseHoldings', lsGet<KseHolding[]>('kseHoldings', []).filter((x) => x.id !== id))
      return { ok: true }
    }
    return http(`/api/kse/holdings/${id}`, { method: 'DELETE' })
  },

  status: () => (STATIC ? sj<Status>('status.json') : http<Status>('/api/status')),
  refresh: (kind: string) => http(`/api/refresh/${kind}`, { method: 'POST' }),
}
