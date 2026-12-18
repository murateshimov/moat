"""Демо-данные: вымышленные компании для проверки интерфейса без доступа к сети.

Компании и тикеры выдуманы. Включается переменной DEMO_MODE=true.
"""

from __future__ import annotations

import math
import random
from datetime import date, timedelta

from sqlalchemy import delete, insert

from ..models import AnnualFinancial, Analysis, Company, Price

SECTORS = {
    "Consumer Staples": ["Foods", "Brands", "Beverages", "Household"],
    "Industrials": ["Rail", "Machinery", "Logistics", "Aerospace"],
    "Information Technology": ["Software", "Systems", "Semiconductor", "Networks"],
    "Health Care": ["Health", "Medical", "Therapeutics", "Diagnostics"],
    "Consumer Discretionary": ["Retail", "Apparel", "Restaurants", "Motors"],
    "Financials": ["Insurance", "Bancorp", "Capital", "Payments"],
    "Energy": ["Energy", "Petroleum", "Pipelines"],
    "Materials": ["Chemicals", "Minerals", "Packaging"],
    "Communication Services": ["Media", "Telecom", "Interactive"],
    "Utilities": ["Power", "Water Works"],
}
PREFIX = [
    "Northwind", "Prairie", "Harbor", "Granite", "Cedar", "Summit", "Bluewater", "Ironwood", "Silverline",
    "Redstone", "Lakeshore", "Oakridge", "Meridian", "Keystone", "Pioneer", "Copperfield", "Evergreen",
    "Westbrook", "Highland", "Riverbend", "Starling", "Falcon", "Atlas", "Beacon", "Crescent", "Driftwood",
    "Elmstead", "Foxglove", "Goldleaf", "Hartwell", "Juniper", "Kingsley", "Larkspur", "Maple", "Nimbus",
    "Orchard", "Pinecrest", "Quarry", "Rosewood", "Sagebrush", "Thornbury", "Upland", "Valley", "Willow",
]

ARCHETYPES = {
    #               roe   gm    nm    growth  vol   debt  capex  buyback  losses
    "compounder":  (0.26, 0.58, 0.20, 0.09,  0.05, 1.2,  0.25, -0.020, 0),
    "steady":      (0.17, 0.42, 0.12, 0.06,  0.06, 2.5,  0.40, -0.008, 0),
    "growth":      (0.22, 0.65, 0.18, 0.16,  0.10, 1.0,  0.30,  0.010, 0),
    "cyclical":    (0.12, 0.28, 0.06, 0.04,  0.35, 3.5,  0.70,  0.000, 2),
    "leveraged":   (0.14, 0.35, 0.07, 0.04,  0.12, 9.0,  0.55,  0.005, 1),
    "heavy":       (0.09, 0.24, 0.05, 0.03,  0.15, 5.0,  0.95,  0.010, 1),
    "struggler":   (0.04, 0.22, 0.02, 0.00,  0.45, 6.0,  0.80,  0.030, 4),
    "financial":   (0.13, None, 0.22, 0.06,  0.10, 0.0,  0.10, -0.010, 0),
}


def _ticker(name: str, used: set[str], rnd: random.Random) -> str:
    base = "".join(w[0] for w in name.split())
    cand = (base + name.split()[0][1:3]).upper()[:4]
    while cand in used or len(cand) < 3:
        cand = (base + "".join(rnd.choice("ABCDEFGHJKLMNPRSTVWXZ") for _ in range(2))).upper()[:4]
    used.add(cand)
    return cand


def seed_demo(session, n: int = 140, seed: int = 7) -> None:
    rnd = random.Random(seed)
    for model in (Price, AnnualFinancial, Analysis, Company):
        session.execute(delete(model))

    used: set[str] = set()
    price_rows: list[dict] = []
    names: set[str] = set()
    end_year = date.today().year - 1
    today = date.today()
    days = [today - timedelta(days=i) for i in range(int(365 * 5.1), -1, -1)]
    days = [d for d in days if d.weekday() < 5]

    for _ in range(n):
        sector = rnd.choice(list(SECTORS))
        while True:
            name = f"{rnd.choice(PREFIX)} {rnd.choice(SECTORS[sector])}"
            if name not in names:
                names.add(name)
                break
        if sector == "Financials":
            arch = "financial"
        else:
            arch = rnd.choices(
                ["compounder", "steady", "growth", "cyclical", "leveraged", "heavy", "struggler"],
                weights=[10, 18, 8, 20, 14, 16, 14],
            )[0]
        roe, gm, nm, g, vol, debt_years, capex_r, bb, losses = ARCHETYPES[arch]
        ticker = _ticker(name, used, rnd)
        size = 10 ** rnd.uniform(8.6, 11.2)  # выручка
        idx_pool = ["SP500"] if size > 10**10 else (["SP400"] if size > 10**9.4 else ["SP600"])
        if sector in ("Information Technology", "Communication Services") and size > 10**10.2 and rnd.random() < 0.6:
            idx_pool.append("NDX")
        if size > 10**10.9 and rnd.random() < 0.3:
            idx_pool.append("DJIA")

        comp = Company(
            ticker=ticker,
            cik=None,
            name=name + (" Inc." if rnd.random() < 0.6 else " Corp."),
            sector=sector,
            industry=None,
            indices=sorted(set(idx_pool)),
            active=1,
        )
        session.add(comp)
        session.flush()

        nm_j = nm * rnd.uniform(0.75, 1.25)
        roe_j = roe * rnd.uniform(0.8, 1.2)
        shares = size * nm_j / rnd.uniform(1.2, 9.0) / (1 + bb) ** 12
        rev = size / (1 + g) ** 12
        loss_years = set(rnd.sample(range(12), losses)) if losses else set()
        cum_re = size * rnd.uniform(0.1, 0.6)
        for k in range(12):
            fy = end_year - 11 + k
            shock = rnd.gauss(0, vol)
            rev *= 1 + g + rnd.gauss(0, vol / 3)
            margin = nm_j * (1 + shock)
            if k in loss_years:
                margin = -abs(nm_j) * rnd.uniform(0.3, 1.2)
            ni = rev * margin
            equity = max(abs(ni) / roe_j, rev * 0.05) if ni > 0 else rev * 0.3
            capex = max(ni, rev * nm_j) * capex_r * rnd.uniform(0.8, 1.2)
            dna = capex * rnd.uniform(0.65, 0.95)
            cfo = ni + dna + rev * rnd.gauss(0, 0.01)
            lt_debt = max(ni, rev * nm_j) * debt_years * rnd.uniform(0.85, 1.15)
            shares *= 1 + bb + rnd.gauss(0, 0.004)
            div = max(ni, 0) * (0.35 if arch in ("steady", "compounder", "financial") else 0.15)
            cum_re += ni - div
            gp = rev * (gm + rnd.gauss(0, 0.012 if arch in ("compounder", "steady") else 0.04)) if gm else None
            session.add(
                AnnualFinancial(
                    ticker=ticker,
                    fiscal_year=fy,
                    period_end=date(fy, 12, 31),
                    revenue=rev,
                    gross_profit=gp,
                    operating_income=ni * 1.32 + lt_debt * 0.05,
                    net_income=ni,
                    eps=ni / shares,
                    shares_diluted=shares,
                    sga=gp * rnd.uniform(0.2, 0.5) if gp else None,
                    interest_expense=lt_debt * 0.05 if lt_debt else 0,
                    dna=dna,
                    total_assets=equity + lt_debt + rev * 0.2,
                    total_liabilities=lt_debt + rev * 0.2,
                    current_assets=rev * 0.35,
                    current_liabilities=rev * 0.2,
                    cash=rev * rnd.uniform(0.03, 0.15),
                    long_term_debt=lt_debt,
                    total_debt=lt_debt * 1.08,
                    equity=equity,
                    retained_earnings=cum_re,
                    cfo=cfo,
                    capex=capex,
                    buybacks=max(-bb, 0) * ni * 8 if ni > 0 else 0,
                    dividends=div,
                )
            )

        # Цена: ~ прибыль × P/E архетипа × случайная «настроенность рынка»
        base_pe = {"compounder": 24, "steady": 17, "growth": 34, "cyclical": 11, "leveraged": 12, "heavy": 13,
                   "struggler": 18, "financial": 12}[arch]
        last_eps = max(rev * nm_j / shares, 0.2)
        target = last_eps * base_pe * rnd.uniform(0.5, 1.45)
        target = min(max(target, 4.0), 1500.0)
        mu, sigma = rnd.uniform(-0.02, 0.18), rnd.uniform(0.18, 0.42)
        p = target
        path = [p]
        for _ in range(len(days) - 1):
            p /= math.exp((mu - sigma**2 / 2) / 252 + sigma / math.sqrt(252) * rnd.gauss(0, 1))
            path.append(p)
        path.reverse()
        price_rows.extend({"ticker": ticker, "date": d, "close": round(c, 2), "volume": None} for d, c in zip(days, path))

        comp.shares_outstanding = shares

    # Бенчмарк
    p, path = 560.0, []
    for _ in days:
        path.append(p)
        p /= math.exp(0.10 / 252 + 0.16 / math.sqrt(252) * rnd.gauss(0, 1))
    path.reverse()
    price_rows.extend({"ticker": "SPY", "date": d, "close": round(c, 2), "volume": None} for d, c in zip(days, path))
    session.flush()
    for i in range(0, len(price_rows), 5000):
        session.execute(insert(Price), price_rows[i : i + 5000])
