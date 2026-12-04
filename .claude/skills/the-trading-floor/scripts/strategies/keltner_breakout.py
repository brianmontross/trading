"""keltner_breakout — volatility-channel trend: long on a close above the upper Keltner band,
short on a close below the lower band; exit when price crosses back through the middle EMA."""
from __future__ import annotations

import pandas as pd

import indicators as ind
from ._helpers import state_machine, to_series
from ._spec import Param, StrategySpec


def keltner_breakout(df: pd.DataFrame, ema_period: int = 20, atr_mult: float = 2.0) -> pd.Series:
    c = df["Close"]
    mid, up, lo = ind.keltner_channels(df["High"], df["Low"], c, int(ema_period), 10, float(atr_mult))
    pos = state_machine((c > up).to_numpy(), (c < mid).to_numpy(),
                        (c < lo).to_numpy(), (c > mid).to_numpy())
    return to_series(pos, df)


SPEC = StrategySpec(
    fn=keltner_breakout,
    defaults={"ema_period": 20, "atr_mult": 2.0},
    params=[
        Param("--kb-ema", "ema_period", int, "keltner_breakout: middle EMA period."),
        Param("--kb-atr-mult", "atr_mult", float, "keltner_breakout: band ATR multiple."),
    ],
)
