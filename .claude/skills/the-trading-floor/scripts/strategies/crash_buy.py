"""crash_buy — buy capitulation: after a ``lookback``-bar drop worse than ``drop`` (e.g. -15%),
hold long for ``hold`` bars."""
from __future__ import annotations

import pandas as pd

from ._helpers import hold_after
from ._spec import Param, StrategySpec


def crash_buy(df: pd.DataFrame, lookback: int = 5, drop: float = -0.15, hold: int = 10) -> pd.Series:
    ret = df["Close"] / df["Close"].shift(int(lookback)) - 1.0
    return hold_after(ret < float(drop), int(hold))


SPEC = StrategySpec(
    fn=crash_buy,
    defaults={"lookback": 5, "drop": -0.15, "hold": 10},
    params=[
        Param("--cb-lookback", "lookback", int, "crash_buy: drop measurement window."),
        Param("--cb-drop", "drop", float, "crash_buy: trigger return (negative)."),
        Param("--cb-hold", "hold", int, "crash_buy: bars to hold."),
    ],
)
