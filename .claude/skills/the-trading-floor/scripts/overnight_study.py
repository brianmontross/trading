#!/usr/bin/env python3
"""Do end-of-day signals predict the NEXT MORNING (close -> next open) or the next day?

For every ticker in the swing universe, and each end-of-day condition below (all known at the
close), measure the average next overnight return (Open[t+1] / Close[t] - 1), the next full
day (Close[t+1] / Close[t] - 1) and the next 5 days, versus the unconditional average.
Pooled across tickers, split IN-SAMPLE (through 2021) / OUT-OF-SAMPLE (2022+).

Conditions (fixed in advance):
  pullback_setup, breakout_setup   the swing system's entries (swing_rules.py)
  rsi2_below_10 / rsi2_above_90    short-term oversold / overbought
  close_near_low (IBS<0.2) / close_near_high (IBS>0.8)
  down_3_days / up_3_days          three consecutive lower / higher closes
  big_down_day (< -3%) / big_up_day (> +3%)
  high_volume_down / high_volume_up  |move| > 1.5% on volume > 2x its 50-day average

Usage:  python overnight_study.py [--out reports/OVERNIGHT_STUDY.md]
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import indicators as ind  # noqa: E402
import run_swing as rs  # noqa: E402
import swing_rules as sr  # noqa: E402

SPLIT = pd.Timestamp("2022-01-01")


def conditions(df: pd.DataFrame) -> dict[str, pd.Series]:
    c, v = df["Close"], df["Volume"]
    f = sr.features(df)
    r1 = c.pct_change()
    ibs = ind.internal_bar_strength(df)
    relv = v / v.rolling(50).mean()
    return {
        "pullback_setup": sr.entry_signal("pullback", df, f)[0],
        "breakout_setup": sr.entry_signal("breakout", df, f)[0],
        "rsi2_below_10": f["rsi2"] < 10,
        "rsi2_above_90": f["rsi2"] > 90,
        "close_near_low": ibs < 0.2,
        "close_near_high": ibs > 0.8,
        "down_3_days": (r1 < 0).rolling(3).sum() == 3,
        "up_3_days": (r1 > 0).rolling(3).sum() == 3,
        "big_down_day": r1 < -0.03,
        "big_up_day": r1 > 0.03,
        "high_volume_down": (r1 < -0.015) & (relv > 2),
        "high_volume_up": (r1 > 0.015) & (relv > 2),
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data-dir", default="data")
    ap.add_argument("--out", default="reports/OVERNIGHT_STUDY.md")
    args = ap.parse_args(argv)
    rows = []
    for t in rs.UNIVERSES["all"]:
        p = Path(args.data_dir) / f"{t}.parquet"
        if not p.exists():
            continue
        df = pd.read_parquet(p)
        c, o = df["Close"], df["Open"]
        fwd = pd.DataFrame({
            "date": pd.to_datetime(df["Date"]),
            "overnight": o.shift(-1) / c - 1,
            "next_day": c.shift(-1) / c - 1,
            "next_5d": c.shift(-5) / c - 1,
        })
        conds = conditions(df)
        for name, mask in conds.items():
            m = mask.fillna(False).to_numpy()
            sub = fwd[m].copy()
            sub["cond"] = name
            rows.append(sub)
        base = fwd.copy()
        base["cond"] = "all_days (baseline)"
        rows.append(base)
    data = pd.concat(rows).dropna()
    data["window"] = np.where(data["date"] < SPLIT, "IS 2017-21", "OOS 2022-26")

    def summarize(g: pd.DataFrame) -> pd.Series:
        on = g["overnight"]
        return pd.Series({
            "n": len(g),
            "overnight_avg_%": on.mean() * 100,
            "overnight_up_%": (on > 0).mean() * 100,
            "next_day_avg_%": g["next_day"].mean() * 100,
            "next_5d_avg_%": g["next_5d"].mean() * 100,
            "overnight_t": on.mean() / (on.std(ddof=1) / np.sqrt(len(on))) if len(on) > 2 else np.nan,
        })

    table = data.groupby(["cond", "window"]).apply(summarize).round(3).reset_index()
    order = ["all_days (baseline)"] + [k for k in conditions(pd.read_parquet(Path(args.data_dir) / "SPY.parquet"))]
    table["cond"] = pd.Categorical(table["cond"], order, ordered=True)
    table = table.sort_values(["cond", "window"])
    lines = ["# Does the close predict the next morning?", "",
             "Pooled over the swing universe (24 ETFs + 61 stocks). overnight = next open vs today's close; "
             "t = t-statistic of the overnight mean (|t| > 2 is roughly 'unlikely to be luck', before accounting "
             "for testing 12 conditions and for overlapping tickers moving together).", "",
             "| Condition at the close | Window | n | Overnight avg % | Overnight up % | t | Next day avg % | Next 5 days avg % |",
             "|---|---|---|---|---|---|---|---|"]
    for r in table.itertuples():
        lines.append(f"| {r.cond} | {r.window} | {int(r.n):,} | {r._4:+.3f} | {r._5:.1f} | {r.overnight_t:+.1f} | "
                     f"{r._6:+.3f} | {r._7:+.3f} |")
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text("\n".join(lines) + "\n")
    print("\n".join(lines))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
