"""rsi2_connors — Connors RSI(2) pullback: in an uptrend (Close > SMA(trend_sma)) buy when
RSI(2) < entry; sell when Close > SMA(exit_sma). Long-only."""
from __future__ import annotations

import pandas as pd

import indicators as ind
from ._helpers import state_machine, to_series
from ._spec import Param, StrategySpec


def rsi2_connors(df: pd.DataFrame, rsi_period: int = 2, entry: float = 10.0,
                 exit_sma: int = 5, trend_sma: int = 200) -> pd.Series:
    c = df["Close"]
    r = ind.rsi(c, int(rsi_period))
    le = (c > ind.sma(c, int(trend_sma))) & (r < float(entry))
    lx = c > ind.sma(c, int(exit_sma))
    return to_series(state_machine(le.to_numpy(), lx.to_numpy()), df)


SPEC = StrategySpec(
    fn=rsi2_connors,
    defaults={"rsi_period": 2, "entry": 10.0, "exit_sma": 5, "trend_sma": 200},
    params=[
        Param("--r2c-rsi-period", "rsi_period", int, "rsi2_connors: RSI period."),
        Param("--r2c-entry", "entry", float, "rsi2_connors: buy below this RSI."),
        Param("--r2c-exit-sma", "exit_sma", int, "rsi2_connors: exit when Close > this SMA."),
        Param("--r2c-trend-sma", "trend_sma", int, "rsi2_connors: uptrend filter SMA."),
    ],
)
