"""williams_r_reversion — buy deeply oversold Williams %R (< entry), sell when it recovers
above ``exit``. Long-only."""
from __future__ import annotations

import pandas as pd

import indicators as ind
from ._helpers import state_machine, to_series
from ._spec import Param, StrategySpec


def williams_r_reversion(df: pd.DataFrame, period: int = 10, entry: float = -90.0, exit: float = -20.0) -> pd.Series:
    wr = ind.williams_r(df["High"], df["Low"], df["Close"], int(period))
    return to_series(state_machine((wr < float(entry)).to_numpy(), (wr > float(exit)).to_numpy()), df)


SPEC = StrategySpec(
    fn=williams_r_reversion,
    defaults={"period": 10, "entry": -90.0, "exit": -20.0},
    params=[
        Param("--wr-period", "period", int, "williams_r_reversion: %R period."),
        Param("--wr-entry", "entry", float, "williams_r_reversion: buy below."),
        Param("--wr-exit", "exit", float, "williams_r_reversion: sell above."),
    ],
)
