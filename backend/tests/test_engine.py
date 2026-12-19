from app.data.sec import parse_company_facts
from app.data.universe import normalize_ticker, parse_index_tables
from app.engine.metrics import compute_metrics
from app.engine.scoring import lin, score_company
from app.engine.valuation import ValuationParams, dcf_per_share, value_company


def _dur(fy, val, filed=None, form="10-K"):
    return {"start": f"{fy - 1}-10-01", "end": f"{fy}-09-30", "val": val, "fy": fy, "fp": "FY", "form": form,
            "filed": filed or f"{fy}-11-01", "accn": f"acc{fy}"}


def _inst(fy, val):
    return {"end": f"{fy}-09-30", "val": val, "fy": fy, "fp": "FY", "form": "10-K", "filed": f"{fy}-11-01", "accn": f"acc{fy}"}


def make_facts():
    years = range(2014, 2025)
    rev_old = [_dur(y, 100e9 * 1.08 ** (y - 2014)) for y in range(2014, 2018)]
    rev_new = [_dur(y, 100e9 * 1.08 ** (y - 2014)) for y in range(2018, 2025)]
    # квартальное значение должно игнорироваться
    rev_new.append({"start": "2024-07-01", "end": "2024-09-30", "val": 1.0, "form": "10-K", "filed": "2024-11-01"})
    # пересчёт 2020 года в более позднем отчёте
    rev_new.append(_dur(2020, 999e9, filed="2022-11-01"))
    return {
        "facts": {
            "us-gaap": {
                "SalesRevenueNet": {"units": {"USD": rev_old}},
                "RevenueFromContractWithCustomerExcludingAssessedTax": {"units": {"USD": rev_new}},
                "NetIncomeLoss": {"units": {"USD": [_dur(y, 20e9 * 1.09 ** (y - 2014)) for y in years]}},
                "CostOfRevenue": {"units": {"USD": [_dur(y, 55e9 * 1.08 ** (y - 2014)) for y in years]}},
                "OperatingIncomeLoss": {"units": {"USD": [_dur(y, 27e9 * 1.09 ** (y - 2014)) for y in years]}},
                "EarningsPerShareDiluted": {"units": {"USD/shares": [_dur(y, 4.0 * 1.11 ** (y - 2014)) for y in years]}},
                "WeightedAverageNumberOfDilutedSharesOutstanding": {"units": {"shares": [_dur(y, 5e9 * 0.98 ** (y - 2014)) for y in years]}},
                "StockholdersEquity": {"units": {"USD": [_inst(y, 90e9 * 1.05 ** (y - 2014)) for y in years]}},
                "LongTermDebtNoncurrent": {"units": {"USD": [_inst(y, 40e9) for y in years]}},
                "NetCashProvidedByUsedInOperatingActivities": {"units": {"USD": [_dur(y, 26e9 * 1.09 ** (y - 2014)) for y in years]}},
                "PaymentsToAcquirePropertyPlantAndEquipment": {"units": {"USD": [_dur(y, 5e9) for y in years]}},
                "DepreciationDepletionAndAmortization": {"units": {"USD": [_dur(y, 4e9) for y in years]}},
                "PaymentsOfDividends": {"units": {"USD": [_dur(y, 6e9) for y in years]}},
                "RetainedEarningsAccumulatedDeficit": {"units": {"USD": [_inst(y, 50e9 + 10e9 * (y - 2014)) for y in years]}},
            },
            "dei": {
                "EntityCommonStockSharesOutstanding": {
                    "units": {"shares": [{"end": "2024-10-18", "val": 4.1e9, "form": "10-K", "filed": "2024-11-01", "accn": "a1"}]}
                }
            },
        }
    }


def test_parser_merges_tags_and_restatements():
    rows, shares = parse_company_facts(make_facts())
    by = {r["fiscal_year"]: r for r in rows}
    assert len(rows) == 11
    assert by[2015]["revenue"] == 100e9 * 1.08  # старый тег
    assert by[2020]["revenue"] == 999e9  # пересчёт победил
    assert abs(by[2024]["gross_profit"] - (by[2024]["revenue"] - 55e9 * 1.08 ** 10)) < 1
    assert by[2024]["equity"] == 90e9 * 1.05**10
    assert by[2024]["capex"] == 5e9
    assert shares == 4.1e9


def test_metrics_and_score_for_quality_business():
    rows, shares = parse_company_facts(make_facts())
    rows[6]["revenue"] = 100e9 * 1.08**6  # убираем искусственный пересчёт
    m = compute_metrics(rows, price=60.0, shares_now=shares, sector="Consumer Staples")
    assert 0.18 < m["roe_avg5"] < 0.35
    assert m["profitable_years"] == 10
    assert m["eps_up_years"] == 10
    assert m["shares_cagr5"] < 0
    v = value_company(m, 60.0, shares, ValuationParams())
    assert v["intrinsic_value"] and v["intrinsic_value"] > 0
    s = score_company(m, v)
    assert s["quality"] > 75
    assert s["verdict"] in ("strong", "fair", "expensive")


def test_loss_making_company_scores_low():
    rows = []
    for i, y in enumerate(range(2015, 2025)):
        ni = 1e8 if i % 2 else -2e8
        rows.append({"fiscal_year": y, "revenue": 5e9, "gross_profit": 1e9, "net_income": ni, "operating_income": ni,
                     "equity": 2e9, "long_term_debt": 4e9, "total_debt": 4.5e9, "cfo": ni, "capex": 4e8, "dna": 2e8,
                     "shares_diluted": 1e8 * 1.05**i, "eps": ni / 1e8})
    m = compute_metrics(rows, 20.0, 1.6e8, "Industrials")
    v = value_company(m, 20.0, 1.6e8, ValuationParams())
    s = score_company(m, v)
    assert s["quality"] < 35
    assert s["verdict"] == "weak"


def test_dcf_monotonic_in_growth():
    p = ValuationParams()
    assert dcf_per_share(100, 0.10, 10, p) > dcf_per_share(100, 0.03, 10, p) > 0


def test_lin_both_directions():
    assert lin(0.2, 0.08, 0.2) == 1.0
    assert lin(3, 8, 3) == 1.0
    assert lin(8, 8, 3) == 0.0
    assert lin(None, 0, 1) is None


def test_index_table_parsing():
    rows = "".join(f"<tr><td>T{i}.B</td><td>Co {i}</td><td>Industrials</td><td>Rail</td></tr>" for i in range(30))
    html = f"<table><tr><th>Symbol</th><th>Security</th><th>GICS Sector</th><th>GICS Sub-Industry</th></tr>{rows}</table>"
    df = parse_index_tables(html)
    assert len(df) == 30
    assert df.iloc[0]["ticker"] == "T0-B"
    assert normalize_ticker(" brk.b ") == "BRK-B"


def test_universe_handles_missing_values(monkeypatch):
    import pandas as pd

    from app.data import universe

    df = pd.DataFrame({"ticker": ["AAA", "BBB", None], "name": ["Alpha", None, "Gamma"],
                       "sector": [None, "Energy", "Energy"], "industry": [None, None, None], "cik": [1.0, float("nan"), 3.0]})
    monkeypatch.setattr(universe, "fetch_index", lambda client, code: df)
    m = universe.build_universe(["SP500"], client=object())
    assert set(m) == {"AAA", "BBB"}
    assert m["BBB"].name == "BBB" and m["AAA"].sector is None and m["AAA"].cik == 1 and m["BBB"].cik is None


def test_index_parser_skips_changes_table():
    cons = "".join(f"<tr><td>C{i}</td><td>Co {i}</td><td>Energy</td></tr>" for i in range(40))
    chg = "".join(f"<tr><td>2020</td><td>A{i}</td><td>Add {i}</td><td>R{i}</td><td>Rem {i}</td></tr>" for i in range(80))
    html = (
        f"<table id='constituents'><tr><th>Symbol</th><th>Security</th><th>GICS Sector</th></tr>{cons}</table>"
        "<table><tr><th rowspan=2>Date</th><th colspan=2>Added</th><th colspan=2>Removed</th></tr>"
        f"<tr><th>Ticker</th><th>Security</th><th>Ticker</th><th>Security</th></tr>{chg}</table>"
    )
    df = parse_index_tables(html)
    assert len(df) == 40 and df.iloc[0]["ticker"] == "C0"
    # без id — история изменений всё равно отбрасывается
    df2 = parse_index_tables(html.replace(" id='constituents'", ""))
    assert len(df2) == 40


def test_index_parser_keeps_date_added_column():
    rows = "".join(f"<tr><td>Co {i}</td><td>NYSE</td><td>T{i}</td><td>Industrials</td><td>2001-01-01</td></tr>" for i in range(30))
    html = f"<table><tr><th>Company</th><th>Exchange</th><th>Symbol</th><th>Industry</th><th>Date added</th></tr>{rows}</table>"
    assert len(parse_index_tables(html)) == 30
