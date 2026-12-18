"""Цены акций.

Порядок источников:
1. yfinance (Yahoo Finance) — бесплатно, без ключа, только для личного использования;
   лимиты Yahoo не публикует, бывают сбои.
2. Tiingo — официальный API, если задан TIINGO_API_KEY. Бесплатный тариф ограничен
   500 разными тикерами в месяц, поэтому берём его только для того, что не отдал Yahoo.
3. Stooq CSV — последний запасной вариант.
"""

from __future__ import annotations

import io
import logging
import time
from datetime import date

import httpx
import pandas as pd

log = logging.getLogger(__name__)


def _frame_to_rows(df: pd.DataFrame) -> list[tuple[date, float, float | None]]:
    rows = []
    if df is None or df.empty:
        return rows
    df = df.dropna(subset=["Close"])
    for idx, r in df.iterrows():
        d = idx.date() if hasattr(idx, "date") else idx
        vol = r.get("Volume")
        rows.append((d, float(r["Close"]), float(vol) if vol == vol and vol is not None else None))
    return rows


def fetch_yfinance(tickers: list[str], period: str = "5y", chunk: int = 80) -> dict[str, list]:
    import yfinance as yf

    out: dict[str, list] = {}
    for i in range(0, len(tickers), chunk):
        batch = tickers[i : i + chunk]
        for attempt in range(3):
            try:
                data = yf.download(
                    batch,
                    period=period,
                    interval="1d",
                    auto_adjust=True,
                    group_by="ticker",
                    threads=True,
                    progress=False,
                )
                break
            except Exception as e:  # noqa: BLE001
                log.warning("yfinance batch %d: %s", i, e)
                time.sleep(5 * (attempt + 1))
                data = None
        if data is None or data.empty:
            continue
        for t in batch:
            try:
                sub = data[t] if isinstance(data.columns, pd.MultiIndex) else data
            except KeyError:
                continue
            rows = _frame_to_rows(sub)
            if rows:
                out[t] = rows
        time.sleep(1.0)
    return out


def fetch_stooq(ticker: str, client: httpx.Client) -> list:
    sym = ticker.lower() if ticker.startswith("^") else ticker.lower() + ".us"
    try:
        r = client.get(f"https://stooq.com/q/d/l/?s={sym}&i=d", timeout=6)
        if r.status_code != 200 or not r.text.startswith("Date"):
            return []
        df = pd.read_csv(io.StringIO(r.text), parse_dates=["Date"]).set_index("Date")
        return _frame_to_rows(df.tail(1300))
    except Exception as e:  # noqa: BLE001
        log.debug("stooq %s: %s", ticker, e)
        return []


# Бесплатный тариф Tiingo: 50 запросов в час, 1000 в день, 500 разных тикеров в месяц.
# Поэтому за один запуск — не больше 40 тикеров с паузой 75 с (укладываемся в час).
TIINGO_PER_RUN = 40
TIINGO_PAUSE = 75.0


def fetch_tiingo(tickers: list[str], period: str, api_key: str) -> dict[str, list]:
    from datetime import date as _date, timedelta

    days = {"5y": 365 * 5 + 10, "1mo": 35, "5d": 10}.get(period, 365 * 5)
    start = (_date.today() - timedelta(days=days)).isoformat()
    out: dict[str, list] = {}
    with httpx.Client(timeout=30, headers={"Authorization": f"Token {api_key}"}) as c:
        for t in tickers[:TIINGO_PER_RUN]:
            try:
                r = c.get(f"https://api.tiingo.com/tiingo/daily/{t.lower()}/prices", params={"startDate": start})
                if r.status_code == 429:
                    log.warning("Tiingo: лимит запросов исчерпан")
                    break
                if r.status_code != 200:
                    continue
                rows = [
                    (_date.fromisoformat(x["date"][:10]), float(x["adjClose"]), float(x.get("adjVolume") or 0) or None)
                    for x in r.json()
                    if x.get("adjClose") is not None
                ]
                if rows:
                    out[t] = rows
            except Exception as e:  # noqa: BLE001
                log.debug("tiingo %s: %s", t, e)
            time.sleep(TIINGO_PAUSE)
    return out


def fetch_prices(tickers: list[str], period: str = "5y") -> dict[str, list]:
    try:
        out = fetch_yfinance(tickers, period=period)
    except Exception as e:  # noqa: BLE001
        log.error("yfinance недоступен: %s", e)
        out = {}
    missing = [t for t in tickers if t not in out]
    from ..config import get_settings

    key = get_settings().tiingo_api_key
    if missing and key:
        log.info("Пробуем Tiingo для %d тикеров", len(missing))
        out.update(fetch_tiingo(missing, period, key))
        missing = [t for t in tickers if t not in out]
    if missing and len(missing) <= 300:
        log.info("Пробуем Stooq для %d тикеров", len(missing))
        misses = 0
        with httpx.Client(headers={"User-Agent": "Mozilla/5.0"}) as c:
            for t in missing:
                rows = fetch_stooq(t, c)
                if rows:
                    out[t] = rows
                    misses = 0
                else:
                    misses += 1
                    if misses >= 8:  # Stooq не отвечает или требует ключ — не тратим время
                        log.warning("Stooq не отдаёт данные, пропускаем оставшиеся %d тикеров", len(missing))
                        break
                time.sleep(0.3)
    return out
