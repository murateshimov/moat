from datetime import date

from app.api.kse_routes import ratios
from app.data.kse import parse_index, parse_num, parse_quotes, parse_trades, split_name

QUOTES_HTML = """
<html><body><h3>Котировки по ценным бумагам на 09.10.2026</h3>
<table>
<thead><tr><th rowspan=2>Торговый символ</th><th rowspan=2>Госномер</th><th rowspan=2>Наименование</th>
<th colspan=2>Предложения на продажу</th><th colspan=2>Предложения на покупку</th></tr>
<tr><th>кол-во</th><th>цена, сом</th><th>кол-во</th><th>цена, сом</th></tr></thead>
<tbody>
<tr><td>KNEF3</td><td>KG0103080939</td><td>ОАО Кыргызнефтегаз, акция простая</td><td>3 534</td><td>263.96</td><td>5 000</td><td>240.00</td></tr>
<tr><td>KTEL3</td><td>KG0103093314</td><td>ОАО Кыргызтелеком, акция простая</td><td>170&nbsp;276</td><td>4.00</td><td></td><td></td></tr>
<tr><td>KKNTb2</td><td>KG0202069322</td><td>ОАО Каинды Кант, облигации USD</td><td>5 553</td><td>100.00</td><td></td><td></td></tr>
</tbody></table></body></html>
"""

TRADES_HTML = """
<h3>Торги за 05.10.2026</h3>
<table><tr><th></th><th>Млн. сом</th><th>%</th></tr><tr><td>Объем торгов</td><td>12.1779</td><td>-71.4</td></tr></table>
<table><tr><th>Наименования компании, вид ЦБ</th><th>ISIN</th><th>Торговый символ</th><th>Max цена, сом</th><th>Min цена, сом</th>
<th>Объем торгов, сом</th><th>Кол-во сделок</th><th>Кол-во ЦБ</th></tr>
<tr><td>ОАО Аэропорты Кыргызстана, акция простая</td><td>KG0106166315</td><td>MAIR6</td><td>420</td><td>410</td><td>25 900</td><td>2</td><td>62</td></tr>
</table>
"""

HOME_HTML = """<h5>Индексы:</h5><table><tr><th>Значения на 24.09.2026</th><th>Значения на 24.09.2026</th><th></th></tr>
<tr><td>KSE</td><td>8192.81</td><td>0</td></tr></table>"""


def test_parse_num():
    assert parse_num("170 276") == 170276
    assert parse_num(".8") == 0.8
    assert parse_num("1,5") == 1.5
    assert parse_num("") is None


def test_parse_quotes():
    d, rows = parse_quotes(QUOTES_HTML)
    assert d == date(2026, 10, 9)
    by = {r["symbol"]: r for r in rows}
    assert by["KNEF3"]["ask_price"] == 263.96 and by["KNEF3"]["bid_price"] == 240.0 and by["KNEF3"]["ask_qty"] == 3534
    assert by["KTEL3"]["ask_qty"] == 170276 and by["KTEL3"]["bid_price"] is None
    assert by["KKNTb2"]["currency"] == "USD"
    assert by["KTEL3"]["issuer"] == "ОАО Кыргызтелеком"


def test_parse_trades_and_index():
    d, rows = parse_trades(TRADES_HTML)
    assert d == date(2026, 10, 5)
    assert rows == [{"symbol": "MAIR6", "name": "ОАО Аэропорты Кыргызстана, акция простая", "isin": "KG0106166315",
                     "max_price": 420.0, "min_price": 410.0, "volume": 25900.0, "deals": 2.0, "qty": 62.0}]
    idate, val = parse_index(HOME_HTML)
    assert idate == date(2026, 9, 24) and val == 8192.81


def test_ratios_and_names():
    r = ratios(400.0, {"net_income": 1e9, "equity": 5e9, "shares": 1e7, "dps": 20})
    assert r["pe"] == 4.0 and r["pb"] == 0.8 and r["roe"] == 0.2 and r["dividend_yield"] == 0.05
    assert split_name("ОАО Мбанк, акция простая") == ("ОАО Мбанк", "акция простая", "KGS")
