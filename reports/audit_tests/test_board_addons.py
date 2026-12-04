#!/usr/bin/env python3
"""Checks for the board add-ons (ohlc_upto causality, S&D zone-band lookup, holding_plan stop ratchet).
Run from the repo root: .venv/bin/python reports/audit_tests/test_board_addons.py"""
import sys
from pathlib import Path
import numpy as np, pandas as pd
sys.path.insert(0, ".claude/skills/the-trading-floor/scripts")
import daily_board as db, run_sd, run_swing as rs
from swing_scan import holding_plan
D = Path("data"); ok = True
def chk(name, cond):
    global ok; ok &= bool(cond); print("PASS" if cond else "FAIL", "-", name)
# ohlc_upto never returns bars after asof
for asof in ["2024-03-15", "2025-12-31"]:
    df = db.ohlc_upto("SPY", D, n=100000, asof=asof)
    chk(f"ohlc_upto(asof={asof}) last bar <= asof", df.Date.max() <= pd.Timestamp(asof))
# zone band lookup: the matched zone is the scanned fresh zone (created index and distal agree)
fr = rs.load(D, rs.UNIVERSES["all"])
z = run_sd.scan(fr, 558.21, 0.015); z = z[(z.pct_above_zone >= 0) & (z.pct_above_zone <= 5)].drop_duplicates("ticker")
for r in z.itertuples():
    d = fr[r.ticker].reset_index(); zz = run_sd.find_zones(d)
    m = zz[np.isclose(zz.proximal.round(2), r.buy_limit)]
    last = m.iloc[-1]
    age = len(d) - 1 - int(last.created)
    stop = round(last.distal - run_sd.STOP_BUFFER_ATR * last.atr, 2)
    chk(f"{r.ticker}: band lookup hits the scanned zone (age {age}=={r.zone_age_days}, stop {stop}=={r.stop}; "
        f"{len(m)} candidate(s))", age == r.zone_age_days and abs(stop - r.stop) < 0.011)
# holding_plan: a working stop above the chandelier is kept; below it is ignored; NaN ignored
base = holding_plan("SPY", 1, 700, 558.21, D)
hi = holding_plan("SPY", 1, 700, 558.21, D, current_stop=base["stop"] + 5)
lo = holding_plan("SPY", 1, 700, 558.21, D, current_stop=base["stop"] - 5)
na = holding_plan("SPY", 1, 700, 558.21, D, current_stop=float("nan"))
chk("higher working stop kept", abs(hi["stop"] - (base["stop"] + 5)) < 0.011)
chk("lower working stop ignored (never lowered)", lo["stop"] == base["stop"])
chk("NaN working stop ignored", na["stop"] == base["stop"])
print("\nRESULT:", "PASS" if ok else "FAIL")
