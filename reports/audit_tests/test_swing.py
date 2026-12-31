#!/usr/bin/env python3
"""Audit tests for swing_rules.py + run_swing.py. Run from the repo root:
    .venv/bin/python reports/audit_tests/test_swing.py
(1) truncation invariance of features/entry/exit signals, (2) bar-by-bar trade checks vs raw
parquet (exec_at=open), (3) open-vs-close execution comparison, (4) weekly-cap overshoot."""
import sys
from pathlib import Path
import numpy as np, pandas as pd
sys.path.insert(0, ".claude/skills/the-trading-floor/scripts")
import swing_rules as sr, run_swing as rs

frames = rs.load(Path("data"), rs.UNIVERSES["all"])
fails = []
rng = np.random.default_rng(1)
n = 0
for t in ["SPY", "AAPL", "NVDA", "XLE", "TSLA", "GLD", "JPM", "SOFI", "KO", "IWM"]:
    d = frames[t].reset_index(); f = sr.features(d)
    full = {s: (sr.entry_signal(s, d, f)[0], sr.exit_signal(s, d, f)) for s in sr.SETUPS}
    for cut in rng.integers(260, len(d) - 1, 5):
        dt = d.iloc[:cut + 1].copy(); ft = sr.features(dt)
        if not np.allclose(ft.iloc[-1].to_numpy(float), f.iloc[cut].to_numpy(float), equal_nan=True):
            fails.append(f"features differ {t} {cut}")
        for s in sr.SETUPS:
            e, x = sr.entry_signal(s, dt, ft)[0], sr.exit_signal(s, dt, ft)
            if not (e.to_numpy() == full[s][0].iloc[:cut + 1].to_numpy()).all(): fails.append(f"entry sig differs {t} {s} {cut}")
            if not (x.to_numpy() == full[s][1].iloc[:cut + 1].to_numpy()).all(): fails.append(f"exit sig differs {t} {s} {cut}")
        n += 1
print(f"[1] truncation invariance: {n} cases, failures: {len(fails)}")

res = rs.backtest(frames, ["pullback", "breakout"], 500.0, 0.015, 0.05, 15, 5.0, 5, "open")
tr = res["trades"]; bad = []
sig = {}
for t, df in frames.items():
    d = df.reset_index(); f = sr.features(d)
    sig[t] = {s: pd.Series(sr.entry_signal(s, d, f)[0].to_numpy(), index=df.index) for s in sr.SETUPS}
    sig[t]["atr"] = pd.Series(f["atr"].to_numpy(), index=df.index)
for r in tr.itertuples():
    b = frames[r.ticker]; ed = pd.Timestamp(r.entry_date); pos = b.index.get_loc(ed)
    eb, xb = b.iloc[pos], b.loc[pd.Timestamp(r.exit_date)]
    prev = b.index[pos - 1]
    if abs(r.entry_price - eb.Open) > 6e-5: bad.append((r.Index, "entry != open"))
    if not sig[r.ticker][r.setup].loc[prev]: bad.append((r.Index, "no signal on prior bar"))
    exp_stop = eb.Open - sr.SETUPS[r.setup].atr_mult * sig[r.ticker]["atr"].loc[prev]
    if abs(exp_stop - r.stop) > 1e-3: bad.append((r.Index, "stop != open - k*ATR(signal bar)"))
    if not r.stop < r.entry_price: bad.append((r.Index, "inverted stop"))
    if not (xb.Low - 6e-5 <= r.exit_price <= xb.High + 6e-5): bad.append((r.Index, "exit outside bar"))
    if r.exit_reason == "stop" and r.exit_price > r.stop + 6e-5: bad.append((r.Index, "stop fill above stop"))
    if r.exit_reason in ("signal", "time") and abs(r.exit_price - xb.Open) > 6e-5: bad.append((r.Index, "rule exit not at open"))
print(f"[2] {len(tr)} trades checked vs raw bars: {len(bad)} violations {bad[:5]}")
fails += [f"trade {i}: {w}" for i, w in bad]

res_c = rs.backtest(frames, ["pullback", "breakout"], 500.0, 0.015, 0.05, 15, 5.0, 5, "close")
for lab, s, e in [("IS", None, rs.IS_END), ("OOS", rs.OOS_START, None)]:
    a, c = rs.stats(res["equity"], tr, s, e), rs.stats(res_c["equity"], res_c["trades"], s, e)
    print(f"[3] {lab}: exec open  Sharpe {a['sharpe']} CAGR {a['cagr_pct']} trades {a['trades']} | "
          f"exec close Sharpe {c['sharpe']} CAGR {c['cagr_pct']} trades {c['trades']}")

eq = res["equity"]; tr["wk"] = pd.to_datetime(tr.exit_date).dt.to_period("W")
g = tr[tr.pnl < 0].groupby("wk").pnl.sum()
r = pd.Series({k: -v / float(eq[eq.index.to_period("W") == k].iloc[0]) for k, v in g.items()})
print(f"[4] weeks with realized loss > 5% of week-start equity: {(r > 0.05).sum()} of {len(r)}; worst {r.max()*100:.2f}%")
print("\nRESULT:", "PASS" if not fails else f"FAIL ({len(fails)})", fails[:10])
