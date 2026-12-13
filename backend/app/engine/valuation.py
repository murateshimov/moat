"""Оценка внутренней стоимости в духе Баффета.

1. DCF по «доходам собственника» (owner earnings = чистая прибыль + амортизация − капвложения).
   Консервативно: рост ограничен сверху, вторая пятилетка растёт вдвое медленнее,
   ставка дисконтирования 10% (минимальная требуемая доходность).
2. Метод «ожидаемой доходности» из Buffettology: прибыль на акцию через 10 лет ×
   консервативный P/E → какую годовую доходность даст покупка по текущей цене.
"""

from __future__ import annotations

import statistics
from dataclasses import dataclass


@dataclass
class ValuationParams:
    discount_rate: float = 0.10
    terminal_growth: float = 0.03
    max_growth: float = 0.12
    target_return: float = 0.15
    exit_pe: float = 15.0


def estimate_growth(m: dict, p: ValuationParams) -> tuple[float | None, list[dict]]:
    cands = []
    if m.get("eps_cagr") is not None:
        cands.append({"source": "Рост EPS", "value": m["eps_cagr"]})
    if m.get("revenue_cagr") is not None:
        cands.append({"source": "Рост выручки", "value": m["revenue_cagr"]})
    roe = m.get("roe_avg5")
    payout = m.get("payout_ratio")
    if roe is not None and roe > 0 and not m.get("negative_equity"):
        retention = 1 - min(max(payout or 0, 0), 1)
        cands.append({"source": "ROE × нераспределённая прибыль", "value": roe * retention})
    if not cands:
        return None, cands
    g = statistics.median(c["value"] for c in cands)
    return max(0.0, min(g, p.max_growth)), cands


def dcf_per_share(base: float, g: float, shares: float, p: ValuationParams) -> float:
    pv = 0.0
    cf = base
    for year in range(1, 11):
        growth = g if year <= 5 else g / 2
        cf *= 1 + growth
        pv += cf / (1 + p.discount_rate) ** year
    tg = min(p.terminal_growth, g / 2 if g > 0 else 0.0)
    terminal = cf * (1 + tg) / (p.discount_rate - tg)
    pv += terminal / (1 + p.discount_rate) ** 10
    return pv / shares


def value_company(m: dict, price: float | None, shares: float | None, p: ValuationParams) -> dict:
    out: dict = {"params": p.__dict__.copy()}
    g, cands = estimate_growth(m, p)
    out["growth"] = g
    out["growth_inputs"] = cands
    base = m.get("owner_earnings_avg3")
    out["owner_earnings_base"] = base

    iv = None
    if base and base > 0 and shares and g is not None:
        iv = dcf_per_share(base, g, shares, p)
        # Сценарии для наглядности
        out["scenarios"] = {
            "bear": dcf_per_share(base, g * 0.5, shares, p),
            "base": iv,
            "bull": dcf_per_share(base, min(g * 1.3, p.max_growth + 0.03), shares, p),
        }
    out["intrinsic_value"] = iv
    out["margin_of_safety"] = (1 - price / iv) if iv and price else None

    eps = m.get("eps_latest")
    exp_ret = None
    buy_below = None
    if eps and eps > 0 and g is not None and price:
        pe_now = m.get("pe") or p.exit_pe
        exit_pe = min(p.exit_pe, max(pe_now, 8.0))
        future_eps = eps * (1 + g) ** 10
        future_price = future_eps * exit_pe
        dps = m.get("dps") or 0.0
        dividends = sum(dps * (1 + g) ** t for t in range(1, 11))
        total = future_price + dividends
        exp_ret = (total / price) ** (1 / 10) - 1
        buy_below = total / (1 + p.target_return) ** 10
        out["future_eps"] = future_eps
        out["future_price"] = future_price
        out["exit_pe"] = exit_pe
    out["expected_return"] = exp_ret
    out["buy_below"] = buy_below
    return out
