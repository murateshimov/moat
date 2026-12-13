"""Собирает автономное демо интерфейса (без сервера) из запущенного бэкенда в демо-режиме.

    DEMO_MODE=true uvicorn app.main:app --port 8000      # в backend/
    npm run build:static                                  # в frontend/
    python scripts/export_static_demo.py                  # из корня проекта
"""
import json
import pathlib
import urllib.request

B = "http://localhost:8000"
OUT = pathlib.Path(__file__).resolve().parent.parent / "frontend" / "dist-static" / "demo-data"
(OUT / "company").mkdir(parents=True, exist_ok=True)


def g(p):
    return json.load(urllib.request.urlopen(B + p))


def dump(obj, path):
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


dump(g("/api/overview"), OUT / "overview.json")
cs = g("/api/companies")
dump(cs, OUT / "companies.json")
st = g("/api/status")
st["next_runs"] = {}
dump(st, OUT / "status.json")
for c in cs["items"]:
    d = g("/api/companies/" + c["ticker"])
    n = len(d["prices"])
    d["prices"] = [p for i, p in enumerate(d["prices"]) if i >= n - 400 or i % 4 == 0]
    d["watched"] = False
    dump(d, OUT / "company" / f"{c['ticker']}.json")
(OUT / "kse").mkdir(exist_ok=True)
k = g("/api/kse")
dump(k, OUT / "kse.json")
for sec in k["securities"]:
    dump(g("/api/kse/" + sec["symbol"]), OUT / "kse" / f"{sec['symbol']}.json")
print("Экспортировано компаний:", len(cs["items"]), "бумаг КФБ:", len(k["securities"]))
