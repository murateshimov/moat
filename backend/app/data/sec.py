"""Фундаментальные данные из SEC EDGAR (официальный бесплатный API XBRL).

Документация: https://www.sec.gov/search-filings/edgar-application-programming-interfaces
Лимит SEC — 10 запросов в секунду, обязателен User-Agent с контактом.
"""

from __future__ import annotations

import logging
import threading
import time
from collections import defaultdict
from datetime import date

import httpx

log = logging.getLogger(__name__)

TICKERS_URL = "https://www.sec.gov/files/company_tickers.json"
FACTS_URL = "https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json"

# Порядок важен: первый тег с данными за год побеждает.
DURATION_TAGS: dict[str, list[str]] = {
    "revenue": [
        "RevenueFromContractWithCustomerExcludingAssessedTax",
        "Revenues",
        "RevenueFromContractWithCustomerIncludingAssessedTax",
        "SalesRevenueNet",
        "SalesRevenueGoodsNet",
        "RevenuesNetOfInterestExpense",
    ],
    "gross_profit": ["GrossProfit"],
    "cost_of_revenue": [
        "CostOfRevenue",
        "CostOfGoodsAndServicesSold",
        "CostOfGoodsSold",
        "CostOfGoodsAndServiceExcludingDepreciationDepletionAndAmortization",
    ],
    "operating_income": ["OperatingIncomeLoss"],
    "net_income": ["NetIncomeLoss", "NetIncomeLossAvailableToCommonStockholdersBasic", "ProfitLoss"],
    "sga": ["SellingGeneralAndAdministrativeExpense"],
    "rnd": ["ResearchAndDevelopmentExpense", "ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost"],
    "interest_expense": ["InterestExpense", "InterestExpenseNonoperating", "InterestExpenseDebt"],
    "dna": [
        "DepreciationDepletionAndAmortization",
        "DepreciationAndAmortization",
        "DepreciationAmortizationAndAccretionNet",
        "Depreciation",
    ],
    "cfo": [
        "NetCashProvidedByUsedInOperatingActivities",
        "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
    ],
    "capex": [
        "PaymentsToAcquirePropertyPlantAndEquipment",
        "PaymentsToAcquireProductiveAssets",
        "PaymentsForCapitalImprovements",
    ],
    "buybacks": ["PaymentsForRepurchaseOfCommonStock"],
    "dividends": ["PaymentsOfDividendsCommonStock", "PaymentsOfDividends"],
}
PER_SHARE_TAGS = {"eps": ["EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted", "EarningsPerShareBasic"]}
SHARE_TAGS = {"shares_diluted": ["WeightedAverageNumberOfDilutedSharesOutstanding", "WeightedAverageNumberOfSharesOutstandingBasic"]}
INSTANT_TAGS: dict[str, list[str]] = {
    "total_assets": ["Assets"],
    "total_liabilities": ["Liabilities"],
    "current_assets": ["AssetsCurrent"],
    "current_liabilities": ["LiabilitiesCurrent"],
    "cash": [
        "CashAndCashEquivalentsAtCarryingValue",
        "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents",
        "Cash",
    ],
    "equity": ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"],
    "retained_earnings": ["RetainedEarningsAccumulatedDeficit"],
    "lt_debt_noncurrent": [
        "LongTermDebtNoncurrent",
        "LongTermDebtAndCapitalLeaseObligations",
        "LongTermDebtAndFinanceLeaseObligationsNoncurrent",
        "OtherLongTermDebtNoncurrent",
        "SeniorLongTermNotes",
    ],
    "lt_debt_total": ["LongTermDebt", "DebtAndCapitalLeaseObligations", "LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities"],
    "lt_debt_current": ["LongTermDebtCurrent", "LongTermDebtAndCapitalLeaseObligationsCurrent", "DebtCurrent"],
    "short_term_debt": ["ShortTermBorrowings", "CommercialPaper"],
}

ANNUAL_FORMS = {"10-K", "10-K/A", "10-KT", "20-F", "40-F"}


class RateLimiter:
    def __init__(self, per_second: float):
        self.interval = 1.0 / max(per_second, 0.1)
        self._lock = threading.Lock()
        self._next = 0.0

    def wait(self):
        with self._lock:
            now = time.monotonic()
            if now < self._next:
                time.sleep(self._next - now)
            self._next = max(now, self._next) + self.interval


class SecClient:
    def __init__(self, user_agent: str, per_second: float = 5.0):
        self.client = httpx.Client(
            headers={"User-Agent": user_agent, "Accept-Encoding": "gzip, deflate"},
            timeout=httpx.Timeout(30.0),
            follow_redirects=True,
        )
        self.limiter = RateLimiter(per_second)

    def close(self):
        self.client.close()

    def _get(self, url: str) -> httpx.Response | None:
        for attempt in range(4):
            self.limiter.wait()
            try:
                r = self.client.get(url)
            except httpx.HTTPError as e:
                log.warning("SEC %s: %s (попытка %d)", url, e, attempt + 1)
                time.sleep(2**attempt)
                continue
            if r.status_code == 404:
                return None
            if r.status_code == 403:
                # SEC отклоняет User-Agent без настоящего контакта — дальше пробовать бессмысленно
                raise PermissionError("SEC вернул 403: укажите настоящий email в SEC_USER_AGENT")
            if r.status_code in (429, 503):
                time.sleep(5 * (attempt + 1))
                continue
            r.raise_for_status()
            return r
        return None

    def ticker_map(self) -> dict[str, int]:
        r = self._get(TICKERS_URL)
        if r is None:
            return {}
        out = {}
        for row in r.json().values():
            out[str(row["ticker"]).upper().replace(".", "-")] = int(row["cik_str"])
        return out

    def company_facts(self, cik: int) -> dict | None:
        r = self._get(FACTS_URL.format(cik=cik))
        return r.json() if r is not None else None


# ---------------------------------------------------------------- парсер


def _d(s: str) -> date:
    return date.fromisoformat(s)


def fiscal_year_of(end: date) -> int:
    # 52/53-недельные годы, заканчивающиеся в первую неделю января, относим к прошлому году
    if end.month == 1 and end.day <= 7:
        return end.year - 1
    return end.year


def _annual_duration_values(entries: list[dict]) -> dict[int, tuple[date, float, str]]:
    """{fiscal_year: (end, value, filed)} — годовые значения потоковых показателей."""
    out: dict[int, tuple[date, float, str]] = {}
    for e in entries:
        if e.get("form") not in ANNUAL_FORMS or "start" not in e:
            continue
        try:
            start, end = _d(e["start"]), _d(e["end"])
        except (KeyError, ValueError):
            continue
        days = (end - start).days
        if not 340 <= days <= 380:
            continue
        fy = fiscal_year_of(end)
        filed = e.get("filed", "")
        prev = out.get(fy)
        # Берём самое свежее раскрытие (учитывает пересчёты)
        if prev is None or filed > prev[2]:
            out[fy] = (end, float(e["val"]), filed)
    return out


def _annual_instant_values(entries: list[dict], year_ends: dict[int, date]) -> dict[int, float]:
    by_end: dict[date, tuple[float, str]] = {}
    for e in entries:
        if e.get("form") not in ANNUAL_FORMS or "start" in e:
            continue
        try:
            end = _d(e["end"])
        except (KeyError, ValueError):
            continue
        filed = e.get("filed", "")
        prev = by_end.get(end)
        if prev is None or filed > prev[1]:
            by_end[end] = (float(e["val"]), filed)
    out: dict[int, float] = {}
    if year_ends:
        for fy, ye in year_ends.items():
            for end, (val, _) in by_end.items():
                if abs((end - ye).days) <= 10:
                    out[fy] = val
                    break
    else:
        for end, (val, _) in by_end.items():
            out[fiscal_year_of(end)] = val
    return out


def _units(concept: dict, unit: str) -> list[dict]:
    return concept.get("units", {}).get(unit, [])


def parse_company_facts(facts: dict, max_years: int = 15) -> tuple[list[dict], float | None]:
    """Возвращает (годовые строки, акций в обращении сейчас)."""
    gaap = facts.get("facts", {}).get("us-gaap", {})
    dei = facts.get("facts", {}).get("dei", {})

    series: dict[str, dict[int, float]] = defaultdict(dict)
    year_ends: dict[int, date] = {}

    def collect_duration(field_map: dict[str, list[str]], unit: str):
        for field, tags in field_map.items():
            for tag in tags:
                if tag not in gaap:
                    continue
                vals = _annual_duration_values(_units(gaap[tag], unit))
                for fy, (end, val, _) in vals.items():
                    if fy not in series[field]:
                        series[field][fy] = val
                        if field in ("revenue", "net_income"):
                            year_ends.setdefault(fy, end)

    collect_duration(DURATION_TAGS, "USD")
    collect_duration(PER_SHARE_TAGS, "USD/shares")
    collect_duration(SHARE_TAGS, "shares")

    for field, tags in INSTANT_TAGS.items():
        for tag in tags:
            if tag not in gaap:
                continue
            for fy, val in _annual_instant_values(_units(gaap[tag], "USD"), year_ends).items():
                series[field].setdefault(fy, val)

    years = sorted(set(series["revenue"]) | set(series["net_income"]))
    years = [y for y in years if y in series["net_income"]][-max_years:]

    rows = []
    for fy in years:
        g = lambda k: series[k].get(fy)  # noqa: E731
        revenue = g("revenue")
        gp = g("gross_profit")
        if gp is None and revenue is not None and g("cost_of_revenue") is not None:
            gp = revenue - g("cost_of_revenue")
        lt_nc = g("lt_debt_noncurrent")
        lt_total = g("lt_debt_total")
        lt_cur = g("lt_debt_current") or 0.0
        st = g("short_term_debt") or 0.0
        if lt_nc is None and lt_total is not None:
            lt_nc = max(lt_total - lt_cur, 0.0)
        if lt_total is None:
            lt_total = (lt_nc or 0.0) + lt_cur
        total_debt = lt_total + st
        rows.append(
            {
                "fiscal_year": fy,
                "period_end": year_ends.get(fy),
                "revenue": revenue,
                "gross_profit": gp,
                "operating_income": g("operating_income"),
                "net_income": g("net_income"),
                "eps": g("eps"),
                "shares_diluted": g("shares_diluted"),
                "sga": g("sga"),
                "rnd": g("rnd"),
                "interest_expense": g("interest_expense"),
                "dna": g("dna"),
                "total_assets": g("total_assets"),
                "total_liabilities": g("total_liabilities"),
                "current_assets": g("current_assets"),
                "current_liabilities": g("current_liabilities"),
                "cash": g("cash"),
                "long_term_debt": lt_nc if lt_nc is not None else 0.0,
                "total_debt": total_debt,
                "equity": g("equity"),
                "retained_earnings": g("retained_earnings"),
                "cfo": g("cfo"),
                "capex": abs(g("capex")) if g("capex") is not None else None,
                "buybacks": abs(g("buybacks")) if g("buybacks") is not None else None,
                "dividends": abs(g("dividends")) if g("dividends") is not None else None,
            }
        )

    shares_now = None
    for tag in ("EntityCommonStockSharesOutstanding",):
        entries = _units(dei.get(tag, {}), "shares")
        if entries:
            latest_end = max(e["end"] for e in entries)
            at_end = [e for e in entries if e["end"] == latest_end]
            latest_filed = max(e.get("filed", "") for e in at_end)
            same_filing = [e for e in at_end if e.get("filed", "") == latest_filed]
            # У компаний с несколькими классами акций — суммируем классы из одного отчёта
            seen, total = set(), 0.0
            for e in same_filing:
                key = (e.get("accn"), e.get("val"), e.get("frame"))
                if key not in seen:
                    seen.add(key)
                    total += float(e["val"])
            shares_now = total or None
    if shares_now is None and rows and rows[-1]["shares_diluted"]:
        shares_now = rows[-1]["shares_diluted"]
    return rows, shares_now
