import os
import tempfile
from datetime import date, datetime, timezone

os.environ.setdefault("DATA_DIR", tempfile.mkdtemp())

from app.db import init_db, session_scope  # noqa: E402
from app.models import KV, Analysis, Company, Price  # noqa: E402
from app.services import pipeline  # noqa: E402


def test_market_open_window():
    # 14 янв 2026, среда: 15:00 UTC = 10:00 Нью-Йорк — торги идут
    assert pipeline.market_open(datetime(2026, 1, 14, 15, 0, tzinfo=timezone.utc))
    # 13:00 UTC = 8:00 Нью-Йорк — ещё закрыто
    assert not pipeline.market_open(datetime(2026, 1, 14, 13, 0, tzinfo=timezone.utc))
    # суббота
    assert not pipeline.market_open(datetime(2026, 1, 17, 16, 0, tzinfo=timezone.utc))


def test_step_quotes_updates_prices(monkeypatch):
    init_db()
    with session_scope() as s:
        s.merge(Company(ticker="QQQX", name="Test Co", sector="Industrials", indices=["SP500"], shares_outstanding=1e6, active=1))
        s.merge(Price(ticker="QQQX", date=date(2026, 1, 13), close=10.0))

    def fake(tickers, period="5d", chunk=200):
        return {"QQQX": [(date(2026, 1, 13), 10.0, None), (date(2026, 1, 14), 11.0, None)]}

    monkeypatch.setattr("app.data.prices.fetch_yfinance", fake)
    job = pipeline.Job("quotes")
    msg = pipeline.step_quotes(job)
    assert "Котировки: 1" in msg
    with session_scope() as s:
        a = s.get(Analysis, "QQQX")
        assert a.price == 11.0
        assert abs(a.change_1d - 0.1) < 1e-9
        assert s.get(KV, "quotes").value["count"] == 1
