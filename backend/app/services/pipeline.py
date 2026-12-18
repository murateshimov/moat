"""Конвейер обновления данных: вселенная → отчётность → цены → анализ."""

from __future__ import annotations

import logging
import threading
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from ..config import get_settings
from ..db import engine, session_scope
from ..engine.metrics import compute_metrics
from ..engine.scoring import score_company
from ..engine.valuation import ValuationParams, value_company
from ..models import KV, AnnualFinancial, Analysis, Company, JobRun, KseIndexValue, KseQuote, KseSecurity, KseTrade, Price, utcnow

log = logging.getLogger(__name__)
_job_lock = threading.Lock()
BENCHMARK = "SPY"

FIN_FIELDS = [c.name for c in AnnualFinancial.__table__.columns if c.name not in ("id", "ticker", "fiscal_year")]


def _insert(model):
    return pg_insert(model) if engine.dialect.name == "postgresql" else sqlite_insert(model)


def _upsert(session, model, rows: list[dict], keys: list[str]):
    if not rows:
        return
    for i in range(0, len(rows), 500):
        chunk = rows[i : i + 500]
        stmt = _insert(model).values(chunk)
        update_cols = {c: stmt.excluded[c] for c in chunk[0] if c not in keys}
        stmt = stmt.on_conflict_do_update(index_elements=keys, set_=update_cols) if update_cols else stmt.on_conflict_do_nothing()
        session.execute(stmt)


class Job:
    """Запись о запуске задачи с прогрессом — видна на странице «Данные»."""

    def __init__(self, name: str):
        self.name = name
        with session_scope() as s:
            jr = JobRun(name=name, status="running", progress=0.0)
            s.add(jr)
            s.flush()
            self.id = jr.id

    def progress(self, p: float, msg: str | None = None):
        with session_scope() as s:
            jr = s.get(JobRun, self.id)
            jr.progress = round(p, 3)
            if msg:
                jr.message = msg

    def finish(self, status: str = "ok", msg: str | None = None):
        with session_scope() as s:
            jr = s.get(JobRun, self.id)
            jr.status = status
            jr.progress = 1.0 if status == "ok" else jr.progress
            jr.finished_at = utcnow()
            if msg:
                jr.message = msg


def run_job(name: str, fn, *args, **kwargs):
    if not _job_lock.acquire(blocking=False):
        log.info("Задача %s пропущена: уже идёт другое обновление", name)
        return False
    job = Job(name)
    try:
        msg = fn(job, *args, **kwargs)
        job.finish("ok", msg)
        return True
    except Exception as e:  # noqa: BLE001
        log.exception("Задача %s упала", name)
        job.finish("error", f"{type(e).__name__}: {e}")
        return False
    finally:
        _job_lock.release()


def is_busy() -> bool:
    return _job_lock.locked()


# ------------------------------------------------------------------ шаги


def step_universe(job: Job) -> str:
    from ..data.sec import SecClient
    from ..data.universe import build_universe

    st = get_settings()
    job.progress(0.05, "Загружаем состав индексов")
    members = build_universe(st.index_list)
    if len(members) < 50:
        raise RuntimeError(f"Слишком мало компаний ({len(members)}) — источник состава индексов недоступен")
    job.progress(0.6, "Сопоставляем тикеры с CIK в SEC")
    sec = SecClient(st.sec_user_agent, st.sec_requests_per_second)
    try:
        cik_map = sec.ticker_map()
    except Exception as e:  # noqa: BLE001
        log.warning("Справочник тикеров SEC недоступен (%s), используем CIK из таблиц индексов", e)
        cik_map = {}
    finally:
        sec.close()
    with session_scope() as s:
        existing = {c.ticker: c for c in s.scalars(select(Company))}
        for t, m in members.items():
            cik = cik_map.get(t) or m.cik
            c = existing.get(t)
            if c is None:
                c = Company(ticker=t, name=m.name)
                s.add(c)
            c.name = m.name
            c.cik = cik
            c.sector = m.sector
            c.industry = m.industry
            c.indices = sorted(m.indices)
            c.active = 1
        for t, c in existing.items():
            if t not in members:
                c.active = 0
                c.indices = []
    return f"{len(members)} компаний из {len(st.index_list)} индексов"


def step_fundamentals(job: Job, force: bool = False) -> str:
    from ..data.sec import SecClient, parse_company_facts

    st = get_settings()
    cutoff = datetime.now(timezone.utc) - timedelta(days=6)
    with session_scope() as s:
        comps = s.scalars(select(Company).where(Company.active == 1, Company.cik.is_not(None))).all()
        todo = [
            (c.ticker, c.cik)
            for c in comps
            if force or c.fundamentals_updated is None or c.fundamentals_updated.replace(tzinfo=timezone.utc) < cutoff
        ]
    sec = SecClient(st.sec_user_agent, st.sec_requests_per_second)
    ok = fail = 0
    try:
        for i, (ticker, cik) in enumerate(todo):
            try:
                facts = sec.company_facts(cik)
                if not facts:
                    fail += 1
                    continue
                rows, shares = parse_company_facts(facts)
                with session_scope() as s:
                    payload = [{"ticker": ticker, **{k: r.get(k) for k in ["fiscal_year", *FIN_FIELDS]}} for r in rows]
                    _upsert(s, AnnualFinancial, payload, ["ticker", "fiscal_year"])
                    c = s.get(Company, ticker)
                    if shares:
                        c.shares_outstanding = shares
                    c.fundamentals_updated = utcnow()
                ok += 1
            except PermissionError:
                raise
            except Exception as e:  # noqa: BLE001
                fail += 1
                log.warning("Отчётность %s: %s", ticker, e)
            if i % 10 == 0:
                job.progress((i + 1) / max(len(todo), 1), f"Отчётность: {i + 1} из {len(todo)} ({ticker})")
    finally:
        sec.close()
    return f"Обновлено {ok}, ошибок {fail}, пропущено свежих {len(comps) - len(todo)}"


def step_prices(job: Job, full: bool = False) -> str:
    from ..data.prices import fetch_prices

    with session_scope() as s:
        tickers = [t for t in s.scalars(select(Company.ticker).where(Company.active == 1))]
        have = set(s.scalars(select(Price.ticker).distinct()))
    tickers.append(BENCHMARK)
    # фонд-ядро из плана пользователя (например, другой фонд на S&P 500)
    with session_scope() as s:
        plan = s.get(KV, "plan")
        core = str((plan.value or {}).get("coreTicker", "")).upper().strip() if plan else ""
    if core and core.replace("-", "").isalnum() and core not in tickers:
        tickers.append(core)
    new = [t for t in tickers if full or t not in have]
    old = [t for t in tickers if t not in new]
    total = 0
    for label, group, period in (("история", new, "5y"), ("обновление", old, "1mo")):
        if not group:
            continue
        job.progress(0.1 if label == "история" else 0.6, f"Цены: {label}, {len(group)} тикеров")
        data = fetch_prices(group, period=period)
        with session_scope() as s:
            rows = [
                {"ticker": t, "date": d, "close": c, "volume": v}
                for t, series in data.items()
                for d, c, v in series
            ]
            _upsert(s, Price, rows, ["ticker", "date"])
            total += len(rows)
    # храним ~5 лет, старое удаляем
    with session_scope() as s:
        s.execute(delete(Price).where(Price.date < date.today() - timedelta(days=365 * 5 + 30)))
    return f"Записано {total} строк цен"


def fetch_single(ticker: str) -> None:
    """Подгрузить цены одного тикера (например, нового фонда-ядра) вне расписания."""
    from ..data.prices import fetch_prices

    try:
        data = fetch_prices([ticker], period="5y")
        with session_scope() as s:
            _upsert(s, Price, [{"ticker": ticker, "date": d, "close": c, "volume": v} for d, c, v in data.get(ticker, [])], ["ticker", "date"])
    except Exception as e:  # noqa: BLE001
        log.warning("Цены %s: %s", ticker, e)


def step_analysis(job: Job | None = None) -> str:
    st = get_settings()
    params = ValuationParams(
        discount_rate=st.discount_rate,
        terminal_growth=st.terminal_growth,
        max_growth=st.max_growth,
        target_return=st.target_return,
        exit_pe=st.exit_pe,
    )
    with session_scope() as s:
        comps = s.scalars(select(Company).where(Company.active == 1)).all()
        # последние цены одним запросом
        last_dates = dict(s.execute(select(Price.ticker, func.max(Price.date)).group_by(Price.ticker)).all())
    done = 0
    for i, c in enumerate(comps):
        with session_scope() as s:
            rows = [
                {"fiscal_year": r.fiscal_year, **{k: getattr(r, k) for k in FIN_FIELDS}}
                for r in s.scalars(select(AnnualFinancial).where(AnnualFinancial.ticker == c.ticker).order_by(AnnualFinancial.fiscal_year))
            ]
            price = price_date = ch1d = ch1y = None
            ld = last_dates.get(c.ticker)
            if ld:
                recent = s.execute(
                    select(Price.date, Price.close).where(Price.ticker == c.ticker, Price.date >= ld - timedelta(days=10)).order_by(Price.date)
                ).all()
                price_date, price = recent[-1]
                if len(recent) >= 2:
                    ch1d = price / recent[-2][1] - 1
                yr = s.execute(
                    select(Price.close).where(Price.ticker == c.ticker, Price.date <= ld - timedelta(days=365)).order_by(Price.date.desc()).limit(1)
                ).scalar()
                if yr:
                    ch1y = price / yr - 1
            m = compute_metrics(rows, price, c.shares_outstanding, c.sector)
            v = value_company(m, price, c.shares_outstanding, params)
            sc = score_company(m, v)
            for k in ("roe_series", "eps_series", "fcf_series", "owner_earnings_series"):
                m.pop(k, None)
            a = s.get(Analysis, c.ticker) or Analysis(ticker=c.ticker)
            a.price, a.price_date, a.change_1d, a.change_1y = price, price_date, ch1d, ch1y
            a.market_cap = m.get("market_cap")
            a.quality_score = sc["quality"]
            a.value_score = sc["value"]
            a.total_score = sc["total"]
            a.intrinsic_value = v.get("intrinsic_value")
            a.margin_of_safety = v.get("margin_of_safety")
            a.expected_return = v.get("expected_return")
            a.buy_below = v.get("buy_below")
            a.verdict = sc["verdict"]
            a.data_years = m.get("years", 0)
            a.metrics = _clean(m)
            a.components = _clean(sc["components"])
            a.checks = _clean(sc["checks"])
            a.valuation = _clean(v)
            a.computed_at = utcnow()
            s.add(a)
        done += 1
        if job and i % 50 == 0:
            job.progress((i + 1) / len(comps), f"Анализ: {i + 1} из {len(comps)}")
    return f"Проанализировано {done} компаний"


def _clean(obj):
    """JSON без NaN/inf."""
    if isinstance(obj, float):
        return obj if obj == obj and abs(obj) != float("inf") else None
    if isinstance(obj, dict):
        return {k: _clean(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_clean(v) for v in obj]
    return obj


# ------------------------------------------------------------------ сценарии


def full_refresh(job: Job, force: bool = False) -> str:
    msgs = []
    with session_scope() as s:
        n = s.scalar(select(func.count()).select_from(Company))
    if n == 0 or force:
        msgs.append(step_universe(job))
    msgs.append(step_fundamentals(job, force=force))
    msgs.append(step_prices(job))
    msgs.append(step_analysis(job))
    return "; ".join(msgs)


def daily_prices(job: Job) -> str:
    return step_prices(job) + "; " + step_analysis(job)


def market_open(now: datetime | None = None) -> bool:
    """Основная сессия NYSE/NASDAQ: пн–пт 9:30–16:00 по Нью-Йорку (без учёта праздников)."""
    from zoneinfo import ZoneInfo

    t = (now or datetime.now(timezone.utc)).astimezone(ZoneInfo("America/New_York"))
    if t.weekday() >= 5:
        return False
    minutes = t.hour * 60 + t.minute
    return 9 * 60 + 30 <= minutes <= 16 * 60 + 10


def step_quotes(job: Job) -> str:
    """Текущие цены во время торгов: последний дневной бар Yahoo — это цена «сейчас» (задержка ~15 мин)."""
    from ..data.prices import fetch_yfinance

    with session_scope() as s:
        tickers = list(s.scalars(select(Company.ticker).where(Company.active == 1)))
        plan = s.get(KV, "plan")
        core = str((plan.value or {}).get("coreTicker", "")).upper().strip() if plan else ""
    tickers.append(BENCHMARK)
    if core and core not in tickers:
        tickers.append(core)
    data = fetch_yfinance(tickers, period="5d", chunk=200)
    with session_scope() as s:
        rows = [{"ticker": t, "date": d, "close": c, "volume": v} for t, series in data.items() for d, c, v in series]
        _upsert(s, Price, rows, ["ticker", "date"])
        kv = s.get(KV, "quotes") or KV(key="quotes")
        kv.value = {"at": utcnow().isoformat(), "count": len(data)}
        s.add(kv)
    msg = step_analysis(job)
    # журнал не засоряем: храним только последние 10 запусков котировок
    with session_scope() as s:
        old = s.scalars(select(JobRun.id).where(JobRun.name == "quotes").order_by(JobRun.started_at.desc()).offset(10)).all()
        if old:
            s.execute(delete(JobRun).where(JobRun.id.in_(old)))
    return f"Котировки: {len(data)} из {len(tickers)}; {msg}"


def store_kse(data: dict) -> str:
    """Сохраняет разобранные страницы КФБ: бумаги, котировки, сделки, индекс."""
    parts = []
    today = date.today()
    with session_scope() as s:
        qdate, quotes = data.get("quotes", (None, []))
        qdate = qdate or today
        for q in quotes:
            sec = s.get(KseSecurity, q["symbol"]) or KseSecurity(symbol=q["symbol"], fundamentals={})
            sec.isin, sec.name, sec.issuer, sec.kind, sec.currency = q["isin"], q["name"], q["issuer"], q["kind"], q["currency"]
            sec.last_seen = qdate
            s.add(sec)
        s.flush()
        _upsert(s, KseQuote, [{"symbol": q["symbol"], "date": qdate, **{k: q[k] for k in ("ask_qty", "ask_price", "bid_qty", "bid_price")}} for q in quotes], ["symbol", "date"])
        parts.append(f"котировок {len(quotes)}")

        tdate, trades = data.get("trades", (None, []))
        if trades:
            tdate = tdate or today
            for t in trades:
                if not s.get(KseSecurity, t["symbol"]):
                    from ..data.kse import split_name

                    issuer, kind, cur = split_name(t.get("name") or t["symbol"])
                    s.add(KseSecurity(symbol=t["symbol"], isin=t.get("isin"), name=t.get("name") or t["symbol"], issuer=issuer, kind=kind, currency=cur, last_seen=tdate, fundamentals={}))
            s.flush()
            _upsert(s, KseTrade, [{"symbol": t["symbol"], "date": tdate, **{k: t[k] for k in ("max_price", "min_price", "volume", "deals", "qty")}} for t in trades], ["symbol", "date"])
        parts.append(f"сделок {len(trades)}")

        idate, ival = data.get("index", (None, None))
        if ival:
            _upsert(s, KseIndexValue, [{"date": idate or today, "value": ival}], ["date"])
            parts.append(f"индекс {ival:.2f}")
        kv = s.get(KV, "kse") or KV(key="kse")
        kv.value = {"at": utcnow().isoformat()}
        s.add(kv)
    return "КФБ: " + ", ".join(parts)


def step_kse(job: Job | None = None) -> str:
    from ..data.kse import fetch_all

    data = fetch_all()
    if not data:
        raise RuntimeError("kse.kg недоступен")
    msg = store_kse(data)
    with session_scope() as s:
        old = s.scalars(select(JobRun.id).where(JobRun.name == "kse").order_by(JobRun.started_at.desc()).offset(10)).all()
        if old:
            s.execute(delete(JobRun).where(JobRun.id.in_(old)))
    return msg


def live_quotes() -> None:
    if market_open():
        run_job("quotes", step_quotes)


def weekly_fundamentals(job: Job) -> str:
    return step_fundamentals(job) + "; " + step_analysis(job)


def monthly_universe(job: Job) -> str:
    return step_universe(job)
