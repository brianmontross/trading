"""stoch_reversion — buy when stochastic %K crosses above %D while oversold (< entry); sell when
%K rises above ``exit``."""
from __future__ import annotations

import pandas as pd

import indicators as ind
from ._helpers import state_machine, to_series
from ._spec import Param, StrategySpec


def stoch_reversion(df: pd.DataFrame, k_period: int = 14, d_period: int = 3,
                    entry: float = 20.0, exit: float = 80.0) -> pd.Series:
    k, d = ind.stochastic(df["High"], df["Low"], df["Close"], int(k_period), int(d_period))
    cross_up = (k > d) & (k.shift(1) <= d.shift(1)) & (k.shift(1) < float(entry))
    return to_series(state_machine(cross_up.to_numpy(), (k > float(exit)).to_numpy()), df)


SPEC = StrategySpec(
    fn=stoch_reversion,
    defaults={"k_period": 14, "d_period": 3, "entry": 20.0, "exit": 80.0},
    params=[
        Param("--sto-k", "k_period", int, "stoch_reversion: %K period."),
        Param("--sto-d", "d_period", int, "stoch_reversion: %D period."),
        Param("--sto-entry", "entry", float, "stoch_reversion: oversold level."),
        Param("--sto-exit", "exit", float, "stoch_reversion: exit level."),
    ],
)
