#!/usr/bin/env python3
"""Supply & demand "value areas" as described in the user's end-of-day swing trading book
(rules transcribed from the pages they photographed), backtested with the small-account rules.

Book rules implemented (demand side, long only):
  * Value area = the ORIGIN of a very strong rally: a base of 1-6 candles followed by a leg-out
    that is a huge-bodied candle (extended range candle: range >= 1.5 x ATR, body >= 60% of
    range) OR a gap up away from the base.
  * Lines: upper line on TOP of the basing candles (their highest high), lower line on the
    lowest low of the wicks.
  * Fresh only: the 1st retrace back to the area is the highest-probability trade.
  * Profit margin: the move away from the area to its furthest point must be >= PM_MULT (2) x
    the height of the area ("2-3 times the size of the value area"). The furthest point of that
    move is the target ("initial profit margin"). Measured only with bars before the entry
    (no look-ahead).
Not specified on the photographed pages (kept from the earlier tests, flagged in the report):
  stop = lower line - buffer x ATR; max hold 15 days.

Two entry styles:
  limit     resting buy limit at the upper line; fills on the first touch at min(Open, line);
            skipped if the bar opens below the lower line (gapped through).
  reversal  "look for a reversal candle": after the first touch, wait up to 5 bars for a bullish
            engulfing, hammer (long lower wick) or doji whose low is in the area and whose close
            holds above the lower line; buy the NEXT open. Stop under the lower of the zone and
            the reversal candle's low. Invalid if price closes below the lower line first.

Usage:
    python run_sd_book.py                       # full grid -> reports/SD_BOOK_REPORT.md
    python run_sd_book.py --scan                # today's fresh book-qualified areas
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

LEGOUT_ATR = 1.5
MAX_BASE = 6
PM_MULT = 2.0
MAX_AGE = 120
MAX_HOLD = 15
REVERSAL_WINDOW = 5


_ZONE_CACHE: dict = {}


def _data_key(kind: str, df: pd.DataFrame):
    """Content key for memoizing zone detection: identical OHLCV bars -> identical zones."""
    arr = np.ascontiguousarray(df[["Open", "High", "Low", "Close", "Volume"]].to_numpy(float))
    return kind, arr.shape, hash(arr.tobytes())


def find_areas(df: pd.DataFrame) -> list[dict]:
    """Demand areas (memoized per data content; callers must treat the result as read-only)."""
    key = _data_key("areas", df)
    if key not in _ZONE_CACHE:
        _ZONE_CACHE[key] = _find_areas(df)
    return _ZONE_CACHE[key]


def _find_areas(df: pd.DataFrame) -> list[dict]:
    o, h, l, c = (df[k].to_numpy(float) for k in ("Open", "High", "Low", "Close"))
    vol = df["Volume"].to_numpy(float)
    vol50 = df["Volume"].rolling(50).mean().to_numpy()
    atr = ind.atr(df["High"], df["Low"], df["Close"], 14).to_numpy()
    rng, body = h - l, np.abs(c - o)
    boring = (body <= 0.5 * rng) | (rng <= 0.8 * np.nan_to_num(atr, nan=np.inf))
    out = []
    for j in range(20, len(df)):
        a = atr[j - 1]
        if np.isnan(a) or a <= 0 or c[j] <= o[j]:
            continue
        k = j - 1
        while k >= 0 and j - k <= MAX_BASE and boring[k]:
            k -= 1
        base = list(range(k + 1, j))
        if not base:
            continue
        top, bottom = max(h[b] for b in base), min(l[b] for b in base)
        erc = rng[j] >= LEGOUT_ATR * a and body[j] >= 0.6 * rng[j]
        gap = o[j] > top
        if not (erc or gap) or c[j] <= top or top <= bottom:
            continue
        # First return to the area (touch of the upper line) within MAX_AGE bars.
        end = min(len(df), j + 1 + MAX_AGE)
        hit = np.nonzero(l[j + 1:end] <= top)[0]
        touch = int(j + 1 + hit[0]) if len(hit) else -1
        move_high = float(h[j:touch].max()) if touch > j else float(h[j:end].max())
        out.append({"created": j, "top": top, "bottom": bottom, "atr": a, "touch": touch,
                    "move_high": move_high, "strength": rng[j] / a, "gap": bool(gap),
                    "base_len": len(base), "original": is_original(h, l, base[0], top, bottom),
                    "base_vol_ratio": float(np.mean(vol[base]) / vol50[j - 1]) if vol50[j - 1] > 0 else np.nan,
                    "pm_ok": (move_high - top) >= PM_MULT * (top - bottom)})
    return out


def find_supply(df: pd.DataFrame) -> list[dict]:
    """Mirror of find_areas for SUPPLY: base, then a bearish extended-range candle or gap down.
    Lower line = lowest low of the base (where a rally would first meet sellers).
    Memoized per data content; callers must treat the result as read-only."""
    key = _data_key("supply", df)
    if key not in _ZONE_CACHE:
        _ZONE_CACHE[key] = _find_supply(df)
    return _ZONE_CACHE[key]


def _find_supply(df: pd.DataFrame) -> list[dict]:
    o, h, l, c = (df[k].to_numpy(float) for k in ("Open", "High", "Low", "Close"))
    atr = ind.atr(df["High"], df["Low"], df["Close"], 14).to_numpy()
    rng, body = h - l, np.abs(c - o)
    boring = (body <= 0.5 * rng) | (rng <= 0.8 * np.nan_to_num(atr, nan=np.inf))
    out = []
    for j in range(20, len(df)):
        a = atr[j - 1]
        if np.isnan(a) or a <= 0 or c[j] >= o[j]:
            continue
        k = j - 1
        while k >= 0 and j - k <= MAX_BASE and boring[k]:
            k -= 1
        base = list(range(k + 1, j))
        if not base:
            continue
        bottom, top = min(l[b] for b in base), max(h[b] for b in base)
        erc = rng[j] >= LEGOUT_ATR * a and body[j] >= 0.6 * rng[j]
        if not (erc or o[j] < bottom) or c[j] >= bottom:
            continue
        hit = np.nonzero(h[j + 1:] >= bottom)[0]
        out.append({"created": j, "bottom": bottom, "top": top, "touch": int(j + 1 + hit[0]) if len(hit) else -1})
    return out


def is_original(h, l, base_start: int, top: float, bottom: float, lookback: int = 250) -> bool:
    """'Look left as far as you need to': price never traded inside [bottom, top] in the
    ``lookback`` bars before the base formed."""
    a = max(0, base_start - lookback)
    if base_start - a < 60:
        return False  # not enough history to know
    return not bool(((h[a:base_start] >= bottom) & (l[a:base_start] <= top)).any())


def is_reversal(o, h, l, c, i) -> bool:
    rng = h[i] - l[i]
    if rng <= 0:
        return False
    body = abs(c[i] - o[i])
    engulf = c[i] > o[i] and c[i - 1] < o[i - 1] and c[i] >= o[i - 1] and o[i] <= c[i - 1]
    hammer = (min(o[i], c[i]) - l[i]) >= 2 * body and (c[i] - l[i]) >= 0.6 * rng
    doji = body <= 0.1 * rng
    return bool(engulf or hammer or doji)


def entries_for(df: pd.DataFrame, style: str, buffer: float, opts: dict | None = None) -> list[dict]:
    """Causal entry events. ``opts`` switches on the extra book rules:
    target='opposing'  target = lower line of the nearest fresh SUPPLY area above (fallback: move high);
                       the profit margin to it must be >= PM_MULT x area height.
    original=True      only areas price had not traded in during the prior year.
    htf='lower_half'   area top in the lower half of the trailing 252-day high-low range (bigger picture).
    htf='trend'        prior close above its 200-day average.
    max_base=N         'time spent at the level': at most N base candles.
    """
    opts = opts or {}
    o, h, l, c = (df[k].to_numpy(float) for k in ("Open", "High", "Low", "Close"))
    supply = find_supply(df) if opts.get("target") == "opposing" else []
    hi252 = df["High"].rolling(252, min_periods=120).max().shift(1).to_numpy()
    lo252 = df["Low"].rolling(252, min_periods=120).min().shift(1).to_numpy()
    sma200 = ind.sma(df["Close"], 200).to_numpy()
    ev = []
    for z in find_areas(df):
        if z["touch"] < 0:
            continue
        if opts.get("original") and not z["original"]:
            continue
        if opts.get("max_base") and z["base_len"] > opts["max_base"]:
            continue
        if opts.get("low_vol_base") and not (z["base_vol_ratio"] < 1.0):
            continue  # 'few candles and low volume' at the turn
        t = z["touch"]
        if opts.get("htf") == "lower_half":
            if np.isnan(hi252[t]) or z["top"] > (hi252[t] + lo252[t]) / 2:
                continue
        elif opts.get("htf") == "trend":
            if np.isnan(sma200[t - 1]) or c[t - 1] <= sma200[t - 1]:
                continue

        def target_for(i_entry: int, entry: float):
            if opts.get("target") == "opposing":
                above = [s_["bottom"] for s_ in supply
                         if s_["created"] < i_entry and (s_["touch"] < 0 or s_["touch"] >= i_entry) and s_["bottom"] > entry]
                tgt = min(above) if above else z["move_high"]
            else:
                tgt = z["move_high"]
            return tgt if (tgt - z["top"]) >= PM_MULT * (z["top"] - z["bottom"]) else None

        if opts.get("entry") == "buystop":
            # 'automated buy stop order': after the touch bar closes back inside/above the area,
            # rest a buy stop just above that bar's high for up to 3 bars; cancel on a close below.
            if c[t] < z["bottom"]:
                continue
            level = h[t] * 1.001
            for r in range(t + 1, min(t + 4, len(df))):
                if c[r - 1] < z["bottom"]:
                    break
                if h[r] >= level:
                    entry = max(o[r], level)
                    tgt = target_for(r, entry)
                    if tgt is not None and tgt > entry:
                        ev.append({"i": r, "price": entry, "stop": z["bottom"] - buffer * z["atr"],
                                   "target": tgt, "score": z["strength"]})
                    break
            continue
        if style == "limit":
            if o[t] < z["bottom"]:
                continue
            entry = min(o[t], z["top"])
            tgt = target_for(t, entry)
            if tgt is None:
                continue
            ev.append({"i": t, "price": entry, "stop": z["bottom"] - buffer * z["atr"], "target": tgt, "score": z["strength"]})
        else:
            for r in range(t, min(t + REVERSAL_WINDOW, len(df) - 1)):
                if c[r] < z["bottom"]:
                    break
                if l[r] <= z["top"] and c[r] >= z["bottom"] and is_reversal(o, h, l, c, r):
                    tgt = target_for(r + 1, c[r])
                    if tgt is not None:
                        ev.append({"i": r + 1, "price": None, "stop": min(z["bottom"], l[r]) - buffer * z["atr"],
                                   "target": tgt, "score": z["strength"]})
                    break
    return ev


def backtest(frames, style, buffer, capital, risk_pct, weekly_cap, cost_bps, max_positions=5, opts=None):
    # Union of all trading days, sorted (numpy unique == sorted(set(...)), much faster).
    cal = pd.DatetimeIndex(np.unique(np.concatenate([df.index.to_numpy() for df in frames.values()])))
    by_day, px = {}, {}
    opts = opts or {}
    trail = opts.get("exit") == "trail"
    max_hold = opts.get("max_hold", MAX_HOLD)
    for t, df in frames.items():
        d = df.reset_index()
        d["ATR"] = ind.atr(d["High"], d["Low"], d["Close"], 14)
        r_ = d.set_index("Date").reindex(cal)
        px[t] = {k: r_[k].to_numpy(float) for k in ("Open", "High", "Low", "Close", "ATR")}
        for e in entries_for(d, style, buffer, opts):
            if e["i"] < len(d):
                by_day.setdefault(d["Date"].iat[e["i"]], []).append((e["score"], t, e))
    st = {"cash": capital, "wk": 0.0}
    pos, trades, curve = {}, [], []
    week, week_eq, c = None, capital, cost_bps / 1e4

    def mark(i):
        v = st["cash"]
        for t, p in pos.items():
            cl = px[t]["Close"][i]
            v += p["sh"] * (cl if not np.isnan(cl) else p["last"])
        return v

    def close(t, price, i, why):
        p = pos.pop(t)
        proceeds = p["sh"] * price * (1 - c)
        st["cash"] += proceeds
        pnl = proceeds - p["cost"]
        st["wk"] += min(pnl, 0.0)
        trades.append({**p["rec"], "exit_date": cal[i].date().isoformat(), "exit_price": round(price, 4),
                       "exit_reason": why, "pnl": round(pnl, 2), "bars": i - p["i"]})

    for i, day in enumerate(cal):
        wk = day.isocalendar()[:2]
        if wk != week:
            week, week_eq, st["wk"] = wk, mark(i - 1) if i else capital, 0.0
        for t in list(pos):
            p = pos[t]
            a_ = px[t]
            o, h, l, cl = a_["Open"][i], a_["High"][i], a_["Low"][i], a_["Close"][i]
            if np.isnan(o) or p["i"] == i:
                continue
            if trail:  # chandelier: highest close since entry - 3 x ATR (prior bar); only ratchets up
                a_prev = px[t]["ATR"][i - 1]
                if not np.isnan(a_prev):
                    p["stop"] = max(p["stop"], p["hc"] - 3.0 * a_prev)
            if l <= p["stop"]:
                close(t, min(p["stop"], o), i, "trail" if trail and p["stop"] > p["init_stop"] else "stop")
            elif not trail and h >= p["target"]:
                close(t, max(p["target"], o), i, "target")
            elif max_hold and i - p["i"] >= max_hold:
                close(t, cl, i, "time")
            else:
                p["last"] = cl
                if not np.isnan(cl):
                    p["hc"] = max(p["hc"], cl)
        if st["wk"] > -weekly_cap * week_eq:
            eq = mark(i - 1) if i else capital
            for score, t, e in sorted(by_day.get(day, []), key=lambda x: -x[0]):
                if t in pos or len(pos) >= max_positions:
                    continue
                a_ = px[t]
                o, l, h, cl = a_["Open"][i], a_["Low"][i], a_["High"][i], a_["Close"][i]
                if np.isnan(o):
                    continue
                entry = o if e["price"] is None else e["price"]
                if entry <= e["stop"] or e["target"] <= entry:
                    continue
                sh = min(risk_pct * eq / (entry - e["stop"]), st["cash"] / (entry * (1 + c)))
                if sh * entry < 5:
                    continue
                open_risk = sum(q["sh"] * max(q["last"] - q["stop"], 0) for q in pos.values())
                if -st["wk"] + open_risk + sh * (entry - e["stop"]) > weekly_cap * week_eq:
                    continue
                cost = sh * entry * (1 + c)
                st["cash"] -= cost
                pos[t] = {"sh": sh, "stop": e["stop"], "init_stop": e["stop"], "hc": entry,
                          "target": e["target"], "cost": cost, "i": i, "last": entry,
                          "rec": {"ticker": t, "entry_date": day.date().isoformat(), "entry_price": round(entry, 4),
                                  "stop": round(e["stop"], 4), "target": round(e["target"], 4),
                                  "risk_$": round(sh * (entry - e["stop"]), 2)}}
                # Same-bar outcome after entering (conservative: stop before target).
                if l <= e["stop"]:
                    close(t, e["stop"], i, "stop")
                elif e["price"] is None and not trail and h >= e["target"]:
                    close(t, e["target"], i, "target")
                elif not np.isnan(cl):
                    pos[t]["last"] = cl
        curve.append((day, mark(i)))
    return {"equity": pd.Series(dict(curve)).sort_index(), "trades": pd.DataFrame(trades)}


def scan(frames, equity, risk_pct, buffer):
    rows = []
    for t, df in frames.items():
        d = df.reset_index()
        last, low = float(d["Close"].iat[-1]), d["Low"].to_numpy(float)
        for z in find_areas(d):
            if z["touch"] >= 0 or z["created"] < len(d) - MAX_AGE:
                continue  # already retraced (not fresh) or too old
            if (z["move_high"] - z["top"]) < PM_MULT * (z["top"] - z["bottom"]):
                continue
            stop = z["bottom"] - buffer * z["atr"]
            per = z["top"] - stop
            rows.append({"ticker": t, "close": round(last, 2), "buy_limit": round(z["top"], 2),
                         "stop": round(stop, 2), "target": round(z["move_high"], 2),
                         "reward_risk": round((z["move_high"] - z["top"]) / per, 1),
                         "pct_above_area": round((last / z["top"] - 1) * 100, 1),
                         "shares": round(risk_pct * equity / per, 3), "gap_leg_out": z["gap"],
                         "area_age_days": int(len(d) - 1 - z["created"])})
    out = pd.DataFrame(rows)
    return out.sort_values("pct_above_area") if len(out) else out


VARIANTS = {
    "A. book pages 1-5 (move-high target)": {},
    "B. + target = next opposing supply area": {"target": "opposing"},
    "C. + original levels only": {"original": True},
    "D. + bigger picture: lower half of 1-year range": {"htf": "lower_half"},
    "E. + bigger picture: above 200-day": {"htf": "trend"},
    "F. + little time at level (base <= 3)": {"max_base": 3},
    "G. FULL BOOK: B + C + D + F": {"target": "opposing", "original": True, "htf": "lower_half", "max_base": 3},
    "H. FULL BOOK with trend instead: B + C + E + F": {"target": "opposing", "original": True, "htf": "trend", "max_base": 3},
    "I. + low-volume base (pages 11-15)": {"low_vol_base": True},
    "J. low-volume base + opposing supply target": {"low_vol_base": True, "target": "opposing"},
    "K. BUY STOP entry, target = move high, no time exit": {"entry": "buystop", "max_hold": 0},
    "L. BUY STOP + target = next supply, no time exit": {"entry": "buystop", "target": "opposing", "max_hold": 0},
    "M. BUY STOP + trailing stop only (no target, no time exit)": {"entry": "buystop", "exit": "trail", "max_hold": 0},
    "N. limit entry (A) with no time exit": {"max_hold": 0},
}


def run_variants(args) -> int:
    rows = []
    for uni in args.universe.split(","):
        frames = rs.load(Path(args.data_dir), rs.UNIVERSES[uni])
        for name, opts in [(k, v) for k, v in VARIANTS.items() if not args.only or k[0] in args.only]:
            res = backtest(frames, "limit", 0.75, args.capital, args.risk, args.weekly_cap, args.cost_bps, opts=opts)
            t = res["trades"]
            line = f"{uni:<6} {name:<48}"
            for label, (s_, e_) in {"IS": (None, rs.IS_END), "OOS": (rs.OOS_START, None)}.items():
                r = rs.stats(res["equity"], t, s_, e_)
                if not r:
                    continue
                rows.append({"universe": uni, "variant": name, "window": label, **r})
                line += f"  {label}: CAGR {r['cagr_pct']:>5.1f}% Sh {r['sharpe']:>5.2f} DD {r['max_dd_pct']:>6.1f}% n {r['trades']:>4}"
            print(line)
    df = pd.DataFrame(rows)
    df.to_csv("results/sd_book_variants.csv", index=False)
    cols = ["universe", "variant", "window", "cagr_pct", "sharpe", "max_dd_pct", "pct_weeks_up", "pct_months_up",
            "trades", "win_rate_pct", "profit_factor", "avg_hold_days"]
    lines = ["", "## Book rules from pages 6-10, one at a time and combined (limit entry, stop 0.75 ATR under the area)", "",
             "Variants fixed before running. Stop placement is still not from the book.", "",
             "| " + " | ".join(cols) + " |", "|" + "---|" * len(cols)]
    for r in df.to_dict("records"):
        lines.append("| " + " | ".join(str(r.get(k, "")) for k in cols) + " |")
    with open(args.out, "a") as fh:
        fh.write("\n".join(lines) + "\n")
    print(f"\nAppended to {args.out}")
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data-dir", default="data")
    ap.add_argument("--capital", type=float, default=500.0)
    ap.add_argument("--risk", type=float, default=0.015)
    ap.add_argument("--weekly-cap", type=float, default=0.05)
    ap.add_argument("--cost-bps", type=float, default=5.0)
    ap.add_argument("--buffers", default="0.05,0.75")
    ap.add_argument("--styles", default="limit,reversal")
    ap.add_argument("--universe", default="all,etfs,stocks")
    ap.add_argument("--scan", action="store_true")
    ap.add_argument("--variants", action="store_true", help="run the book-rule variants (limit entry, 0.75 ATR stop)")
    ap.add_argument("--only", default="", help="variant letters to run, e.g. AIJ")
    ap.add_argument("--equity", type=float, default=558.21)
    ap.add_argument("--out", default="reports/SD_BOOK_REPORT.md")
    args = ap.parse_args(argv)
    if args.variants:
        return run_variants(args)
    if args.scan:
        frames = rs.load(Path(args.data_dir), rs.UNIVERSES["all"])
        s = scan(frames, args.equity, args.risk, float(args.buffers.split(",")[-1]))
        pd.set_option("display.width", 220)
        print(s.head(25).to_string(index=False) if len(s) else "No fresh book-qualified areas.")
        return 0
    rows = []
    for uni in args.universe.split(","):
        frames = rs.load(Path(args.data_dir), rs.UNIVERSES[uni])
        for style in args.styles.split(","):
            for b in [float(x) for x in args.buffers.split(",")]:
                res = backtest(frames, style, b, args.capital, args.risk, args.weekly_cap, args.cost_bps)
                t = res["trades"]
                for label, (s, e) in {"IS": (None, rs.IS_END), "OOS": (rs.OOS_START, None)}.items():
                    r = rs.stats(res["equity"], t, s, e)
                    if not r:
                        continue
                    tt = t[(t.entry_date >= r["start"]) & (t.entry_date <= r["end"])] if len(t) else t
                    r["target_hits_%"] = round((tt.exit_reason == "target").mean() * 100, 1) if len(tt) else 0
                    r["stop_hits_%"] = round((tt.exit_reason == "stop").mean() * 100, 1) if len(tt) else 0
                    rows.append({"universe": uni, "entry": style, "stop_buffer_atr": b, "window": label, **r})
                print(f"{uni:<6} {style:<8} buffer {b:<4} " + "  ".join(
                    f"{r['window']}: CAGR {r['cagr_pct']:>6.1f}% Sharpe {r['sharpe']:>5.2f} DD {r['max_dd_pct']:>6.1f}% "
                    f"trades {r['trades']:>4} tgt {r['target_hits_%']:>4}% stop {r['stop_hits_%']:>4}%" for r in rows[-2:]))
    df = pd.DataFrame(rows)
    df.to_csv("results/sd_book_summary.csv", index=False)
    cols = ["universe", "entry", "stop_buffer_atr", "window", "cagr_pct", "sharpe", "max_dd_pct", "pct_weeks_up",
            "pct_months_up", "worst_week_pct", "trades", "win_rate_pct", "target_hits_%", "stop_hits_%",
            "profit_factor", "avg_hold_days"]
    lines = ["# Supply & Demand, book rules (end-of-day, demand areas, long only) — $500 cash account", "",
             "Rules transcribed from the user's photographed book pages (see run_sd_book.py): origin of a strong rally "
             "(extended-range candle or gap), lines on top of the base and at the lowest wick, fresh first retrace only, "
             f"profit margin >= {PM_MULT:g}x the area height, target = the furthest point of the move away. Stop placement "
             "and max hold are NOT on those pages: stop = lower line minus the buffer shown, 15-day max hold. "
             f"1.5% risk, 5% weekly cap, {args.cost_bps:g} bps/side. In-sample through {rs.IS_END}; out-of-sample "
             f"{rs.OOS_START}+ (lead).", "", "| " + " | ".join(cols) + " |", "|" + "---|" * len(cols)]
    for r in df.sort_values(["window", "sharpe"], ascending=[False, False]).to_dict("records"):
        lines.append("| " + " | ".join(str(r.get(k, "")) for k in cols) + " |")
    Path(args.out).write_text("\n".join(lines) + "\n")
    print(f"\nWrote {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
