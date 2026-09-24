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


def spark(closes: pd.Series, stop: float | None = None, w: int = 120, h: int = 34) -> str:
    """Inline SVG sparkline of recent closes, with an optional dashed stop line."""
    y = closes.to_numpy(dtype=float)
    lo, hi = float(min(y.min(), stop if stop else y.min())), float(max(y.max(), stop if stop else y.max()))
    rng = hi - lo or 1.0
    pts = " ".join(f"{i * (w - 4) / (len(y) - 1) + 2:.1f},{h - 3 - (v - lo) / rng * (h - 6):.1f}" for i, v in enumerate(y))
    last_x, last_y = w - 2, h - 3 - (y[-1] - lo) / rng * (h - 6)
    stop_line = ""
    if stop:
        sy = h - 3 - (stop - lo) / rng * (h - 6)
        stop_line = f'<line x1="2" x2="{w-2}" y1="{sy:.1f}" y2="{sy:.1f}" class="sp-stop"/>'
    return (f'<svg class="spark" viewBox="0 0 {w} {h}" width="{w}" height="{h}" aria-hidden="true">{stop_line}'
            f'<polyline points="{pts}" class="sp-line"/><circle cx="{last_x:.1f}" cy="{last_y:.1f}" r="2.4" class="sp-dot"/></svg>')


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
        "chg1": float(r1.iloc[-1] * 100), "closes": c.iloc[-60:],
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
                p = holding_plan(r.symbol.upper(), float(r.quantity), float(r.cost_price), args.equity, data_dir)
                p["closes"] = pd.read_parquet(data_dir / f"{p['symbol']}.parquet")["Close"].iloc[-60:]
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
        pend.append({"sym": sym, "qty": qty, "lim": lim, "stp": stp, "risk": risk,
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
            cost = z["shares"] * z["buy_limit"]
            if cost > args.buying_power:
                z["shares"] = max(args.buying_power, 0) / z["buy_limit"]
                z["note"] = "Sized down to your buying power." if z["shares"] * z["buy_limit"] >= 5 else "Needs buying power."
            z["cost"] = z["shares"] * z["buy_limit"]
            z["risk"] = z["shares"] * (z["buy_limit"] - z["stop"])
            z["closes"] = infos[z["ticker"]]["closes"] if z["ticker"] in infos else None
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
.spark{max-width:100%;height:auto}.sp-line{fill:none;stroke:var(--accent);stroke-width:1.6}
.sp-dot{fill:var(--accent)}.sp-stop{stroke:var(--down);stroke-width:1;stroke-dasharray:3 3}
.empty{color:var(--muted);background:var(--surface);border:1px dashed var(--line);border-radius:10px;padding:14px}
table{border-collapse:collapse;width:100%;font-size:14px}
td,th{padding:7px 8px;border-bottom:1px solid var(--line);text-align:left}th{font-size:12px;color:var(--muted);font-weight:600}
.tbl{overflow-x:auto;background:var(--surface);border:1px solid var(--line);border-radius:10px}
footer{color:var(--muted);font-size:13px;display:grid;gap:6px}
a{color:var(--accent)}
"""


def money(x: float) -> str:
    return f"${x:,.2f}"


def paper_section(data_dir: Path) -> str:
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
    return f"""<section><h2>Paper trading (forward test since {E(since)})</h2>
<p class="sub">Every signal on this board is logged as a pretend trade before the outcome is known, then marked to real prices each evening: $500 paper account, {pt.RISK:.1%} risk, same stops and exits as the backtests. This is the honest check on whether the edge holds going forward. Judge it after 30+ closed trades, not a handful.</p>
<div class="kpis">{kp_html}</div>
<div class="tbl"><table><tr><th>Ticker</th><th>Rule</th><th>Status</th><th>Detail</th><th>R</th></tr>{body}</table></div></section>"""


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
{spark(h['closes'], h['stop'])}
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
{spark(a['closes'], b['stop'])}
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
                        + '</div></div>' for p in pend)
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
        sp = spark(z["closes"], z["stop"]) if z.get("closes") is not None else ""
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
{paper_section(Path(args.data_dir))}
<footer>
<div><b>How this was tested.</b> Swing system (pullback + breakout, {args.risk:.1%} risk per trade, 5% weekly cap, cash account): about 4% a year in 2017&ndash;21 and 11&ndash;12% a year in 2022&ndash;26 after costs, with roughly half of weeks up and worst drops of 16&ndash;28%. Nightly moves after a signal average about +0.1%: too small to trade overnight alone.</div>
<div>Rules-based research from backtested setups. Not personal financial advice; it never places orders.</div>
</footer></div>"""


if __name__ == "__main__":
    raise SystemExit(main())
