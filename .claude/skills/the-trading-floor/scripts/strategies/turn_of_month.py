"""turn_of_month — hold only across the month boundary: the last ``before`` trading days of a
month plus the first ``after`` trading days of the next (flows from pay-days/index buying)."""
from __future__ import annotations

import pandas as pd

from ._helpers import calendar_to_position
from ._spec import Param, StrategySpec


def turn_of_month(df: pd.DataFrame, before: int = 1, after: int = 3) -> pd.Series:
    d = pd.to_datetime(df["Date"])
    ym = d.dt.to_period("M")
    rank_fwd = d.groupby(ym).cumcount()                                   # 0 = first day
    rank_back = d.groupby(ym).cumcount(ascending=False)                   # 0 = last day
    return calendar_to_position((rank_fwd < int(after)) | (rank_back < int(before)))


SPEC = StrategySpec(
    fn=turn_of_month,
    defaults={"before": 1, "after": 3},
    params=[
        Param("--tom-before", "before", int, "turn_of_month: trading days before month end."),
        Param("--tom-after", "after", int, "turn_of_month: trading days after month start."),
    ],
)
