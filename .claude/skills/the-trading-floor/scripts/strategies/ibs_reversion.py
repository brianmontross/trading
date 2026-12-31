"""ibs_reversion — buy when the close is near the day's low (IBS < entry), sell when it closes
near the high (IBS > exit). A short-horizon bounce effect in liquid index ETFs."""
from __future__ import annotations

import pandas as pd

import indicators as ind
from ._helpers import state_machine, to_series
from ._spec import Param, StrategySpec


def ibs_reversion(df: pd.DataFrame, entry: float = 0.2, exit: float = 0.8) -> pd.Series:
    ibs = ind.internal_bar_strength(df)
    return to_series(state_machine((ibs < float(entry)).to_numpy(), (ibs > float(exit)).to_numpy()), df)


SPEC = StrategySpec(
    fn=ibs_reversion,
    defaults={"entry": 0.2, "exit": 0.8},
    params=[
        Param("--ibs-entry", "entry", float, "ibs_reversion: buy when IBS below this."),
        Param("--ibs-exit", "exit", float, "ibs_reversion: sell when IBS above this."),
    ],
)
