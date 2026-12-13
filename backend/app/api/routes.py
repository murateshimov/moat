from __future__ import annotations

import threading
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..data.universe import INDEX_NAMES
from ..db import get_db
from ..models import KV, AnnualFinancial, Analysis, Company, Holding, JobRun, Price, WatchItem
from ..services import pipeline, scheduler
from .auth import is_authenticated


def require_auth(request: Request):
    if not is_authenticated(request):
        raise HTTPException(401, "Требуется вход")


router = APIRouter(prefix="/api", dependencies=[Depends(require_auth)])


def _summary(c: Company, a: Analysis | None) -> dict:
    m = (a.metrics if a else None) or {}
    return {
        "ticker": c.ticker,
        "name": c.name,
        "sector": c.sector,
        "indices": c.indices or [],
        "price": a.price if a else None,
        "change_1d": a.change_1d if a else None,
        "change_1y": a.change_1y if a else None,
        "market_cap": a.market_cap if a else None,
        "quality": a.quality_score if a else None,
        "value": a.value_score if a else None,
        "total": a.total_score if a else None,
        "intrinsic_value": a.intrinsic_value if a else None,
        "margin_of_safety": a.margin_of_safety if a else None,
        "expected_return": a.expected_return if a else None,
        "buy_below": a.buy_below if a else None,
        "verdict": a.verdict if a else "nodata",
        "years": a.data_years if a else 0,
        "pe": m.get("pe"),
        "roe": m.get("roe_avg5"),
        "gross_margin": m.get("gross_margin_avg5"),
        "net_margin": m.get("net_margin_avg5"),
        "debt_years": m.get("debt_to_earnings"),
        "dividend_yield": m.get("dividend_yield"),
        "fcf_yield": m.get("fcf_yield"),
        "eps_cagr": m.get("eps_cagr"),
    }


def _all(db: Session) -> list[dict]:
    rows = db.execute(
        select(Company, Analysis).outerjoin(Analysis, Analysis.ticker == Company.ticker).where(Company.active == 1)
    ).all()
    return [_summary(c, a) for c, a in rows]


@router.get("/companies")
def companies(db: Session = Depends(get_db)):
    # последние цены фондов и прочих тикеров вне вселенной (SPY, фонд-ядро плана)
    known = set(db.scalars(select(Company.ticker)))
    latest = db.execute(select(Price.ticker, func.max(Price.date)).group_by(Price.ticker)).all()
    extra = {}
    for t, d in latest:
        if t not in known:
            extra[t] = db.scalar(select(Price.close).where(Price.ticker == t, Price.date == d))
    return {"items": _all(db), "indices": INDEX_NAMES, "extra_prices": extra}


@router.get("/overview")
def overview(db: Session = Depends(get_db)):
    items = _all(db)
    scored = [i for i in items if i["total"] is not None]
    by_total = sorted(scored, key=lambda i: i["total"], reverse=True)
    strong = [i for i in by_total if i["verdict"] == "strong"]
    top = (strong or by_total)[:8]
    affordable = [i for i in by_total if i["verdict"] in ("strong", "fair") and i["price"] and i["price"] <= 60][:6]
    great_expensive = [i for i in by_total if i["verdict"] == "expensive"][:6]
    verdicts: dict[str, int] = {}
    for i in items:
        verdicts[i["verdict"]] = verdicts.get(i["verdict"], 0) + 1
    sectors: dict[str, dict] = {}
    for i in scored:
        s = sectors.setdefault(i["sector"] or "Другое", {"sector": i["sector"] or "Другое", "count": 0, "strong": 0, "q": 0.0, "qn": 0})
        s["count"] += 1
        s["strong"] += i["verdict"] == "strong"
        if i["quality"] is not None:
            s["q"] += i["quality"]
            s["qn"] += 1
    sector_list = sorted(
        ({"sector": s["sector"], "count": s["count"], "strong": s["strong"], "avg_quality": s["q"] / s["qn"] if s["qn"] else None} for s in sectors.values()),
        key=lambda s: -s["strong"],
    )
    last = db.scalar(select(func.max(Price.date)).where(Price.ticker == pipeline.BENCHMARK))
    bench = []
    if last:
        bench = [
            [d.isoformat(), c]
            for d, c in db.execute(
                select(Price.date, Price.close).where(Price.ticker == pipeline.BENCHMARK, Price.date >= last - timedelta(days=365)).order_by(Price.date)
            ).all()
        ]
    mos_vals = sorted(i["margin_of_safety"] for i in scored if i["margin_of_safety"] is not None and i["quality"] and i["quality"] >= 70)
    return {
        "demo": get_settings().demo_mode,
        "counts": {"companies": len(items), "scored": len(scored), "strong": len(strong), "verdicts": verdicts},
        "median_mos_quality": mos_vals[len(mos_vals) // 2] if mos_vals else None,
        "top": top,
        "affordable": affordable,
        "great_expensive": great_expensive,
        "sectors": sector_list,
        "benchmark": {"ticker": pipeline.BENCHMARK, "series": bench},
        "updated": _freshness(db),
    }


def _freshness(db: Session) -> dict:
    out = {}
    for name in ("prices", "fundamentals", "universe", "initial", "demo"):
        jr = db.scalar(select(JobRun).where(JobRun.name == name, JobRun.status == "ok").order_by(JobRun.finished_at.desc()).limit(1))
        if jr:
            out[name] = jr.finished_at.isoformat() if jr.finished_at else None
    out["price_date"] = (d.isoformat() if (d := db.scalar(select(func.max(Price.date)))) else None)
    q = db.get(KV, "quotes")
    if q and q.value.get("at"):
        out["quotes"] = q.value["at"]
    out["market_open"] = pipeline.market_open()
    return out


@router.get("/companies/{ticker}")
def company(ticker: str, db: Session = Depends(get_db)):
    t = ticker.upper()
    c = db.get(Company, t)
    if not c:
        raise HTTPException(404, "Компания не найдена")
    a = db.get(Analysis, t)
    fins = db.scalars(select(AnnualFinancial).where(AnnualFinancial.ticker == t).order_by(AnnualFinancial.fiscal_year)).all()
    fin_rows = [
        {k: getattr(f, k) for k in ["fiscal_year", *pipeline.FIN_FIELDS] if k != "period_end"} for f in fins
    ]
    prices = db.execute(select(Price.date, Price.close).where(Price.ticker == t).order_by(Price.date)).all()
    bench = dict(db.execute(select(Price.date, Price.close).where(Price.ticker == pipeline.BENCHMARK)).all())
    return {
        **_summary(c, a),
        "industry": c.industry,
        "cik": c.cik,
        "shares_outstanding": c.shares_outstanding,
        "metrics": a.metrics if a else {},
        "components": a.components if a else {},
        "checks": a.checks if a else [],
        "valuation": a.valuation if a else {},
        "computed_at": a.computed_at.isoformat() if a else None,
        "financials": fin_rows,
        "prices": [[d.isoformat(), p, bench.get(d)] for d, p in prices],
        "watched": db.get(WatchItem, t) is not None,
    }


# ---------------------------------------------------------------- избранное


@router.get("/watchlist")
def watchlist(db: Session = Depends(get_db)):
    return [w.ticker for w in db.scalars(select(WatchItem).order_by(WatchItem.created_at))]


@router.put("/watchlist/{ticker}")
def watch_add(ticker: str, db: Session = Depends(get_db)):
    t = ticker.upper()
    if not db.get(Company, t):
        raise HTTPException(404, "Компания не найдена")
    if not db.get(WatchItem, t):
        db.add(WatchItem(ticker=t))
        db.commit()
    return {"ok": True}


@router.delete("/watchlist/{ticker}")
def watch_del(ticker: str, db: Session = Depends(get_db)):
    w = db.get(WatchItem, ticker.upper())
    if w:
        db.delete(w)
        db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- портфель


class HoldingIn(BaseModel):
    ticker: str = Field(min_length=1, max_length=16)
    shares: float = Field(gt=0)
    avg_price: float = Field(gt=0)


@router.get("/holdings")
def holdings(db: Session = Depends(get_db)):
    return [{"id": h.id, "ticker": h.ticker, "shares": h.shares, "avg_price": h.avg_price} for h in db.scalars(select(Holding).order_by(Holding.id))]


@router.post("/holdings")
def holding_add(body: HoldingIn, db: Session = Depends(get_db)):
    t = body.ticker.upper().replace(".", "-")
    if not db.get(Company, t) and t != pipeline.BENCHMARK:
        raise HTTPException(404, f"Тикер {t} не найден в базе")
    h = Holding(ticker=t, shares=body.shares, avg_price=body.avg_price)
    db.add(h)
    db.commit()
    return {"id": h.id}


@router.put("/holdings/{hid}")
def holding_upd(hid: int, body: HoldingIn, db: Session = Depends(get_db)):
    h = db.get(Holding, hid)
    if not h:
        raise HTTPException(404, "Позиция не найдена")
    h.shares, h.avg_price = body.shares, body.avg_price
    db.commit()
    return {"ok": True}


@router.delete("/holdings/{hid}")
def holding_del(hid: int, db: Session = Depends(get_db)):
    h = db.get(Holding, hid)
    if h:
        db.delete(h)
        db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- план


@router.get("/kv/{key}")
def kv_get(key: str, db: Session = Depends(get_db)):
    if key not in ("plan", "broker"):
        raise HTTPException(404)
    row = db.get(KV, key)
    return row.value if row else {}


@router.put("/kv/{key}")
def kv_put(key: str, value: dict, db: Session = Depends(get_db)):
    if key not in ("plan", "broker"):
        raise HTTPException(404)
    if key == "broker":
        raw = value.get("tickers", [])
        tickers = sorted({str(t).strip().upper().replace(".", "-") for t in raw if str(t).strip()} if isinstance(raw, list) else set())
        value = {"tickers": [t for t in tickers if 0 < len(t) <= 10 and t.replace("-", "").isalnum()][:5000], "updated": value.get("updated")}
    row = db.get(KV, key) or KV(key=key)
    row.value = value
    db.add(row)
    db.commit()
    core = str(value.get("coreTicker", "")).upper().strip()
    if key == "plan" and core and core.replace("-", "").isalnum() and len(core) <= 8 and not get_settings().demo_mode:
        has = db.scalar(select(func.count()).select_from(Price).where(Price.ticker == core))
        if not has:
            threading.Thread(target=pipeline.fetch_single, args=(core,), daemon=True).start()
    return {"ok": True}


# ---------------------------------------------------------------- данные


@router.get("/status")
def status(db: Session = Depends(get_db)):
    jobs = db.scalars(select(JobRun).order_by(JobRun.started_at.desc()).limit(15)).all()
    return {
        "demo": get_settings().demo_mode,
        "busy": pipeline.is_busy(),
        "next_runs": scheduler.next_runs(),
        "counts": {
            "companies": db.scalar(select(func.count()).select_from(Company).where(Company.active == 1)),
            "with_fundamentals": db.scalar(select(func.count(func.distinct(AnnualFinancial.ticker)))),
            "analyzed": db.scalar(select(func.count()).select_from(Analysis).where(Analysis.quality_score.is_not(None))),
        },
        "updated": _freshness(db),
        "jobs": [
            {
                "id": j.id,
                "name": j.name,
                "status": j.status,
                "progress": j.progress,
                "message": j.message,
                "started_at": j.started_at.isoformat() if j.started_at else None,
                "finished_at": j.finished_at.isoformat() if j.finished_at else None,
            }
            for j in jobs
        ],
    }


REFRESH = {
    "prices": pipeline.daily_prices,
    "fundamentals": pipeline.weekly_fundamentals,
    "universe": pipeline.monthly_universe,
    "analysis": lambda job: pipeline.step_analysis(job),
    "quotes": pipeline.step_quotes,
    "kse": pipeline.step_kse,
    "full": lambda job: pipeline.full_refresh(job, force=True),
}


@router.post("/refresh/{kind}")
def refresh(kind: str):
    if kind not in REFRESH:
        raise HTTPException(404)
    if get_settings().demo_mode and kind not in ("analysis",):
        raise HTTPException(400, "В демо-режиме доступен только пересчёт анализа")
    if pipeline.is_busy():
        raise HTTPException(409, "Обновление уже идёт")
    threading.Thread(target=lambda: pipeline.run_job(kind, REFRESH[kind]), daemon=True).start()
    return {"started": kind}
