from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # Общие
    app_name: str = "Moat"
    data_dir: Path = Path("./data")
    database_url: str = ""  # по умолчанию sqlite в data_dir
    static_dir: Path = Path("./static")  # собранный фронтенд

    # Демо-режим: синтетические данные без доступа к сети
    demo_mode: bool = False

    # Доступ. Если пароль пуст — вход без пароля (только для локального запуска!)
    app_password: str = ""
    secret_key: str = "change-me-please"
    session_days: int = 30

    # SEC EDGAR требует User-Agent с контактом: "Имя email@domain"
    sec_user_agent: str = "Moat value-screener admin@example.com"
    sec_requests_per_second: float = 5.0

    # Необязательно: ключ Tiingo — запасной источник цен, если Yahoo не ответил.
    # Бесплатный тариф: 1000 запросов в день, 500 разных тикеров в месяц.
    tiingo_api_key: str = ""

    # Вселенная
    indices: str = "SP500,SP400,SP600,NDX,DJIA"

    # Расписание (время сервера, UTC). Цены — после закрытия рынка США.
    prices_cron_hour: int = 22
    prices_cron_minute: int = 30
    fundamentals_cron_day_of_week: str = "sat"
    fundamentals_cron_hour: int = 3
    universe_cron_day: int = 1  # день месяца
    run_initial_load: bool = True

    # Цены во время торгов: каждые N минут, пока открыта биржа США (0 — выключено)
    live_quotes_minutes: int = 15

    # Кыргызская фондовая биржа: сбор котировок с kse.kg по будням каждые 30 минут (Бишкек)
    kse_enabled: bool = True

    # Модель оценки
    discount_rate: float = 0.10
    terminal_growth: float = 0.03
    max_growth: float = 0.12
    target_return: float = 0.15
    exit_pe: float = 15.0

    @property
    def db_url(self) -> str:
        if self.database_url:
            return self.database_url
        self.data_dir.mkdir(parents=True, exist_ok=True)
        return f"sqlite:///{(self.data_dir / 'moat.db').resolve()}"

    @property
    def index_list(self) -> list[str]:
        return [i.strip().upper() for i in self.indices.split(",") if i.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
