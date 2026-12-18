#!/usr/bin/env python3
"""Build the daily "closing bell" board: one phone-friendly HTML page with everything to act on.

Sections
  1. Do this: sells first, then buys, sized to the account's risk rule.
  2. Your holdings: stop, 50-day exit line, dollars at risk.
  3. Buy candidates: the swing system's setups (swing_rules.py), each cross-checked against the
     other end-of-day evidence (overnight_study.py found "closed near the day's low" and "3 down
     days" lean positive for the next morning in both test periods), trend, relative volume and
     any of the 50 ideas trading that ticker.
  4. Close to triggering: names one step from a setup, to watch tomorrow.
  5. Breaking down: universe names that closed below their 50-day on heavy volume (avoid / sell if held).
  6. Market backdrop: the best-tested of the 50 ideas (95% CI above 0) and what they say now.

Prices come from data/ (the latest bar may be an in-progress bar when run before the close:
pass --provisional). Rules-based research, not personal financial advice.

Usage:
    python daily_board.py --equity 558.21 --buying-power 12.83 --holdings reports/my_holdings.csv \
        [--pending XRP:24:16.00:14.95] [--provisional] [--out reports/board.html]
"""
from __future__ import annotations

import argparse
import ast
import html
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import indicators as ind  # noqa: E402
import run_ideas as ri  # noqa: E402
import run_sd  # noqa: E402
import run_swing as rs  # noqa: E402
import signals_today as st  # noqa: E402
import swing_rules as sr  # noqa: E402
from swing_scan import DIVIDEND_PAYERS, holding_plan  # noqa: E402

E = html.escape


OHLC = ["Date", "Open", "High", "Low", "Close"]


def fmt_px(p: float) -> str:
    return f"{p:,.0f}" if p >= 1000 else f"{p:.2f}" if p >= 1 else f"{p:.3f}"


def ohlc_upto(sym: str, data_dir: Path, n: int = 60, asof=None) -> pd.DataFrame | None:
    """Last n daily bars of a ticker, never past the board's as-of date (causal)."""
    p = data_dir / f"{sym}.parquet"
    if not p.exists():
        return None
    df = pd.read_parquet(p, columns=OHLC)
    df["Date"] = pd.to_datetime(df["Date"])
    cut = asof or ASOF
    if cut is not None:
        df = df[df["Date"] <= pd.Timestamp(cut)]
    return df.tail(n).reset_index(drop=True) if len(df) else None


def candles(df: pd.DataFrame | None, lines=(), zone=None, marks=(), vline=None, label: str = "",
            w: int = 340, h: int = 132) -> str:
    """Compact inline-SVG daily candlestick chart.

    lines: (price, text, kind) with kind in st (stop) / en (entry, limit, cost) / tg (target) / ma (average)
    zone:  (low, high, first_date) shaded band from first_date to the right edge
    marks: (date, price, kind) with kind in in / win / loss  (entry / exit triangles)
    vline: date of a dotted vertical marker (a signal day)
    Colors come from the page's CSS tokens, so the chart follows light and dark mode.
    """
    if df is None or len(df) < 2:
        return ""
    df = df.reset_index(drop=True)
    o, hi, lo, c = (df[k].to_numpy(float) for k in ("Open", "High", "Low", "Close"))
    dates = pd.to_datetime(df["Date"])
    G, T, B = 74, 6, 16  # right label gutter, top pad, bottom date strip
    pw, ph = w - G - 4, h - T - B
    lines = [(float(p), t, k) for p, t, k in lines if p is not None and p == p and p > 0]
    extra = [p for p, _, _ in lines] + ([zone[0], zone[1]] if zone else []) + [p for _, p, _ in marks if p == p]
    ymin, ymax = min([lo.min(), *extra]), max([hi.max(), *extra])
    pad = (ymax - ymin) * 0.05 or ymax * 0.01 or 1.0
    ymin, ymax = ymin - pad, ymax + pad
    Y = lambda v: T + (ymax - v) / (ymax - ymin) * ph  # noqa: E731
    n = len(df)
    step = pw / n
    X = lambda i: 2 + step * (i + 0.5)  # noqa: E731
    bw = max(1.0, step * 0.62)

    def xi(d) -> int | None:
        d = pd.Timestamp(d)
        k = int(dates.searchsorted(d))
        return k if k < n else None

    parts = [f'<line class="ax" x1="2" x2="{2 + pw:.1f}" y1="{T + ph:.1f}" y2="{T + ph:.1f}"/>']
    if zone:
        k = xi(zone[2]) if zone[2] is not None else 0
        x0 = 2 if k is None or k == 0 else X(k) - step / 2
        parts.append(f'<rect class="zn" x="{x0:.1f}" y="{Y(zone[1]):.1f}" width="{2 + pw - x0:.1f}" '
                     f'height="{max(Y(zone[0]) - Y(zone[1]), 1.5):.1f}"/>')
    if vline is not None and (k := xi(vline)) is not None:
        parts.append(f'<line class="vl" x1="{X(k):.1f}" x2="{X(k):.1f}" y1="{T}" y2="{T + ph:.1f}"/>')
    wick = {"u": [], "d": []}
    body = {"u": [], "d": []}
    for i in range(n):
        s = "u" if c[i] >= o[i] else "d"
        x = X(i)
        wick[s].append(f"M{x:.1f} {Y(hi[i]):.1f}V{Y(lo[i]):.1f}")
        top, bot = Y(max(o[i], c[i])), Y(min(o[i], c[i]))
        body[s].append(f"M{x - bw / 2:.1f} {top:.1f}h{bw:.1f}v{max(bot - top, 0.8):.1f}h{-bw:.1f}z")
    for s in ("u", "d"):
        if wick[s]:
            parts.append(f'<path class="w{s}" d="{"".join(wick[s])}"/><path class="b{s}" d="{"".join(body[s])}"/>')
    # Horizontal level lines + right-gutter labels (nudged apart so they never overlap).
    labs = [(Y(p), f"{t} {fmt_px(p)}", k) for p, t, k in lines]
    for y, _, k in labs:
        parts.append(f'<line class="{k}" x1="2" x2="{2 + pw:.1f}" y1="{y:.1f}" y2="{y:.1f}"/>')
    labs.append((Y(c[-1]), f"Last {fmt_px(c[-1])}", "lc"))
    labs.sort(key=lambda r: r[0])
    ys = [r[0] for r in labs]
    gap, lo_y, hi_y = 11.0, T + 4, T + ph - 1
    for i in range(len(ys)):
        ys[i] = max(ys[i], lo_y if i == 0 else ys[i - 1] + gap)
    for i in range(len(ys) - 1, -1, -1):
        ys[i] = min(ys[i], hi_y if i == len(ys) - 1 else ys[i + 1] - gap)
    for (y0, t, k), y in zip(labs, ys):
        parts.append(f'<text class="t-{k}" x="{w - G + 2}" y="{y + 3.5:.1f}">{E(t)}</text>')
    for d, p, k in marks:
        if (i := xi(d)) is None or p != p:
            continue
        x, y = X(i), Y(p)
        tri = (f"M{x:.1f} {y:.1f}l-5 9h10z" if k == "in" else f"M{x:.1f} {y:.1f}l-5 -9h10z")
        parts.append(f'<path class="mk-{k}" d="{tri}"/>')
    d0, d1 = dates.iloc[0], dates.iloc[-1]
    parts.append(f'<text x="2" y="{h - 3}">{d0:%b %-d}</text>'
                 f'<text x="{2 + pw:.1f}" y="{h - 3}" text-anchor="end">{d1:%b %-d}</text>')
    aria = f"{label} daily candles {d0:%b %-d} to {d1:%b %-d}" + "".join(f", {t} {fmt_px(p)}" for p, t, _ in lines)
    return (f'<svg class="cc" viewBox="0 0 {w} {h}" role="img" aria-label="{E(aria)}">'
            + "".join(parts) + "</svg>")


def equity_chart(led: pd.DataFrame, start: float, w: int = 340, h: int = 110) -> str:
    """Step chart of paper equity after each closed trade (flat line + note before the first exit)."""
    closed = led[led.status == "closed"].sort_values("exit_date")
    pnl = pd.to_numeric(closed["pnl"], errors="coerce").fillna(0).to_numpy(float)
    eq = np.concatenate([[start], start + np.cumsum(pnl)])
    G, T, B = 74, 8, 16
    pw, ph = w - G - 4, h - T - B
    lo, hi = float(eq.min()), float(eq.max())
    pad = max((hi - lo) * 0.1, start * 0.01)
    lo, hi = lo - pad, hi + pad
    Y = lambda v: T + (hi - v) / (hi - lo) * ph  # noqa: E731
    n = len(eq)
    X = lambda i: 2 + pw * i / n  # noqa: E731  (each level gets a run; the last one reaches the edge)
    base = f'<line class="ma" x1="2" x2="{2 + pw}" y1="{Y(start):.1f}" y2="{Y(start):.1f}"/>'
    if n == 1:
        path = f"M2 {Y(start):.1f}H{2 + pw}"
        note = f'<text x="{2 + pw / 2:.0f}" y="{Y(start) - 8:.1f}" text-anchor="middle">No closed trades yet</text>'
        right, end_cls = "", "lc"
    else:
        path = f"M{X(0):.1f} {Y(eq[0]):.1f}" + "".join(f"H{X(i):.1f}V{Y(eq[i]):.1f}" for i in range(1, n)) + f"H{2 + pw}"
        note = ""
        right = f'<text x="{2 + pw:.1f}" y="{h - 3}" text-anchor="end">{E(str(closed.exit_date.iloc[-1]))}</text>'
        end_cls = "tg" if eq[-1] >= start else "st"
    yl = [Y(start), Y(eq[-1])]
    if n > 1 and abs(yl[0] - yl[1]) < 11:
        yl[1] = yl[0] + (11 if yl[1] >= yl[0] else -11)
    labs = f'<text class="t-ma" x="{w - G + 2}" y="{yl[0] + 3.5:.1f}">Start ${start:,.0f}</text>'
    if n > 1:
        labs += f'<text class="t-{end_cls}" x="{w - G + 2}" y="{yl[1] + 3.5:.1f}">Now ${eq[-1]:,.2f}</text>'
    x_left = f'<text x="2" y="{h - 3}">start</text>'
    x_mid = f'<text x="{2 + pw / 2:.0f}" y="{h - 3}" text-anchor="middle">{n - 1} closed</text>'
    return (f'<svg class="cc eq" viewBox="0 0 {w} {h}" role="img" aria-label="Paper equity after each closed trade: '
            f'{n - 1} closed, now ${eq[-1]:,.2f}">{base}<path class="eqp" d="{path}"/>{note}{labs}{x_left}{x_mid}{right}</svg>')


def analyze(t: str, df: pd.DataFrame, ideas_by_ticker: dict[str, list[str]]) -> dict:
    d = df.reset_index(drop=True)
    f = sr.features(d)
    c = d["Close"]
    last = float(c.iloc[-1])
    ibs = float(ind.internal_bar_strength(d).iloc[-1])
    r1 = c.pct_change()
    down3 = bool((r1.iloc[-3:] < 0).all())
    info = {
        "ticker": t, "close": last, "atr": float(f["atr"].iloc[-1]),
        "rsi2": float(f["rsi2"].iloc[-1]), "ibs": ibs, "down3": down3,
        "relvol": float(f["relvol"].iloc[-1]), "sma50": float(f["sma50"].iloc[-1]),
        "sma200": float(f["sma200"].iloc[-1]), "hi20c": float(f["hi20c"].iloc[-1]),
        "chg1": float(r1.iloc[-1] * 100), "ohlc": df.reset_index()[OHLC].iloc[-60:],
        "avg_vol50": float(d["Volume"].iloc[-50:].mean()),
        "ideas": ideas_by_ticker.get(t, []), "setups": [],
    }
    for s in sr.SETUPS:
        sig, score = sr.entry_signal(s, d, f)
        if bool(sig.iloc[-1]):
            info["setups"].append((s, float(score.iloc[-1])))
    info["uptrend"] = last > info["sma50"] > info["sma200"] if not np.isnan(info["sma200"]) else False
    # Near-triggers (one step away): pullback needs RSI(2) < 10; breakout needs a close above hi20c on volume.
    near = []
    if last > info["sma200"] and last > info["sma50"] and 10 <= info["rsi2"] < 25:
        near.append(f"RSI(2) {info['rsi2']:.0f}: one more down day could trigger a pullback buy")
    if info["uptrend"] and 0 < (info["hi20c"] - last) / last < 0.015:
        near.append(f"{(info['hi20c'] / last - 1) * 100:.1f}% below its 20-day closing high: a breakout on volume would trigger")
    info["near"] = near
    info["breakdown"] = (last < info["sma50"]) and (c.iloc[-2] >= f["sma50"].iloc[-2]) and info["relvol"] > 1.5
    return info


FUND: dict = {}
ASOF = None
INFOS: dict = {}


def fund_chips(sym: str) -> list[tuple[str, str]]:
    """Book scan metrics from data/fundamentals.json (webull_fundamentals.py)."""
    f = FUND.get(sym)
    if not f:
        return []
    chips = []
    if f.get("yield_pct", 0) >= 2.5:
        chips.append(("good", f"Dividend {f['yield_pct']:.1f}% (book scan: > 2.5%)"))
    if f.get("pe"):
        chips.append(("info" if 0 < f["pe"] <= 25 else "warn", f"P/E {f['pe']:.0f}" if f["pe"] > 0 else "Negative earnings"))
    if f.get("pb"):
        chips.append(("info", f"P/B {f['pb']:.1f}"))
    if f.get("next_earnings") and ASOF:
        days = (pd.Timestamp(f["next_earnings"]) - pd.Timestamp(ASOF)).days
        if -1 <= days <= 21:
            est = " (estimated)" if f.get("next_earnings_estimated") else ""
            chips.append(("warn", f"Earnings ~{f['next_earnings']}{est}: inside a 3-week hold"))
    if f.get("analyst_change"):
        chips.append(("good" if f["analyst_change"] > 0 else "warn",
                      f"Analysts {'upgraded' if f['analyst_change'] > 0 else 'downgraded'} since last run"))
    elif f.get("analyst_score") is not None:
        chips.append(("info", f"Analyst score {f['analyst_score']:+.1f} of 2 ({f.get('analysts', 0)} analysts)"))
    return chips


def evidence_chips(a: dict) -> list[tuple[str, str]]:
    chips = []
    if a["uptrend"]:
        chips.append(("good", "Uptrend (50 > 200-day)"))
    if a["ibs"] < 0.2:
        chips.append(("good", "Closed near day's low (tested: better next morning)"))
    if a["down3"]:
        chips.append(("good", "3 down days (tested: better next morning)"))
    if a["relvol"] >= 1.5:
        chips.append(("info", f"Volume {a['relvol']:.1f}x normal"))
    if a["rsi2"] > 90:
        chips.append(("warn", "Short-term overbought"))
    if a["ticker"] in DIVIDEND_PAYERS:
        chips.append(("info", "Dividend payer"))
    if a.get("avg_vol50", 1e9) < 1e6:
        chips.append(("warn", f"Thin: {a['avg_vol50'] / 1e3:,.0f}K shares/day (book: >= 1M)"))
    for name in a["ideas"]:
        chips.append(("good", f"Idea '{name}' is long"))
    chips += [c for c in fund_chips(a["ticker"]) if not c[1].startswith("Dividend payer")]
    return chips


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data-dir", default="data")
    ap.add_argument("--equity", type=float, required=True)
    ap.add_argument("--buying-power", type=float, required=True)
    ap.add_argument("--risk", type=float, default=0.015)
    ap.add_argument("--weekly-cap", type=float, default=0.05)
    ap.add_argument("--week-realized-loss", type=float, default=0.0, help="realized losses so far this week ($, positive)")
    ap.add_argument("--holdings", default="reports/my_holdings.csv")
    ap.add_argument("--pending", action="append", default=[])
    ap.add_argument("--provisional", action="store_true", help="latest bar is intraday (run before the close)")
    ap.add_argument("--out", default="reports/board.html")
    args = ap.parse_args(argv)
    data_dir = Path(args.data_dir)
    per_trade = args.risk * args.equity
    budget = args.weekly_cap * args.equity

    # 50-idea backdrop: strong-evidence ideas and what they say now.
    summ = pd.read_csv("results/ideas_summary.csv").set_index("num") if Path("results/ideas_summary.csv").exists() else pd.DataFrame()
    backdrop, ideas_by_ticker = [], {}
    for idea in ri.IDEAS:
        if idea.num not in summ.index:
            continue
        r = summ.loc[idea.num]
        ci = ast.literal_eval(r["oos_sharpe_ci95"]) if isinstance(r["oos_sharpe_ci95"], str) else [np.nan, np.nan]
        try:
            sig, _ = (st.basket_signal if idea.kind == "xsec" else st.single_signal)(idea, data_dir)
        except FileNotFoundError:
            continue
        if ci[0] > 0:
            backdrop.append((idea.name, sig, float(r["oos_sharpe"])))
        if idea.kind == "single" and sig.startswith("LONG") and float(r["oos_sharpe"]) > 0.3:
            ideas_by_ticker.setdefault(idea.ticker, []).append(idea.name)

    global FUND, ASOF
    fpath = data_dir / "fundamentals.json"
    FUND = json.loads(fpath.read_text()) if fpath.exists() else {}
    frames = rs.load(data_dir, rs.UNIVERSES["all"])
    ASOF = max(pd.Timestamp(df.index[-1]) for df in frames.values()).date()
    infos = {t: analyze(t, df, ideas_by_ticker) for t, df in frames.items() if len(df) > 60}
    global INFOS
    INFOS = infos
    asof = max(pd.Timestamp(df.index[-1]) for df in frames.values()).date()

    # Holdings + pending orders.
    holds, used = [], args.week_realized_loss
    if Path(args.holdings).exists():
        for r in pd.read_csv(args.holdings).itertuples():
            try:
                p = holding_plan(r.symbol.upper(), float(r.quantity), float(r.cost_price), args.equity, data_dir,
                                  getattr(r, "stop", None))
                p["ohlc"] = ohlc_upto(p["symbol"], data_dir)
                holds.append(p)
                used += p["risk_to_stop_$"]
            except FileNotFoundError:
                holds.append({"symbol": r.symbol, "action": "No price data", "missing": True})
    pend = []
    for spec in args.pending:
        sym, qty, lim, stp = spec.split(":")
        qty, lim, stp = float(qty), float(lim), float(stp)
        risk = qty * (lim - stp)
        used += risk
        pend.append({"sym": sym, "qty": qty, "lim": lim, "stp": stp, "risk": risk, "ohlc": ohlc_upto(sym, data_dir),
                     "right": int(per_trade / (lim - stp)) if lim > stp else 0})

    # Buy candidates (ranked like the backtest), sized with the remaining budget and buying power.
    cands = []
    for t, a in infos.items():
        for s, score in a["setups"]:
            cands.append((score, s, a))
    cands.sort(key=lambda x: -x[0])
    bp, buys = args.buying_power, []
    held = {h["symbol"] for h in holds}
    for score, s, a in cands:
        if a["ticker"] in held:
            continue
        stop = a["close"] - sr.SETUPS[s].atr_mult * a["atr"]
        per_sh = a["close"] - stop
        sh = per_trade / per_sh
        cost = sh * a["close"]
        note = ""
        if cost > bp:
            sh = max(bp, 0) / a["close"]
            cost = sh * a["close"]
            note = "Sized down to your buying power." if cost >= 5 else "No buying power left for this one."
        risk = sh * per_sh
        if cost < 5:
            status = "blocked"
        elif used + risk > budget:
            status, note = "blocked", "Weekly risk budget is used up."
        else:
            status = "ok"
            used += risk
            bp -= cost
        buys.append({"a": a, "setup": s, "stop": stop, "shares": sh, "cost": cost, "risk": risk,
                     "status": status, "note": note})

    near = [a for a in infos.values() if a["near"] and not a["setups"]]
    near.sort(key=lambda a: (len(evidence_chips(a)), -a["rsi2"]), reverse=True)
    breakdowns = [a for a in infos.values() if a["breakdown"]]

    # Supply & demand: fresh demand zones within 5% below price -> resting buy limits.
    zones = run_sd.scan(frames, args.equity, args.risk)
    sd = []
    if len(zones):
        zones = zones[(zones.pct_above_zone >= 0) & (zones.pct_above_zone <= 5)].drop_duplicates("ticker")
        for z in zones.to_dict("records"):
            if z["ticker"] in held:
                continue
            # Resting limits count against the same cash and weekly risk budget as the swing buys
            # (if they all filled at once, the account would otherwise be over-committed).
            cost = z["shares"] * z["buy_limit"]
            if cost > bp:
                z["shares"] = max(bp, 0) / z["buy_limit"]
                z["note"] = "Sized down to your buying power."
            z["cost"] = z["shares"] * z["buy_limit"]
            z["risk"] = z["shares"] * (z["buy_limit"] - z["stop"])
            if z["cost"] < 5:
                z["status"], z["note"] = "blocked", "Needs buying power: skip unless you free up cash."
            elif used + z["risk"] > budget:
                z["status"], z["note"] = "blocked", "Weekly risk budget is used up: don't place this one this week."
            else:
                z["status"] = "ok"
                used += z["risk"]
                bp -= z["cost"]
            z["ohlc"] = infos[z["ticker"]]["ohlc"] if z["ticker"] in infos else None
            z["zone"] = None
            zz = run_sd.find_zones(frames[z["ticker"]].reset_index())  # re-find the zone for its band
            if not zz.empty:
                m = zz[np.isclose(zz.proximal.round(2), z["buy_limit"])]
                if len(m):
                    r = m.iloc[-1]
                    z["zone"] = (float(r.distal), float(r.proximal), frames[z["ticker"]].index[int(r.created)])
            sd.append(z)

    page = render(args, asof, holds, pend, buys, near[:12], breakdowns, backdrop, used, budget, per_trade, sd)
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(page)
    print(f"Wrote {args.out}: {len(buys)} buy signals, {len(near)} near-triggers, {len(breakdowns)} breakdowns, "
          f"{len(holds)} holdings; open risk ${used:.2f} of ${budget:.2f}")
    return 0


# --------------------------------------------------------------------------------------
# HTML
# --------------------------------------------------------------------------------------

CSS = """
:root{--bg:#f4f5f7;--surface:#ffffff;--ink:#141820;--muted:#5d6675;--line:#e1e4ea;--accent:#1d5fc2;
--up:#12744f;--up-bg:#e3f4ec;--down:#b3262e;--down-bg:#fbe7e8;--warn:#8a5a00;--warn-bg:#fdf1d6;
--info:#34518f;--info-bg:#e8eefb;--chip:#eef0f4;
--sans:'IBM Plex Sans',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
--mono:'IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){color-scheme:dark;--bg:#0e1116;--surface:#161a21;
--ink:#e7eaef;--muted:#98a1ad;--line:#262c36;--accent:#74a7ff;--up:#48c795;--up-bg:#12261e;--down:#f2767d;
--down-bg:#2c1518;--warn:#e2b44b;--warn-bg:#2a2210;--info:#9bb6ef;--info-bg:#18203a;--chip:#1f242d}}
:root[data-theme="dark"]{color-scheme:dark;--bg:#0e1116;--surface:#161a21;--ink:#e7eaef;--muted:#98a1ad;
--line:#262c36;--accent:#74a7ff;--up:#48c795;--up-bg:#12261e;--down:#f2767d;--down-bg:#2c1518;--warn:#e2b44b;
--warn-bg:#2a2210;--info:#9bb6ef;--info-bg:#18203a;--chip:#1f242d}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 var(--sans);padding-inline:16px;padding-block:20px 48px}
.wrap{max-width:880px;margin:0 auto;display:grid;gap:22px}
header{display:grid;gap:6px}
h1{font-size:24px;line-height:1.2;margin:0;text-wrap:balance;letter-spacing:-.01em}
h2{font-size:13px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);margin:0 0 10px;font-weight:600}
.sub{color:var(--muted);font-size:14px}
.num{font-family:var(--mono);font-variant-numeric:tabular-nums}
.pill{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;padding:3px 10px;border-radius:999px}
.pill.prov{background:var(--warn-bg);color:var(--warn)}.pill.final{background:var(--up-bg);color:var(--up)}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.kpi{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:10px 12px}
.kpi .l{font-size:12px;color:var(--muted)}.kpi .v{font-size:18px;font-weight:600}
.meter{height:6px;background:var(--chip);border-radius:3px;margin-top:6px;overflow:hidden}
.meter i{display:block;height:100%;background:var(--accent)}.meter i.over{background:var(--down)}
.todo{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:4px 14px}
.todo li{padding:9px 0;border-bottom:1px solid var(--line);list-style:none}.todo li:last-child{border-bottom:0}
.todo ul{margin:0;padding:0}
.tag{font-size:11px;font-weight:700;letter-spacing:.06em;padding:2px 7px;border-radius:5px;margin-right:8px}
.tag.sell{background:var(--down-bg);color:var(--down)}.tag.buy{background:var(--up-bg);color:var(--up)}
.tag.fix{background:var(--warn-bg);color:var(--warn)}.tag.hold{background:var(--chip);color:var(--muted)}
.cards{display:grid;gap:10px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:12px 14px;display:grid;gap:8px}
.card.sell{border-left:3px solid var(--down)}.card.buy{border-left:3px solid var(--up)}
.row{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:8px}
.tk{font-weight:700;font-size:17px}.muted{color:var(--muted)}
.grid4{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:6px 14px;font-size:13px}
.grid4 b{display:block;font-size:15px}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.chip{font-size:12px;padding:2px 8px;border-radius:999px;background:var(--chip);color:var(--muted)}
.chip.good{background:var(--up-bg);color:var(--up)}.chip.warn{background:var(--warn-bg);color:var(--warn)}
.chip.info{background:var(--info-bg);color:var(--info)}
.cc{display:block;width:100%;max-width:520px;height:auto;overflow:visible}
.cc text{font:500 10px var(--mono);fill:var(--muted)}
.cc .ax{stroke:var(--line)}.cc .vl{stroke:var(--muted);stroke-dasharray:1 3}
.cc .wu{stroke:var(--up)}.cc .wd{stroke:var(--down)}.cc .bu{fill:var(--up)}.cc .bd{fill:var(--down)}
.cc .zn{fill:var(--accent);opacity:.16}
.cc .st{stroke:var(--down);stroke-width:1.3;stroke-dasharray:5 3}.cc .en{stroke:var(--accent);stroke-width:1.3}
.cc .tg{stroke:var(--up);stroke-width:1.3;stroke-dasharray:2 3}.cc .ma{stroke:var(--muted);stroke-dasharray:1 3}
.cc .t-st{fill:var(--down);font-weight:600}.cc .t-en{fill:var(--accent);font-weight:600}
.cc .t-tg{fill:var(--up);font-weight:600}.cc .t-lc{fill:var(--ink);font-weight:600}
.cc .mk-in{fill:var(--accent);stroke:var(--surface);stroke-width:1}.cc .mk-win{fill:var(--up);stroke:var(--surface);stroke-width:1}
.cc .mk-loss{fill:var(--down);stroke:var(--surface);stroke-width:1}
.cc .eqp{fill:none;stroke:var(--accent);stroke-width:2}.cc.eq{max-width:420px}.eqcard{margin-top:10px}
.minis{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:10px}
.minis .card{gap:4px}
.empty{color:var(--muted);background:var(--surface);border:1px dashed var(--line);border-radius:10px;padding:14px}
table{border-collapse:collapse;width:100%;font-size:14px}
td,th{padding:7px 8px;border-bottom:1px solid var(--line);text-align:left}th{font-size:12px;color:var(--muted);font-weight:600}
.tbl{overflow-x:auto;background:var(--surface);border:1px solid var(--line);border-radius:10px}
footer{color:var(--muted);font-size:13px;display:grid;gap:6px}
a{color:var(--accent)}
"""


def money(x: float) -> str:
    return f"${x:,.2f}"


def paper_trade_chart(r, data_dir: Path, asof) -> str:
    """Mini candle chart for one paper trade: signal day, entry/exit triangles, stop (and limit/target)."""
    df = ohlc_upto(r.ticker, data_dir, n=100000, asof=asof)
    if df is None:
        return ""
    sig = pd.Timestamp(r.signal_date)
    i0 = max(int(df.Date.searchsorted(sig)) - 25, 0)
    i1 = int(df.Date.searchsorted(pd.Timestamp(r.exit_date), side="right")) + 3 if r.status == "closed" else len(df)
    df = df.iloc[i0:min(i1, len(df))].tail(50)
    lines = [(r.stop, "Stop", "st")]
    if r.status == "pending" and r.strategy == "sd-demand":
        lines.append((r.limit, "Limit", "en"))
    elif r.entry_price == r.entry_price:
        lines.append((r.entry_price, "Entry", "en"))
    lines.append((r.target, "Target", "tg"))
    marks = []
    if isinstance(r.entry_date, str) and r.entry_date:
        marks.append((r.entry_date, r.entry_price, "in"))
    if r.status == "closed":
        marks.append((r.exit_date, r.exit_price, "win" if (r.pnl or 0) >= 0 else "loss"))
    return candles(df, lines, marks=marks, vline=sig, label=f"{r.ticker} paper trade")


def paper_section(data_dir: Path, asof=None) -> str:
    """Forward test: every board signal logged as a pretend trade (paper_trade.py)."""
    import paper_trade as pt
    if not pt.LEDGER.exists():
        return ""
    led = pt.load_ledger()
    sm = pt.summary(led)
    since = sm["since"] or "-"
    kp = [("Paper equity", money(sm["equity"])), ("Closed", str(sm["closed"])),
          ("Win rate", f"{sm['win_rate_pct']:.0f}%" if sm["win_rate_pct"] is not None else "-"),
          ("Avg R / total R", f"{sm['avg_r']:+.2f} / {sm['total_r']:+.2f}" if sm["avg_r"] is not None else "-"),
          ("Open / waiting", f"{sm['open']} / {sm['pending']}")]
    kp_html = "".join(f'<div class="kpi"><div class="l">{E(a)}</div><div class="v num">{E(b)}</div></div>' for a, b in kp)
    rows = []
    for r in led[led.status.isin(["open", "pending"])].itertuples():
        last = np.nan
        try:
            last = float(pd.read_parquet(data_dir / f"{r.ticker}.parquet")["Close"].iloc[-1])
        except Exception:  # noqa: BLE001 - a missing file just leaves the mark blank
            pass
        if r.status == "open":
            per = r.entry_price - r.stop
            now_r = f"{(last - r.entry_price) / per:+.2f}R" if per > 0 and last == last else "-"
            what = f"in at {money(r.entry_price)} ({r.entry_date}), stop {money(r.stop)}" + \
                   (f", target {money(r.target)}" if r.target == r.target else "")
        else:
            now_r = "-"
            what = (f"buy limit {money(r.limit)}, stop {money(r.stop)}" if r.strategy == "sd-demand"
                    else "buys at the next open")
        rows.append(f'<tr><td>{E(r.ticker)}</td><td>{E(r.strategy)}</td><td>{E(r.status)}</td>'
                    f'<td>{E(what)}</td><td class="num">{now_r}</td></tr>')
    closed = led[led.status == "closed"].sort_values("exit_date", ascending=False).head(10)
    for r in closed.itertuples():
        rows.append(f'<tr><td>{E(r.ticker)}</td><td>{E(r.strategy)}</td><td>closed {E(r.exit_date)}</td>'
                    f'<td>{E(r.exit_reason)}: {money(r.entry_price)} &rarr; {money(r.exit_price)}</td>'
                    f'<td class="num">{r.r_multiple:+.2f}R</td></tr>')
    body = "".join(rows) or '<tr><td colspan="5" class="muted">No trades yet.</td></tr>'
    minis = []
    shown = pd.concat([led[led.status == "open"], closed, led[led.status == "pending"]])
    for r in shown.itertuples():
        ch = paper_trade_chart(r, data_dir, asof)
        if not ch:
            continue
        tail = (f"closed {r.exit_date} ({r.exit_reason}), {r.r_multiple:+.2f}R" if r.status == "closed"
                else f"open since {r.entry_date}" if r.status == "open" else f"waiting to fill since {r.signal_date}")
        minis.append(f'<div class="card"><div class="row"><span class="tk">{E(r.ticker)}</span>'
                     f'<span class="muted">{E(r.strategy)}: {E(tail)}</span></div>{ch}</div>')
    eq_note = ("Starts moving after the first paper trade closes." if sm["closed"] == 0
               else "Paper equity after each closed trade, in exit order.")
    charts = f"""<div class="card eqcard"><div class="row"><b>Paper equity</b><span class="muted">{E(eq_note)}</span></div>
{equity_chart(led, pt.START_EQUITY)}</div>
<p class="sub">Each chart: dotted line = the day the signal was logged; &#9650; = entry fill, &#9660; = exit (green win, red loss); red dashed = stop.</p>
<div class="minis">{''.join(minis)}</div>"""
    return f"""<section><h2>Paper trading (forward test since {E(since)})</h2>
<p class="sub">Every signal on this board is logged as a pretend trade before the outcome is known, then marked to real prices each evening: $500 paper account, {pt.RISK:.1%} risk, same stops and exits as the backtests. This is the honest check on whether the edge holds going forward. Judge it after 30+ closed trades, not a handful.</p>
<div class="kpis">{kp_html}</div>
<div class="tbl"><table><tr><th>Ticker</th><th>Rule</th><th>Status</th><th>Detail</th><th>R</th></tr>{body}</table></div>
{charts}</section>"""


def render(args, asof, holds, pend, buys, near, breakdowns, backdrop, used, budget, per_trade, sd=()) -> str:
    from zoneinfo import ZoneInfo
    now = datetime.now(ZoneInfo("America/New_York")).strftime("%b %d, %Y %-I:%M %p ET")
    status = ('<span class="pill prov">Provisional: intraday prices before the close</span>' if args.provisional
              else '<span class="pill final">Final: official closing prices</span>')
    todo = []
    for h in holds:
        if h.get("missing"):
            continue
        if h["action"].startswith("SELL"):
            todo.append(f'<li><span class="tag sell">SELL</span><b>{E(h["symbol"])}</b> {E(h["action"][5:])}</li>')
    for p in pend:
        if p["risk"] > per_trade * 1.001:
            todo.append(f'<li><span class="tag fix">RESIZE</span><b>{E(p["sym"])}</b> order risks {money(p["risk"])} '
                        f'({p["risk"] / args.equity:.1%}). Your rule allows <b>{p["right"]} shares</b> with the '
                        f'{money(p["stp"])} stop.</li>')
    for b in buys:
        if b["status"] == "ok":
            a = b["a"]
            todo.append(f'<li><span class="tag buy">BUY</span><b>{E(a["ticker"])}</b> about <span class="num">'
                        f'{b["shares"]:.3f}</span> sh (~{money(b["cost"])}), stop <span class="num">{money(b["stop"])}'
                        f'</span>. Risk {money(b["risk"])}.</li>')
    for h in holds:
        if not h.get("missing") and not h["action"].startswith("SELL"):
            todo.append(f'<li><span class="tag hold">HOLD</span><b>{E(h["symbol"])}</b> stop <span class="num">'
                        f'{money(h["stop"])}</span>, sell on a close below <span class="num">{money(h["sma50"])}</span>.</li>')
    if not todo:
        todo.append('<li>No action today. Sitting in cash is a valid position.</li>')

    pct = min(used / budget * 100, 100) if budget else 0
    kpis = f"""<div class="kpis">
<div class="kpi"><div class="l">Account</div><div class="v num">{money(args.equity)}</div></div>
<div class="kpi"><div class="l">Buying power</div><div class="v num">{money(args.buying_power)}</div></div>
<div class="kpi"><div class="l">Risk per trade ({args.risk:.1%})</div><div class="v num">{money(per_trade)}</div></div>
<div class="kpi"><div class="l">Weekly risk used</div><div class="v num">{money(used)} / {money(budget)}</div>
<div class="meter"><i class="{'over' if used > budget else ''}" style="width:{pct:.0f}%"></i></div></div></div>"""

    def hold_card(h):
        if h.get("missing"):
            return f'<div class="card"><div class="tk">{E(h["symbol"])}</div><div class="muted">No price data yet.</div></div>'
        sell = h["action"].startswith("SELL")
        return f"""<div class="card {'sell' if sell else ''}"><div class="row"><span class="tk">{E(h['symbol'])}</span>
<span class="num">{money(h['last_close'])} <span class="{'muted'}">({h['pnl_pct']:+.1f}% vs cost)</span></span></div>
{candles(h.get('ohlc'), [(h['stop'], 'Stop', 'st'), (h['cost'], 'Cost', 'en'), (h['sma50'], '50d', 'ma')], label=h['symbol'])}
<div class="grid4"><div><span class="muted">Qty</span><b class="num">{h['qty']:g}</b></div>
<div><span class="muted">Stop</span><b class="num">{money(h['stop'])}</b></div>
<div><span class="muted">50-day exit</span><b class="num">{money(h['sma50'])}</b></div>
<div><span class="muted">At risk</span><b class="num">{money(h['risk_to_stop_$'])}</b></div></div>
<div class="chips">{"".join(f'<span class="chip {k}">{E(v)}</span>' for k, v in fund_chips(h['symbol']))}</div>
<div>{E(h['action'])}</div></div>"""

    def buy_card(b):
        a = b["a"]
        chips = "".join(f'<span class="chip {k}">{E(v)}</span>' for k, v in evidence_chips(a))
        label = {"pullback": "Pullback in an uptrend", "breakout": "Breakout on volume"}[b["setup"]]
        exit_rule = ("Sell at the next open after a close above the 5-day average" if b["setup"] == "pullback"
                     else "Sell after a close below the prior 10-day low")
        blocked = f'<div class="chip warn">{E(b["note"])}</div>' if b["status"] != "ok" or b["note"] else ""
        return f"""<div class="card buy"><div class="row"><span class="tk">{E(a['ticker'])}</span>
<span class="muted">{label}</span><span class="num">{money(a['close'])} ({a['chg1']:+.1f}%)</span></div>
{candles(a['ohlc'], [(b['stop'], 'Stop', 'st'), (a['close'], 'Buy', 'en')], label=a['ticker'])}
<div class="grid4"><div><span class="muted">Shares</span><b class="num">{b['shares']:.3f}</b></div>
<div><span class="muted">Cost</span><b class="num">{money(b['cost'])}</b></div>
<div><span class="muted">Stop</span><b class="num">{money(b['stop'])}</b></div>
<div><span class="muted">Risk</span><b class="num">{money(b['risk'])}</b></div></div>
<div class="chips">{chips}</div>{blocked}
<div class="muted">{exit_rule}; or after 15 trading days; the stop is always live.</div></div>"""

    holds_html = "".join(hold_card(h) for h in holds) or '<div class="empty">No holdings.</div>'
    buys_html = "".join(buy_card(b) for b in buys) or '<div class="empty">No setups fired. Nothing to buy is a fine answer.</div>'
    pend_html = "".join(f'<div class="card"><div class="row"><span class="tk">{E(p["sym"])}</span><span class="muted">Open buy order</span></div>'
                        f'<div>{p["qty"]:g} sh @ {money(p["lim"])}, stop {money(p["stp"])}: risk <b>{money(p["risk"])}</b> '
                        f'({p["risk"] / args.equity:.1%} of account). '
                        + (f'Your {args.risk:.1%} rule allows <b>{p["right"]} shares</b>.' if p["risk"] > per_trade * 1.001 else 'Within your rule.')
                        + '</div>' + candles(p.get("ohlc"), [(p["stp"], "Stop", "st"), (p["lim"], "Limit", "en")], label=p["sym"])
                        + '</div>' for p in pend)
    near_html = "".join(f'<tr><td><b>{E(a["ticker"])}</b></td><td class="num">{money(a["close"])}</td>'
                        f'<td>{E("; ".join(a["near"]))}</td></tr>' for a in near) or '<tr><td colspan="3" class="muted">Nothing close to triggering.</td></tr>'
    brk_html = "".join(f'<tr><td><b>{E(a["ticker"])}</b></td><td class="num">{money(a["close"])} ({a["chg1"]:+.1f}%)</td>'
                       f'<td>Closed below its 50-day ({money(a["sma50"])}) on {a["relvol"]:.1f}x volume</td></tr>'
                       for a in breakdowns) or '<tr><td colspan="3" class="muted">No fresh breakdowns.</td></tr>'
    def sd_card(z):
        chips = [("info", f"Fresh zone {z['zone_age_days']} days old"), ("info", f"Leg-out {z['leg_out_strength']:.1f}x ATR")]
        chips.append(("good", "Above 200-day") if z["uptrend_200d"] else ("warn", "Below 200-day"))
        if z["ticker"] in DIVIDEND_PAYERS:
            chips.append(("info", "Dividend payer"))
        av = INFOS.get(z["ticker"], {}).get("avg_vol50", 1e9)
        if av < 1e6:
            chips.append(("warn", f"Thin: {av / 1e3:,.0f}K shares/day (book: >= 1M)"))
        chips += fund_chips(z["ticker"])
        note = f'<div class="chip warn">{E(z["note"])}</div>' if z.get("note") else ""
        sp = candles(z.get("ohlc"), [(z["stop"], "Stop", "st"), (z["buy_limit"], "Limit", "en"),
                                     (z["target_3R"], "Target", "tg")], zone=z.get("zone"), label=z["ticker"])
        return f"""<div class="card buy"><div class="row"><span class="tk">{E(z['ticker'])}</span>
<span class="muted">{z['pct_above_zone']:.1f}% above the zone</span><span class="num">{money(z['close'])}</span></div>{sp}
<div class="grid4"><div><span class="muted">Buy limit</span><b class="num">{money(z['buy_limit'])}</b></div>
<div><span class="muted">Stop</span><b class="num">{money(z['stop'])}</b></div>
<div><span class="muted">Target (3R)</span><b class="num">{money(z['target_3R'])}</b></div>
<div><span class="muted">Shares / risk</span><b class="num">{z['shares']:.3f} / {money(z['risk'])}</b></div></div>
<div class="chips">{"".join(f'<span class="chip {k}">{E(v)}</span>' for k, v in chips)}</div>{note}
<div class="muted">Good-till-cancelled buy limit; first touch only. If it fills, set the stop and a sell limit at the target; sell after 15 trading days otherwise. Cancel the order if price closes below the stop first.</div></div>"""
    sd_html = "".join(sd_card(z) for z in sd) or '<div class="empty">No fresh demand zones within 5% of price.</div>'

    bd_html = "".join(f'<tr><td>{E(n)}</td><td>{E(s)}</td><td class="num">{sh:.2f}</td></tr>' for n, s, sh in backdrop)

    return f"""<title>Closing Bell Board</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;600&family=IBM+Plex+Sans:wght@400;600;700&display=swap" rel="stylesheet">
<style>{CSS}</style>
<div class="wrap">
<header><h1>Closing Bell Board</h1>
<div class="sub">Prices through <b>{asof}</b> &middot; built {E(now)} &middot; {status}</div></header>
{kpis}
<section><h2>Do this</h2><div class="todo"><ul>{''.join(todo)}</ul></div>
<p class="sub">Buy at the close or the next open (tested: about the same). Re-check the stop from your actual fill price.</p></section>
<section><h2>Your holdings</h2><div class="cards">{holds_html}{pend_html}</div></section>
<section><h2>Buy candidates</h2><div class="cards">{buys_html}</div></section>
<section><h2>Supply &amp; demand: buy limits to rest</h2>
<p class="sub">Standard end-of-day demand-zone rules, stop 0.75 ATR under the zone. Tested 2017&ndash;21 and 2022&ndash;26 on stocks + ETFs: Sharpe about 0.8 in both (weaker on ETFs alone). Count each filled order against your weekly risk budget.</p>
<div class="cards">{sd_html}</div></section>
<section><h2>Close to triggering (watch tomorrow)</h2><div class="tbl"><table><tr><th>Ticker</th><th>Close</th><th>What would trigger</th></tr>{near_html}</table></div></section>
<section><h2>Breaking down (avoid, or sell if held)</h2><div class="tbl"><table><tr><th>Ticker</th><th>Close</th><th>Why</th></tr>{brk_html}</table></div></section>
<section><h2>Market backdrop (best-tested of the 50 ideas)</h2><div class="tbl"><table><tr><th>Idea</th><th>Says now</th><th>Sharpe since 2018</th></tr>{bd_html}</table></div></section>
{paper_section(Path(args.data_dir), asof)}
<footer>
<div><b>How this was tested.</b> Swing system (pullback + breakout, {args.risk:.1%} risk per trade, 5% weekly cap, cash account): about 4% a year in 2017&ndash;21 and 11&ndash;12% a year in 2022&ndash;26 after costs, with roughly half of weeks up and worst drops of 16&ndash;28%. Nightly moves after a signal average about +0.1%: too small to trade overnight alone.</div>
<div>Rules-based research from backtested setups. Not personal financial advice; it never places orders.</div>
</footer></div>"""


if __name__ == "__main__":
    raise SystemExit(main())
