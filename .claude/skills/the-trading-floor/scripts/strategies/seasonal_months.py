"""seasonal_months — "Halloween effect": hold only from ``start_month`` through ``end_month``
(wrapping the year end), flat otherwise. Default: Nov–Apr in, May–Oct out."""
from __future__ import annotations

import pandas as pd

from ._helpers import calendar_to_position
from ._spec import Param, StrategySpec


def seasonal_months(df: pd.DataFrame, start_month: int = 11, end_month: int = 4) -> pd.Series:
    m = pd.to_datetime(df["Date"]).dt.month
    s, e = int(start_month), int(end_month)
    inside = (m >= s) | (m <= e) if s > e else (m >= s) & (m <= e)
    return calendar_to_position(inside)


SPEC = StrategySpec(
    fn=seasonal_months,
    defaults={"start_month": 11, "end_month": 4},
    params=[
        Param("--sm-start", "start_month", int, "seasonal_months: first month held (1-12)."),
        Param("--sm-end", "end_month", int, "seasonal_months: last month held (1-12)."),
    ],
)
