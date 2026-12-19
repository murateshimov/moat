"""Состав индексов США.

Источник — таблицы Wikipedia (бесплатно, обновляются сообществом). Для S&P 500
есть запасной источник — датасет на GitHub. Для коммерческого использования
лучше перейти на лицензированный источник состава индексов.
"""

from __future__ import annotations

import io
import logging
import re
from dataclasses import dataclass, field

import httpx
import pandas as pd

log = logging.getLogger(__name__)

WIKI = "https://en.wikipedia.org/wiki/"
INDEX_PAGES = {
    "SP500": WIKI + "List_of_S%26P_500_companies",
    "SP400": WIKI + "List_of_S%26P_400_companies",
    "SP600": WIKI + "List_of_S%26P_600_companies",
    "NDX": WIKI + "Nasdaq-100",
    "DJIA": WIKI + "Dow_Jones_Industrial_Average",
}
INDEX_NAMES = {
    "SP500": "S&P 500",
    "SP400": "S&P MidCap 400",
    "SP600": "S&P SmallCap 600",
    "NDX": "Nasdaq-100",
    "DJIA": "Dow Jones 30",
}
SP500_FALLBACK = "https://raw.githubusercontent.com/datasets/s-and-p-500-companies/main/data/constituents.csv"
HEADERS = {"User-Agent": "Mozilla/5.0 (Moat value screener; research use)"}


@dataclass
class Member:
    ticker: str
    name: str
    sector: str | None = None
    industry: str | None = None
    cik: int | None = None
    indices: set[str] = field(default_factory=set)


def clean(v) -> str | None:
    """Строка без пустых значений: pandas 3 отдаёт пропуски как NaN/NA даже после astype(str)."""
    if v is None:
        return None
    try:
        if pd.isna(v):
            return None
    except (TypeError, ValueError):
        pass
    s = str(v).strip()
    return None if s.lower() in ("", "nan", "none", "<na>") else s


def normalize_ticker(t: str) -> str:
    t = str(t).strip().upper()
    t = re.sub(r"\s+", "", t)
    return t.replace(".", "-")


def _pick(cols: list[str], *patterns: str) -> str | None:
    for p in patterns:
        for c in cols:
            if re.fullmatch(p, c, flags=re.I):
                return c
    for p in patterns:
        for c in cols:
            if re.search(p, c, flags=re.I):
                return c
    return None


def _is_changes_table(cols: list[str]) -> bool:
    """Таблицы истории изменений (Added/Removed, даты) — не состав индекса."""
    low = [c.lower().strip() for c in cols]
    # «Date added» в таблице состава — нормально; история изменений — это колонки Added/Removed
    return any(c.startswith(("added", "removed", "reason")) or c == "effective date" for c in low)


def parse_index_tables(html: str) -> pd.DataFrame:
    """Находит таблицу состава индекса на странице Wikipedia и приводит колонки."""
    # 1) таблица с id="constituents" — так помечен состав на страницах индексов
    try:
        tables = pd.read_html(io.StringIO(html), attrs={"id": "constituents"}, flavor="lxml")
    except ValueError:
        tables = []
    # 2) иначе — все таблицы, кроме истории изменений
    if not tables:
        tables = pd.read_html(io.StringIO(html), flavor="lxml")
    best = None
    for t in tables:
        if isinstance(t.columns, pd.MultiIndex):
            t.columns = [" ".join(str(x) for x in c if "Unnamed" not in str(x)).strip() for c in t.columns]
        cols = [str(c) for c in t.columns]
        if _is_changes_table(cols):
            continue
        sym = _pick(cols, r"symbol", r"ticker(\s*symbol)?")
        name = _pick(cols, r"security", r"company", r"name")
        if sym and name and len(t) >= 25:
            if best is None or len(t) > len(best[0]):
                best = (t, sym, name, cols)
    if best is None:
        found = [[str(c) for c in t.columns][:6] + [f"rows={len(t)}"] for t in tables[:8]]
        log.warning("Колонки таблиц на странице: %s", found)
        raise ValueError("Таблица состава индекса не найдена")
    t, sym, name, cols = best
    sector = _pick(cols, r"gics sector", r"sector", r"industry")
    industry = _pick(cols, r"gics sub-industry", r"sub-industry", r"gics sub industry")
    cik = _pick(cols, r"cik")
    out = pd.DataFrame(
        {
            "ticker": t[sym].map(normalize_ticker),
            "name": t[name].astype(str).str.strip(),
            "sector": t[sector].astype(str).str.strip() if sector else None,
            "industry": t[industry].astype(str).str.strip() if industry and industry != sector else None,
            "cik": pd.to_numeric(t[cik], errors="coerce") if cik else None,
        }
    )
    out = out[out["ticker"].str.fullmatch(r"[A-Z0-9\-]{1,10}")]
    return out.drop_duplicates("ticker")


def fetch_index(client: httpx.Client, code: str) -> pd.DataFrame:
    url = INDEX_PAGES[code]
    try:
        r = client.get(url, headers=HEADERS, timeout=30, follow_redirects=True)
        r.raise_for_status()
        return parse_index_tables(r.text)
    except Exception as e:  # noqa: BLE001
        if code != "SP500":
            raise
        log.warning("Wikipedia недоступна для S&P 500 (%s), берём запасной CSV", e)
        r = client.get(SP500_FALLBACK, timeout=30)
        r.raise_for_status()
        df = pd.read_csv(io.StringIO(r.text))
        return pd.DataFrame(
            {
                "ticker": df["Symbol"].map(normalize_ticker),
                "name": df["Security"],
                "sector": df.get("GICS Sector"),
                "industry": df.get("GICS Sub-Industry"),
                "cik": pd.to_numeric(df.get("CIK"), errors="coerce") if "CIK" in df else None,
            }
        )


def build_universe(codes: list[str], client: httpx.Client | None = None) -> dict[str, Member]:
    own = client is None
    client = client or httpx.Client()
    members: dict[str, Member] = {}
    try:
        for code in codes:
            if code not in INDEX_PAGES:
                log.warning("Неизвестный индекс %s", code)
                continue
            try:
                df = fetch_index(client, code)
            except Exception as e:  # noqa: BLE001
                log.error("Не удалось загрузить %s: %s", code, e)
                continue
            log.info("%s: %d компаний", code, len(df))
            for row in df.itertuples(index=False):
                ticker = clean(row.ticker)
                if not ticker:
                    continue
                m = members.get(ticker)
                if m is None:
                    m = members[ticker] = Member(ticker=ticker, name=clean(row.name) or ticker)
                m.indices.add(code)
                sector = clean(getattr(row, "sector", None))
                # Сектор GICS из S&P-таблиц приоритетнее «Industry» из Dow
                if sector and (not m.sector or code.startswith("SP")):
                    m.sector = sector
                ind = clean(getattr(row, "industry", None))
                if ind and not m.industry:
                    m.industry = ind
                cik = getattr(row, "cik", None)
                try:
                    if cik is not None and not pd.isna(cik) and not m.cik:
                        m.cik = int(cik)
                except (TypeError, ValueError):
                    pass
    finally:
        if own:
            client.close()
    return members
