"""ratio_filter — inter-market signal: build num/den (mode=ratio) or num-den (mode=diff) from two
reference series; hold ``side`` while it is above its SMA (below when invert=1), else flat.

Examples: long SPY while HYG/IEF rises (credit risk appetite); long SPY while copper/gold rises;
long XLF while the 10y-3m yield spread (TNX-IRX) steepens. Reference data: data/<num>, data/<den>.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

import indicators as ind
from ._helpers import load_ref
from ._spec import Param, StrategySpec


def ratio_filter(df: pd.DataFrame, num: str = "HYG", den: str = "IEF", sma: int = 50,
                 invert: int = 0, side: int = 1, mode: str = "ratio") -> pd.Series:
    a, b = load_ref(num, df["Date"]), load_ref(den, df["Date"])
    x = (a - b) if mode == "diff" else (a / b)
    ma = ind.sma(x, int(sma))
    cond = (x < ma) if int(invert) else (x > ma)
    return pd.Series(np.where(cond & ma.notna(), int(side), 0), index=df.index)


SPEC = StrategySpec(
    fn=ratio_filter,
    defaults={"num": "HYG", "den": "IEF", "sma": 50, "invert": 0, "side": 1, "mode": "ratio"},
    params=[
        Param("--rf-num", "num", str, "ratio_filter: numerator ticker."),
        Param("--rf-den", "den", str, "ratio_filter: denominator ticker."),
        Param("--rf-sma", "sma", int, "ratio_filter: SMA of the ratio."),
        Param("--rf-invert", "invert", int, "ratio_filter: 1 = act when BELOW the SMA."),
        Param("--rf-side", "side", int, "ratio_filter: +1 long / -1 short."),
        Param("--rf-mode", "mode", str, "ratio_filter: 'ratio' (num/den) or 'diff' (num-den)."),
    ],
)
