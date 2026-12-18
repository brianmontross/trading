#!/usr/bin/env python3
"""Daily swing plan: what to exit, where your stops are, and what to buy (sized to your risk).

Uses the SAME rules as the backtest (swing_rules.py / run_swing.py) and your risk settings.

For each HOLDING:
  * Protective stop = a chandelier stop: highest close of the last 22 days - 3 x ATR(14)
    (it only ratchets up as the stock rises). Sell if the price trades below it.
  * Trend exit: if the stock CLOSES below its 50-day average, sell at the next open.
  * Dollars at risk to the stop, as % of your account.

For NEW trades: every name in the universe whose setup fired at the latest close, ranked the way
the backtest ranks them, with a share count so the loss at the stop = risk_pct x equity, capped by
buying power, and skipped when the weekly risk budget is used up.

Signals are computed from the latest DAILY CLOSE in data/. Run it after the close for the next
day's plan. This is a rules-based plan, not personal financial advice.

Usage:
    python swing_scan.py --equity 558.21 --buying-power 12.83 --risk 0.015 \
        --holdings reports/my_holdings.csv [--pending XRP:24:16.00:14.95]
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
import swing_rules as sr  # noqa: E402

DIVIDEND_PAYERS = {"O", "MAIN", "ARCC", "VZ", "T", "MO", "PFE", "ABBV", "JNJ", "PG", "ENB", "EPD", "LTC",
                   "WHF", "KO", "PEP", "DUK", "SO", "NEE", "XOM", "CVX", "PM", "MCD", "AWK", "HYG", "VNQ",
                   "XLU", "XLP", "COPJ"}


def holding_plan(sym: str, qty: float, cost: float, equity: float, data_dir: Path,
                 current_stop: float | None = None) -> dict:
    """Exit plan for a held position. A stop only ever moves up: if the user's working stop is
    already above the chandelier level, keep theirs."""
    df = pd.read_parquet(data_dir / f"{sym}.parquet")
    c = df["Close"]
    atr = ind.atr(df["High"], df["Low"], c, 14)
    chand = c.rolling(22).max() - 3 * atr
    sma50 = ind.sma(c, 50)
    last, stop, s50 = float(c.iloc[-1]), float(chand.iloc[-1]), float(sma50.iloc[-1])
    keep = current_stop is not None and current_stop == current_stop and current_stop > stop
    if keep:
        stop = float(current_stop)
    risk = max(last - stop, 0) * qty
    if last < s50:
        action = "SELL at next open (closed below its 50-day average)"
    elif last <= stop:
        action = "SELL (at or below its protective stop)"
    else:
        action = (f"HOLD. Keep your sell-stop at ${stop:.2f} (never lower a stop)" if keep else
                  f"HOLD. Place a sell-stop at ${stop:.2f}") + f"; also sell if it closes below ${s50:.2f}"
    return {"symbol": sym, "qty": qty, "cost": cost, "last_close": round(last, 2),
            "pnl_pct": round((last / cost - 1) * 100, 2) if cost else None,
            "stop": round(stop, 2), "sma50": round(s50, 2), "risk_to_stop_$": round(risk, 2),
            "risk_pct_of_equity": round(risk / equity * 100, 2), "action": action}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data-dir", default="data")
    ap.add_argument("--equity", type=float, required=True)
    ap.add_argument("--buying-power", type=float, required=True)
    ap.add_argument("--risk", type=float, default=0.015)
    ap.add_argument("--weekly-cap", type=float, default=0.05)
    ap.add_argument("--holdings", default=None, help="CSV: symbol,quantity,cost_price[,stop] (stop = your working sell-stop; never lowered)")
    ap.add_argument("--pending", action="append", default=[],
                    help="open buy order as SYMBOL:QTY:LIMIT:STOP (counts against risk + cash)")
    ap.add_argument("--universe", default="all")
    ap.add_argument("--out", default="reports/SWING_PLAN.md")
    args = ap.parse_args(argv)
    data_dir = Path(args.data_dir)
    budget = args.weekly_cap * args.equity
    per_trade = args.risk * args.equity

    lines = []
    asof = pd.read_parquet(data_dir / "SPY.parquet")["Date"].max().date()
    lines += [f"# Swing plan from the {asof} close", "",
              f"Account ${args.equity:,.2f} | risk per trade {args.risk:.1%} = **${per_trade:.2f}** | "
              f"weekly risk cap {args.weekly_cap:.0%} = **${budget:.2f}** | buying power ${args.buying_power:,.2f}", ""]

    used = 0.0
    if args.holdings and Path(args.holdings).exists():
        h = pd.read_csv(args.holdings)
        plans = [holding_plan(r.symbol.upper(), float(r.quantity), float(r.cost_price), args.equity, data_dir,
                                   getattr(r, "stop", None))
                 for r in h.itertuples()]
        lines += ["## Your holdings", "", "| Symbol | Qty | Cost | Last | P/L | Stop | 50-day | $ at risk | % of acct | Action |",
                  "|---|---|---|---|---|---|---|---|---|---|"]
        for p in plans:
            used += p["risk_to_stop_$"]
            lines.append(f"| {p['symbol']} | {p['qty']:g} | ${p['cost']:.2f} | ${p['last_close']:.2f} | {p['pnl_pct']:+.1f}% | "
                         f"${p['stop']:.2f} | ${p['sma50']:.2f} | ${p['risk_to_stop_$']:.2f} | {p['risk_pct_of_equity']:.1f}% | {p['action']} |")
        lines.append("")

    for spec in args.pending:
        sym, qty, lim, stp = spec.split(":")
        qty, lim, stp = float(qty), float(lim), float(stp)
        risk = qty * (lim - stp)
        used += risk
        right = per_trade / (lim - stp) if lim > stp else 0
        lines += ["## Open order check", "",
                  f"- **{sym}** buy {qty:g} @ ${lim:.2f}, stop ${stp:.2f}: risk **${risk:.2f} ({risk / args.equity:.1%} of account)**, "
                  f"cash tied up ${qty * lim:,.2f}. "
                  + (f"Over your {args.risk:.1%} rule — size it to **{int(right)} shares** (risk ${int(right) * (lim - stp):.2f})."
                     if risk > per_trade * 1.001 else "Within your rule."), ""]

    lines += [f"Open risk (holdings to their stops + pending orders): **${used:.2f}** of the ${budget:.2f} weekly budget.", ""]

    frames = rs.load(data_dir, rs.UNIVERSES[args.universe])
    cands = []
    for t, df in frames.items():
        d = df.reset_index()
        f = sr.features(d)
        for s in sr.SETUPS:
            sig, score = sr.entry_signal(s, d, f)
            if bool(sig.iloc[-1]):
                last, atr = float(d["Close"].iloc[-1]), float(f["atr"].iloc[-1])
                stop = last - sr.SETUPS[s].atr_mult * atr
                cands.append({"symbol": t, "setup": s, "score": float(score.iloc[-1]), "close": last,
                              "stop": stop, "per_share_risk": last - stop})
    cands.sort(key=lambda x: -x["score"])
    lines += ["## New trade signals (fill at next open; re-check the stop from your actual fill)", ""]
    if not cands:
        lines += ["No setups fired at this close. Doing nothing is a valid trade.", ""]
    else:
        lines += ["| Symbol | Setup | Close | Stop | Shares for your risk | Cost | Risk $ | Dividend payer | Status |",
                  "|---|---|---|---|---|---|---|---|---|"]
        bp = args.buying_power
        for c in cands:
            sh = per_trade / c["per_share_risk"]
            cost = sh * c["close"]
            status = "OK"
            if cost > bp:
                sh = bp / c["close"] if bp > 0 else 0
                cost, status = sh * c["close"], "size capped by buying power" if bp >= 5 else "NO CASH: free up buying power"
            risk = sh * c["per_share_risk"]
            if used + risk > budget:
                status = "SKIP: weekly risk budget used up"
            elif status.startswith("OK") or status.startswith("size"):
                used += risk
                bp -= cost
            lines.append(f"| {c['symbol']} | {c['setup']} | ${c['close']:.2f} | ${c['stop']:.2f} | {sh:.3f} | ${cost:,.2f} | "
                         f"${risk:.2f} | {'yes' if c['symbol'] in DIVIDEND_PAYERS else ''} | {status} |")
        lines.append("")
    lines += ["Exits for trades opened from these signals: pullbacks sell at the next open after a close above the "
              "5-day average; breakouts sell after a close below the prior 10-day low; any trade sells after 15 trading "
              "days; the stop is always live.", "",
              "_Rules-based plan from backtested setups, not personal financial advice._"]
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text("\n".join(lines) + "\n")
    print("\n".join(lines))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
