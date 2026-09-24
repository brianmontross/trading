"""zscore_reversion — fade stretched moves: long when the close is ``entry_z`` std devs below
its rolling mean, short when ``entry_z`` above; exit when the z-score crosses ``exit_z``."""
from __future__ import annotations

import pandas as pd

import indicators as ind
from ._helpers import state_machine, to_series
from ._spec import Param, StrategySpec


def zscore_reversion(df: pd.DataFrame, window: int = 20, entry_z: float = 2.0, exit_z: float = 0.0) -> pd.Series:
    z = ind.rolling_zscore(df["Close"], int(window))
    pos = state_machine((z < -float(entry_z)).to_numpy(), (z > -float(exit_z)).to_numpy(),
                        (z > float(entry_z)).to_numpy(), (z < float(exit_z)).to_numpy())
    return to_series(pos, df)


SPEC = StrategySpec(
    fn=zscore_reversion,
    defaults={"window": 20, "entry_z": 2.0, "exit_z": 0.0},
    params=[
        Param("--zr-window", "window", int, "zscore_reversion: rolling window."),
        Param("--zr-entry-z", "entry_z", float, "zscore_reversion: entry |z|."),
        Param("--zr-exit-z", "exit_z", float, "zscore_reversion: exit z."),
    ],
)
