"""adx_trend — trade only STRONG trends: long when ADX > threshold and +DI > -DI, short when
ADX > threshold and -DI > +DI, flat in weak/choppy markets."""
from __future__ import annotations

import numpy as np
import pandas as pd

import indicators as ind
from ._spec import Param, StrategySpec


def adx_trend(df: pd.DataFrame, period: int = 14, threshold: float = 25.0) -> pd.Series:
    pdi, mdi, adx = ind.directional_indicators(df["High"], df["Low"], df["Close"], int(period))
    strong = adx > float(threshold)
    pos = np.where(strong & (pdi > mdi), 1, np.where(strong & (mdi > pdi), -1, 0))
    return pd.Series(pos, index=df.index)


SPEC = StrategySpec(
    fn=adx_trend,
    defaults={"period": 14, "threshold": 25.0},
    params=[
        Param("--adx-period", "period", int, "adx_trend: DI/ADX period."),
        Param("--adx-threshold", "threshold", float, "adx_trend: minimum ADX to trade."),
    ],
)
