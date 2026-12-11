"""nr7_direction — volatility contraction: after an NR7 bar (narrowest high-low range of the
last ``n`` bars), trade ``hold`` bars in the direction the NR bar closed (upper half -> long,
lower half -> short)."""
from __future__ import annotations

import numpy as np
import pandas as pd

from ._helpers import hold_after
from ._spec import Param, StrategySpec


def nr7_direction(df: pd.DataFrame, n: int = 7, hold: int = 3) -> pd.Series:
    rng = df["High"] - df["Low"]
    nr = rng <= rng.rolling(int(n)).min()
    mid = (df["High"] + df["Low"]) / 2.0
    side = np.where(df["Close"] >= mid, 1, -1)
    return hold_after(nr, int(hold), side)


SPEC = StrategySpec(
    fn=nr7_direction,
    defaults={"n": 7, "hold": 3},
    params=[
        Param("--nr-n", "n", int, "nr7_direction: narrow-range lookback."),
        Param("--nr-hold", "hold", int, "nr7_direction: bars to hold."),
    ],
)
