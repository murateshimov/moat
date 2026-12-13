"""Финансовые коэффициенты из годовой отчётности."""

from __future__ import annotations

import statistics
from typing import Any

TAX_RATE = 0.21


def _safe_div(a, b):
    if a is None or b is None or b == 0:
        return None
    return a / b


def _avg(xs):
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else None


def _std(xs):
    xs = [x for x in xs if x is not None]
    return statistics.pstdev(xs) if len(xs) >= 3 else None


def cagr(start, end, years):
    if start is None or end is None or years <= 0 or start <= 0 or end <= 0:
        return None
    return (end / start) ** (1 / years) - 1


def _series_cagr(values: list[tuple[int, float | None]], max_years: int = 10):
    pts = [(y, v) for y, v in values if v is not None][-(max_years + 1) :]
    if len(pts) < 4:
        return None
    # сглаживаем концы: среднее по 2 точкам, чтобы один год не искажал рост
    (y0, a), (y1, b) = pts[0], pts[1]
    (y2, c), (y3, d) = pts[-2], pts[-1]
    start = (a + b) / 2
    end = (c + d) / 2
    return cagr(start, end, ((y2 + y3) - (y0 + y1)) / 2)


def compute_metrics(rows: list[dict], price: float | None, shares_now: float | None, sector: str | None) -> dict[str, Any]:
    rows = sorted(rows, key=lambda r: r["fiscal_year"])
    n = len(rows)
    m: dict[str, Any] = {"years": n, "is_financial": (sector or "").lower() in {"financials", "real estate"}}
    if n == 0:
        return m
    last = rows[-1]
    m["latest_year"] = last["fiscal_year"]
    last10 = rows[-10:]
    last5 = rows[-5:]

    # --- доходность капитала
    roe = []
    roic = []
    for i, r in enumerate(rows):
        ni = r.get("net_income")
        eq = r.get("equity")
        prev_eq = rows[i - 1].get("equity") if i > 0 else None
        avg_eq = (eq + prev_eq) / 2 if eq is not None and prev_eq is not None else eq
        roe.append(_safe_div(ni, avg_eq) if avg_eq and avg_eq > 0 else None)
        oi = r.get("operating_income")
        invested = (r.get("total_debt") or 0) + (eq or 0) - (r.get("cash") or 0)
        roic.append(oi * (1 - TAX_RATE) / invested if oi is not None and invested > 0 and eq is not None else None)
    m["roe_series"] = [{"year": r["fiscal_year"], "value": v} for r, v in zip(rows, roe)]
    m["roe_avg5"] = _avg(roe[-5:])
    m["roe_avg10"] = _avg(roe[-10:])
    roe10 = [v for v in roe[-10:] if v is not None]
    m["roe_years_above_15"] = sum(1 for v in roe10 if v >= 0.15)
    m["roe_years_counted"] = len(roe10)
    m["roic_avg5"] = _avg(roic[-5:])
    m["negative_equity"] = (last.get("equity") or 0) <= 0

    # --- маржинальность
    gm = [_safe_div(r.get("gross_profit"), r.get("revenue")) for r in rows]
    nm = [_safe_div(r.get("net_income"), r.get("revenue")) for r in rows]
    om = [_safe_div(r.get("operating_income"), r.get("revenue")) for r in rows]
    m["gross_margin"] = gm[-1]
    m["gross_margin_avg5"] = _avg(gm[-5:])
    m["gross_margin_std"] = _std(gm[-10:])
    m["net_margin_avg5"] = _avg(nm[-5:])
    m["op_margin_avg5"] = _avg(om[-5:])
    m["sga_to_gp_avg5"] = _avg([_safe_div(r.get("sga"), r.get("gross_profit")) for r in last5])
    m["rnd_to_gp_avg5"] = _avg([_safe_div(r.get("rnd"), r.get("gross_profit")) for r in last5])

    # --- прибыль и её стабильность
    eps = []
    for r in rows:
        e = r.get("eps")
        if e is None:
            e = _safe_div(r.get("net_income"), r.get("shares_diluted"))
        eps.append(e)
    m["eps_latest"] = eps[-1]
    m["eps_series"] = [{"year": r["fiscal_year"], "value": v} for r, v in zip(rows, eps)]
    m["profitable_years"] = sum(1 for r in last10 if (r.get("net_income") or 0) > 0)
    m["profit_years_counted"] = len(last10)
    eps10 = [e for e in eps[-11:] if e is not None]
    ups = sum(1 for a, b in zip(eps10, eps10[1:]) if b > a)
    m["eps_up_years"] = ups
    m["eps_up_counted"] = max(len(eps10) - 1, 0)
    m["eps_cagr"] = _series_cagr([(r["fiscal_year"], e) for r, e in zip(rows, eps)])
    m["revenue_cagr"] = _series_cagr([(r["fiscal_year"], r.get("revenue")) for r in rows])
    m["net_income_cagr"] = _series_cagr([(r["fiscal_year"], r.get("net_income")) for r in rows])

    # --- долг
    ni = last.get("net_income")
    m["debt_to_earnings"] = (last.get("long_term_debt") or 0) / ni if ni and ni > 0 else None
    eq = last.get("equity")
    m["debt_to_equity"] = (last.get("total_debt") or 0) / eq if eq and eq > 0 else None
    m["current_ratio"] = _safe_div(last.get("current_assets"), last.get("current_liabilities"))
    ie = last.get("interest_expense")
    m["interest_coverage"] = _safe_div(last.get("operating_income"), ie) if ie and ie > 0 else (None if ie is None else 99.0)
    if (last.get("total_debt") or 0) == 0 and last.get("long_term_debt") is not None:
        m["interest_coverage"] = 99.0
    m["net_cash"] = (last.get("cash") or 0) - (last.get("total_debt") or 0)

    # --- денежный поток
    fcf = [(r.get("cfo") - r.get("capex")) if r.get("cfo") is not None and r.get("capex") is not None else None for r in rows]
    oe = []
    for r in rows:
        nI, d, c = r.get("net_income"), r.get("dna"), r.get("capex")
        if nI is None:
            oe.append(None)
        elif d is not None and c is not None:
            oe.append(nI + d - c)
        elif r.get("cfo") is not None and c is not None:
            oe.append(r["cfo"] - c)
        else:
            oe.append(None)
    m["fcf_series"] = [{"year": r["fiscal_year"], "value": v} for r, v in zip(rows, fcf)]
    m["owner_earnings_series"] = [{"year": r["fiscal_year"], "value": v} for r, v in zip(rows, oe)]
    fcf10 = [v for v in fcf[-10:] if v is not None]
    m["fcf_positive_years"] = sum(1 for v in fcf10 if v > 0)
    m["fcf_years_counted"] = len(fcf10)
    m["fcf_latest"] = fcf[-1]
    m["fcf_margin_avg5"] = _avg([_safe_div(f, r.get("revenue")) for f, r in zip(fcf[-5:], last5)])
    capex_ratio = [
        _safe_div(r.get("capex"), r.get("net_income")) for r in last5 if r.get("net_income") and r["net_income"] > 0
    ]
    m["capex_to_ni_avg5"] = _avg(capex_ratio)
    oe_recent = [v for v in oe[-3:] if v is not None]
    m["owner_earnings_avg3"] = sum(oe_recent) / len(oe_recent) if oe_recent else None

    # --- распоряжение капиталом
    sh = [(r["fiscal_year"], r.get("shares_diluted")) for r in rows]
    sh_pts = [(y, v) for y, v in sh if v][-6:]
    m["shares_cagr5"] = cagr(sh_pts[0][1], sh_pts[-1][1], sh_pts[-1][0] - sh_pts[0][0]) if len(sh_pts) >= 3 else None
    bvps = [(r["fiscal_year"], _safe_div(r.get("equity"), r.get("shares_diluted"))) for r in rows]
    bv_pts = [(y, v) for y, v in bvps if v is not None][-6:]
    m["bvps_cagr5"] = cagr(bv_pts[0][1], bv_pts[-1][1], bv_pts[-1][0] - bv_pts[0][0]) if len(bv_pts) >= 3 else None
    re_pts = [r.get("retained_earnings") for r in rows[-6:] if r.get("retained_earnings") is not None]
    m["retained_growing"] = (re_pts[-1] > re_pts[0]) if len(re_pts) >= 3 else None
    div = last.get("dividends") or 0
    bb = last.get("buybacks") or 0
    m["payout_ratio"] = div / ni if ni and ni > 0 else None
    m["shareholder_yield_ni"] = (div + bb) / ni if ni and ni > 0 else None

    # --- рыночные мультипликаторы
    if price and shares_now:
        mcap = price * shares_now
        m["market_cap"] = mcap
        m["pe"] = price / eps[-1] if eps[-1] and eps[-1] > 0 else None
        m["pb"] = mcap / eq if eq and eq > 0 else None
        m["earnings_yield"] = eps[-1] / price if eps[-1] is not None else None
        m["fcf_yield"] = fcf[-1] / mcap if fcf[-1] is not None else None
        m["dividend_yield"] = div / mcap if mcap else None
        m["ps"] = mcap / last["revenue"] if last.get("revenue") else None
        m["dps"] = div / shares_now
    return m
