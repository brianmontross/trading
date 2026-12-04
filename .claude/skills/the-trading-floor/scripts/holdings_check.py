#!/usr/bin/env python3
"""Trend / momentum check for the stocks you hold or watch (weekly bars).

Reads ``data/weekly/<SYMBOL>.parquet`` (see webull_import.py --timespan W) and, per symbol,
reports the same kind of rules the backtested trend strategies use:

  * price vs its 10-week (~50-day) and 40-week (~200-day) moving averages
  * 13-week (~3-month) and 26-week (~6-month) returns
  * weekly RSI(14)
  * distance below the highest high in the loaded window

and classifies the setup:

  Strong uptrend        price > 10w > 40w and 13-week return > 0
  Uptrend, pulling back price < 10w but > 40w, and 10w > 40w
  Recovering            price > 10w but < 40w
  Downtrend             price < 10w and < 40w
  Mixed                 anything else

This is a rules-based SIGNAL SCAN, not a recommendation: it knows nothing about your goals,
taxes, position size or news. The last weekly bar may be a partial week.

Usage:
    python holdings_check.py --symbols COPJ,LTC,QQQ [--holdings holdings.csv] [--out reports/holdings_check.md]

holdings.csv columns (optional): symbol,quantity,cost_price
"""
from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import pandas as pd

import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
import indicators as ind  # noqa: E402


def classify(price: float, ma10: float, ma40: float, r13: float) -> str:
    if np.isnan(ma40):
        return "Too little history"
    if price > ma10 > ma40 and r13 > 0:
        return "Strong uptrend"
    if price < ma10 and price > ma40 and ma10 > ma40:
        return "Uptrend, pulling back"
    if price > ma10 and price < ma40:
        return "Recovering"
    if price < ma10 and price < ma40:
        return "Downtrend"
    return "Mixed"


def check(symbol: str, data_dir: Path) -> dict:
    df = pd.read_parquet(data_dir / f"{symbol}.parquet")
    c = df["Close"]
    price = float(c.iloc[-1])
    ma10 = float(ind.sma(c, 10).iloc[-1])
    ma40 = float(ind.sma(c, 40).iloc[-1]) if len(c) >= 40 else float("nan")
    r13 = float(price / c.iloc[-14] - 1) if len(c) > 13 else float("nan")
    r26 = float(price / c.iloc[-27] - 1) if len(c) > 26 else float("nan")
    rsi = float(ind.rsi(c, 14).iloc[-1])
    hi = float(df["High"].max())
    return {
        "symbol": symbol, "price": price, "ma10w": ma10, "ma40w": ma40,
        "ret_13w_pct": r13 * 100, "ret_26w_pct": r26 * 100, "rsi_14w": rsi,
        "off_high_pct": (price / hi - 1) * 100, "weeks": len(c),
        "setup": classify(price, ma10, ma40, r13),
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--symbols", required=True, help="comma-separated")
    ap.add_argument("--data-dir", default="data/weekly")
    ap.add_argument("--holdings", help="optional CSV: symbol,quantity,cost_price")
    ap.add_argument("--out", default="reports/holdings_check.csv")
    args = ap.parse_args(argv)

    rows = []
    for s in [x.strip().upper() for x in args.symbols.split(",") if x.strip()]:
        try:
            rows.append(check(s, Path(args.data_dir)))
        except FileNotFoundError:
            print(f"  {s}: no data in {args.data_dir}")
    res = pd.DataFrame(rows)
    if args.holdings and Path(args.holdings).exists():
        h = pd.read_csv(args.holdings)
        h["symbol"] = h["symbol"].str.upper()
        res = res.merge(h, on="symbol", how="left")
        res["pnl_pct"] = (res["price"] / res["cost_price"] - 1) * 100
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    res.round(2).to_csv(out, index=False)
    with pd.option_context("display.width", 200, "display.max_columns", 20):
        print(res.round(2).to_string(index=False))
    print(f"\nWrote {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
