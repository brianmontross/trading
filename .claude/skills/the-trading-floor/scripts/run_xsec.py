#!/usr/bin/env python3
"""Cross-sectional / multi-asset idea runner (basket strategies ``simulate()`` can't express).

``simulate()`` is single-instrument and all-in, so ranking (rotation), pairs, and multi-asset
allocation need their own simulator. This one keeps the engine's timing contract:

  * Target weights ``W[t]`` are decided from data up to and including bar t's CLOSE.
  * They are traded at bar t+1's OPEN. So on day t the book holds ``W[t-2]`` overnight
    (close t-1 -> open t) and ``W[t-1]`` intraday (open t -> close t):
        r[t] = (1 + W[t-2]·overnight[t]) * (1 + W[t-1]·intraday[t]) - 1
  * Costs: ``cost_bps`` per unit of turnover, charged on the trade day.
  * Weights are held CONSTANT between rebalances (daily re-weighting approximation; drift
    between rebalances is ignored). Uninvested weight earns 0 (no cash yield) — same as the
    engine's flat state.

Every idea is a function ``(closes, opens) -> weights DataFrame``. Assets with no data yet
(before inception) are never eligible.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import indicators as ind  # noqa: E402

SECTORS = ["XLK", "XLE", "XLF", "XLV", "XLP", "XLU", "XLI", "XLB", "XLY"]
COUNTRIES = ["SPY", "EWJ", "EWG", "EWU", "EWC", "EWA", "EWZ", "FXI", "EWY", "EWT", "EWW", "INDA"]
GTAA5 = ["SPY", "EFA", "IEF", "VNQ", "DBC"]


def load_panel(data_dir: Path, tickers: list[str]) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Close and Open panels on the union of dates (NaN before each asset's inception)."""
    closes, opens = {}, {}
    for t in tickers:
        df = pd.read_parquet(data_dir / f"{t}.parquet")
        idx = pd.to_datetime(df["Date"])
        closes[t] = pd.Series(df["Close"].to_numpy(float), index=idx)
        opens[t] = pd.Series(df["Open"].to_numpy(float), index=idx)
    c, o = pd.DataFrame(closes).sort_index(), pd.DataFrame(opens).sort_index()
    # A holiday on one exchange: carry the last close, and treat the "open" as that close.
    c = c.ffill(limit=5)
    o = o.fillna(c)
    return c, o


def period_end_mask(index: pd.DatetimeIndex, freq: str) -> pd.Series:
    """True on the last trading day of each month ('M') or week ('W')."""
    key = index.to_period(freq)
    s = pd.Series(key, index=index)
    return s != s.shift(-1)


def hold_between_rebalances(targets: pd.DataFrame, rebalance: pd.Series) -> pd.DataFrame:
    """Keep targets only on rebalance bars, carry them forward in between."""
    w = targets.astype(float).copy()
    w.loc[~rebalance.to_numpy()] = np.nan
    return w.ffill().fillna(0.0)


def top_k_weights(score: pd.DataFrame, k: int, ascending: bool = False,
                  require_positive: pd.DataFrame | None = None) -> pd.DataFrame:
    """Equal-weight the k best (highest, or lowest if ascending) scores per row; NaN = ineligible."""
    ranks = score.rank(axis=1, ascending=ascending, method="first")
    pick = ranks <= k
    if require_positive is not None:
        pick &= require_positive > 0
    return pick.astype(float) / float(k)  # unpicked slots stay in cash


# --------------------------------------------------------------------------------------
# The ideas.
# --------------------------------------------------------------------------------------

def sector_momentum(c: pd.DataFrame, o: pd.DataFrame, lookback: int = 126, k: int = 3) -> pd.DataFrame:
    """Monthly: hold the k sectors with the best `lookback` return, only if that return > 0."""
    mom = c / c.shift(lookback) - 1.0
    return hold_between_rebalances(top_k_weights(mom, k, require_positive=mom),
                                   period_end_mask(c.index, "M"))


def country_momentum(c: pd.DataFrame, o: pd.DataFrame, lookback: int = 252, skip: int = 21, k: int = 3) -> pd.DataFrame:
    """Monthly: hold the k countries with the best 12-1 month momentum, only if positive."""
    mom = c.shift(skip) / c.shift(skip + lookback) - 1.0
    return hold_between_rebalances(top_k_weights(mom, k, require_positive=mom),
                                   period_end_mask(c.index, "M"))


def lowvol_sectors(c: pd.DataFrame, o: pd.DataFrame, window: int = 60, k: int = 3) -> pd.DataFrame:
    """Monthly: hold the k sectors with the LOWEST trailing realized volatility."""
    vol = c.pct_change().rolling(window).std()
    return hold_between_rebalances(top_k_weights(vol, k, ascending=True),
                                   period_end_mask(c.index, "M"))


def sector_reversal(c: pd.DataFrame, o: pd.DataFrame, lookback: int = 5, k: int = 2) -> pd.DataFrame:
    """Weekly: buy the k sectors that fell the MOST over the last week (short-term reversal)."""
    ret = c / c.shift(lookback) - 1.0
    return hold_between_rebalances(top_k_weights(ret, k, ascending=True),
                                   period_end_mask(c.index, "W"))


def pairs_ko_pep(c: pd.DataFrame, o: pd.DataFrame, window: int = 60, entry: float = 2.0, exit: float = 0.5) -> pd.DataFrame:
    """Dollar-neutral KO/PEP spread reversion on the z-score of log(KO/PEP)."""
    z = ind.rolling_zscore(np.log(c["KO"] / c["PEP"]), window)
    state = np.zeros(len(z))
    cur = 0
    for i, zi in enumerate(z.to_numpy()):
        if np.isnan(zi):
            cur = 0
        elif cur == 0 and zi < -entry:
            cur = 1       # KO cheap vs PEP: long KO, short PEP
        elif cur == 0 and zi > entry:
            cur = -1
        elif cur != 0 and abs(zi) < exit:
            cur = 0
        state[i] = cur
    w = pd.DataFrame(0.0, index=c.index, columns=c.columns)
    w["KO"], w["PEP"] = 0.5 * state, -0.5 * state
    return w


def gtaa5(c: pd.DataFrame, o: pd.DataFrame, sma: int = 200) -> pd.DataFrame:
    """Monthly: 1/5 in each of SPY/EFA/IEF/VNQ/DBC only while it is above its 200-day SMA."""
    above = (c > c.rolling(sma).mean()).astype(float) / len(c.columns)
    return hold_between_rebalances(above, period_end_mask(c.index, "M"))


XSEC_IDEAS = {
    "sector_momentum": (sector_momentum, SECTORS),
    "country_momentum": (country_momentum, COUNTRIES),
    "lowvol_sectors": (lowvol_sectors, SECTORS),
    "sector_reversal": (sector_reversal, SECTORS),
    "pairs_ko_pep": (pairs_ko_pep, ["KO", "PEP"]),
    "gtaa5": (gtaa5, GTAA5),
}


# --------------------------------------------------------------------------------------
# Simulator.
# --------------------------------------------------------------------------------------

def simulate_weights(c: pd.DataFrame, o: pd.DataFrame, w: pd.DataFrame, cost_bps: float) -> pd.DataFrame:
    """Daily gross/net returns, turnover and gross exposure for a target-weight panel."""
    w = w.reindex(index=c.index, columns=c.columns).fillna(0.0)
    w = w.where(c.notna(), 0.0)  # never hold an asset without a price
    overnight = (o / c.shift(1) - 1.0).fillna(0.0)
    intraday = (c / o - 1.0).fillna(0.0)
    w_on, w_id = w.shift(2).fillna(0.0), w.shift(1).fillna(0.0)
    gross = (1.0 + (w_on * overnight).sum(axis=1)) * (1.0 + (w_id * intraday).sum(axis=1)) - 1.0
    turnover = (w_id - w_on).abs().sum(axis=1)
    net = gross - turnover * cost_bps / 1e4
    return pd.DataFrame({"gross": gross, "net": net, "turnover": turnover,
                         "exposure": w_id.abs().sum(axis=1)})


def run_idea(name: str, data_dir: Path, cost_bps: float) -> tuple[pd.DataFrame, list[str]]:
    fn, tickers = XSEC_IDEAS[name]
    c, o = load_panel(data_dir, tickers)
    return simulate_weights(c, o, fn(c, o), cost_bps), tickers
