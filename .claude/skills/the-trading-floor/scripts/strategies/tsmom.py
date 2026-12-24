"""tsmom — time-series momentum (Moskowitz/Ooi/Pedersen): hold the SIGN of the trailing
``lookback``-bar return (skipping the most recent ``skip`` bars). Long if up, short if down
(allow_short=1) or flat."""
from __future__ import annotations

import numpy as np
import pandas as pd

from ._spec import Param, StrategySpec


def tsmom(df: pd.DataFrame, lookback: int = 252, skip: int = 0, allow_short: int = 1) -> pd.Series:
    close = df["Close"]
    ret = close.shift(int(skip)) / close.shift(int(skip) + int(lookback)) - 1.0
    pos = np.where(ret > 0, 1, np.where((ret < 0) & bool(allow_short), -1, 0))
    return pd.Series(np.where(ret.isna(), 0, pos), index=df.index)


SPEC = StrategySpec(
    fn=tsmom,
    defaults={"lookback": 252, "skip": 0, "allow_short": 1},
    params=[
        Param("--tsm-lookback", "lookback", int, "tsmom: momentum lookback in bars."),
        Param("--tsm-skip", "skip", int, "tsmom: most-recent bars to skip."),
        Param("--tsm-allow-short", "allow_short", int, "tsmom: 1 = short on negative momentum."),
    ],
)
