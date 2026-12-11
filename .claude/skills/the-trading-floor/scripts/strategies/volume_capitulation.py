"""volume_capitulation — buy panic selling: a down day worse than ``drop`` on volume above
``vol_mult`` x its 50-bar average -> long for ``hold`` bars."""
from __future__ import annotations

import pandas as pd

from ._helpers import hold_after
from ._spec import Param, StrategySpec


def volume_capitulation(df: pd.DataFrame, vol_mult: float = 2.0, drop: float = -0.02, hold: int = 5) -> pd.Series:
    ret = df["Close"].pct_change()
    heavy = df["Volume"] > float(vol_mult) * df["Volume"].rolling(50).mean()
    return hold_after((ret < float(drop)) & heavy, int(hold))


SPEC = StrategySpec(
    fn=volume_capitulation,
    defaults={"vol_mult": 2.0, "drop": -0.02, "hold": 5},
    params=[
        Param("--vc-vol-mult", "vol_mult", float, "volume_capitulation: volume multiple of 50d avg."),
        Param("--vc-drop", "drop", float, "volume_capitulation: one-day return trigger (negative)."),
        Param("--vc-hold", "hold", int, "volume_capitulation: bars to hold."),
    ],
)
