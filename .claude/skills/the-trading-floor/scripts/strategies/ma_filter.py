"""ma_filter — Faber-style trend timing: long while Close > SMA(period); optionally short
below it (allow_short=1), else flat."""
from __future__ import annotations

import numpy as np
import pandas as pd

import indicators as ind
from ._spec import Param, StrategySpec


def ma_filter(df: pd.DataFrame, period: int = 200, allow_short: int = 0) -> pd.Series:
    close = df["Close"]
    ma = ind.sma(close, int(period))
    pos = np.where(close > ma, 1, np.where((close < ma) & bool(allow_short), -1, 0))
    return pd.Series(np.where(ma.isna(), 0, pos), index=df.index)


SPEC = StrategySpec(
    fn=ma_filter,
    defaults={"period": 200, "allow_short": 0},
    params=[
        Param("--maf-period", "period", int, "ma_filter: SMA period."),
        Param("--maf-allow-short", "allow_short", int, "ma_filter: 1 = short below the SMA."),
    ],
)
