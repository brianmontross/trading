#!/usr/bin/env python3
"""Fetch every instrument the 50-idea batch (run_ideas.py / run_xsec.py) needs.

Uses fetch_data.py's download + schema normalization, with dividend-adjusted (total-return)
prices. Index/futures symbols are saved under file-safe aliases, e.g. ``^VIX`` ->
``data/VIX.parquet`` and ``HG=F`` -> ``data/HG_F.parquet``.

Usage:
    python fetch_universe.py                 # everything, from 2004-01-01
    python fetch_universe.py --start 2010-01-01
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fetch_data  # noqa: E402

TRADED = [
    "SPY", "QQQ", "IWM", "TLT", "IEF", "GLD", "SLV", "USO", "UUP", "FXY", "FXE", "DBA", "CPER",
    "XLE", "XLU", "XLK", "XLF", "XLY", "XLP", "XLV", "XLI", "XLB", "EWJ", "EEM", "EFA", "VNQ",
    "DBC", "HYG", "TIP", "SMH", "VIXY", "VIXM", "KO", "PEP", "BTC-USD", "ETH-USD",
    "EWG", "EWU", "EWC", "EWA", "EWZ", "FXI", "EWY", "EWT", "EWW", "INDA",
]
# Signal-only references: alias -> Yahoo symbol.
REFERENCES = {"VIX": "^VIX", "VIX3M": "^VIX3M", "TNX": "^TNX", "IRX": "^IRX",
              "HG_F": "HG=F", "GC_F": "GC=F"}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--start", default="2004-01-01")
    ap.add_argument("--end", default=None, help="default: today")
    ap.add_argument("--outdir", default="data")
    args = ap.parse_args(argv)

    import pandas as pd
    end = args.end or (pd.Timestamp.today() + pd.Timedelta(days=1)).strftime("%Y-%m-%d")
    outdir = Path(args.outdir)
    outdir.mkdir(parents=True, exist_ok=True)
    jobs = [(t, t) for t in TRADED] + list(REFERENCES.items())
    failed = []
    for alias, symbol in jobs:
        ns = argparse.Namespace(interval="1d", period=None, start=args.start, end=end, adjust=True)
        try:
            raw = fetch_data.download_one(symbol, ns)
            df = fetch_data.normalize_to_schema(raw, "1d") if raw is not None and not raw.empty else None
        except Exception as exc:  # noqa: BLE001 — report and continue
            print(f"  {alias:<8} FAILED: {exc}")
            failed.append(alias)
            continue
        if df is None or df.empty:
            print(f"  {alias:<8} no data")
            failed.append(alias)
            continue
        df.to_parquet(outdir / f"{alias}.parquet", index=False)
        print(f"  {alias:<8} {len(df):>5} bars  {df['Date'].min().date()} -> {df['Date'].max().date()}")
    print(f"\n{len(jobs) - len(failed)}/{len(jobs)} fetched." + (f" Failed: {', '.join(failed)}" if failed else ""))
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
