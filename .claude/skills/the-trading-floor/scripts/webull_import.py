#!/usr/bin/env python3
"""Convert saved Webull ``get_stock_bars`` / ``get_crypto_bars`` JSON into kit-schema parquet.

When the Webull connector's bar results are too large to show inline, Claude Code saves them to
a file. This script turns one or more of those files into ``data/<SYMBOL>.parquet`` (daily) or
``data/weekly/<SYMBOL>.parquet`` (weekly) in the exact DATA_CONTRACT schema, MERGING with any
existing file so several paged pulls (``end_time`` further back each call) build one history.

Webull's bar ``time`` is midnight US/Eastern expressed in UTC (e.g. ``04:00:00+0000``); it is
converted back to the naive trading date.

Usage:
    python webull_import.py <saved-result.txt> [more files ...] [--timespan D|W] [--outdir data]
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import pandas as pd

SCHEMA = ["Date", "Open", "High", "Low", "Close", "Volume"]


def parse_file(path: Path) -> dict[str, pd.DataFrame]:
    payload = json.loads(Path(path).read_text())
    blocks = payload.get("result", payload) if isinstance(payload, dict) else payload
    out: dict[str, pd.DataFrame] = {}
    for block in blocks:
        rows = block.get("result") or []
        if not rows:
            continue
        df = pd.DataFrame(rows)
        dates = (pd.to_datetime(df["time"], utc=True).dt.tz_convert("America/New_York")
                 .dt.tz_localize(None).dt.normalize())
        frame = pd.DataFrame({
            "Date": dates.astype("datetime64[ms]"),
            "Open": df["open"].astype(float), "High": df["high"].astype(float),
            "Low": df["low"].astype(float), "Close": df["close"].astype(float),
            "Volume": df["volume"].astype(float) if "volume" in df else 0.0,
        })
        out[block["symbol"]] = frame
    return out


def drop_bad_prints(df: pd.DataFrame, jump: float = 0.6) -> pd.DataFrame:
    """Drop isolated one-bar bad prints: a close that jumps > ``jump`` (60%) from the prior
    close AND reverses it the next bar (e.g. EWT 2004-05-11: 8.58 -> 17.95 -> 8.98). Real
    moves (VIXY's +43% on 2024-08-05) persist and are kept."""
    c = df["Close"]
    up = (c / c.shift(1) - 1 > jump) & (c.shift(-1) / c - 1 < -jump / (1 + jump))
    down = (c / c.shift(1) - 1 < -jump / (1 + jump)) & (c.shift(-1) / c - 1 > jump)
    bad = up | down
    if bad.any():
        print(f"    dropped {int(bad.sum())} one-bar bad print(s): "
              + ", ".join(d.date().isoformat() for d in df.loc[bad, "Date"]))
    return df.loc[~bad].reset_index(drop=True)


def merge_save(symbol: str, new: pd.DataFrame, outdir: Path) -> Path:
    path = outdir / f"{symbol}.parquet"
    if path.exists():
        new = pd.concat([pd.read_parquet(path), new])
    df = (new.drop_duplicates("Date", keep="last").sort_values("Date")
          .reset_index(drop=True)[SCHEMA])
    df = drop_bad_prints(df)
    df["Date"] = df["Date"].astype("datetime64[ms]")
    outdir.mkdir(parents=True, exist_ok=True)
    df.to_parquet(path, index=False)
    return path


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="+")
    ap.add_argument("--timespan", default="D", choices=["D", "W"])
    ap.add_argument("--outdir", default="data")
    args = ap.parse_args(argv)
    outdir = Path(args.outdir) / ("weekly" if args.timespan == "W" else "")
    for f in args.files:
        for sym, frame in parse_file(Path(f)).items():
            p = merge_save(sym, frame, outdir)
            full = pd.read_parquet(p)
            print(f"  {sym:<8} {len(full):>5} bars  {full['Date'].min().date()} -> {full['Date'].max().date()}  -> {p}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
