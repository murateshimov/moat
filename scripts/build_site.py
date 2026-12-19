"""Собрать данные и выгрузить их в JSON для статического сайта (без сервера).

Используется в GitHub Actions раз в день:
    python scripts/build_site.py frontend/dist-static/demo-data

Шаги: состав индексов (раз в месяц) → отчётность SEC (только устаревшая) →
цены Yahoo → оценки → КФБ → JSON-файлы, которые читает интерфейс.
С DEMO_MODE=true вместо загрузки из интернета создаются демо-данные.
"""

from __future__ import annotations

import json
import os
import pathlib
import sys
from datetime import datetime, timedelta, timezone

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
os.environ.setdefault("DATA_DIR", str(ROOT / "data"))
os.environ.setdefault("RUN_INITIAL_LOAD", "false")

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import func, select  # noqa: E402

from app.config import get_settings  # noqa: E402
from app.db import init_db, session_scope  # noqa: E402
from app.main import app  # noqa: E402
from app.models import KV, Company  # noqa: E402
from app.services import pipeline  # noqa: E402


def refresh() -> None:
    st = get_settings()
    if st.demo_mode:
        from app.services.scheduler import _ensure_demo

        _ensure_demo()
        return

    with session_scope() as s:
        n = s.scalar(select(func.count()).select_from(Company))
        kv = s.get(KV, "universe_at")
        # v3: состав из таблиц constituents, с Nasdaq-100 и Dow — старый список нужно перечитать
        last = datetime.fromisoformat(kv.value["at"]) if kv and kv.value.get("v") == 3 else None
    if n == 0 or last is None or datetime.now(timezone.utc) - last > timedelta(days=30):
        if pipeline.run_job("universe", pipeline.step_universe):
            with session_scope() as s:
                row = s.get(KV, "universe_at") or KV(key="universe_at")
                row.value = {"at": datetime.now(timezone.utc).isoformat(), "v": 3}
                s.add(row)

    pipeline.run_job("fundamentals", pipeline.step_fundamentals)
    pipeline.run_job("prices", pipeline.step_prices)
    pipeline.run_job("analysis", pipeline.step_analysis)
    if st.kse_enabled:
        pipeline.run_job("kse", pipeline.step_kse)


def export(out: pathlib.Path) -> int:
    client = TestClient(app)  # без `with`: фоновое расписание не запускается

    def get(path: str):
        r = client.get(path)
        r.raise_for_status()
        return r.json()

    def dump(obj, path: pathlib.Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    overview = get("/api/overview")
    overview["updated"]["market_open"] = False  # снимок, а не живые цены
    dump(overview, out / "overview.json")
    companies = get("/api/companies")
    dump(companies, out / "companies.json")
    status = get("/api/status")
    status["next_runs"] = {}
    status["busy"] = False
    status["updated"]["market_open"] = False
    dump(status, out / "status.json")

    for c in companies["items"]:
        d = get(f"/api/companies/{c['ticker']}")
        n = len(d["prices"])
        d["prices"] = [p for i, p in enumerate(d["prices"]) if i >= n - 400 or i % 4 == 0]
        d["watched"] = False
        dump(d, out / "company" / f"{c['ticker']}.json")

    kse = get("/api/kse")
    dump(kse, out / "kse.json")
    for sec in kse["securities"]:
        dump(get(f"/api/kse/{sec['symbol']}"), out / "kse" / f"{sec['symbol']}.json")
    return len(companies["items"])


def main() -> None:
    out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "frontend" / "dist-static" / "demo-data")
    init_db()
    refresh()
    n = export(out)
    scored = json.loads((out / "overview.json").read_text(encoding="utf-8"))["counts"]["scored"]
    print(f"Выгружено компаний: {n}, с оценкой: {scored}")
    if n == 0:
        sys.exit("Нет данных: загрузка не удалась, см. журнал выше")


if __name__ == "__main__":
    main()
