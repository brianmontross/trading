"""rsi2_ls — two-sided short-term RSI reversion: long when RSI < low (exit RSI > mid), short
when RSI > high (exit RSI < mid)."""
from __future__ import annotations

import pandas as pd

import indicators as ind
from ._helpers import state_machine, to_series
from ._spec import Param, StrategySpec


def rsi2_ls(df: pd.DataFrame, rsi_period: int = 2, low: float = 10.0, high: float = 90.0,
            mid: float = 50.0) -> pd.Series:
    r = ind.rsi(df["Close"], int(rsi_period))
    pos = state_machine((r < float(low)).to_numpy(), (r > float(mid)).to_numpy(),
                        (r > float(high)).to_numpy(), (r < float(mid)).to_numpy())
    return to_series(pos, df)


SPEC = StrategySpec(
    fn=rsi2_ls,
    defaults={"rsi_period": 2, "low": 10.0, "high": 90.0, "mid": 50.0},
    params=[
        Param("--r2ls-rsi-period", "rsi_period", int, "rsi2_ls: RSI period."),
        Param("--r2ls-low", "low", float, "rsi2_ls: go long below this RSI."),
        Param("--r2ls-high", "high", float, "rsi2_ls: go short above this RSI."),
        Param("--r2ls-mid", "mid", float, "rsi2_ls: exit level."),
    ],
)
