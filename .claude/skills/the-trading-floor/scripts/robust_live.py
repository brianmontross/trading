#!/usr/bin/env python3
"""Robustness of the two LIVE systems beyond the single IS/OOS split.

Systems (parameters fixed before this test; NOTHING is re-optimised here):
  * sd      = run_sd.backtest, stop buffer 0.75 ATR, target 3R, max hold 15, no trend filter
              (what the Closing Bell Board trades). ``sd_trend`` (200-day filter) is run as a
              secondary variant because SD_REPORT.md's best OOS row uses it.
  * swing   = run_swing.backtest, setups pullback+breakout, max hold 15, 5 positions, fill at open.
Account: $500 cash, 5% weekly risk cap. Grid: universe {all, etfs} x cost {5,10,20} bps/side
x risk {1.5%, 2%}.

Each configuration is ONE continuous run (positions carry across year ends); every calendar year
is then scored as its own out-of-sample block. Because no parameter is refit, this is the
"fixed-parameter rolling walk-forward": each year is a block the rules never saw being tuned on
(except the SD stop buffer, which was chosen after looking at 2003-2026 data — see SD_REPORT.md).

Outputs (CWD-relative):
  results/robust_live_yearly.csv   one row per system x universe x cost x risk x year
  results/robust_live_summary.csv  full-period / IS / OOS stats + years positive per config
  reports/ROBUSTNESS_REPORT.md

Usage:
    python robust_live.py              # full grid (~a few minutes)
    python robust_live.py --check      # only reproduce the SD/SWING report headline rows
"""
from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import run_sd  # noqa: E402
import run_swing as rs  # noqa: E402

CAPITAL, WEEKLY_CAP, MAX_HOLD, MAX_POS = 500.0, 0.05, 15, 5
SWING_SETUPS = ["pullback", "breakout"]
LOW_CONF_TRADES = 20


def run(system: str, frames: dict, risk: float, cost: float) -> dict:
    run_sd.STOP_BUFFER_ATR = 0.75  # the documented default; pin it in case a caller changed it
    if system == "sd":
        return run_sd.backtest(frames, CAPITAL, risk, WEEKLY_CAP, cost, trend=False)
    if system == "sd_trend":
        return run_sd.backtest(frames, CAPITAL, risk, WEEKLY_CAP, cost, trend=True)
    if system == "swing":
        return rs.backtest(frames, SWING_SETUPS, CAPITAL, risk, WEEKLY_CAP, MAX_HOLD, cost, MAX_POS, "open")
    raise ValueError(system)


def yearly(eq: pd.Series, trades: pd.DataFrame) -> list[dict]:
    rows = []
    prev_end = None
    for y in sorted(set(eq.index.year)):
        e = eq[eq.index.year == y]
        base = prev_end if prev_end is not None else float(e.iloc[0])
        prev_end = float(e.iloc[-1])
        st = rs.stats(eq, trades, f"{y}-01-01", f"{y}-12-31")
        if not st:
            continue  # < 30 bars (first partial year)
        # return measured from the previous year's final equity, so no day is dropped
        ret = (float(e.iloc[-1]) / base - 1) * 100
        full_year = e.index[0].month == 1 and e.index[-1].month == 12
        rows.append({"year": y, "partial_year": not full_year, "return_pct": round(ret, 2),
                     "sharpe": st["sharpe"], "max_dd_pct": st["max_dd_pct"], "trades": st["trades"],
                     "pct_weeks_down": st["pct_weeks_down"], "pct_weeks_up": st["pct_weeks_up"],
                     "win_rate_pct": st["win_rate_pct"], "profit_factor": st["profit_factor"],
                     "worst_week_pct": st["worst_week_pct"],
                     "low_confidence": st["trades"] < LOW_CONF_TRADES})
    return rows


def check(frames_by_uni: dict) -> list[str]:
    """Reproduce headline rows of SD_REPORT.md / SWING_REPORT.md (5 bps, 1.5%)."""
    expect = [  # (system, universe, window, cagr, sharpe, trades) copied from the reports
        ("sd", "all", "OOS", 12.09, 0.77, 292), ("sd", "all", "IS", 8.85, 0.79, 611),
        ("sd", "etfs", "OOS", 3.18, 0.39, 105), ("sd_trend", "all", "OOS", 21.83, 1.38, 250),
        ("swing", "etfs", "OOS", 8.53, 0.76, 295), ("swing", "all", "OOS", 11.54, 0.82, 403),
    ]
    out, cache = [], {}
    for sysn, uni, win, cagr, sh, n in expect:
        key = (sysn, uni)
        if key not in cache:
            cache[key] = run(sysn, frames_by_uni[uni], 0.015, 5.0)
        res = cache[key]
        s, e = (None, rs.IS_END) if win == "IS" else (rs.OOS_START, None)
        st = rs.stats(res["equity"], res["trades"], s, e)
        ok = abs(st["cagr_pct"] - cagr) < 0.05 and abs(st["sharpe"] - sh) < 0.015 and st["trades"] == n
        out.append(f"| {sysn} | {uni} | {win} | {cagr} / {sh} / {n} | {st['cagr_pct']} / {st['sharpe']} / "
                   f"{st['trades']} | {'MATCH' if ok else 'MISMATCH'} |")
    return out


def md_table(df: pd.DataFrame, cols: list[str]) -> list[str]:
    lines = ["| " + " | ".join(cols) + " |", "|" + "---|" * len(cols)]
    for r in df[cols].to_dict("records"):
        lines.append("| " + " | ".join("" if (isinstance(v, float) and np.isnan(v)) else str(v) for v in r.values()) + " |")
    return lines


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data-dir", default="data")
    ap.add_argument("--systems", default="sd,sd_trend,swing")
    ap.add_argument("--universes", default="all,etfs")
    ap.add_argument("--costs", default="5,10,20")
    ap.add_argument("--risks", default="0.015,0.02")
    ap.add_argument("--check", action="store_true", help="only run the reproduction check")
    ap.add_argument("--out", default="reports/ROBUSTNESS_REPORT.md")
    args = ap.parse_args(argv)

    unis = args.universes.split(",")
    frames_by_uni = {u: rs.load(Path(args.data_dir), rs.UNIVERSES[u]) for u in unis}
    t0 = time.time()
    check_lines = check(frames_by_uni)
    print("\n".join(check_lines))
    if args.check:
        return 0

    yrows, srows = [], []
    for sysn in args.systems.split(","):
        for uni in unis:
            for cost in [float(x) for x in args.costs.split(",")]:
                for risk in [float(x) for x in args.risks.split(",")]:
                    res = run(sysn, frames_by_uni[uni], risk, cost)
                    eq, tr = res["equity"], res["trades"]
                    cfg = {"system": sysn, "universe": uni, "cost_bps": cost, "risk_pct": risk * 100}
                    ys = yearly(eq, tr)
                    for r in ys:
                        yrows.append({**cfg, **r, "window": "OOS" if r["year"] >= 2022 else "IS"})
                    yd = pd.DataFrame(ys)
                    row = dict(cfg)
                    for label, (s, e) in {"full": (None, None), "IS": (None, rs.IS_END),
                                          "OOS": (rs.OOS_START, None)}.items():
                        st = rs.stats(eq, tr, s, e)
                        for k in ("cagr_pct", "sharpe", "max_dd_pct", "trades", "pct_weeks_down"):
                            row[f"{label}_{k}"] = st.get(k)
                    oy = yd[yd.year >= 2022]
                    row.update({
                        "years": len(yd), "years_positive": int((yd.return_pct > 0).sum()),
                        "oos_years": len(oy), "oos_years_positive": int((oy.return_pct > 0).sum()),
                        "worst_year": int(yd.loc[yd.return_pct.idxmin(), "year"]),
                        "worst_year_return_pct": float(yd.return_pct.min()),
                        "worst_year_dd_pct": float(yd.max_dd_pct.min()),
                        "median_year_return_pct": round(float(yd.return_pct.median()), 2),
                        "low_conf_years": int(yd.low_confidence.sum()),
                    })
                    srows.append(row)
                    print(f"{sysn:<8} {uni:<4} {cost:>4g}bps risk {risk*100:.1f}%  OOS CAGR {row['OOS_cagr_pct']:>6.2f}% "
                          f"Sharpe {row['OOS_sharpe']:>5.2f}  years+ {row['years_positive']}/{row['years']}  "
                          f"worst {row['worst_year']} {row['worst_year_return_pct']:.1f}%  [{time.time()-t0:.0f}s]")
    Y, S = pd.DataFrame(yrows), pd.DataFrame(srows)
    Path("results").mkdir(exist_ok=True)
    Y.to_csv("results/robust_live_yearly.csv", index=False)
    S.to_csv("results/robust_live_summary.csv", index=False)
    write_report(Y, S, check_lines, Path(args.out))
    print(f"Wrote results/robust_live_yearly.csv, results/robust_live_summary.csv, {args.out}")
    return 0


NAMES = {"sd": "Supply/Demand (live: no trend filter)", "sd_trend": "Supply/Demand + 200-day trend filter",
         "swing": "Swing pullback+breakout (live)"}


def write_report(Y: pd.DataFrame, S: pd.DataFrame, check_lines: list[str], out: Path) -> None:
    base = S[(S.cost_bps == 5) & (S.risk_pct == 1.5)]
    L = ["# Robustness report: the live systems beyond one IS/OOS split", "",
         "$500 cash account, 5% weekly risk cap, parameters fixed before this test (no re-optimisation). "
         "Each configuration is one continuous backtest; each calendar year is then scored as its own "
         "block. 'OOS' = 2022-01-01 onward (the original holdout). 2026 is year-to-date (through the last bar). "
         f"Years with fewer than {LOW_CONF_TRADES} trades are marked **low-confidence** (`*`).", ""]

    # ---- 1. worst years + OOS lead
    L += ["## 1. Lead: out-of-sample (2022+) and the worst years (5 bps, 1.5% risk)", "",
          "| system | universe | OOS CAGR % | OOS Sharpe | OOS max DD % | OOS trades | OOS years positive "
          "| all years positive | worst year | worst-year return % | worst intra-year DD % | median year % |",
          "|---|---|---|---|---|---|---|---|---|---|---|---|"]
    for r in base.to_dict("records"):
        L.append(f"| {NAMES[r['system']]} | {r['universe']} | {r['OOS_cagr_pct']} | {r['OOS_sharpe']} | "
                 f"{r['OOS_max_dd_pct']} | {r['OOS_trades']} | {r['oos_years_positive']}/{r['oos_years']} | "
                 f"{r['years_positive']}/{r['years']} | {r['worst_year']} | {r['worst_year_return_pct']} | "
                 f"{r['worst_year_dd_pct']} | {r['median_year_return_pct']} |")
    yb = Y[(Y.cost_bps == 5) & (Y.risk_pct == 1.5)]
    L += ["", "Out-of-sample year by year (5 bps, 1.5%) and how much of the OOS result one year carries:", "",
          "| system | universe | 2022+ calendar-year returns % | OOS total % | OOS total % without its best year |",
          "|---|---|---|---|---|"]
    for (sysn, uni), g in yb.groupby(["system", "universe"], sort=False):
        o = g[g.year >= 2022]
        tot = (np.prod(1 + o.return_pct / 100) - 1) * 100
        ex = o.drop(o.return_pct.idxmax())
        tot_ex = (np.prod(1 + ex.return_pct / 100) - 1) * 100
        yrs = ", ".join(f"{int(x.year)}{'*' if x.low_confidence else ''}{' YTD' if x.partial_year else ''} "
                        f"{x.return_pct:+.1f}" for x in o.itertuples())
        L.append(f"| {NAMES[sysn]} | {uni} | {yrs} | {tot:+.1f} | {tot_ex:+.1f} |")
    L += ["", "Cost sensitivity at a glance (1.5% risk): OOS Sharpe and years positive at 5 / 10 / 20 bps per side:", "",
          "| system | universe | OOS Sharpe 5/10/20 | OOS CAGR % 5/10/20 | years positive 5/10/20 | full-period CAGR % 5/10/20 |",
          "|---|---|---|---|---|---|"]
    for (sysn, uni), g in S[S.risk_pct == 1.5].groupby(["system", "universe"], sort=False):
        g = g.sort_values("cost_bps")
        L.append(f"| {NAMES[sysn]} | {uni} | {' / '.join(str(v) for v in g.OOS_sharpe)} | "
                 f"{' / '.join(str(v) for v in g.OOS_cagr_pct)} | "
                 f"{' / '.join(f'{a}/{b}' for a, b in zip(g.years_positive, g.years))} | "
                 f"{' / '.join(str(v) for v in g.full_cagr_pct)} |")
    L += ["", "Three worst calendar years per system/universe (5 bps, 1.5%):", ""]
    for (sysn, uni), g in yb.groupby(["system", "universe"], sort=False):
        w = g.nsmallest(3, "return_pct")
        L.append(f"- **{NAMES[sysn]} / {uni}**: " + "; ".join(
            f"{int(x.year)}{'*' if x.low_confidence else ''}{' (YTD)' if x.partial_year and x.year > 2020 else ''} "
            f"{x.return_pct:+.1f}% (DD {x.max_dd_pct}%, {int(x.trades)} trades)" for x in w.itertuples()))

    # ---- 2. year by year
    L += ["", "## 2. Year by year (fixed-parameter walk-forward; 5 bps, 1.5% risk)", "",
          "Each row is a separate block. `*` = fewer than 20 trades (low confidence). "
          "Note the `all` universe is almost all ETFs before 2017 (most stock data starts 2017), and the stock list is "
          "today's survivors, which flatters 2017+.", ""]
    for (sysn, uni), g in yb.groupby(["system", "universe"], sort=False):
        L += [f"### {NAMES[sysn]} / {uni}", ""]
        g = g.copy()
        g["year"] = [f"{y}{'*' if lc else ''}{' YTD' if p and y > 2020 else ''}" for y, lc, p in
                     zip(g.year, g.low_confidence, g.partial_year)]
        L += md_table(g, ["year", "window", "return_pct", "sharpe", "max_dd_pct", "trades", "pct_weeks_down",
                          "win_rate_pct", "profit_factor", "worst_week_pct"]) + [""]

    # ---- 3. cost sensitivity
    L += ["## 3. Cost sensitivity (1.5% risk)", "",
          "| system | universe | cost bps/side | OOS CAGR % | OOS Sharpe | OOS max DD % | IS CAGR % | IS Sharpe "
          "| full-period Sharpe | years positive | worst year % |", "|---|---|---|---|---|---|---|---|---|---|---|"]
    for r in S[S.risk_pct == 1.5].to_dict("records"):
        L.append(f"| {NAMES[r['system']]} | {r['universe']} | {r['cost_bps']:g} | {r['OOS_cagr_pct']} | "
                 f"{r['OOS_sharpe']} | {r['OOS_max_dd_pct']} | {r['IS_cagr_pct']} | {r['IS_sharpe']} | "
                 f"{r['full_sharpe']} | {r['years_positive']}/{r['years']} | {r['worst_year_return_pct']} |")

    # ---- 4. risk per trade
    L += ["", "## 4. Risk per trade: 1.5% vs 2% (5% weekly cap, 5 bps)", "",
          "| system | universe | risk % | OOS CAGR % | OOS Sharpe | OOS max DD % | OOS trades | IS CAGR % "
          "| IS max DD % | years positive | worst year % |", "|---|---|---|---|---|---|---|---|---|---|---|"]
    for r in S[S.cost_bps == 5].to_dict("records"):
        L.append(f"| {NAMES[r['system']]} | {r['universe']} | {r['risk_pct']} | {r['OOS_cagr_pct']} | "
                 f"{r['OOS_sharpe']} | {r['OOS_max_dd_pct']} | {r['OOS_trades']} | {r['IS_cagr_pct']} | "
                 f"{r['IS_max_dd_pct']} | {r['years_positive']}/{r['years']} | {r['worst_year_return_pct']} |")

    L += ["", "## 5. Harness sanity check (reproduces the existing reports, 5 bps, 1.5%)", "",
          "| system | universe | window | report CAGR / Sharpe / trades | this harness | status |",
          "|---|---|---|---|---|---|"] + check_lines
    L += ["", "## Caveats", "",
          "- Same code path as run_sd.py / run_swing.py (imported, not copied), so any bug there is inherited.",
          "- The SD stop buffer (0.75 ATR) was chosen after seeing 2003-2026 results, so no year is a fully clean "
          "holdout for SD; the swing rules were fixed in advance.",
          "- Stocks: today's large/popular names (survivorship bias) and data only from 2017; trust `etfs` more.",
          "- A calendar year is ~250 daily returns: a one-year Sharpe has a ~±1.3 confidence band. Read the "
          "count of positive years and the worst year, not any single year's Sharpe.",
          "- The 2% risk rows share the same entry signals; with a 5% weekly cap they can take fewer trades."]
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("\n".join(L) + "\n")


if __name__ == "__main__":
    raise SystemExit(main())
