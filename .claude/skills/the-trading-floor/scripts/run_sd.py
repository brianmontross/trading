#!/usr/bin/env python3
"""End-of-day SUPPLY & DEMAND swing method (standard textbook rules), backtested with the
same small-account risk rules as run_swing.py.

These are the generic supply/demand zone rules, NOT verified against any specific book; adjust
the constants below to match a book's exact definitions.

Demand zone (long only; a cash account cannot short):
  * Leg-out: a bullish candle with range >= LEGOUT_ATR x ATR(14) of the prior bar, body >= 60% of
    its range, closing above the base's highest high.
  * Base: the 1..MAX_BASE consecutive "boring" candles right before the leg-out (body <= 50% of
    range, or range <= 0.8 x ATR).
  * Zone: proximal = highest body top (max of open/close) in the base; distal = lowest low.
    Skipped if the zone is taller than MAX_ZONE_ATR x ATR.
  * The zone is known only at the leg-out's CLOSE (no look-ahead).
Trade (first touch only: a zone is consumed the first time price returns to it):
  * Buy limit at the proximal line; fills on the first later bar whose Low <= proximal, at
    min(Open, proximal). If that bar opens below the distal line, the zone was gapped through: skip.
  * Stop = distal - 0.05 x ATR. Target = entry + TARGET_R x risk. Max hold MAX_HOLD bars (exit at close).
  * Stop is checked before target each bar (conservative); a stop on the fill bar is taken.
  * Optional trend filter: close above its 200-day average at the bar before the fill.
Risk: risk_pct of equity per trade, weekly risk cap, cash only, $5 minimum, cost_bps per side.

Usage:
    python run_sd.py                 # grid: universes x trend filter x risk -> reports/SD_REPORT.md
    python run_sd.py --scan          # today's fresh demand zones + where to put the buy limit
"""
from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import indicators as ind  # noqa: E402
import run_swing as rs  # noqa: E402

LEGOUT_ATR = 1.5
MAX_BASE = 5
MAX_ZONE_ATR = 1.5
TARGET_R = 3.0
MAX_HOLD = 15
MAX_AGE = 120        # a zone older than this many bars is dropped
STOP_BUFFER_ATR = 0.75  # stop = distal - buffer x ATR (CLI --buffer). 0.05 failed (69% stop-outs); 0.25-1.0 is a stable plateau, 0.75 is its middle.


def find_zones(df: pd.DataFrame) -> pd.DataFrame:
    """All demand zones in a ticker's history (created index, proximal, distal, strength)."""
    o, h, l, c = (df[k].to_numpy(float) for k in ("Open", "High", "Low", "Close"))
    atr = ind.atr(df["High"], df["Low"], df["Close"], 14).to_numpy()
    rng, body = h - l, np.abs(c - o)
    boring = (body <= 0.5 * rng) | (rng <= 0.8 * np.nan_to_num(atr, nan=np.inf))
    out = []
    for j in range(20, len(df)):
        a = atr[j - 1]
        if np.isnan(a) or a <= 0:
            continue
        if not (c[j] > o[j] and rng[j] >= LEGOUT_ATR * a and body[j] >= 0.6 * rng[j]):
            continue
        k = j - 1
        while k >= 0 and j - k <= MAX_BASE and boring[k]:
            k -= 1
        base = range(k + 1, j)
        if len(base) == 0:
            continue
        prox = max(max(o[b], c[b]) for b in base)
        dist = min(l[b] for b in base)
        if c[j] <= max(h[b] for b in base) or prox - dist > MAX_ZONE_ATR * a or prox <= dist:
            continue
        out.append({"created": j, "proximal": prox, "distal": dist, "strength": rng[j] / a, "atr": a})
    return pd.DataFrame(out)


def first_touch(df: pd.DataFrame, zones: pd.DataFrame) -> pd.DataFrame:
    """Add each zone's first-touch bar (first later Low <= proximal), or -1 if never / too old."""
    low = df["Low"].to_numpy(float)
    touches = []
    for z in zones.itertuples():
        idx = -1
        end = min(len(low), z.created + 1 + MAX_AGE)
        hit = np.nonzero(low[z.created + 1:end] <= z.proximal)[0]
        if len(hit):
            idx = int(z.created + 1 + hit[0])
        touches.append(idx)
    zones = zones.copy()
    zones["touch"] = touches
    return zones


def backtest(frames: dict[str, pd.DataFrame], capital: float, risk_pct: float, weekly_cap: float,
             cost_bps: float, trend: bool, max_positions: int = 5, min_avg_vol: float = 0.0,
             market_filter: bool = False, data_dir: str = "data", target_pct: float = 0.0,
             max_hold: int | None = None) -> dict:
    """``min_avg_vol``: skip names whose 50-day average volume (before the fill day) is below it
    (the book: 'trade at least 1 million shares per day on average').
    ``market_filter``: only take fills when SPY closed above its 200-day average the day before
    (the book: 'time your stock trades with the trend of the S&P').
    ``target_pct``: sell at entry x (1 + target_pct) instead of the R-multiple target (the book's
    position-trading exit, 'make 20-30% on a stock and then I am out'). ``max_hold``: override
    MAX_HOLD (0 = no time exit)."""
    hold_limit = MAX_HOLD if max_hold is None else max_hold
    cal = pd.DatetimeIndex(sorted(set().union(*[df.index for df in frames.values()])))
    per, fills_by_day = {}, {}
    spy_ok = None
    if market_filter:
        spy = pd.read_parquet(Path(data_dir) / "SPY.parquet")
        spy_close = pd.Series(spy["Close"].to_numpy(float), index=pd.to_datetime(spy["Date"]))
        spy_ok = (spy_close > spy_close.rolling(200).mean()).shift(1)
    for t, df in frames.items():
        d = df.reset_index()
        z = first_touch(d, find_zones(d))
        sma200 = ind.sma(d["Close"], 200).to_numpy()
        per[t] = {"d": d.set_index("Date").reindex(cal), "sma200": pd.Series(sma200, index=df.index).reindex(cal)}
        for zz in z.itertuples():
            if zz.touch < 0:
                continue
            day = df.index[zz.touch]
            prev_close, prev_sma = d["Close"].iat[zz.touch - 1], sma200[zz.touch - 1]
            if trend and not (prev_close > prev_sma):
                continue
            if min_avg_vol and not (d["Volume"].iloc[max(0, zz.touch - 50):zz.touch].mean() >= min_avg_vol):
                continue
            if spy_ok is not None and not bool(spy_ok.get(day, False)):
                continue
            fills_by_day.setdefault(day, []).append((zz.strength, t, zz.proximal, zz.distal, zz.atr))

    state = {"cash": capital, "wk_loss": 0.0}
    positions, trades, curve = {}, [], []
    week, week_eq = None, capital
    c = cost_bps / 1e4

    def px(t, col, i):
        return per[t]["d"][col].iat[i]

    def mark(i):
        v = state["cash"]
        for t, p in positions.items():
            cl = px(t, "Close", i)
            v += p["sh"] * (cl if not np.isnan(cl) else p["last"])
        return v

    def close_pos(t, price, i, why):
        p = positions.pop(t)
        proceeds = p["sh"] * price * (1 - c)
        state["cash"] += proceeds
        pnl = proceeds - p["cost"]
        state["wk_loss"] += min(pnl, 0.0)
        trades.append({**p["rec"], "exit_date": cal[i].date().isoformat(), "exit_price": round(price, 4),
                       "exit_reason": why, "pnl": round(pnl, 2), "bars": i - p["i"]})

    for i, day in enumerate(cal):
        wk = day.isocalendar()[:2]
        if wk != week:
            week, week_eq, state["wk_loss"] = wk, mark(i - 1) if i else capital, 0.0
        # Manage open positions: stop first, then target, then time exit at the close.
        for t in list(positions):
            p = positions[t]
            o, h, l, cl = (px(t, k, i) for k in ("Open", "High", "Low", "Close"))
            if np.isnan(o):
                continue
            if l <= p["stop"]:
                close_pos(t, min(p["stop"], o), i, "stop")
            elif h >= p["target"]:
                close_pos(t, max(p["target"], o), i, "target")
            elif hold_limit and i - p["i"] >= hold_limit:
                close_pos(t, cl, i, "time")
            else:
                p["last"] = cl
        # New fills today (limit orders resting at the proximal line since the zone formed).
        if state["wk_loss"] > -weekly_cap * week_eq:
            eq = mark(i - 1) if i else capital
            for strength, t, prox, dist, atr in sorted(fills_by_day.get(day, []), reverse=True):
                if t in positions or len(positions) >= max_positions:
                    continue
                o, l = px(t, "Open", i), px(t, "Low", i)
                if np.isnan(o) or o < dist:
                    continue  # gapped through the zone: the setup failed
                entry = min(o, prox)
                stop = dist - STOP_BUFFER_ATR * atr
                if entry <= stop:
                    continue
                sh = min(risk_pct * eq / (entry - stop), state["cash"] / (entry * (1 + c)))
                if sh * entry < 5:
                    continue
                open_risk = sum(q["sh"] * max(q["last"] - q["stop"], 0) for q in positions.values())
                if -state["wk_loss"] + open_risk + sh * (entry - stop) > weekly_cap * week_eq:
                    continue
                cost = sh * entry * (1 + c)
                state["cash"] -= cost
                tgt = entry * (1 + target_pct) if target_pct else entry + TARGET_R * (entry - stop)
                positions[t] = {"sh": sh, "stop": stop, "target": tgt, "cost": cost,
                                "i": i, "last": entry,
                                "rec": {"ticker": t, "entry_date": day.date().isoformat(), "entry_price": round(entry, 4),
                                        "stop": round(stop, 4), "shares": round(sh, 4),
                                        "risk_$": round(sh * (entry - stop), 2), "zone": f"{dist:.2f}-{prox:.2f}"}}
                if l <= stop:  # stopped out on the fill bar
                    close_pos(t, stop, i, "stop")
        curve.append((day, mark(i)))
    return {"equity": pd.Series(dict(curve)).sort_index(), "trades": pd.DataFrame(trades)}


def scan(frames: dict[str, pd.DataFrame], equity: float, risk_pct: float) -> pd.DataFrame:
    """Fresh (untouched) demand zones below today's price: where to rest a buy limit."""
    rows = []
    for t, df in frames.items():
        d = df.reset_index()
        z = find_zones(d)
        if z.empty:
            continue
        z = z[z.created >= len(d) - MAX_AGE]
        low = d["Low"].to_numpy(float)
        last = float(d["Close"].iat[-1])
        sma200 = float(ind.sma(d["Close"], 200).iat[-1])
        for zz in z.itertuples():
            if (low[zz.created + 1:] <= zz.proximal).any():
                continue  # already touched: not fresh
            stop = zz.distal - STOP_BUFFER_ATR * zz.atr
            per_sh = zz.proximal - stop
            rows.append({"ticker": t, "close": round(last, 2), "buy_limit": round(zz.proximal, 2),
                         "stop": round(stop, 2), "target_3R": round(zz.proximal + TARGET_R * per_sh, 2),
                         "pct_above_zone": round((last / zz.proximal - 1) * 100, 1),
                         "shares": round(risk_pct * equity / per_sh, 3), "cost": round(risk_pct * equity / per_sh * zz.proximal, 2),
                         "uptrend_200d": bool(last > sma200), "leg_out_strength": round(zz.strength, 1),
                         "zone_age_days": int(len(d) - 1 - zz.created)})
    out = pd.DataFrame(rows)
    return out.sort_values("pct_above_zone") if len(out) else out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data-dir", default="data")
    ap.add_argument("--capital", type=float, default=500.0)
    ap.add_argument("--risk", default="0.015,0.02")
    ap.add_argument("--weekly-cap", type=float, default=0.05)
    ap.add_argument("--cost-bps", type=float, default=5.0)
    ap.add_argument("--universe", default="etfs,stocks,all")
    ap.add_argument("--scan", action="store_true")
    ap.add_argument("--buffer", type=float, default=0.75, help="stop buffer below the zone, in ATRs")
    ap.add_argument("--equity", type=float, default=558.21)
    ap.add_argument("--out", default="reports/SD_REPORT.md")
    args = ap.parse_args(argv)
    global STOP_BUFFER_ATR
    STOP_BUFFER_ATR = args.buffer

    if args.scan:
        frames = rs.load(Path(args.data_dir), rs.UNIVERSES["all"])
        s = scan(frames, args.equity, float(args.risk.split(",")[0]))
        pd.set_option("display.width", 220)
        print(s.head(25).to_string(index=False) if len(s) else "No fresh demand zones.")
        return 0

    rows = []
    for uni in args.universe.split(","):
        frames = rs.load(Path(args.data_dir), rs.UNIVERSES[uni])
        for trend in (False, True):
            for rk in [float(x) for x in args.risk.split(",")]:
                res = backtest(frames, args.capital, rk, args.weekly_cap, args.cost_bps, trend)
                t = res["trades"]
                for label, (s, e) in {"IS": (None, rs.IS_END), "OOS": (rs.OOS_START, None)}.items():
                    st = rs.stats(res["equity"], t, s, e)
                    if st:
                        if len(t):
                            tt = t[(t.entry_date >= st["start"]) & (t.entry_date <= st["end"])]
                            st["target_hits_%"] = round((tt.exit_reason == "target").mean() * 100, 1) if len(tt) else 0
                            st["stop_hits_%"] = round((tt.exit_reason == "stop").mean() * 100, 1) if len(tt) else 0
                        rows.append({"universe": uni, "trend_filter": trend, "risk_pct": rk * 100, "window": label, **st})
                print(f"{uni:<6} trend={str(trend):<5} risk {rk*100:.1f}%  " + "  ".join(
                    f"{r['window']}: CAGR {r['cagr_pct']:>6.1f}% DD {r['max_dd_pct']:>6.1f}% Sharpe {r['sharpe']:>5.2f} trades {r['trades']}"
                    for r in rows[-2:]))
    df = pd.DataFrame(rows)
    df.to_csv("results/sd_summary.csv", index=False)
    cols = ["universe", "trend_filter", "risk_pct", "window", "cagr_pct", "sharpe", "max_dd_pct", "pct_weeks_up",
            "pct_weeks_down", "pct_months_up", "worst_week_pct", "trades", "win_rate_pct", "target_hits_%",
            "stop_hits_%", "profit_factor", "avg_hold_days"]
    lines = ["# Supply & Demand (end-of-day, demand zones, long only) — $500 cash account", "",
             f"Standard textbook zone rules (see run_sd.py), not verified against a specific book. First touch only, "
             f"buy limit at the zone top, stop {STOP_BUFFER_ATR:g} ATR under the zone, target {TARGET_R:g}R, max hold {MAX_HOLD} days, "
             f"costs {args.cost_bps:g} bps/side. In-sample through {rs.IS_END}; out-of-sample {rs.OOS_START}+ (lead).", "",
             "| " + " | ".join(cols) + " |", "|" + "---|" * len(cols)]
    for r in df.sort_values(["window", "sharpe"], ascending=[False, False]).to_dict("records"):
        lines.append("| " + " | ".join(str(r.get(k, "")) for k in cols) + " |")
    Path(args.out).write_text("\n".join(lines) + "\n")
    print(f"\nWrote {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
