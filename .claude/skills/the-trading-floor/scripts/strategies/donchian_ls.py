"""donchian_ls — turtle-style channel breakout, BOTH sides: long on a close above the prior
``entry``-bar high, exit on a close below the prior ``exit``-bar low; mirror for shorts."""
from __future__ import annotations

import pandas as pd

import indicators as ind
from ._helpers import state_machine, to_series
from ._spec import Param, StrategySpec


def donchian_ls(df: pd.DataFrame, entry: int = 55, exit: int = 20) -> pd.Series:
    c = df["Close"]
    hi_e, lo_e = ind.prior_period_high(df, int(entry)), ind.prior_period_low(df, int(entry))
    hi_x, lo_x = ind.prior_period_high(df, int(exit)), ind.prior_period_low(df, int(exit))
    pos = state_machine((c > hi_e).to_numpy(), (c < lo_x).to_numpy(),
                        (c < lo_e).to_numpy(), (c > hi_x).to_numpy())
    return to_series(pos, df)


SPEC = StrategySpec(
    fn=donchian_ls,
    defaults={"entry": 55, "exit": 20},
    params=[
        Param("--dls-entry", "entry", int, "donchian_ls: breakout channel length."),
        Param("--dls-exit", "exit", int, "donchian_ls: exit channel length."),
    ],
)
