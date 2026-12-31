"""down_streak — buy after ``n`` consecutive lower closes; sell on the first higher close."""
from __future__ import annotations

import pandas as pd

from ._helpers import state_machine, to_series
from ._spec import Param, StrategySpec


def down_streak(df: pd.DataFrame, n: int = 3) -> pd.Series:
    down = df["Close"].diff() < 0
    streak = down.astype(int).rolling(int(n)).sum() == int(n)
    up = df["Close"].diff() > 0
    return to_series(state_machine(streak.to_numpy(), up.to_numpy()), df)


SPEC = StrategySpec(
    fn=down_streak,
    defaults={"n": 3},
    params=[Param("--dst-n", "n", int, "down_streak: consecutive down closes to buy.")],
)
