"""vix_term_filter — volatility term structure regime: hold ``side`` (+1 long / -1 short) while
front VIX / 3-month VIX < ``threshold`` (contango = calm); flat in backwardation (stress).

Traded on SPY (side=+1) it's an equity risk-on filter; on a long-VIX ETF like VIXY (side=-1)
it harvests the short-volatility carry. Reference data: data/<ref_front>, data/<ref_back>.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from ._helpers import load_ref
from ._spec import Param, StrategySpec


def vix_term_filter(df: pd.DataFrame, ref_front: str = "VIX", ref_back: str = "VIX3M",
                    threshold: float = 1.0, side: int = 1) -> pd.Series:
    ratio = load_ref(ref_front, df["Date"]) / load_ref(ref_back, df["Date"])
    return pd.Series(np.where(ratio < float(threshold), int(side), 0), index=df.index)


SPEC = StrategySpec(
    fn=vix_term_filter,
    defaults={"ref_front": "VIX", "ref_back": "VIX3M", "threshold": 1.0, "side": 1},
    params=[
        Param("--vtf-front", "ref_front", str, "vix_term_filter: front-vol reference ticker."),
        Param("--vtf-back", "ref_back", str, "vix_term_filter: back-vol reference ticker."),
        Param("--vtf-threshold", "threshold", float, "vix_term_filter: ratio below which to hold."),
        Param("--vtf-side", "side", int, "vix_term_filter: +1 long / -1 short while calm."),
    ],
)
