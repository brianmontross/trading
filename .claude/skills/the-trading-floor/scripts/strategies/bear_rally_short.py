"""bear_rally_short — fade overbought bounces inside a downtrend: SHORT when Close < SMA(trend)
and RSI(2) > entry; cover when Close < SMA(exit_sma)."""
from __future__ import annotations

import numpy as np
import pandas as pd

import indicators as ind
from ._helpers import state_machine, to_series
from ._spec import Param, StrategySpec


def bear_rally_short(df: pd.DataFrame, rsi_period: int = 2, entry: float = 90.0,
                     exit_sma: int = 5, trend_sma: int = 200) -> pd.Series:
    c = df["Close"]
    r = ind.rsi(c, int(rsi_period))
    se = (c < ind.sma(c, int(trend_sma))) & (r > float(entry))
    sx = c < ind.sma(c, int(exit_sma))
    n = len(df)
    pos = state_machine(np.zeros(n, bool), np.zeros(n, bool), se.to_numpy(), sx.to_numpy())
    return to_series(pos, df)


SPEC = StrategySpec(
    fn=bear_rally_short,
    defaults={"rsi_period": 2, "entry": 90.0, "exit_sma": 5, "trend_sma": 200},
    params=[
        Param("--brs-rsi-period", "rsi_period", int, "bear_rally_short: RSI period."),
        Param("--brs-entry", "entry", float, "bear_rally_short: short above this RSI."),
        Param("--brs-exit-sma", "exit_sma", int, "bear_rally_short: cover below this SMA."),
        Param("--brs-trend-sma", "trend_sma", int, "bear_rally_short: downtrend filter SMA."),
    ],
)
