"""obv_trend — volume-confirmed trend: long while On-Balance Volume is above its SMA AND price
is above its SMA (money flow agrees with price), else flat."""
from __future__ import annotations

import numpy as np
import pandas as pd

import indicators as ind
from ._spec import Param, StrategySpec


def obv_trend(df: pd.DataFrame, obv_sma: int = 50, price_sma: int = 50) -> pd.Series:
    o = ind.obv(df["Close"], df["Volume"])
    cond = (o > ind.sma(o, int(obv_sma))) & (df["Close"] > ind.sma(df["Close"], int(price_sma)))
    return pd.Series(np.where(cond, 1, 0), index=df.index)


SPEC = StrategySpec(
    fn=obv_trend,
    defaults={"obv_sma": 50, "price_sma": 50},
    params=[
        Param("--obv-sma", "obv_sma", int, "obv_trend: OBV SMA length."),
        Param("--obv-price-sma", "price_sma", int, "obv_trend: price SMA length."),
    ],
)
