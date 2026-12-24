# Optimizer proposals (not applied — for the owner of run_swing.py)

Author: Optimizer (ai-trading-floor), 2026-09-24. **Nothing below has been applied** to
`scripts/run_swing.py`; that file is being audited/edited by other agents. The patch was
tested on a scratch copy only.

## 1. `run_swing.py::backtest` — 181 s → 19 s (9.6x), results identical

**Hot spot (cProfile):** ~75% of runtime is per-cell pandas access `pre[t][col].iat[i]`
inside the day loop (≈180k `DataFrame.__getitem__` calls per backtest, each building a
Series), plus ~2–5% in `sorted(set().union(*indexes))` for the calendar.

**Change (computation only — fills, stop-before-target order, same-bar handling, weekly
cap, signal timing are untouched):**
- store each ticker's pre-computed columns as plain numpy arrays (built from the *same*
  DataFrame, so identical dtypes/values) and index them with `[i]` instead of `.iat[i]`;
- build the calendar with `np.unique(np.concatenate(...))` (same sorted union).

**Timings** (full default grid, `python run_swing.py`, scratch CWD, same machine):

| version | wall time |
|---|---|
| current run_swing.py | 180.6 s |
| patched scratch copy | 18.9 s |

**Validation:**
- With `PYTHONHASHSEED=0` for both runs: all 37 `results/swing_*.csv` files, `SWING_REPORT.md`
  and stdout are **byte-identical** (0 diffs).
- Without a fixed seed: 18,808 trades in = 18,808 out, all fields equal after sorting,
  max numeric difference 4.8e-12; report and stdout identical.

### Side finding (pre-existing, not caused by the patch): run-to-run non-determinism
`pending_exits` is a `set` of ticker strings, so the order in which same-day open exits are
processed depends on Python's per-process string hash seed. Effect: row order of
`swing_trades__*.csv` changes between runs and equity values differ at the ~1e-12 level
(float summation order). Stats/report are unaffected at printed precision. Suggested fix
(also computation-only): make it an insertion-ordered container, e.g.
`pending_exits: dict = {}` / `pending_exits[t] = None` / `for t in list(pending_exits):`.
Note this *changes* the (currently random) ordering, so re-baseline after applying it.

### Patch (unified diff against the current file)

```diff
--- a/scripts/run_swing.py
+++ b/scripts/run_swing.py
@@ -63,8 +63,8 @@
 def backtest(frames: dict[str, pd.DataFrame], setups: list[str], capital: float, risk_pct: float,
              weekly_cap: float, max_hold: int, cost_bps: float, max_positions: int,
              exec_at: str = "open") -> dict:
-    cal = sorted(set().union(*[df.index for df in frames.values()]))
-    cal = pd.DatetimeIndex(cal)
+    # sorted union of trading days (np.unique == sorted(set(...)), much faster)
+    cal = pd.DatetimeIndex(np.unique(np.concatenate([df.index.to_numpy() for df in frames.values()])))
     # Pre-compute per ticker, per setup: signal, score, exit, atr — aligned to the calendar.
     pre = {}
     for t, df in frames.items():
@@ -79,7 +79,8 @@
             cols[f"sig_{s}"] = pd.Series(sig.to_numpy(), index=df.index).reindex(cal).fillna(False)
             cols[f"score_{s}"] = pd.Series(score.to_numpy(), index=df.index).reindex(cal)
             cols[f"exit_{s}"] = pd.Series(ex.to_numpy(), index=df.index).reindex(cal).fillna(False)
-        pre[t] = pd.DataFrame(cols)
+        # plain numpy arrays: same values as the DataFrame columns, without per-cell pandas overhead
+        pre[t] = {k: v.to_numpy() for k, v in pd.DataFrame(cols).items()}
 
     state = {"cash": capital, "week_realized": 0.0}
     positions, trades, equity_curve = {}, [], []
@@ -91,7 +92,7 @@
     def mark(i):
         val = state["cash"]
         for t, p in positions.items():
-            px = pre[t]["close"].iat[i]
+            px = pre[t]["close"][i]
             val += p["shares"] * (px if not np.isnan(px) else p["last"])
         return val
 
@@ -116,8 +117,8 @@
         shares = min(risk_pct * eq / (px - stop), state["cash"] / (px * (1 + c)))
         if shares * px < 5.0:            # below Webull's $5 fractional minimum
             return
-        open_risk = sum(p["shares"] * max(pre[q]["close"].iat[ref_i] - p["stop"], 0.0)
-                        for q, p in positions.items() if not np.isnan(pre[q]["close"].iat[ref_i]))
+        open_risk = sum(p["shares"] * max(pre[q]["close"][ref_i] - p["stop"], 0.0)
+                        for q, p in positions.items() if not np.isnan(pre[q]["close"][ref_i]))
         new_risk = shares * (px - stop)
         if -state["week_realized"] + open_risk + new_risk > weekly_cap * week_start_eq:
             return
@@ -137,29 +138,29 @@
         if exec_at == "open":
             # 1) Exits at the open (signal and time exits decided at yesterday's close).
             for t in list(pending_exits):
-                if t in positions and not np.isnan(pre[t]["open"].iat[i]):
-                    do_exit(t, pre[t]["open"].iat[i], i, day, positions[t].get("why", "signal"))
+                if t in positions and not np.isnan(pre[t]["open"][i]):
+                    do_exit(t, pre[t]["open"][i], i, day, positions[t].get("why", "signal"))
             pending_exits = set()
             # 2) Entries at the open, subject to cash + weekly risk budget.
             eq_prev = mark(i - 1) if i else capital
             for t, s, atr_sig in pending_entries:
-                do_entry(t, s, atr_sig, pre[t]["open"].iat[i], i, day, eq_prev, max(i - 1, 0))
+                do_entry(t, s, atr_sig, pre[t]["open"][i], i, day, eq_prev, max(i - 1, 0))
             pending_entries = []
 
         # 3) Intraday stops (a gap below the stop fills at the open).
         for t in list(positions):
             p = positions[t]
-            lo, o = pre[t]["low"].iat[i], pre[t]["open"].iat[i]
+            lo, o = pre[t]["low"][i], pre[t]["open"][i]
             if not np.isnan(lo) and lo <= p["stop"]:
                 do_exit(t, min(p["stop"], o) if p["i"] != i else p["stop"], i, day, "stop")
 
         # 4) At the close: exit signals / time exits (now if exec_at=close, else queue for the open).
         for t in list(positions):
             p = positions[t]
-            px = pre[t]["close"].iat[i]
+            px = pre[t]["close"][i]
             if not np.isnan(px):
                 p["last"] = px
-            why = ("signal" if pre[t][f"exit_{p['setup']}"].iat[i]
+            why = ("signal" if pre[t][f"exit_{p['setup']}"][i]
                    else "time" if i - p["i"] + 1 >= max_hold else None)
             if why:
                 if exec_at == "close" and not np.isnan(px):
@@ -173,8 +174,8 @@
                 if t in positions:
                     continue
                 for s in setups:
-                    if pre[t][f"sig_{s}"].iat[i]:
-                        cands.append((pre[t][f"score_{s}"].iat[i], s, t, pre[t]["atr"].iat[i]))
+                    if pre[t][f"sig_{s}"][i]:
+                        cands.append((pre[t][f"score_{s}"][i], s, t, pre[t]["atr"][i]))
             cands.sort(key=lambda x: (-x[0] if not np.isnan(x[0]) else np.inf))
             seen = set()
             eq_now = mark(i)
@@ -183,7 +184,7 @@
                     continue
                 seen.add(t)
                 if exec_at == "close":
-                    do_entry(t, s, a, pre[t]["close"].iat[i], i, day, eq_now, i)
+                    do_entry(t, s, a, pre[t]["close"][i], i, day, eq_now, i)
                 else:
                     pending_entries.append((t, s, a))
         equity_curve.append((day, mark(i)))
```
