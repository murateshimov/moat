"""Оценка компании по принципам Уоррена Баффета.

Качество бизнеса (0–100) — шесть групп критериев:
  1. Доходность капитала: ROE и ROIC стабильно высокие
  2. Стабильная прибыль: прибыль каждый год, EPS растёт
  3. Экономический «ров»: высокая и стабильная валовая маржа
  4. Низкий долг: долг гасится прибылью за несколько лет
  5. Денежный поток: бизнес не требует много капвложений
  6. Распоряжение капиталом: выкуп акций, рост балансовой стоимости

Цена (0–100) — запас прочности, ожидаемая доходность, P/E.
Итог = 60% качество + 40% цена.
"""

from __future__ import annotations

from typing import Any


def lin(x: float | None, bad: float, good: float) -> float | None:
    """Линейная шкала 0..1 между «плохо» и «хорошо» (работает в обе стороны)."""
    if x is None:
        return None
    if good == bad:
        return 1.0 if x >= good else 0.0
    t = (x - bad) / (good - bad)
    return max(0.0, min(1.0, t))


def _ratio(a, b):
    return a / b if b else None


GROUPS = {
    "returns": "Доходность капитала",
    "consistency": "Стабильная прибыль",
    "moat": "Экономический ров",
    "debt": "Долговая нагрузка",
    "cash": "Денежный поток",
    "capital": "Распоряжение капиталом",
}
GROUP_WEIGHTS = {"returns": 20, "consistency": 20, "moat": 15, "debt": 15, "cash": 15, "capital": 15}


def _criteria(m: dict[str, Any]) -> list[dict]:
    fin = m.get("is_financial")
    c: list[dict] = []

    def add(id_, group, title, value, unit, score, weight, passed, rule, why):
        c.append(
            {
                "id": id_,
                "group": group,
                "title": title,
                "value": value,
                "unit": unit,
                "score": score,
                "weight": weight,
                "pass": passed,
                "rule": rule,
                "why": why,
            }
        )

    # 1. Доходность капитала
    roe = None if m.get("negative_equity") else m.get("roe_avg5")
    add("roe", "returns", "Средний ROE за 5 лет", roe, "pct", lin(roe, 0.08, 0.20), 10,
        None if roe is None else roe >= 0.15, "≥ 15%",
        "Баффет ищет бизнесы, которые зарабатывают много на собственный капитал без долгов.")
    yrs = m.get("roe_years_counted") or 0
    roe_cons = _ratio(m.get("roe_years_above_15"), yrs) if yrs >= 4 and not m.get("negative_equity") else None
    add("roe_consistency", "returns", "Лет с ROE ≥ 15%", m.get("roe_years_above_15") if roe_cons is not None else None,
        f"of:{yrs}", lin(roe_cons, 0.4, 0.9), 5, None if roe_cons is None else roe_cons >= 0.7, "≥ 70% лет",
        "Высокая доходность должна быть устойчивой, а не разовой.")
    add("roic", "returns", "ROIC за 5 лет", m.get("roic_avg5"), "pct", lin(m.get("roic_avg5"), 0.06, 0.18),
        10 if roe is None else 5, None if m.get("roic_avg5") is None else m["roic_avg5"] >= 0.12, "≥ 12%",
        "Доходность на весь вложенный капитал, включая долг. Не искажается выкупом акций.")

    # 2. Стабильная прибыль
    py = m.get("profit_years_counted") or 0
    pr = _ratio(m.get("profitable_years"), py) if py >= 4 else None
    add("profitable", "consistency", "Прибыльных лет", m.get("profitable_years") if pr is not None else None,
        f"of:{py}", lin(pr, 0.6, 1.0), 8, None if pr is None else pr == 1.0, "без убытков",
        "Предсказуемая прибыль — основа оценки. Убыточные годы делают будущее непредсказуемым.")
    uc = m.get("eps_up_counted") or 0
    up = _ratio(m.get("eps_up_years"), uc) if uc >= 3 else None
    add("eps_up", "consistency", "Лет роста EPS", m.get("eps_up_years") if up is not None else None, f"of:{uc}",
        lin(up, 0.4, 0.8), 6, None if up is None else up >= 0.7, "≥ 70% лет",
        "Прибыль на акцию должна расти большинство лет подряд.")
    add("eps_cagr", "consistency", "Рост EPS в год", m.get("eps_cagr"), "pct", lin(m.get("eps_cagr"), 0.0, 0.12), 6,
        None if m.get("eps_cagr") is None else m["eps_cagr"] >= 0.07, "≥ 7%",
        "Растущая прибыль увеличивает внутреннюю стоимость год за годом.")

    # 3. Ров
    if not fin:
        add("gross_margin", "moat", "Валовая маржа", m.get("gross_margin_avg5"), "pct",
            lin(m.get("gross_margin_avg5"), 0.20, 0.50), 6,
            None if m.get("gross_margin_avg5") is None else m["gross_margin_avg5"] >= 0.40, "≥ 40%",
            "Высокая маржа говорит о ценовой власти: бренд или монополия позволяют держать цены.")
        std = m.get("gross_margin_std")
        add("gm_stability", "moat", "Колебания валовой маржи", std, "pp", lin(std, 0.10, 0.02), 4,
            None if std is None else std <= 0.05, "≤ 5 п.п.",
            "Стабильная маржа означает, что конкуренты не могут её размыть.")
    add("net_margin", "moat", "Чистая маржа", m.get("net_margin_avg5"), "pct", lin(m.get("net_margin_avg5"), 0.03, 0.20),
        5 if not fin else 10, None if m.get("net_margin_avg5") is None else m["net_margin_avg5"] >= 0.10, "≥ 10%",
        "Сколько остаётся акционерам с каждого доллара выручки.")

    # 4. Долг
    if not fin:
        de = m.get("debt_to_earnings")
        add("debt_years", "debt", "Долг / прибыль", de, "years", lin(de, 8, 3), 8, None if de is None else de <= 4,
            "≤ 4 лет", "Баффет предпочитает компании, которые могут погасить долгосрочный долг прибылью за 3–4 года.")
        dte = m.get("debt_to_equity")
        add("de", "debt", "Долг / капитал", dte, "x", lin(dte, 2.0, 0.5), 4, None if dte is None else dte <= 0.8, "≤ 0.8",
            "Чем меньше заёмных денег, тем меньше риск в кризис.")
        ic = m.get("interest_coverage")
        add("coverage", "debt", "Покрытие процентов", ic, "x", lin(ic, 3, 10), 3, None if ic is None else ic >= 8, "≥ 8×",
            "Операционная прибыль должна многократно покрывать процентные платежи.")

    # 5. Денежный поток
    fy = m.get("fcf_years_counted") or 0
    fpos = _ratio(m.get("fcf_positive_years"), fy) if fy >= 4 else None
    add("fcf_positive", "cash", "Лет с положительным FCF", m.get("fcf_positive_years") if fpos is not None else None,
        f"of:{fy}", lin(fpos, 0.6, 1.0), 6, None if fpos is None else fpos >= 0.9, "≥ 90% лет",
        "Бизнес должен приносить реальные деньги, а не только бухгалтерскую прибыль.")
    if not fin:
        cx = m.get("capex_to_ni_avg5")
        add("capex", "cash", "Капвложения / прибыль", cx, "pct", lin(cx, 0.75, 0.25), 5, None if cx is None else cx <= 0.5,
            "≤ 50%", "Лучшие бизнесы растут без больших вложений в оборудование.")
    add("fcf_margin", "cash", "Маржа FCF", m.get("fcf_margin_avg5"), "pct", lin(m.get("fcf_margin_avg5"), 0.02, 0.15), 4,
        None if m.get("fcf_margin_avg5") is None else m["fcf_margin_avg5"] >= 0.08, "≥ 8%",
        "Доля выручки, превращающаяся в свободные деньги.")

    # 6. Капитал
    sc = m.get("shares_cagr5")
    add("buybacks", "capital", "Изменение числа акций в год", sc, "pct", lin(sc, 0.03, -0.02), 6,
        None if sc is None else sc <= 0.0, "не растёт",
        "Выкуп акций по разумной цене увеличивает долю каждого акционера. Допэмиссии её размывают.")
    if not m.get("negative_equity"):
        bv = m.get("bvps_cagr5")
        add("bvps", "capital", "Рост балансовой стоимости на акцию", bv, "pct", lin(bv, 0.0, 0.10), 5,
            None if bv is None else bv >= 0.07, "≥ 7%", "Баффет годами мерил успех Berkshire ростом балансовой стоимости на акцию.")
    rg = m.get("retained_growing")
    add("retained", "capital", "Нераспределённая прибыль растёт", rg, "bool", None if rg is None else (1.0 if rg else 0.0), 4,
        rg, "да", "Удержанная прибыль должна накапливаться, а не съедаться убытками.")
    return c


def _value_criteria(m: dict, v: dict) -> list[dict]:
    mos = v.get("margin_of_safety")
    er = v.get("expected_return")
    pe = m.get("pe")
    return [
        {"id": "mos", "group": "price", "title": "Запас прочности", "value": mos, "unit": "pct",
         "score": lin(mos, -0.5, 0.4), "weight": 50, "pass": None if mos is None else mos >= 0.25, "rule": "≥ 25%",
         "why": "Покупать заметно дешевле внутренней стоимости, чтобы ошибка в оценке не стоила денег."},
        {"id": "expected_return", "group": "price", "title": "Ожидаемая доходность", "value": er, "unit": "pct",
         "score": lin(er, 0.0, 0.15), "weight": 30, "pass": None if er is None else er >= 0.15, "rule": "≥ 15% в год",
         "why": "Сколько в среднем за год может принести покупка по текущей цене при консервативном прогнозе."},
        {"id": "pe", "group": "price", "title": "P/E", "value": pe, "unit": "x", "score": lin(pe, 30, 12), "weight": 20,
         "pass": None if pe is None else pe <= 20, "rule": "≤ 20",
         "why": "Сколько лет текущей прибыли вы платите за акцию."},
    ]


def _weighted(items: list[dict]) -> float | None:
    num = den = 0.0
    for it in items:
        if it["score"] is not None:
            num += it["score"] * it["weight"]
            den += it["weight"]
    return num / den * 100 if den else None


def verdict_for(quality: float | None, mos: float | None, years: int) -> str:
    if quality is None or years < 4:
        return "nodata"
    if quality >= 70 and mos is not None and mos >= 0.25:
        return "strong"
    if quality >= 70 and mos is not None and mos >= 0:
        return "fair"
    if quality >= 70:
        return "expensive"
    if quality >= 55 and mos is not None and mos >= 0.25:
        return "cheap"
    if quality >= 50:
        return "average"
    return "weak"


def score_company(m: dict, v: dict) -> dict:
    crit = _criteria(m)
    components = {}
    q_num = q_den = 0.0
    for g, title in GROUPS.items():
        items = [c for c in crit if c["group"] == g]
        s = _weighted(items)
        components[g] = {"title": title, "score": s}
        if s is not None:
            # группа влияет на итог только если по ней есть хотя бы половина данных
            avail = sum(it["weight"] for it in items if it["score"] is not None)
            total = sum(it["weight"] for it in items) or 1
            share = avail / total
            if share >= 0.5:
                q_num += s * GROUP_WEIGHTS[g]
                q_den += GROUP_WEIGHTS[g]
    years = m.get("years", 0)
    quality = q_num / q_den if q_den >= 50 and years >= 4 else None
    if quality is not None and years < 7:
        quality *= 0.85 + 0.05 * (years - 4)  # мало истории — меньше уверенности

    vcrit = _value_criteria(m, v)
    value = _weighted(vcrit)
    components["price"] = {"title": "Цена", "score": value}
    total = None
    if quality is not None and value is not None:
        total = 0.6 * quality + 0.4 * value
    elif quality is not None:
        total = 0.6 * quality
    return {
        "quality": quality,
        "value": value,
        "total": total,
        "components": components,
        "checks": crit + vcrit,
        "verdict": verdict_for(quality, v.get("margin_of_safety"), years),
    }
