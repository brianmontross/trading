"""squeeze_breakout — TTM-style squeeze: when Bollinger Bands were inside the Keltner Channel
(compression) and the squeeze releases, trade in the direction of Close vs the 20-bar SMA;
exit when Close crosses back through that SMA."""
from __future__ import annotations

import pandas as pd

import indicators as ind
from ._helpers import state_machine, to_series
from ._spec import Param, StrategySpec


def squeeze_breakout(df: pd.DataFrame, period: int = 20, bb_std: float = 2.0, kc_mult: float = 1.5) -> pd.Series:
    c = df["Close"]
    mid, bb_up, bb_lo = ind.bollinger_bands(c, int(period), float(bb_std))
    _, kc_up, kc_lo = ind.keltner_channels(df["High"], df["Low"], c, int(period), int(period), float(kc_mult))
    squeeze = (bb_up < kc_up) & (bb_lo > kc_lo)
    release = squeeze.shift(1, fill_value=False) & ~squeeze
    pos = state_machine((release & (c > mid)).to_numpy(), (c < mid).to_numpy(),
                        (release & (c < mid)).to_numpy(), (c > mid).to_numpy())
    return to_series(pos, df)


SPEC = StrategySpec(
    fn=squeeze_breakout,
    defaults={"period": 20, "bb_std": 2.0, "kc_mult": 1.5},
    params=[
        Param("--sq-period", "period", int, "squeeze_breakout: BB/KC period."),
        Param("--sq-bb-std", "bb_std", float, "squeeze_breakout: Bollinger std devs."),
        Param("--sq-kc-mult", "kc_mult", float, "squeeze_breakout: Keltner ATR multiple."),
    ],
)
