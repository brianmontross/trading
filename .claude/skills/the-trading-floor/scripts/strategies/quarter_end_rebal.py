"""quarter_end_rebal — pension/balanced-fund rebalancing flow: in the last ``days`` trading days
of a quarter, go long this asset (e.g. TLT) if it has LAGGED the reference (e.g. SPY) quarter-
to-date by more than ``min_gap`` — rebalancers must buy the laggard. QTD returns are measured
at the decision bar's close (no look-ahead); the quarter calendar is known in advance."""
from __future__ import annotations

import numpy as np
import pandas as pd

from ._helpers import load_ref
from ._spec import Param, StrategySpec


def quarter_end_rebal(df: pd.DataFrame, ref: str = "SPY", days: int = 5, min_gap: float = 0.0) -> pd.Series:
    d = pd.to_datetime(df["Date"])
    q = d.dt.to_period("Q")
    close, rclose = df["Close"], load_ref(ref, df["Date"])
    # QTD return vs the previous quarter's last close.
    last_close_by_q = close.groupby(q).last().shift(1)
    last_rclose_by_q = rclose.groupby(q).last().shift(1)
    qtd = close / q.map(last_close_by_q).astype(float) - 1.0
    rqtd = rclose / q.map(last_rclose_by_q).astype(float) - 1.0
    rank_back = d.groupby(q).cumcount(ascending=False)  # 0 = last trading day of quarter
    # Position at bar i governs bar i+1: be long for bars whose rank_back < days, decided the
    # bar before using QTD info up to that close.
    next_in_window = rank_back.shift(-1).fillna(-1).between(0, int(days) - 1)
    lagging = (rqtd - qtd) > float(min_gap)
    return pd.Series(np.where(next_in_window & lagging, 1, 0), index=df.index)


SPEC = StrategySpec(
    fn=quarter_end_rebal,
    defaults={"ref": "SPY", "days": 5, "min_gap": 0.0},
    params=[
        Param("--qer-ref", "ref", str, "quarter_end_rebal: the asset it is rebalanced against."),
        Param("--qer-days", "days", int, "quarter_end_rebal: final trading days of the quarter held."),
        Param("--qer-min-gap", "min_gap", float, "quarter_end_rebal: min QTD underperformance."),
    ],
)
