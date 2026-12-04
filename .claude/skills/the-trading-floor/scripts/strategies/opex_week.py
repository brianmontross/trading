"""opex_week — hold only during monthly options-expiration week (the Mon–Fri week containing
the 3rd Friday), when dealer hedging flows have historically leaned bullish."""
from __future__ import annotations

import pandas as pd

from ._helpers import calendar_to_position
from ._spec import Param, StrategySpec


def opex_week(df: pd.DataFrame) -> pd.Series:
    d = pd.to_datetime(df["Date"])
    first = d.dt.to_period("M").dt.start_time
    third_fri = first + pd.to_timedelta((4 - first.dt.weekday) % 7 + 14, unit="D")
    monday = third_fri - pd.Timedelta(days=4)
    return calendar_to_position((d >= monday) & (d <= third_fri))


SPEC = StrategySpec(fn=opex_week, defaults={}, params=[])
