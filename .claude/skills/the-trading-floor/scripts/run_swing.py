#!/usr/bin/env python3
"""Small-account swing-trading backtest with per-trade risk sizing and a weekly risk cap.

Models how the user actually trades: a CASH account (no margin), fractional shares, a fixed
fraction of equity risked per trade, and a weekly risk budget.

Rules
  * Signals at bar t's close (swing_rules.py); entries fill at t+1's OPEN.
  * Stop = fill - atr_mult x ATR(14 at the signal bar). Shares = (risk_pct x equity) / (fill - stop),
    capped by available cash (so a capped trade risks less, never more).
  * Stops trigger intrabar when Low <= stop, filling at min(stop, Open) (gaps fill worse).
    Exit signals at a close fill at the next open. Time exit after ``max_hold`` bars.
  * Weekly risk budget: a new trade is taken only if
        realized loss this week + open risk (sum of shares x (price - stop)) + new trade's risk
        <= weekly_cap x equity at the start of the week.
    Once realized losses this week reach the cap, no new entries until next week.
  * Costs: ``cost_bps`` per side. Cash earns 0%.
  * When several names signal on the same day, take them best-ranked first.

Windows: IN-SAMPLE through 2021-12-31, OUT-OF-SAMPLE 2022-01-01 onward (lead number).

Usage:
    python run_swing.py                       # full grid -> reports/SWING_REPORT.md
    python run_swing.py --setups pullback --risk 0.02 --universe etfs
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import swing_rules as sr  # noqa: E402

IS_END, OOS_START = "2021-12-31", "2022-01-01"

ETFS = ["SPY", "QQQ", "IWM", "XLK", "XLF", "XLE", "XLV", "XLP", "XLU", "XLI", "XLB", "XLY",
        "SMH", "EFA", "EEM", "EWJ", "EWZ", "FXI", "VNQ", "GLD", "SLV", "TLT", "IEF", "HYG"]
STOCKS = ["AAPL", "MSFT", "NVDA", "AMZN", "GOOGL", "META", "TSLA", "AVGO", "AMD", "NFLX", "CRM",
          "ORCL", "INTC", "MU", "JPM", "V", "MA", "COST", "HD", "WMT", "LLY", "UNH", "XOM", "CVX",
          "CAT", "BA", "GE", "DIS", "O", "MAIN", "ARCC", "VZ", "T", "MO", "PFE", "ABBV", "JNJ", "PG",
          "ENB", "EPD", "LTC", "WHF", "AWK", "WTS", "SOFI", "MP", "MRNA", "PLTR", "UBER", "SHOP",
          "COIN", "NEE", "DUK", "SO", "BAC", "WFC", "GS", "MCD", "PM", "KO", "PEP"]
UNIVERSES = {"etfs": ETFS, "stocks": STOCKS, "all": ETFS + STOCKS}


def load(data_dir: Path, tickers: list[str]) -> dict[str, pd.DataFrame]:
    out = {}
    for t in tickers:
        p = data_dir / f"{t}.parquet"
        if p.exists():
            df = pd.read_parquet(p)
            df["Date"] = pd.to_datetime(df["Date"])
            out[t] = df.set_index("Date")
    return out


def backtest(frames: dict[str, pd.DataFrame], setups: list[str], capital: float, risk_pct: float,
             weekly_cap: float, max_hold: int, cost_bps: float, max_positions: int,
             exec_at: str = "open") -> dict:
    cal = sorted(set().union(*[df.index for df in frames.values()]))
    cal = pd.DatetimeIndex(cal)
    # Pre-compute per ticker, per setup: signal, score, exit, atr — aligned to the calendar.
    pre = {}
    for t, df in frames.items():
        f = sr.features(df.reset_index(drop=True).assign(Date=df.index))
        f.index = df.index
        d = df.reindex(cal)
        cols = {"open": d["Open"], "high": d["High"], "low": d["Low"], "close": d["Close"],
                "atr": f["atr"].reindex(cal)}
        for s in setups:
            sig, score = sr.entry_signal(s, df.reset_index(drop=True), f.reset_index(drop=True))
            ex = sr.exit_signal(s, df.reset_index(drop=True), f.reset_index(drop=True))
            cols[f"sig_{s}"] = pd.Series(sig.to_numpy(), index=df.index).reindex(cal).fillna(False)
            cols[f"score_{s}"] = pd.Series(score.to_numpy(), index=df.index).reindex(cal)
            cols[f"exit_{s}"] = pd.Series(ex.to_numpy(), index=df.index).reindex(cal).fillna(False)
        pre[t] = pd.DataFrame(cols)

    state = {"cash": capital, "week_realized": 0.0}
    positions, trades, equity_curve = {}, [], []
    week, week_start_eq = None, capital
    pending_entries: list[tuple] = []   # (ticker, setup, atr_at_signal)
    pending_exits: set = set()
    c = cost_bps / 1e4

    def mark(i):
        val = state["cash"]
        for t, p in positions.items():
            px = pre[t]["close"].iat[i]
            val += p["shares"] * (px if not np.isnan(px) else p["last"])
        return val

    def do_exit(t, px, i, day, why):
        p = positions.pop(t)
        proceeds = p["shares"] * px * (1 - c)
        state["cash"] += proceeds
        pnl = proceeds - p["cost"]
        state["week_realized"] += min(pnl, 0.0)
        trades.append({**p["rec"], "exit_date": day.date().isoformat(), "exit_price": round(px, 4),
                       "exit_reason": why, "pnl": round(pnl, 2), "bars": i - p["i"]})

    def do_entry(t, s, atr_sig, px, i, day, eq, ref_i):
        """Try to open ``t`` at price ``px``; risk and open-risk measured at bar ``ref_i``."""
        if t in positions or len(positions) >= max_positions:
            return
        if np.isnan(px) or np.isnan(atr_sig) or atr_sig <= 0:
            return
        stop = px - sr.SETUPS[s].atr_mult * atr_sig
        if stop <= 0:
            return
        shares = min(risk_pct * eq / (px - stop), state["cash"] / (px * (1 + c)))
        if shares * px < 5.0:            # below Webull's $5 fractional minimum
            return
        open_risk = sum(p["shares"] * max(pre[q]["close"].iat[ref_i] - p["stop"], 0.0)
                        for q, p in positions.items() if not np.isnan(pre[q]["close"].iat[ref_i]))
        new_risk = shares * (px - stop)
        if -state["week_realized"] + open_risk + new_risk > weekly_cap * week_start_eq:
            return
        cost = shares * px * (1 + c)
        state["cash"] -= cost
        positions[t] = {"shares": shares, "stop": stop, "cost": cost, "i": i, "setup": s, "last": px,
                        "rec": {"ticker": t, "setup": s, "entry_date": day.date().isoformat(),
                                "entry_price": round(px, 4), "stop": round(stop, 4),
                                "shares": round(shares, 4), "risk_$": round(new_risk, 2)}}

    for i, day in enumerate(cal):
        wk = (day.isocalendar().year, day.isocalendar().week)
        if wk != week:
            week, week_start_eq = wk, mark(i - 1) if i else capital
            state["week_realized"] = 0.0

        if exec_at == "open":
            # 1) Exits at the open (signal and time exits decided at yesterday's close).
            for t in list(pending_exits):
                if t in positions and not np.isnan(pre[t]["open"].iat[i]):
                    do_exit(t, pre[t]["open"].iat[i], i, day, positions[t].get("why", "signal"))
            pending_exits = set()
            # 2) Entries at the open, subject to cash + weekly risk budget.
            eq_prev = mark(i - 1) if i else capital
            for t, s, atr_sig in pending_entries:
                do_entry(t, s, atr_sig, pre[t]["open"].iat[i], i, day, eq_prev, max(i - 1, 0))
            pending_entries = []

        # 3) Intraday stops (a gap below the stop fills at the open).
        for t in list(positions):
            p = positions[t]
            lo, o = pre[t]["low"].iat[i], pre[t]["open"].iat[i]
            if not np.isnan(lo) and lo <= p["stop"]:
                do_exit(t, min(p["stop"], o) if p["i"] != i else p["stop"], i, day, "stop")

        # 4) At the close: exit signals / time exits (now if exec_at=close, else queue for the open).
        for t in list(positions):
            p = positions[t]
            px = pre[t]["close"].iat[i]
            if not np.isnan(px):
                p["last"] = px
            why = ("signal" if pre[t][f"exit_{p['setup']}"].iat[i]
                   else "time" if i - p["i"] + 1 >= max_hold else None)
            if why:
                if exec_at == "close" and not np.isnan(px):
                    do_exit(t, px, i, day, why)
                else:
                    pending_exits.add(t)
                    p["why"] = why
        if state["week_realized"] > -weekly_cap * week_start_eq:
            cands = []
            for t in pre:
                if t in positions:
                    continue
                for s in setups:
                    if pre[t][f"sig_{s}"].iat[i]:
                        cands.append((pre[t][f"score_{s}"].iat[i], s, t, pre[t]["atr"].iat[i]))
            cands.sort(key=lambda x: (-x[0] if not np.isnan(x[0]) else np.inf))
            seen = set()
            eq_now = mark(i)
            for _, s, t, a in cands:
                if t in seen:
                    continue
                seen.add(t)
                if exec_at == "close":
                    do_entry(t, s, a, pre[t]["close"].iat[i], i, day, eq_now, i)
                else:
                    pending_entries.append((t, s, a))
        equity_curve.append((day, mark(i)))

    eq = pd.Series(dict(equity_curve)).sort_index()
    return {"equity": eq, "trades": pd.DataFrame(trades)}


def stats(eq: pd.Series, trades: pd.DataFrame, start: str | None, end: str | None) -> dict:
    e = eq.copy()
    if start:
        e = e[e.index >= pd.Timestamp(start)]
    if end:
        e = e[e.index <= pd.Timestamp(end)]
    if len(e) < 30:
        return {}
    r = e.pct_change().dropna()
    t = trades.copy()
    if len(t):
        t = t[(t["entry_date"] >= e.index[0].date().isoformat()) & (t["entry_date"] <= e.index[-1].date().isoformat())]
    wk = e.resample("W-FRI").last().pct_change().dropna()
    mo = e.resample("ME").last().pct_change().dropna()
    years = (e.index[-1] - e.index[0]).days / 365.25
    wins, losses = t[t.pnl > 0] if len(t) else t, t[t.pnl <= 0] if len(t) else t
    sh = float(r.mean() / r.std() * math.sqrt(252)) if r.std() > 0 else 0.0
    return {
        "start": e.index[0].date().isoformat(), "end": e.index[-1].date().isoformat(),
        "start_equity": round(float(e.iloc[0]), 2), "end_equity": round(float(e.iloc[-1]), 2),
        "cagr_pct": round(((e.iloc[-1] / e.iloc[0]) ** (1 / years) - 1) * 100, 2) if years > 0 else 0,
        "sharpe": round(sh, 2), "max_dd_pct": round(float((e / e.cummax() - 1).min() * 100), 2),
        "trades": int(len(t)), "trades_per_month": round(len(t) / max(years * 12, 1e-9), 1),
        "win_rate_pct": round(len(wins) / len(t) * 100, 1) if len(t) else 0.0,
        "avg_win_$": round(float(wins.pnl.mean()), 2) if len(wins) else 0.0,
        "avg_loss_$": round(float(losses.pnl.mean()), 2) if len(losses) else 0.0,
        "profit_factor": round(float(wins.pnl.sum() / -losses.pnl.sum()), 2) if len(losses) and losses.pnl.sum() < 0 else float("nan"),
        "avg_hold_days": round(float(t.bars.mean()), 1) if len(t) else 0.0,
        "pct_weeks_up": round(float((wk > 0).mean() * 100), 1), "pct_weeks_down": round(float((wk < 0).mean() * 100), 1),
        "pct_months_up": round(float((mo > 0).mean() * 100), 1), "pct_months_down": round(float((mo < 0).mean() * 100), 1),
        "avg_week_pct": round(float(wk.mean() * 100), 2), "worst_week_pct": round(float(wk.min() * 100), 2),
        "avg_month_pct": round(float(mo.mean() * 100), 2), "worst_month_pct": round(float(mo.min() * 100), 2),
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data-dir", default="data")
    ap.add_argument("--capital", type=float, default=500.0)
    ap.add_argument("--risk", default="0.015,0.02", help="comma list of risk fractions per trade")
    ap.add_argument("--weekly-cap", type=float, default=0.05)
    ap.add_argument("--max-hold", type=int, default=15)
    ap.add_argument("--max-positions", type=int, default=5)
    ap.add_argument("--cost-bps", type=float, default=5.0)
    ap.add_argument("--setups", default="pullback,breakout,pullback+breakout")
    ap.add_argument("--universe", default="etfs,stocks,all")
    ap.add_argument("--exec-at", default="open", choices=["open", "close"],
                    help="fill entries/exits at the next open (default) or at the signal bar's close")
    ap.add_argument("--out", default="reports/SWING_REPORT.md")
    args = ap.parse_args(argv)

    rows, detail = [], {}
    for uni in args.universe.split(","):
        frames = load(Path(args.data_dir), UNIVERSES[uni])
        for combo in args.setups.split(","):
            setups = combo.split("+")
            for rk in [float(x) for x in args.risk.split(",")]:
                res = backtest(frames, setups, args.capital, rk, args.weekly_cap, args.max_hold,
                               args.cost_bps, args.max_positions, args.exec_at)
                for label, (s, e) in {"IS": (None, IS_END), "OOS": (OOS_START, None)}.items():
                    st = stats(res["equity"], res["trades"], s, e)
                    if st:
                        rows.append({"universe": uni, "setups": combo, "risk_pct": rk * 100, "window": label, **st})
                key = f"{uni}|{combo}|{rk}"
                detail[key] = res
                print(f"{uni:<6} {combo:<18} risk {rk*100:.1f}%  "
                      + "  ".join(f"{r['window']}: CAGR {r['cagr_pct']:>6.1f}% DD {r['max_dd_pct']:>6.1f}% "
                                  f"weeks+ {r['pct_weeks_up']:>4.1f}% trades {r['trades']}"
                                  for r in rows[-2:]))
    df = pd.DataFrame(rows)
    Path("results").mkdir(exist_ok=True)
    df.to_csv("results/swing_summary.csv", index=False)
    for key, res in detail.items():
        safe = key.replace("|", "__").replace("+", "_")
        res["trades"].to_csv(f"results/swing_trades__{safe}.csv", index=False)
        res["equity"].rename("equity").to_csv(f"results/swing_equity__{safe}.csv")
    write_report(df, Path(args.out), args)
    return 0


def write_report(df: pd.DataFrame, out: Path, args) -> None:
    oos = df[df.window == "OOS"].sort_values("sharpe", ascending=False)
    cols = ["universe", "setups", "risk_pct", "cagr_pct", "sharpe", "max_dd_pct", "pct_weeks_up", "pct_weeks_down",
            "pct_months_up", "pct_months_down",
            "avg_week_pct", "worst_week_pct", "worst_month_pct", "trades", "trades_per_month", "win_rate_pct",
            "avg_win_$", "avg_loss_$", "profit_factor", "avg_hold_days"]
    lines = ["# Swing System Backtest ($500 cash account)", "",
             f"Risk per trade {args.risk.replace(',', ' / ')} of equity, weekly risk cap {args.weekly_cap:.0%}, "
             f"max hold {args.max_hold} days, costs {args.cost_bps:g} bps/side, fractional shares, no margin. "
             f"In-sample through {IS_END}; **out-of-sample {OOS_START} onward (lead)**. Rules fixed in advance.", "",
             "## Out-of-sample (2022 onward)", "",
             "| " + " | ".join(cols) + " |", "|" + "---|" * len(cols)]
    for r in oos.to_dict("records"):
        lines.append("| " + " | ".join(str(r[c]) for c in cols) + " |")
    ins = df[df.window == "IS"].sort_values("sharpe", ascending=False)
    lines += ["", "## In-sample (2017-2021)", "", "| " + " | ".join(cols) + " |", "|" + "---|" * len(cols)]
    for r in ins.to_dict("records"):
        lines.append("| " + " | ".join(str(r[c]) for c in cols) + " |")
    lines += ["", "## Caveats", "",
              "- The stock universe is today's list of large and popular names: survivorship bias flatters it. "
              "The ETF universe does not have that problem, so trust it more.",
              "- Fills at the open with 5 bps cost; real small-account fills on thin names can be worse.",
              "- A cash account settles T+1: proceeds from a sale can be reused the next day (modeled).",
              "- No backtest can promise steady weekly gains; see % of up weeks and the worst week."]
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("\n".join(lines) + "\n")
    print(f"\nWrote {out}")


if __name__ == "__main__":
    raise SystemExit(main())
