"""Shared helpers for strategy files (private: the loader skips ``_``-prefixed modules).

* ``load_ref`` — read ANOTHER instrument's closes (e.g. VIX, HYG, UUP) aligned to the traded
  frame's dates, for cross-asset signals. Alignment is ``merge_asof(direction="backward")``:
  each bar only ever sees the reference's close on the SAME date or earlier, so the engine's
  single ``shift(1)`` still guarantees no look-ahead.
* ``state_machine`` — turn entry/exit boolean arrays into a held +1/-1/0 position.
* ``hold_after`` — hold for N bars after an event bar.
* ``calendar_to_position`` — convert "hold DURING bar j" calendar flags into the engine's
  "position at bar i = hold during bar i+1" convention.
"""
from __future__ import annotations

import os
from pathlib import Path

import numpy as np
import pandas as pd


def _data_dir() -> Path:
    return Path(os.environ.get("TF_DATA_DIR", "data"))


_REF_CACHE: dict[str, pd.DataFrame] = {}


def load_ref(ticker: str, dates: pd.Series, column: str = "Close") -> pd.Series:
    """Reference instrument's ``column`` aligned (as-of, backward) to ``dates``.

    Raises FileNotFoundError with a clear message if ``data/<ticker>.parquet`` is missing.
    """
    if ticker not in _REF_CACHE:
        path = _data_dir() / f"{ticker}.parquet"
        if not path.exists():
            raise FileNotFoundError(f"reference data missing: {path} (fetch {ticker} first)")
        ref = pd.read_parquet(path)[["Date", "Open", "High", "Low", "Close", "Volume"]]
        ref["Date"] = pd.to_datetime(ref["Date"]).astype("datetime64[ns]")
        _REF_CACHE[ticker] = ref.sort_values("Date").reset_index(drop=True)
    ref = _REF_CACHE[ticker]
    left = pd.DataFrame({"Date": pd.to_datetime(dates).astype("datetime64[ns]").to_numpy()})
    merged = pd.merge_asof(left, ref[["Date", column]], on="Date", direction="backward")
    return pd.Series(merged[column].to_numpy(dtype=float), index=dates.index)


def state_machine(
    long_entry: np.ndarray,
    long_exit: np.ndarray,
    short_entry: np.ndarray | None = None,
    short_exit: np.ndarray | None = None,
) -> np.ndarray:
    """Held position from entry/exit triggers (evaluated at each bar's close).

    Flat -> long on ``long_entry``; long -> flat on ``long_exit``. Same for shorts. An
    opposite entry while in a position flips it. NaN-safe (NaN triggers count as False).
    """
    n = len(long_entry)
    le = np.nan_to_num(np.asarray(long_entry, dtype=float)).astype(bool)
    lx = np.nan_to_num(np.asarray(long_exit, dtype=float)).astype(bool)
    se = np.zeros(n, bool) if short_entry is None else np.nan_to_num(np.asarray(short_entry, dtype=float)).astype(bool)
    sx = np.zeros(n, bool) if short_exit is None else np.nan_to_num(np.asarray(short_exit, dtype=float)).astype(bool)
    pos = np.zeros(n, dtype=int)
    cur = 0
    for i in range(n):
        if cur == 1 and (lx[i] or se[i]):
            cur = 0
        elif cur == -1 and (sx[i] or le[i]):
            cur = 0
        if cur == 0:
            if le[i]:
                cur = 1
            elif se[i]:
                cur = -1
        pos[i] = cur
    return pos


def hold_after(event: pd.Series, hold: int, side: np.ndarray | int = 1) -> pd.Series:
    """Position that holds ``side`` for ``hold`` bars after each event bar.

    The event is seen at bar i's close; the engine's shift puts the trade in bars
    i+1 .. i+hold. ``side`` may be an array (per-event direction).
    """
    ev = event.fillna(False).astype(bool).to_numpy()
    sides = np.broadcast_to(np.asarray(side), ev.shape)
    pos = np.zeros(len(ev), dtype=int)
    remaining, cur = 0, 0
    for i in range(len(ev)):
        if ev[i]:
            remaining, cur = int(hold), int(np.sign(sides[i]))
        pos[i] = cur if remaining > 0 else 0
        remaining = max(remaining - 1, 0)
    return pd.Series(pos, index=event.index)


def calendar_to_position(hold_during: pd.Series, side: int = 1) -> pd.Series:
    """``hold_during[j]`` = "be in the market during bar j" (a calendar fact, known in
    advance) -> engine position series (value at bar i governs bar i+1)."""
    want = hold_during.shift(-1).fillna(False).astype(bool)
    return pd.Series(np.where(want.to_numpy(), int(side), 0), index=hold_during.index)


def to_series(pos: np.ndarray, df: pd.DataFrame) -> pd.Series:
    return pd.Series(np.asarray(pos, dtype=int), index=df.index)
