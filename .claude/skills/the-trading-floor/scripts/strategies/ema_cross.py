"""ema_cross — long while EMA(fast) > EMA(slow); short below it if allow_short=1, else flat."""
from __future__ import annotations

import numpy as np
import pandas as pd

import indicators as ind
from ._spec import Param, StrategySpec


def ema_cross(df: pd.DataFrame, fast: int = 20, slow: int = 100, allow_short: int = 0) -> pd.Series:
    f, s = ind.ema(df["Close"], int(fast)), ind.ema(df["Close"], int(slow))
    pos = np.where(f > s, 1, np.where((f < s) & bool(allow_short), -1, 0))
    pos[: int(slow)] = 0  # EMA warm-up
    return pd.Series(pos, index=df.index)


SPEC = StrategySpec(
    fn=ema_cross,
    defaults={"fast": 20, "slow": 100, "allow_short": 0},
    params=[
        Param("--emx-fast", "fast", int, "ema_cross: fast EMA."),
        Param("--emx-slow", "slow", int, "ema_cross: slow EMA."),
        Param("--emx-allow-short", "allow_short", int, "ema_cross: 1 = short when fast < slow."),
    ],
)
