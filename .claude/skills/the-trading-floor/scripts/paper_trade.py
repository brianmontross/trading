#!/usr/bin/env python3
"""Paper-trade the Closing Bell Board's signals forward in time (the book: 'demo first').

A forward test is the one test a backtest cannot give: every signal is logged BEFORE its outcome
is known, then marked to real prices as they arrive. Ledger: paper/ledger.csv (committed, so it
survives container restarts).

Strategies logged (same rules as the backtests):
  swing-pullback / swing-breakout  (swing_rules.py) enter at the next open; stop = entry - k x ATR
      (signal bar); exits: pullback -> a close > SMA(5); breakout -> a close < prior 10-day low;
      any -> after 15 bars. Rule/time exits are booked at that close (the backtests showed acting
      at the close or the next open gives about the same result).
  sd-demand  (run_sd.py) resting buy limit at the zone top for fresh zones within 5% of price;
      fills when Low <= limit at min(Open, limit); cancelled if it opens at/below the stop, closes
      below the stop first, or waits 20 bars. Stop 0.75 ATR under the zone, target 3R, 15-bar max.
Stops are checked before targets within a bar (conservative). Paper sizing: risk_pct of paper
equity at entry, no cash cap (the R-multiple is the honest score).

Usage (run after the close, once data/ has today's final bar):
    python paper_trade.py update      # mark open/pending trades to the new bars
    python paper_trade.py record      # log today's new signals (they start tomorrow)
    python paper_trade.py summary
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import indicators as ind  # noqa: E402
import run_sd  # noqa: E402
import run_swing as rs  # noqa: E402
import swing_rules as sr  # noqa: E402

LEDGER = Path("paper/ledger.csv")
COLS = ["id", "strategy", "ticker", "signal_date", "status", "limit", "stop", "target", "entry_date",
        "entry_price", "shares", "risk_dollars", "exit_date", "exit_price", "exit_reason", "r_multiple",
        "pnl", "last_date", "bars_held"]
START_EQUITY, RISK = 500.0, 0.015
MAX_HOLD, MAX_WAIT = 15, 20
TEXT = ["id", "strategy", "ticker", "signal_date", "status", "entry_date", "exit_date", "exit_reason", "last_date"]


def load_ledger() -> pd.DataFrame:
    if LEDGER.exists():
        led = pd.read_csv(LEDGER, dtype={c: object for c in TEXT})
    else:
        led = pd.DataFrame(columns=COLS)
    for c in COLS:
        if c not in TEXT:
            led[c] = pd.to_numeric(led[c], errors="coerce")
    return led.astype({c: object for c in TEXT})


def save(led: pd.DataFrame) -> None:
    LEDGER.parent.mkdir(parents=True, exist_ok=True)
    led[COLS].to_csv(LEDGER, index=False)


def equity(led: pd.DataFrame) -> float:
    closed = pd.to_numeric(led.loc[led.status == "closed", "pnl"], errors="coerce").fillna(0)
    return START_EQUITY + float(closed.sum())


def bars_for(ticker: str, data_dir: Path) -> pd.DataFrame:
    df = pd.read_parquet(data_dir / f"{ticker}.parquet")
    df["Date"] = pd.to_datetime(df["Date"])
    df["sma5"] = ind.sma(df["Close"], 5)
    df["lo10"] = df["Low"].shift(1).rolling(10).min()
    return df.reset_index(drop=True)


def close_trade(led, k, date, price, reason):
    r = led.loc[k]
    per = float(r.entry_price) - float(r["stop"])
    led.loc[k, ["exit_date", "exit_price", "exit_reason", "status"]] = [date, round(price, 4), reason, "closed"]
    led.loc[k, "r_multiple"] = round((price - float(r.entry_price)) / per, 2) if per > 0 else np.nan
    led.loc[k, "pnl"] = round((price - float(r.entry_price)) * float(r.shares), 2)


def update(led: pd.DataFrame, data_dir: Path) -> pd.DataFrame:
    for k in led.index[led.status.isin(["pending", "open"])]:
        r = led.loc[k]
        df = bars_for(r.ticker, data_dir)
        start = pd.Timestamp(r.last_date if isinstance(r.last_date, str) and r.last_date else r.signal_date)
        new = df[df.Date > start]
        for _, b in new.iterrows():
            d = b.Date.date().isoformat()
            r = led.loc[k]
            if r.status == "pending":
                waited = int((df.Date > pd.Timestamp(r.signal_date)).sum() - (df.Date > b.Date).sum())
                if r.strategy.startswith("swing"):
                    entry = float(b.Open)
                else:
                    if b.Open <= float(r["stop"]) or waited > MAX_WAIT:
                        led.loc[k, ["status", "exit_reason", "last_date"]] = ["cancelled", "gapped/expired", d]
                        break
                    if b.Low > float(r["limit"]):
                        if b.Close < float(r["stop"]):
                            led.loc[k, ["status", "exit_reason", "last_date"]] = ["cancelled", "closed below stop", d]
                            break
                        led.loc[k, "last_date"] = d
                        continue
                    entry = min(float(b.Open), float(r["limit"]))
                if r.strategy.startswith("swing"):
                    stop = entry - float(r["limit"])  # 'limit' holds k x ATR for swing trades
                else:
                    stop = float(r["stop"])
                    led.loc[k, "target"] = round(entry + 3 * (entry - stop), 4)
                eq = equity(led)
                sh = RISK * eq / (entry - stop) if entry > stop else 0
                led.loc[k, ["status", "entry_date", "entry_price", "stop", "shares", "risk_dollars", "bars_held"]] = [
                    "open", d, round(entry, 4), round(stop, 4), round(sh, 4), round(sh * (entry - stop), 2), 0]
                r = led.loc[k]
            # open position: stop, then target, then rule exits
            if b.Low <= float(r["stop"]):
                close_trade(led, k, d, min(float(r["stop"]), float(b.Open)) if d != r.entry_date else float(r["stop"]), "stop")
            elif isinstance(r.target, (int, float)) and not np.isnan(r.target) and b.High >= float(r.target) and d != r.entry_date:
                close_trade(led, k, d, max(float(r.target), float(b.Open)), "target")
            else:
                held = int(r.bars_held) + 1
                led.loc[k, "bars_held"] = held
                exit_now = (r.strategy == "swing-pullback" and b.Close > b.sma5) or \
                           (r.strategy == "swing-breakout" and b.Close < b.lo10)
                if held >= MAX_HOLD or exit_now:
                    # rule exits are acted on at the next open; approximate with this close for time exits
                    close_trade(led, k, d, float(b.Close), "time" if held >= MAX_HOLD else "signal (at close)")
            led.loc[k, "last_date"] = d
            if led.loc[k, "status"] == "closed":
                break
    return led


def record(led: pd.DataFrame, data_dir: Path) -> pd.DataFrame:
    frames = rs.load(data_dir, rs.UNIVERSES["all"])
    asof = max(df.index[-1] for df in frames.values()).date().isoformat()
    active = set(zip(led.loc[led.status.isin(["pending", "open"]), "strategy"],
                     led.loc[led.status.isin(["pending", "open"]), "ticker"]))
    rows = []
    for t, df in frames.items():
        if df.index[-1].date().isoformat() != asof:
            continue
        d = df.reset_index()
        f = sr.features(d)
        for s, setup in sr.SETUPS.items():
            sig, _ = sr.entry_signal(s, d, f)
            if bool(sig.iloc[-1]) and (f"swing-{s}", t) not in active:
                rows.append({"strategy": f"swing-{s}", "ticker": t, "limit": round(setup.atr_mult * float(f["atr"].iloc[-1]), 4),
                             "stop": np.nan, "target": np.nan})
    zones = run_sd.scan(frames, START_EQUITY, RISK)
    if len(zones):
        zones = zones[(zones.pct_above_zone >= 0) & (zones.pct_above_zone <= 5)].drop_duplicates("ticker")
        for z in zones.itertuples():
            if ("sd-demand", z.ticker) not in active:
                rows.append({"strategy": "sd-demand", "ticker": z.ticker, "limit": z.buy_limit, "stop": z.stop,
                             "target": z.target_3R})
    n0 = len(led)
    for i, r in enumerate(rows):
        r.update({"id": f"{asof}-{n0 + i + 1:04d}", "signal_date": asof, "status": "pending", "last_date": asof})
    if rows:
        led = pd.concat([led, pd.DataFrame(rows)], ignore_index=True)
    print(f"Recorded {len(rows)} new paper signals from the {asof} close")
    return led


def summary(led: pd.DataFrame) -> dict:
    closed = led[led.status == "closed"]
    r = pd.to_numeric(closed.r_multiple, errors="coerce")
    out = {"since": led.signal_date.min() if len(led) else None, "equity": round(equity(led), 2),
           "closed": int(len(closed)), "open": int((led.status == "open").sum()),
           "pending": int((led.status == "pending").sum()),
           "win_rate_pct": round(float((r > 0).mean() * 100), 1) if len(r) else None,
           "avg_r": round(float(r.mean()), 2) if len(r) else None, "total_r": round(float(r.sum()), 2) if len(r) else 0.0}
    by = closed.assign(r=r).groupby("strategy").r.agg(["count", "mean", "sum"]).round(2) if len(closed) else None
    out["by_strategy"] = by.to_dict("index") if by is not None else {}
    return out


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cmd", choices=["update", "record", "summary"])
    ap.add_argument("--data-dir", default="data")
    args = ap.parse_args(argv)
    led = load_ledger()
    if args.cmd == "update":
        led = update(led, Path(args.data_dir))
        save(led)
    elif args.cmd == "record":
        led = record(led, Path(args.data_dir))
        save(led)
    print(summary(led))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
