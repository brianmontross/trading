#!/usr/bin/env python3
"""Sharpe confidence intervals (Lo 2002 approx: SE = sqrt((1 + SR^2/2) / years)) for the headline
configs. Run from the repo root: .venv/bin/python reports/audit_tests/test_stats.py"""
import sys, math
from pathlib import Path
sys.path.insert(0, ".claude/skills/the-trading-floor/scripts")
import run_sd, run_swing as rs
fr = rs.load(Path("data"), rs.UNIVERSES["all"])
cfgs = {"SD all, no trend, 1.5%": run_sd.backtest(fr, 500.0, 0.015, 0.05, 5.0, trend=False),
        "SD all, trend, 1.5%": run_sd.backtest(fr, 500.0, 0.015, 0.05, 5.0, trend=True),
        "Swing all, pullback+breakout, 1.5%, open": rs.backtest(fr, ["pullback", "breakout"], 500.0, 0.015, 0.05, 15, 5.0, 5, "open")}
for name, res in cfgs.items():
    out = []
    for lab, s, e in [("IS", None, rs.IS_END), ("OOS", rs.OOS_START, None)]:
        st = rs.stats(res["equity"], res["trades"], s, e)
        yrs = (st and (__import__("pandas").Timestamp(st["end"]) - __import__("pandas").Timestamp(st["start"])).days / 365.25)
        se = math.sqrt((1 + st["sharpe"] ** 2 / 2) / yrs)
        out.append(f"{lab} {st['start'][:4]}-{st['end'][:4]} Sharpe {st['sharpe']:.2f} 95%CI [{st['sharpe']-1.96*se:.2f}, {st['sharpe']+1.96*se:.2f}] trades {st['trades']}")
    print(f"{name}:\n   " + "\n   ".join(out))

# Concentration: share of total P&L from the top ticker (OOS and full)
for name in ["SD all, no trend, 1.5%", "Swing all, pullback+breakout, 1.5%, open"]:
    t = cfgs[name]["trades"]
    for lab, tt in [("full", t), ("OOS", t[t.entry_date >= rs.OOS_START])]:
        g = tt.groupby("ticker").pnl.sum().sort_values(ascending=False)
        print(f"{name} [{lab}]: total P&L ${tt.pnl.sum():.0f}; top 3 {dict(g.head(3).round(0))} "
              f"-> top ticker = {g.iloc[0] / tt.pnl.sum() * 100:.0f}% of total; top-5 trades = {tt.pnl.nlargest(5).sum() / tt.pnl.sum() * 100:.0f}%")
