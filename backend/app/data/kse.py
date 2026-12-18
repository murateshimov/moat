"""Кыргызская фондовая биржа (kse.kg).

Открытого API у биржи нет, поэтому берём данные со страниц сайта:
  /ru/Quotes        — котировки: заявки на покупку и продажу по каждой бумаге
  /ru/TradeResults  — итоги последнего торгового дня: max/min цена, объём, сделки
  /                 — значение индекса KSE
Сайт разрешает копирование материалов только с письменного согласия — используем
для личного анализа и обращаемся к нему редко (несколько запросов раз в 30 минут).
"""

from __future__ import annotations

import io
import logging
import re
from datetime import date

import httpx
import pandas as pd

from .universe import clean

log = logging.getLogger(__name__)
BASE = "https://www.kse.kg"
HEADERS = {"User-Agent": "Mozilla/5.0 (Moat personal investing app)", "Accept-Language": "ru"}

_DATE_RE = re.compile(r"(\d{1,2})\.(\d{1,2})\.(\d{4})")


def parse_num(x) -> float | None:
    if x is None:
        return None
    if isinstance(x, (int, float)):
        return None if x != x else float(x)
    s = str(x).replace("\xa0", " ").replace(" ", "").strip()
    if not s or s in {"-", "—", "nan"}:
        return None
    if "," in s and "." not in s:
        s = s.replace(",", ".")
    else:
        s = s.replace(",", "")
    try:
        return float(s)
    except ValueError:
        return None


def find_date(text: str) -> date | None:
    m = _DATE_RE.search(text)
    if not m:
        return None
    d, mth, y = map(int, m.groups())
    try:
        return date(y, mth, d)
    except ValueError:
        return None


def _flat_cols(t: pd.DataFrame) -> list[str]:
    if isinstance(t.columns, pd.MultiIndex):
        return [" / ".join(str(x) for x in c if "Unnamed" not in str(x)).strip() for c in t.columns]
    return [str(c) for c in t.columns]


def _col(cols: list[str], *words: str) -> int | None:
    for i, c in enumerate(cols):
        lc = c.lower()
        if all(w in lc for w in words):
            return i
    return None


def split_name(full: str) -> tuple[str, str | None, str | None]:
    """«ОАО Кыргызтелеком, акция простая» → (эмитент, вид, валюта)."""
    full = (full or "").strip()
    issuer, _, kind = full.partition(",")
    kind = kind.strip() or None
    cur = "USD" if kind and "usd" in kind.lower() else "KGS"
    return issuer.strip(), kind, cur


def parse_quotes(html: str) -> tuple[date | None, list[dict]]:
    text = re.sub(r"<[^>]+>", " ", html)
    m = re.search(r"Котировки[^<]{0,80}?на\s*(\d{1,2}\.\d{1,2}\.\d{4})", text)
    qdate = find_date(m.group(1)) if m else None
    rows: list[dict] = []
    for t in pd.read_html(io.StringIO(html), flavor="lxml"):
        cols = _flat_cols(t)
        i_sym = _col(cols, "символ")
        i_name = _col(cols, "наименовани")
        if i_sym is None or i_name is None:
            continue
        i_isin = _col(cols, "госномер")
        if i_isin is None:
            i_isin = _col(cols, "isin")
        i_aq = _col(cols, "продаж", "кол")
        i_ap = _col(cols, "продаж", "цена")
        i_bq = _col(cols, "покуп", "кол")
        i_bp = _col(cols, "покуп", "цена")
        for r in t.itertuples(index=False):
            sym = clean(r[i_sym]) or ""
            if not re.fullmatch(r"[A-Za-z0-9]{2,12}", sym):
                continue
            issuer, kind, cur = split_name(clean(r[i_name]) or sym)
            rows.append(
                {
                    "symbol": sym,
                    "isin": clean(r[i_isin]) if i_isin is not None else None,
                    "name": clean(r[i_name]) or sym,
                    "issuer": issuer,
                    "kind": kind,
                    "currency": cur,
                    "ask_qty": parse_num(r[i_aq]) if i_aq is not None else None,
                    "ask_price": parse_num(r[i_ap]) if i_ap is not None else None,
                    "bid_qty": parse_num(r[i_bq]) if i_bq is not None else None,
                    "bid_price": parse_num(r[i_bp]) if i_bp is not None else None,
                }
            )
    return qdate, rows


def parse_trades(html: str) -> tuple[date | None, list[dict]]:
    text = re.sub(r"<[^>]+>", " ", html)
    m = re.search(r"Торги\s+за\s+(\d{1,2}\.\d{1,2}\.\d{4})", text)
    tdate = find_date(m.group(1)) if m else None
    rows: list[dict] = []
    try:
        tables = pd.read_html(io.StringIO(html), flavor="lxml")
    except ValueError:
        return tdate, rows
    for t in tables:
        cols = _flat_cols(t)
        i_sym = _col(cols, "символ")
        i_max = _col(cols, "max")
        i_min = _col(cols, "min")
        if i_sym is None or (i_max is None and i_min is None):
            continue
        i_name = _col(cols, "наименовани")
        i_isin = _col(cols, "isin")
        i_vol = _col(cols, "объем")
        i_deals = _col(cols, "сделок")
        i_qty = _col(cols, "кол-во цб")
        if i_qty is None:
            i_qty = _col(cols, "кол", "цб")
        for r in t.itertuples(index=False):
            sym = clean(r[i_sym]) or ""
            if not re.fullmatch(r"[A-Za-z0-9]{2,12}", sym):
                continue
            rows.append(
                {
                    "symbol": sym,
                    "name": clean(r[i_name]) if i_name is not None else None,
                    "isin": clean(r[i_isin]) if i_isin is not None else None,
                    "max_price": parse_num(r[i_max]) if i_max is not None else None,
                    "min_price": parse_num(r[i_min]) if i_min is not None else None,
                    "volume": parse_num(r[i_vol]) if i_vol is not None else None,
                    "deals": parse_num(r[i_deals]) if i_deals is not None else None,
                    "qty": parse_num(r[i_qty]) if i_qty is not None else None,
                }
            )
    return tdate, rows


def parse_index(html: str) -> tuple[date | None, float | None]:
    text = re.sub(r"<[^>]+>", " ", html)
    text = re.sub(r"\s+", " ", text)
    m = re.search(r"Значения на (\d{1,2}\.\d{1,2}\.\d{4}).{0,200}?\bKSE\b\s*\|?\s*([\d\s]+[.,]\d+)", text)
    if not m:
        m2 = re.search(r"\bKSE\b\s*\|?\s*([\d\s]{3,}[.,]\d+)", text)
        return None, parse_num(m2.group(1)) if m2 else None
    return find_date(m.group(1)), parse_num(m.group(2))


def fetch_all() -> dict:
    out: dict = {}
    with httpx.Client(headers=HEADERS, timeout=30, follow_redirects=True) as c:
        for key, path, parser in (
            ("quotes", "/ru/Quotes", parse_quotes),
            ("trades", "/ru/TradeResults", parse_trades),
            ("index", "/", parse_index),
        ):
            try:
                r = c.get(BASE + path)
                r.raise_for_status()
                out[key] = parser(r.text)
            except Exception as e:  # noqa: BLE001
                log.warning("КФБ %s: %s", path, e)
    return out


# Снимок котировок с kse.kg на 09.10.2026 — только для демо-режима (реальные цифры, не выдуманные)
DEMO_SNAPSHOT = {
    "date": date(2026, 10, 9),
    "index": (date(2026, 9, 24), 8192.81),
    "quotes": [
        ("MABN5", "KG0105211518", "ОАО Микрофинансовая компания АБН, акция простая", 100000, 1.00, None, None),
        ("BBTM7", "KG0107201517", "ОАО Банк Бай-Тушум, акция простая", 1200, 110.00, None, None),
        ("KKNTb2", "KG0202069322", "ОАО Каинды Кант, облигации USD", 5553, 100.00, None, None),
        ("MAIR6", "KG0106166315", "ОАО Аэропорты Кыргызстана, акция простая", 500, 410.00, None, None),
        ("KNEF3", "KG0103080939", "ОАО Кыргызнефтегаз, акция простая", 3534, 263.96, 5000, 240.00),
        ("KAKB26", "KG0126001013", "ОАО Мбанк, акция простая", 112620, 20.00, 694, 15.10),
        ("KTEL3", "KG0103093314", "ОАО Кыргызтелеком, акция простая", 170276, 4.00, None, None),
    ],
}
