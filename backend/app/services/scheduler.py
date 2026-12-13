"""Фоновое расписание обновлений — приложение работает 24/7 само по себе."""

from __future__ import annotations

import logging
import threading

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from sqlalchemy import func, select

from ..config import get_settings
from ..db import session_scope
from ..models import Company, JobRun
from . import pipeline

log = logging.getLogger(__name__)
_scheduler: BackgroundScheduler | None = None


def start_scheduler() -> None:
    global _scheduler
    st = get_settings()
    if st.demo_mode:
        _ensure_demo()
        return

    sch = BackgroundScheduler(timezone="UTC", job_defaults={"coalesce": True, "max_instances": 1, "misfire_grace_time": 3600})
    # Цены — по будням после закрытия биржи США
    sch.add_job(
        lambda: pipeline.run_job("prices", pipeline.daily_prices),
        CronTrigger(day_of_week="mon-fri", hour=st.prices_cron_hour, minute=st.prices_cron_minute),
        id="prices",
    )
    # Цены во время торгов — каждые N минут, пока открыта биржа
    if st.live_quotes_minutes > 0:
        sch.add_job(
            pipeline.live_quotes,
            CronTrigger(day_of_week="mon-fri", hour="9-16", minute=f"*/{st.live_quotes_minutes}", timezone="America/New_York"),
            id="quotes",
        )
    # Кыргызская фондовая биржа — по будням каждые 30 минут в рабочее время Бишкека
    if st.kse_enabled:
        sch.add_job(
            lambda: pipeline.run_job("kse", pipeline.step_kse),
            CronTrigger(day_of_week="mon-fri", hour="9-18", minute="7,37", timezone="Asia/Bishkek"),
            id="kse",
        )
    # Отчётность — раз в неделю (SEC обновляет по мере публикации 10-K/10-Q)
    sch.add_job(
        lambda: pipeline.run_job("fundamentals", pipeline.weekly_fundamentals),
        CronTrigger(day_of_week=st.fundamentals_cron_day_of_week, hour=st.fundamentals_cron_hour),
        id="fundamentals",
    )
    # Состав индексов — раз в месяц
    sch.add_job(
        lambda: pipeline.run_job("universe", pipeline.monthly_universe),
        CronTrigger(day=st.universe_cron_day, hour=2),
        id="universe",
    )
    sch.start()
    _scheduler = sch

    if st.run_initial_load:
        with session_scope() as s:
            has_data = s.scalar(select(func.count()).select_from(Company)) > 0
            # если прошлый запуск оборвался (перезапуск контейнера) — помечаем его
            for jr in s.scalars(select(JobRun).where(JobRun.status == "running")):
                jr.status = "error"
                jr.message = (jr.message or "") + " — прервано перезапуском"
        if not has_data:
            threading.Thread(target=lambda: pipeline.run_job("initial", pipeline.full_refresh), daemon=True).start()
        if st.kse_enabled:
            threading.Thread(target=lambda: pipeline.run_job("kse", pipeline.step_kse), daemon=True).start()


def stop_scheduler() -> None:
    if _scheduler:
        _scheduler.shutdown(wait=False)


def next_runs() -> dict[str, str | None]:
    if not _scheduler:
        return {}
    return {j.id: j.next_run_time.isoformat() if j.next_run_time else None for j in _scheduler.get_jobs()}


def _ensure_demo() -> None:
    from ..data.demo import seed_demo

    _ensure_demo_kse()
    with session_scope() as s:
        n = s.scalar(select(func.count()).select_from(Company))
    if n:
        return
    log.info("Демо-режим: генерируем вымышленные компании")
    with session_scope() as s:
        seed_demo(s)
    pipeline.run_job("demo", lambda job: pipeline.step_analysis(job))


def _ensure_demo_kse() -> None:
    """Демо КФБ: реальный снимок котировок kse.kg на 09.10.2026, без выдуманной истории."""
    from ..data.kse import DEMO_SNAPSHOT as snap
    from ..data.kse import split_name
    from ..models import KseSecurity

    with session_scope() as s:
        if s.scalar(select(func.count()).select_from(KseSecurity)):
            return
    quotes = []
    for sym, isin, name, aq, ap, bq, bp in snap["quotes"]:
        issuer, kind, cur = split_name(name)
        quotes.append({"symbol": sym, "isin": isin, "name": name, "issuer": issuer, "kind": kind, "currency": cur,
                       "ask_qty": aq, "ask_price": ap, "bid_qty": bq, "bid_price": bp})
    pipeline.store_kse({"quotes": (snap["date"], quotes), "trades": (None, []), "index": snap["index"]})
