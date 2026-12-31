"""Swing-trade setups shared by the backtest (run_swing.py) and the daily scan (swing_scan.py).

Every rule reads data up to and including bar t's CLOSE; orders fill at bar t+1's OPEN. Stops
are placed ``atr_mult`` x ATR(14) (measured at the signal bar) below the actual fill price.

Setups (fixed in advance — not optimized):

  pullback  Buy the dip in an uptrend.  Close > SMA(200) and Close > SMA(50), RSI(2) < 10.
            Exit at the next open after a close above SMA(5). Stop 2.5 x ATR. Rank: lowest RSI(2).
  breakout  Buy strength.  Close above the prior 20-day closing high, volume >= 1.5x its 50-day
            average, and SMA(50) > SMA(200). Exit at the next open after a close below the prior
            10-day low. Stop 2.0 x ATR. Rank: highest relative volume.

Both also exit after ``max_hold`` trading days (15 = three weeks).
"""
from __future__ import annotations

import sys
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import indicators as ind  # noqa: E402


@dataclass(frozen=True)
class Setup:
    name: str
    atr_mult: float
    description: str


SETUPS = {
    "pullback": Setup("pullback", 2.5, "Dip in an uptrend: RSI(2) < 10 while above the 50- and 200-day averages"),
    "breakout": Setup("breakout", 2.0, "New 20-day closing high on 1.5x volume while the 50-day is above the 200-day"),
}


def features(df: pd.DataFrame) -> pd.DataFrame:
    """Per-bar indicator columns used by both setups (all causal)."""
    c, v = df["Close"], df["Volume"]
    out = pd.DataFrame(index=df.index)
    out["sma5"] = ind.sma(c, 5)
    out["sma50"] = ind.sma(c, 50)
    out["sma200"] = ind.sma(c, 200)
    out["rsi2"] = ind.rsi(c, 2)
    out["atr"] = ind.atr(df["High"], df["Low"], c, 14)
    out["hi20c"] = c.shift(1).rolling(20).max()            # prior 20-day closing high
    out["lo10"] = df["Low"].shift(1).rolling(10).min()      # prior 10-day low
    out["relvol"] = v / v.rolling(50).mean()
    return out


def entry_signal(setup: str, df: pd.DataFrame, f: pd.DataFrame) -> tuple[pd.Series, pd.Series]:
    """(signal bool Series, rank score Series — higher is better)."""
    c = df["Close"]
    if setup == "pullback":
        sig = (c > f["sma200"]) & (c > f["sma50"]) & (f["rsi2"] < 10)
        score = -f["rsi2"]
    elif setup == "breakout":
        sig = (c > f["hi20c"]) & (f["relvol"] >= 1.5) & (f["sma50"] > f["sma200"])
        score = f["relvol"]
    else:
        raise ValueError(setup)
    return sig.fillna(False), score


def exit_signal(setup: str, df: pd.DataFrame, f: pd.DataFrame) -> pd.Series:
    """Close-based exit condition (acted on at the next open)."""
    c = df["Close"]
    if setup == "pullback":
        return (c > f["sma5"]).fillna(False)
    if setup == "breakout":
        return (c < f["lo10"]).fillna(False)
    raise ValueError(setup)
