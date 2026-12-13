"""API Кыргызской фондовой биржи."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import KV, KseHolding, KseIndexValue, KseQuote, KseSecurity, KseTrade
from .routes import require_auth

router = APIRouter(prefix="/api/kse", dependencies=[Depends(require_auth)])


def _last_price(q: KseQuote | None, t: KseTrade | None) -> tuple[float | None, str | None]:
    """Ориентир цены: последняя сделка (середина max/min), иначе середина спреда, иначе заявка."""
    if t and (t.max_price or t.min_price):
        hi, lo = t.max_price or t.min_price, t.min_price or t.max_price
        return (hi + lo) / 2, "сделка"
    if q:
        if q.ask_price and q.bid_price:
            return (q.ask_price + q.bid_price) / 2, "середина заявок"
        if q.bid_price:
            return q.bid_price, "покупка"
        if q.ask_price:
            return q.ask_price, "продажа"
    return None, None


def ratios(price: float | None, f: dict) -> dict:
    """Мультипликаторы из введённой вручную отчётности."""
    ni, eq, sh, dps = (f.get(k) for k in ("net_income", "equity", "shares", "dps"))
    out: dict = {}
    if ni is not None and sh:
        out["eps"] = ni / sh
        if price and ni > 0:
            out["pe"] = price / (ni / sh)
    if eq and sh:
        out["bvps"] = eq / sh
        if price and eq > 0:
            out["pb"] = price / (eq / sh)
    if ni is not None and eq and eq > 0:
        out["roe"] = ni / eq
    if dps is not None and price:
        out["dividend_yield"] = dps / price
    if price and sh:
        out["market_cap"] = price * sh
    return out


def _summary(db: Session, sec: KseSecurity) -> dict:
    q = db.scalar(select(KseQuote).where(KseQuote.symbol == sec.symbol).order_by(KseQuote.date.desc()).limit(1))
    t = db.scalar(select(KseTrade).where(KseTrade.symbol == sec.symbol).order_by(KseTrade.date.desc()).limit(1))
    price, basis = _last_price(q, t)
    spread = (q.ask_price / q.bid_price - 1) if q and q.ask_price and q.bid_price else None
    return {
        "symbol": sec.symbol,
        "isin": sec.isin,
        "name": sec.name,
        "issuer": sec.issuer,
        "kind": sec.kind,
        "currency": sec.currency,
        "quote_date": q.date.isoformat() if q else None,
        "ask_price": q.ask_price if q else None,
        "ask_qty": q.ask_qty if q else None,
        "bid_price": q.bid_price if q else None,
        "bid_qty": q.bid_qty if q else None,
        "spread": spread,
        "last_trade_date": t.date.isoformat() if t else None,
        "last_trade_volume": t.volume if t else None,
        "price": price,
        "price_basis": basis,
        "ratios": ratios(price, sec.fundamentals or {}),
        "has_fundamentals": bool(sec.fundamentals),
    }


@router.get("")
def overview(db: Session = Depends(get_db)):
    secs = db.scalars(select(KseSecurity).order_by(KseSecurity.issuer, KseSecurity.symbol)).all()
    idx = db.execute(select(KseIndexValue.date, KseIndexValue.value).order_by(KseIndexValue.date)).all()
    last_trade_date = db.scalar(select(func.max(KseTrade.date)))
    trades = []
    if last_trade_date:
        for t in db.scalars(select(KseTrade).where(KseTrade.date == last_trade_date).order_by(KseTrade.volume.desc())):
            sec = db.get(KseSecurity, t.symbol)
            trades.append({"symbol": t.symbol, "name": sec.name if sec else t.symbol, "max_price": t.max_price, "min_price": t.min_price,
                           "volume": t.volume, "deals": t.deals, "qty": t.qty})
    kv = db.get(KV, "kse")
    return {
        "securities": [_summary(db, s) for s in secs],
        "index": {"series": [[d.isoformat(), v] for d, v in idx]},
        "trades": {"date": last_trade_date.isoformat() if last_trade_date else None, "items": trades},
        "updated": kv.value.get("at") if kv else None,
    }


@router.get("/holdings")
def holdings(db: Session = Depends(get_db)):
    out = []
    for h in db.scalars(select(KseHolding).order_by(KseHolding.id)):
        sec = db.get(KseSecurity, h.symbol)
        s = _summary(db, sec) if sec else {}
        out.append({"id": h.id, "symbol": h.symbol, "qty": h.qty, "avg_price": h.avg_price, "name": s.get("name"), "price": s.get("price")})
    return out


class KseHoldingIn(BaseModel):
    symbol: str = Field(min_length=2, max_length=16)
    qty: float = Field(gt=0)
    avg_price: float = Field(gt=0)


@router.post("/holdings")
def holding_add(body: KseHoldingIn, db: Session = Depends(get_db)):
    sym = body.symbol.strip()
    sec = db.get(KseSecurity, sym) or next((x for x in db.scalars(select(KseSecurity)) if x.symbol.upper() == sym.upper()), None)
    if not sec:
        raise HTTPException(404, f"Бумага {sym} не найдена в котировках КФБ")
    h = KseHolding(symbol=sec.symbol, qty=body.qty, avg_price=body.avg_price)
    db.add(h)
    db.commit()
    return {"id": h.id}


@router.delete("/holdings/{hid}")
def holding_del(hid: int, db: Session = Depends(get_db)):
    h = db.get(KseHolding, hid)
    if h:
        db.delete(h)
        db.commit()
    return {"ok": True}


@router.get("/{symbol}")
def security(symbol: str, db: Session = Depends(get_db)):
    sec = db.get(KseSecurity, symbol)
    if not sec:
        raise HTTPException(404, "Бумага не найдена")
    quotes = db.scalars(select(KseQuote).where(KseQuote.symbol == symbol).order_by(KseQuote.date)).all()
    trades = db.scalars(select(KseTrade).where(KseTrade.symbol == symbol).order_by(KseTrade.date)).all()
    return {
        **_summary(db, sec),
        "fundamentals": sec.fundamentals or {},
        "quotes": [{"date": q.date.isoformat(), "ask_price": q.ask_price, "ask_qty": q.ask_qty, "bid_price": q.bid_price, "bid_qty": q.bid_qty} for q in quotes],
        "trades": [{"date": t.date.isoformat(), "max_price": t.max_price, "min_price": t.min_price, "volume": t.volume, "deals": t.deals, "qty": t.qty} for t in trades],
    }


class FundIn(BaseModel):
    year: int | None = Field(default=None, ge=1990, le=2100)
    net_income: float | None = None
    equity: float | None = None
    shares: float | None = Field(default=None, gt=0)
    dps: float | None = Field(default=None, ge=0)
    note: str | None = Field(default=None, max_length=500)


@router.put("/{symbol}/fundamentals")
def set_fundamentals(symbol: str, body: FundIn, db: Session = Depends(get_db)):
    sec = db.get(KseSecurity, symbol)
    if not sec:
        raise HTTPException(404, "Бумага не найдена")
    sec.fundamentals = body.model_dump()
    db.commit()
    return {"ok": True}
