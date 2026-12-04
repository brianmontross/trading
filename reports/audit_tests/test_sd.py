#!/usr/bin/env python3
"""Audit tests for run_sd.py (supply/demand zones). Run from the repo root:
    .venv/bin/python reports/audit_tests/test_sd.py
Checks: (1) truncation invariance of find_zones/scan, (2) per-trade fill/stop/exit sanity vs raw
parquet bars, (3) same-bar stop+target ambiguity count, (4) effect of the 'skip if the fill bar
opens below the distal line' rule (a resting limit cannot do that), (5) weekly-risk-cap check.
Does not modify any project file."""
import sys, types
from pathlib import Path
import numpy as np, pandas as pd

S = Path(".claude/skills/the-trading-floor/scripts")
sys.path.insert(0, str(S))
import run_sd, run_swing as rs

frames = rs.load(Path("data"), rs.UNIVERSES["all"])
fails = []

# ---- 1. truncation invariance -------------------------------------------------------------
rng = np.random.default_rng(0)
ntests = 0
for t in ["SPY", "AAPL", "NVDA", "XLE", "TSLA", "GLD", "JPM", "SOFI"]:
    if t not in frames: continue
    d = frames[t].reset_index()
    full = run_sd.find_zones(d)
    for cut in rng.integers(300, len(d) - 1, 5):
        tr = run_sd.find_zones(d.iloc[:cut + 1].copy())
        ref = full[full.created <= cut].reset_index(drop=True)
        ok = len(tr) == len(ref) and (len(tr) == 0 or np.allclose(tr[["created","proximal","distal","atr"]].to_numpy(float),
                                                                ref[["created","proximal","distal","atr"]].to_numpy(float)))
        ntests += 1
        if not ok: fails.append(f"find_zones not truncation-invariant: {t} cut={cut}")
        # scan on truncated data == zones created in last MAX_AGE bars with no Low<=prox after creation up to cut
        sc = run_sd.scan({t: frames[t].iloc[:cut + 1]}, 558.21, 0.015)
        low = d["Low"].to_numpy(float)
        exp = [z for z in ref.itertuples() if z.created >= cut + 1 - run_sd.MAX_AGE and not (low[z.created+1:cut+1] <= z.proximal).any()]
        if len(sc) != len(exp): fails.append(f"scan mismatch {t} cut={cut}: {len(sc)} vs {len(exp)}")
print(f"[1] truncation invariance: {ntests} (ticker,cut) cases, failures so far: {len(fails)}")

# ---- 2/3. per-trade sanity on the headline config (all, no trend filter, 1.5%) -------------
res = run_sd.backtest(frames, 500.0, 0.015, 0.05, 5.0, trend=False)
tr = res["trades"]
bad = []
ambig = 0
for r in tr.itertuples():
    b = frames[r.ticker]
    eb = b.loc[pd.Timestamp(r.entry_date)]
    xb = b.loc[pd.Timestamp(r.exit_date)]
    lo_z, hi_z = map(float, r.zone.split("-"))
    if r.entry_price > eb.Open + 6e-5: bad.append((r.Index, "entry above open"))
    if r.entry_price > hi_z + 0.006: bad.append((r.Index, "entry above proximal"))
    if r.entry_price < eb.Low - 6e-5: bad.append((r.Index, "entry below bar low"))
    if not r.stop < r.entry_price: bad.append((r.Index, "inverted stop"))
    if not (xb.Low - 6e-5 <= r.exit_price <= xb.High + 6e-5): bad.append((r.Index, "exit outside bar range"))
    if r.exit_reason == "stop" and r.exit_price > r.stop + 6e-5: bad.append((r.Index, "stop filled better than stop"))
    # zone must exist before the entry bar
    d = b.reset_index(); z = run_sd.find_zones(d)
    ei = int(np.nonzero(d["Date"].to_numpy() == np.datetime64(pd.Timestamp(r.entry_date)))[0][0])
    m = z[(np.isclose(z.proximal.round(2), hi_z, atol=0.011)) & (np.isclose(z.distal.round(2), lo_z, atol=0.011))]
    if len(m) == 0 or not (m.created < ei).any(): bad.append((r.Index, "zone not created before entry"))
    # ambiguity: on any held bar after entry, both stop and 3R target inside the range
    tgt = r.entry_price + 3 * (r.entry_price - r.stop)
    held = b.loc[pd.Timestamp(r.entry_date):pd.Timestamp(r.exit_date)].iloc[1:]
    if ((held.Low <= r.stop) & (held.High >= tgt)).any(): ambig += 1
print(f"[2] {len(tr)} trades checked bar-by-bar against raw parquet: {len(bad)} violations {bad[:5]}")
print(f"[3] trades with a bar where BOTH stop and target were in range (resolved as stop = conservative): {ambig}")
fails += [f"trade {i}: {w}" for i, w in bad]

def sharpe(eq, s=None, e=None):
    st = rs.stats(eq, pd.DataFrame(columns=["entry_date","pnl","bars"]), s, e); return st["sharpe"], st["cagr_pct"]

# ---- 4. gap-through skip: honest variant takes the fill at the open (a resting limit fills) --
src = (S / "run_sd.py").read_text()
patched = src.replace("if np.isnan(o) or o < dist:\n                    continue", "if np.isnan(o):\n                    continue")
patched = patched.replace("                if entry <= stop:\n                    continue",
                          "                if entry <= stop:\n                    GAPS.append((t, day, o, stop))\n                    continue")
assert patched != src
hon = types.ModuleType("run_sd_honest"); hon.__dict__["__file__"] = str(S / "run_sd.py"); hon.GAPS = []
exec(compile(patched, "run_sd_honest", "exec"), hon.__dict__)
res_h = hon.backtest(frames, 500.0, 0.015, 0.05, 5.0, trend=False)
n_gap = 0
for t, df in frames.items():
    d = df.reset_index(); z = run_sd.first_touch(d, run_sd.find_zones(d))
    z = z[z.touch >= 0]
    n_gap += int((d["Open"].to_numpy()[z.touch.to_numpy()] < z.distal.to_numpy()).sum())
print(f"[4] zone touches whose fill bar opened BELOW the distal line (skipped by the backtest): {n_gap}")
print(f"    of those, opened at/below the stop (real fill would be ~immediate stop-out): {len(hon.GAPS)}")
for lab, s, e in [("IS", None, rs.IS_END), ("OOS", rs.OOS_START, None)]:
    print(f"    {lab}: as coded Sharpe/CAGR {sharpe(res['equity'], s, e)}  |  gap-through fills taken {sharpe(res_h['equity'], s, e)}")

# ---- 5. weekly cap: realized loss per ISO week vs 5% of equity -----------------------------
eq = res["equity"]
tr["wk"] = pd.to_datetime(tr.exit_date).dt.to_period("W")
wl = tr[tr.pnl < 0].groupby("wk").pnl.sum()
week_eq = eq.resample("W").first()
worst = max(((-v) / float(eq[eq.index.to_period("W") == k].iloc[0]) for k, v in wl.items()), default=0)
print(f"[5] worst realized loss in one week = {worst*100:.2f}% of that week's opening equity (cap 5%, can exceed only via gaps)")
print(f"    max risk_$ / equity at entry: {(tr['risk_$'] / eq.shift(1).reindex(pd.to_datetime(tr.entry_date)).to_numpy()).max()*100:.2f}% (rule 1.5%)")
print("\nRESULT:", "PASS" if not fails else f"FAIL ({len(fails)})", fails[:10])
