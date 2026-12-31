"""ref_trend_filter — trade one asset off ANOTHER asset's trend: hold ``side`` while the
reference closes above its SMA (or below it when invert=1), else flat.

Examples: long TLT while SPY < 50d SMA (flight to safety); long EEM while the dollar (UUP)
is below its 100d SMA (weak-dollar tailwind). Reference data: data/<ref>.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

import indicators as ind
from ._helpers import load_ref
from ._spec import Param, StrategySpec


def ref_trend_filter(df: pd.DataFrame, ref: str = "SPY", sma: int = 50, invert: int = 0, side: int = 1) -> pd.Series:
    r = load_ref(ref, df["Date"])
    ma = ind.sma(r, int(sma))
    cond = (r < ma) if int(invert) else (r > ma)
    return pd.Series(np.where(cond & ma.notna(), int(side), 0), index=df.index)


SPEC = StrategySpec(
    fn=ref_trend_filter,
    defaults={"ref": "SPY", "sma": 50, "invert": 0, "side": 1},
    params=[
        Param("--rtf-ref", "ref", str, "ref_trend_filter: reference ticker."),
        Param("--rtf-sma", "sma", int, "ref_trend_filter: reference SMA length."),
        Param("--rtf-invert", "invert", int, "ref_trend_filter: 1 = act when ref is BELOW its SMA."),
        Param("--rtf-side", "side", int, "ref_trend_filter: +1 long / -1 short."),
    ],
)
