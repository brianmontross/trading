#!/usr/bin/env python3
"""Synthetic tests of paper_trade.update (no project files touched: uses a temp data dir and an
in-memory ledger). Run from the repo root: .venv/bin/python reports/audit_tests/test_paper.py"""
import sys, tempfile
from pathlib import Path
import numpy as np, pandas as pd
sys.path.insert(0, ".claude/skills/the-trading-floor/scripts")
import paper_trade as pt

tmp = Path(tempfile.mkdtemp())
dates = pd.bdate_range("2026-01-01", periods=60)
def write(t, bars):
    df = pd.DataFrame(bars, columns=["Open", "High", "Low", "Close"]); df["Volume"] = 1e6
    df.insert(0, "Date", dates[:len(df)]); df.to_parquet(tmp / f"{t}.parquet"); return df
flat = [[110, 111, 109, 110]] * 30
def ledger(rows):
    led = pt.load_ledger().iloc[0:0].copy()
    led = pd.concat([led, pd.DataFrame(rows)], ignore_index=True)
    for c in pt.COLS:
        if c not in led: led[c] = np.nan
    return led
sd = lambda t: {"id": t, "strategy": "sd-demand", "ticker": t, "signal_date": "2026-01-02", "status": "pending",
                "limit": 100.0, "stop": 95.0, "target": 115.0, "last_date": "2026-01-02", "bars_held": np.nan}
out = {}
# A: open 97 (between stop 95 and a distal ~98): a resting limit fills at the open.
write("A", flat[:2] + [[97, 99, 96.5, 98]] + flat[:10])
# B: touches the limit then trades through the stop on the fill bar -> stopped at 95.
write("B", flat[:2] + [[101, 101, 94, 96]] + flat[:10])
# C: gap open at/below the stop -> cancelled.
write("C", flat[:2] + [[94, 99, 93, 98]] + flat[:10])
# D: fill at 100 (bar High 120 > target, ignored on the fill bar); next bar opens 118 > 115 -> target at the open.
write("D", flat[:2] + [[102, 120, 99, 118], [118, 119, 110, 112], [112, 113, 111, 112], [113, 116, 112, 115]] + flat[:10])
# E: swing pullback: 'limit' holds k*ATR = 5 -> entry at next open 50, stop 45; 15-bar time exit.
write("E", [[50, 51, 49, 50]] * 40)
led = ledger([sd("A"), sd("B"), sd("C"), sd("D"),
              {"id": "E", "strategy": "swing-pullback", "ticker": "E", "signal_date": "2026-01-02", "status": "pending",
               "limit": 5.0, "last_date": "2026-01-02"}])
led["target"] = pd.to_numeric(led["target"])
led = pt.update(led, tmp)
print(led[["id", "status", "entry_date", "entry_price", "stop", "target", "exit_date", "exit_price", "exit_reason", "r_multiple", "bars_held"]].to_string())
g = led.set_index("id")
checks = {
    "A fills at open 97 (backtest would SKIP: opened below distal)": g.loc["A", "entry_price"] == 97,
    "B stopped on fill bar at 95": g.loc["B", "exit_reason"] == "stop" and g.loc["B", "exit_price"] == 95,
    "C cancelled (opened at/below stop)": g.loc["C", "status"] == "cancelled",
    "D target not checked on fill bar; next bar gaps over 115 -> fills at open 118": g.loc["D", "exit_reason"] == "target" and g.loc["D", "exit_date"] == dates[3].date().isoformat() and g.loc["D", "exit_price"] == 118,
    "E entry 50 / stop 45 / time exit after 15 bars": g.loc["E", "entry_price"] == 50 and g.loc["E", "stop"] == 45 and g.loc["E", "exit_reason"] == "time",
}
for k, v in checks.items(): print("PASS" if v else "FAIL", "-", k)
# F: idempotence / provisional-bar hazard: update twice on the same data must not change anything,
# but a bar that is later REVISED (provisional -> final) is never re-read, because last_date advanced.
led2 = pt.update(led.copy(), tmp)
print("PASS" if led2.fillna(-1).equals(led.fillna(-1)) else "FAIL", "- update is idempotent on unchanged data")
