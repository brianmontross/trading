#!/usr/bin/env python3
"""What is each of the 50 ideas saying as of the latest bar?

For every idea in run_ideas.IDEAS, compute the position its rules want to hold on the NEXT
trading day (decided at the latest close, the same shift the engine applies): LONG, SHORT or
FLAT for single-asset ideas, target weights for basket ideas. Joins each idea's out-of-sample
track record from results/ideas_summary.csv so a signal is never read without its evidence.

Usage:
    python signals_today.py [--out reports/SIGNALS_TODAY.md]
"""
from __future__ import annotations

import argparse
import ast
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import backtest as bt  # noqa: E402
import run_ideas as ri  # noqa: E402
import run_xsec  # noqa: E402

WORD = {1: "LONG", -1: "SHORT", 0: "FLAT"}


def single_signal(idea: ri.Idea, data_dir: Path) -> tuple[str, str]:
    df = pd.read_parquet(data_dir / f"{idea.ticker}.parquet")
    spec = bt.STRATEGIES[idea.strategy]
    pos, _ = bt.split_signal_stop(spec.fn(df, **{**spec.defaults, **idea.params}))
    pos = pd.to_numeric(pos, errors="coerce").fillna(0).astype(float)
    now = int(np.sign(pos.iloc[-1]))
    # How long has the current signal been in place?
    same = (np.sign(pos[::-1]) == now).astype(int).to_numpy()
    run = int(np.argmin(same)) if (same == 0).any() else len(same)
    return f"{WORD[now]} {idea.ticker}", f"{run} day(s)"


def basket_signal(idea: ri.Idea, data_dir: Path) -> tuple[str, str]:
    fn, tickers = run_xsec.XSEC_IDEAS[idea.strategy]
    c, o = run_xsec.load_panel(data_dir, tickers)
    w = fn(c, o).iloc[-1]
    w = w[w.abs() > 1e-9].sort_values(ascending=False)
    if w.empty:
        return "CASH (no holdings)", ""
    return ", ".join(f"{t} {v:+.0%}" for t, v in w.items()), ""


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data-dir", default="data")
    ap.add_argument("--summary", default="results/ideas_summary.csv")
    ap.add_argument("--out", default="reports/SIGNALS_TODAY.md")
    args = ap.parse_args(argv)
    data_dir = Path(args.data_dir)
    summ = pd.read_csv(args.summary).set_index("num") if Path(args.summary).exists() else pd.DataFrame()
    asof = pd.read_parquet(data_dir / "SPY.parquet")["Date"].max().date()

    rows = []
    for idea in ri.IDEAS:
        try:
            sig, age = (basket_signal if idea.kind == "xsec" else single_signal)(idea, data_dir)
        except FileNotFoundError as exc:
            sig, age = f"no data ({exc})", ""
        r = summ.loc[idea.num] if idea.num in summ.index else None
        ci = ast.literal_eval(r["oos_sharpe_ci95"]) if r is not None and isinstance(r["oos_sharpe_ci95"], str) else [np.nan, np.nan]
        evidence = ("strong" if ci[0] > 0 else "some" if r is not None and r["oos_sharpe"] > 0.3 else "weak/none")
        rows.append({"#": idea.num, "idea": idea.name, "signal": sig, "since": age,
                     "oos_sharpe": None if r is None else r["oos_sharpe"],
                     "oos_ci95": ci, "evidence": evidence})

    df = pd.DataFrame(rows)
    order = {"strong": 0, "some": 1, "weak/none": 2}
    df = df.sort_values(["evidence", "oos_sharpe"], key=lambda s: s.map(order) if s.name == "evidence" else -s)
    lines = [f"# Signals as of {asof} close (for the next trading day)", "",
             "Evidence = out-of-sample (2018+) record: **strong** = Sharpe 95% CI above 0; **some** = OOS Sharpe > 0.3; "
             "otherwise weak/none. A signal from a weak idea is noise, not a tip.", "",
             "| # | Idea | Signal | Held for | OOS Sharpe | OOS 95% CI | Evidence |", "|---|---|---|---|---|---|---|"]
    for r in df.itertuples():
        lines.append(f"| {r[1]} | {r.idea} | {r.signal} | {r.since} | {r.oos_sharpe:.2f} | "
                     f"[{r.oos_ci95[0]:.2f}, {r.oos_ci95[1]:.2f}] | {r.evidence} |")
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text("\n".join(lines) + "\n")
    print("\n".join(lines))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
