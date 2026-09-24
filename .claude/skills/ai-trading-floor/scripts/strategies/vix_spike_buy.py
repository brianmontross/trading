"""vix_spike_buy — buy fear: when VIX closes > ``ratio`` x its SMA(sma), go long the traded
asset for ``hold`` bars. Reference data: data/<ref>."""
from __future__ import annotations

import pandas as pd

import indicators as ind
from ._helpers import hold_after, load_ref
from ._spec import Param, StrategySpec


def vix_spike_buy(df: pd.DataFrame, ref: str = "VIX", ratio: float = 1.2, sma: int = 10, hold: int = 5) -> pd.Series:
    vix = load_ref(ref, df["Date"])
    return hold_after(vix > float(ratio) * ind.sma(vix, int(sma)), int(hold))


SPEC = StrategySpec(
    fn=vix_spike_buy,
    defaults={"ref": "VIX", "ratio": 1.2, "sma": 10, "hold": 5},
    params=[
        Param("--vsb-ref", "ref", str, "vix_spike_buy: volatility index reference."),
        Param("--vsb-ratio", "ratio", float, "vix_spike_buy: spike multiple of the SMA."),
        Param("--vsb-sma", "sma", int, "vix_spike_buy: VIX SMA length."),
        Param("--vsb-hold", "hold", int, "vix_spike_buy: bars to hold."),
    ],
)
