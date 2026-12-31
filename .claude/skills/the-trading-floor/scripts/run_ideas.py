#!/usr/bin/env python3
"""Run the 50-idea diversified research batch and report it honestly.

Every idea is FIXED in advance (no parameter search), run once over the full history so
indicators warm up, then sliced into:
    IN-SAMPLE      inception -> 2017-12-31
    OUT-OF-SAMPLE  2018-01-01 -> latest bar   (Q4-2018 selloff, COVID crash, 2022 bear,
                                               2023-26 bull: several regimes, ~8 years)

Honesty add-ons on top of the engine's (gross, frictionless) numbers:
  * NET returns: ``cost_bps`` charged on every entry and every exit (5 bps ETFs, 10 bps
    crypto / VIX products). Rebalance-based ideas pay cost_bps per unit of turnover.
  * Sharpe 95% confidence interval (Lo 2002 standard error), trade count, time in market.
  * Buy-and-hold Sharpe of the SAME asset over the SAME window — timing only adds value if
    it beats simply holding.
  * Correlation matrix of OOS net daily returns, and a portfolio built from IN-SAMPLE
    information only (inverse-vol, 1-day-lagged) then scored OUT-OF-SAMPLE.

Outputs (CWD-relative):
    results/<NN>_<idea>.json, results/is/..., results/oos/...   (dashboard-compatible)
    results/ideas_summary.csv, results/ideas_oos_correlation.csv
    reports/IDEAS_REPORT.md

Usage:
    python run_ideas.py                    # all 50
    python run_ideas.py --only 1,11,45     # subset by number
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import backtest as bt  # noqa: E402  (engine = single source of truth)
import run_xsec  # noqa: E402

IS_END = "2017-12-31"
OOS_START = "2018-01-01"
TRADING_DAYS = 252
CAPITAL = 10_000.0


@dataclass
class Idea:
    num: int
    name: str
    category: str
    hypothesis: str
    ticker: str = "UNIV"          # traded instrument ("UNIV" for basket ideas)
    strategy: str = ""            # registered strategy, or run_xsec idea name
    params: dict = field(default_factory=dict)
    cost_bps: float = 5.0
    kind: str = "single"          # "single" (engine) or "xsec" (basket simulator)


IDEAS: list[Idea] = [
    # ---------------- Trend following across asset classes ----------------
    Idea(1, "spy_200d_trend", "Trend", "US stocks: own them only above the 200-day average (sidesteps long bear markets).", "SPY", "ma_filter", {"period": 200}),
    Idea(2, "tlt_200d_trend", "Trend", "Long Treasuries: same 200-day filter on bonds (avoids rate-hiking cycles).", "TLT", "ma_filter", {"period": 200}),
    Idea(3, "gld_turtle_ls", "Trend", "Gold: 55/20-day turtle breakout, long AND short.", "GLD", "donchian_ls", {"entry": 55, "exit": 20}),
    Idea(4, "oil_tsmom_12m", "Trend", "Crude oil: 12-month time-series momentum, long/short.", "USO", "tsmom", {"lookback": 252}),
    Idea(5, "dollar_tsmom_6m", "Trend", "US dollar index: 6-month momentum, long/short (FX trends persist).", "UUP", "tsmom", {"lookback": 126}),
    Idea(6, "btc_ema_trend", "Trend", "Bitcoin: 20/100-day EMA trend, long or cash.", "BTC-USD", "ema_cross", {"fast": 20, "slow": 100}, 10.0),
    Idea(7, "yen_tsmom_3m", "Trend", "Japanese yen: 3-month momentum, long/short.", "FXY", "tsmom", {"lookback": 63}),
    Idea(8, "ags_keltner_ls", "Trend", "Agriculture basket: Keltner-channel breakout, long/short.", "DBA", "keltner_breakout", {}),
    Idea(9, "copper_tsmom_6m", "Trend", "Copper: 6-month momentum, long/short (industrial cycle).", "CPER", "tsmom", {"lookback": 126}),
    Idea(10, "energy_adx_ls", "Trend", "Energy stocks: trade only strong ADX trends, both directions.", "XLE", "adx_trend", {}),
    # ---------------- Short-term mean reversion ----------------
    Idea(11, "spy_rsi2_pullback", "Mean reversion", "S&P 500: buy RSI(2)<10 dips inside an uptrend, sell above 5-day average.", "SPY", "rsi2_connors", {}),
    Idea(12, "qqq_ibs_bounce", "Mean reversion", "Nasdaq-100: buy closes near the day's low (IBS<0.2), sell near highs.", "QQQ", "ibs_reversion", {}),
    Idea(13, "iwm_3_down_days", "Mean reversion", "Small caps: buy after 3 straight down closes, sell on the first up close.", "IWM", "down_streak", {"n": 3}),
    Idea(14, "xlu_bollinger_mr", "Mean reversion", "Utilities: buy lower-Bollinger-band stretches with an RSI filter.", "XLU", "bollinger_meanrev", {}),
    Idea(15, "gld_rsi2_ls", "Mean reversion", "Gold: fade RSI(2) extremes in both directions.", "GLD", "rsi2_ls", {}),
    Idea(16, "euro_zscore_ls", "Mean reversion", "Euro FX: fade 2-sigma moves from the 20-day mean, long/short.", "FXE", "zscore_reversion", {}),
    Idea(17, "tlt_williams_r", "Mean reversion", "Long Treasuries: buy Williams %R < -90 oversold.", "TLT", "williams_r_reversion", {}),
    Idea(18, "spy_bear_rally_short", "Mean reversion", "S&P 500: SHORT overbought RSI(2) rallies while below the 200-day.", "SPY", "bear_rally_short", {}),
    Idea(19, "ewj_stoch_bounce", "Mean reversion", "Japan equities: stochastic oversold cross-up buy.", "EWJ", "stoch_reversion", {}),
    Idea(20, "btc_crash_buy", "Mean reversion", "Bitcoin: buy a 15% 5-day crash, hold 10 days.", "BTC-USD", "crash_buy", {}, 10.0),
    # ---------------- Volatility regime ----------------
    Idea(21, "spy_calm_vol_curve", "Volatility", "S&P 500 only while short-term VIX futures lag mid-term ones (VIXY/VIXM below its 20-day avg: calm term structure).", "SPY", "ratio_filter", {"num": "VIXY", "den": "VIXM", "sma": 20, "invert": 1}),
    Idea(22, "spy_vol_spike_buy", "Volatility", "Buy S&P 500 for 5 days when the VIX futures ETF (VIXY) spikes 20% above its 10-day average.", "SPY", "vix_spike_buy", {"ref": "VIXY"}),
    Idea(23, "short_vol_carry", "Volatility", "SHORT the VIX futures ETF (VIXY) while the vol curve is calm (VIXY/VIXM below its 20-day avg).", "VIXY", "ratio_filter", {"num": "VIXY", "den": "VIXM", "sma": 20, "invert": 1, "side": -1}, 10.0),
    Idea(24, "qqq_vol_gate", "Volatility", "Nasdaq-100 trend, but sit out when realized vol > 20% (entry gate, unsized).", "QQQ", "vol_gate_trend", {}),
    # ---------------- Cross-asset / macro signals ----------------
    Idea(25, "tlt_flight_to_safety", "Cross-asset", "Hold Treasuries only while stocks (SPY) are below their 50-day.", "TLT", "ref_trend_filter", {"ref": "SPY", "sma": 50, "invert": 1}),
    Idea(26, "spy_credit_signal", "Cross-asset", "Hold S&P 500 while junk bonds outperform Treasuries (HYG/IEF rising).", "SPY", "ratio_filter", {"num": "HYG", "den": "IEF", "sma": 50}),
    Idea(27, "spy_copper_gold", "Cross-asset", "Hold S&P 500 while copper outperforms gold (CPER/GLD rising: growth > fear).", "SPY", "ratio_filter", {"num": "CPER", "den": "GLD", "sma": 50}),
    Idea(28, "eem_weak_dollar", "Cross-asset", "Hold emerging markets while the dollar is below its 100-day.", "EEM", "ref_trend_filter", {"ref": "UUP", "sma": 100, "invert": 1}),
    Idea(29, "xlf_rising_rates", "Cross-asset", "Hold banks while rates are rising (IEF below its 60-day average).", "XLF", "ref_trend_filter", {"ref": "IEF", "sma": 60, "invert": 1}),
    Idea(30, "gld_breakeven", "Cross-asset", "Hold gold while inflation expectations rise (TIP/IEF rising).", "GLD", "ratio_filter", {"num": "TIP", "den": "IEF", "sma": 50}),
    Idea(31, "iwm_relative_strength", "Cross-asset", "Hold small caps only while they outperform large caps (IWM/SPY).", "IWM", "ratio_filter", {"num": "IWM", "den": "SPY", "sma": 100}),
    Idea(32, "qqq_semis_lead", "Cross-asset", "Hold Nasdaq-100 while semiconductors lead it (SMH/QQQ rising).", "QQQ", "ratio_filter", {"num": "SMH", "den": "QQQ", "sma": 50}),
    # ---------------- Calendar / flow effects ----------------
    Idea(33, "spy_turn_of_month", "Calendar", "S&P 500 only over the turn of the month (last day + first 3).", "SPY", "turn_of_month", {"before": 1, "after": 3}),
    Idea(34, "iwm_halloween", "Calendar", "Small caps Nov-Apr only ('sell in May').", "IWM", "seasonal_months", {}),
    Idea(35, "tlt_month_end", "Calendar", "Treasuries in the last 5 trading days of the month (index-extension buying).", "TLT", "turn_of_month", {"before": 5, "after": 0}),
    Idea(36, "tlt_quarter_end_rebal", "Calendar", "Treasuries into quarter-end when they lagged stocks QTD (pension rebalancing).", "TLT", "quarter_end_rebal", {}),
    Idea(37, "spy_opex_week", "Calendar", "S&P 500 only during monthly options-expiration week.", "SPY", "opex_week", {}),
    # ---------------- Volume & price patterns ----------------
    Idea(38, "xlk_obv_trend", "Volume/pattern", "Tech: long when on-balance volume AND price are above their 50-day.", "XLK", "obv_trend", {}),
    Idea(39, "iwm_volume_capitulation", "Volume/pattern", "Small caps: buy a -2% day on 2x volume, hold 5 days.", "IWM", "volume_capitulation", {}),
    Idea(40, "qqq_nr7", "Volume/pattern", "Nasdaq-100: trade 3 days in the close direction after an NR7 range contraction.", "QQQ", "nr7_direction", {}),
    Idea(41, "slv_squeeze", "Volume/pattern", "Silver: Bollinger-inside-Keltner squeeze release, long/short.", "SLV", "squeeze_breakout", {}),
    # ---------------- Crypto relative value & dedicated shorts ----------------
    Idea(42, "eth_vs_btc", "Crypto", "Hold Ether only while it outperforms Bitcoin (ETH/BTC rising).", "ETH-USD", "ratio_filter", {"num": "ETH-USD", "den": "BTC-USD", "sma": 50}, 10.0),
    Idea(43, "xly_defensive_short", "Short", "SHORT consumer discretionary while it lags staples (XLY/XLP falling).", "XLY", "ratio_filter", {"num": "XLY", "den": "XLP", "sma": 100, "invert": 1, "side": -1}),
    Idea(44, "qqq_downtrend_short", "Short", "SHORT Nasdaq-100 in confirmed downtrends (50<200 EMA, price < 50 EMA).", "QQQ", "short_trend", {}),
    # ---------------- Cross-sectional / multi-asset baskets ----------------
    Idea(45, "sector_momentum", "Cross-sectional", "Monthly: top-3 of 9 sector ETFs by 6-month return (cash if negative).", strategy="sector_momentum", kind="xsec"),
    Idea(46, "country_momentum", "Cross-sectional", "Monthly: top-3 of 12 country ETFs by 12-1 month momentum.", strategy="country_momentum", kind="xsec"),
    Idea(47, "lowvol_sectors", "Cross-sectional", "Monthly: the 3 least-volatile sectors (low-volatility anomaly).", strategy="lowvol_sectors", kind="xsec"),
    Idea(48, "sector_reversal", "Cross-sectional", "Weekly: buy the 2 worst sectors of the past week (short-term reversal).", strategy="sector_reversal", kind="xsec"),
    Idea(49, "pairs_ko_pep", "Cross-sectional", "Market-neutral KO vs PEP spread reversion (2-sigma entry).", strategy="pairs_ko_pep", kind="xsec"),
    Idea(50, "gtaa5", "Cross-sectional", "Faber GTAA: 5 asset classes, each held only above its 200-day.", strategy="gtaa5", kind="xsec"),
]


# --------------------------------------------------------------------------------------
# Stats from a daily return series (uniform across engine + basket ideas).
# --------------------------------------------------------------------------------------

def sharpe(r: pd.Series) -> float:
    return float(r.mean() / r.std(ddof=1) * math.sqrt(TRADING_DAYS)) if len(r) > 2 and r.std(ddof=1) > 0 else 0.0


def sharpe_ci(r: pd.Series) -> tuple[float, float]:
    """95% CI via Lo (2002): SE(daily SR) = sqrt((1 + SR_d^2/2) / n)."""
    n = len(r)
    if n < 30 or r.std(ddof=1) == 0:
        return (float("nan"), float("nan"))
    sr_d = r.mean() / r.std(ddof=1)
    se = math.sqrt((1 + 0.5 * sr_d**2) / n) * math.sqrt(TRADING_DAYS)
    s = sr_d * math.sqrt(TRADING_DAYS)
    return (s - 1.96 * se, s + 1.96 * se)


def window_stats(r: pd.Series, exposure: pd.Series, trades: int) -> dict:
    eq = (1 + r).cumprod()
    years = max(len(r) / TRADING_DAYS, 1e-9)
    lo, hi = sharpe_ci(r)
    return {
        "days": int(len(r)),
        "trades": int(trades),
        "exposure_pct": round(float(exposure.mean() * 100), 1) if len(exposure) else 0.0,
        "cagr_pct": round(float((eq.iloc[-1] ** (1 / years) - 1) * 100), 2) if len(r) else 0.0,
        "vol_pct": round(float(r.std(ddof=1) * math.sqrt(TRADING_DAYS) * 100), 2) if len(r) > 2 else 0.0,
        "sharpe": round(sharpe(r), 3),
        "sharpe_ci95": [round(float(lo), 2), round(float(hi), 2)],
        "max_dd_pct": round(float((eq / eq.cummax() - 1).min() * 100), 2) if len(r) else 0.0,
    }


def slice_dates(s: pd.Series | pd.DataFrame, start: str | None, end: str | None):
    m = pd.Series(True, index=s.index)
    if start:
        m &= s.index >= pd.Timestamp(start)
    if end:
        m &= s.index <= pd.Timestamp(end)
    return s.loc[m.to_numpy()]


# --------------------------------------------------------------------------------------
# Running one idea -> daily frame with gross/net/exposure/trade-count columns.
# --------------------------------------------------------------------------------------

def run_single(idea: Idea, data_dir: Path) -> tuple[pd.DataFrame, dict, pd.Series]:
    df = pd.read_parquet(data_dir / f"{idea.ticker}.parquet")
    spec = bt.STRATEGIES[idea.strategy]
    params = {**spec.defaults, **idea.params}
    position, stop = bt.split_signal_stop(spec.fn(df, **params))
    result = bt.simulate(df, position, CAPITAL, stop=stop)

    dates = pd.to_datetime(df["Date"])
    equity = pd.Series([p["equity"] for p in result["equity_curve"]], index=dates)
    gross = equity.pct_change().fillna(0.0)
    cost = pd.Series(0.0, index=dates)
    events = pd.Series(0, index=dates)
    held = pd.Series(0.0, index=dates)
    for t in result["trades"]:
        entry, exit_ = pd.Timestamp(t["entry_date"]), pd.Timestamp(t["exit_date"])
        cost[entry] += idea.cost_bps / 1e4
        if t.get("exit_reason") != "eod":  # still open at the last bar: no exit cost
            cost[exit_] += idea.cost_bps / 1e4
        events[entry] += 1
        held[(held.index >= entry) & (held.index <= exit_)] = 1.0  # time in market from real trades
    frame = pd.DataFrame({"gross": gross, "net": gross - cost, "exposure": held, "entries": events})
    close = pd.Series(df["Close"].to_numpy(float), index=dates)
    bench = close.pct_change().fillna(0.0)
    return frame, {**params}, bench


def run_basket(idea: Idea, data_dir: Path) -> tuple[pd.DataFrame, dict, pd.Series]:
    daily, tickers = run_xsec.run_idea(idea.strategy, data_dir, idea.cost_bps)
    frame = pd.DataFrame({"gross": daily["gross"], "net": daily["net"],
                          "exposure": (daily["exposure"] > 0).astype(float),
                          "entries": (daily["turnover"] > 1e-9).astype(int)})
    c, _ = run_xsec.load_panel(data_dir, tickers)
    bench = c.pct_change().mean(axis=1).fillna(0.0)  # equal-weight pool, daily rebalanced
    # Start when the first real position appears (skip indicator warm-up days in cash).
    first = frame.index[frame["exposure"] > 0]
    if len(first):
        frame, bench = frame.loc[first[0]:], bench.loc[first[0]:]
    return frame, {"pool": ",".join(tickers)}, bench


# --------------------------------------------------------------------------------------
# Writing dashboard-compatible JSONs.
# --------------------------------------------------------------------------------------

def engine_style_stats(r: pd.Series, trades: int) -> dict:
    eq = CAPITAL * (1 + r).cumprod()
    years = max((r.index[-1] - r.index[0]).days / 365.25, 1e-9)
    by_year = {str(y): round(sharpe(g), 3) for y, g in r.groupby(r.index.year)}
    dd = float((eq / eq.cummax() - 1).min() * 100)
    cagr = float(((eq.iloc[-1] / CAPITAL) ** (1 / years) - 1) * 100)
    return {
        "num_trades": int(trades), "win_rate_pct": 0.0,
        "total_return_pct": round(float((eq.iloc[-1] / CAPITAL - 1) * 100), 2),
        "cagr_pct": round(cagr, 2), "sharpe_daily": round(sharpe(r), 3), "sharpe_by_year": by_year,
        "max_drawdown_pct": round(dd, 2), "calmar": round(cagr / abs(dd), 3) if dd else 0.0,
        "avg_r_multiple": 0.0, "final_equity": round(float(eq.iloc[-1]), 2), "starting_capital": CAPITAL,
    }


def write_json(path: Path, idea: Idea, params: dict, frame: pd.DataFrame, summary: dict) -> None:
    r = frame["net"]
    eq = CAPITAL * (1 + r).cumprod()
    payload = {
        "ticker": idea.ticker,
        "strategy": f"{idea.num:02d}_{idea.name}",
        "params": params,
        "idea": {"num": idea.num, "category": idea.category, "hypothesis": idea.hypothesis,
                 "engine_strategy": idea.strategy, "cost_bps": idea.cost_bps, "returns": "net of costs"},
        "data_file": f"data/{idea.ticker}.parquet" if idea.kind == "single" else None,
        "bars": int(len(frame)),
        "date_range": [frame.index[0].isoformat(), frame.index[-1].isoformat()],
        "stats": engine_style_stats(r, int(frame["entries"].sum())),
        "summary": summary,
        "trades": [],
        "equity_curve": [{"date": d.isoformat(), "equity": round(float(v), 4)} for d, v in eq.items()],
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload))


# --------------------------------------------------------------------------------------
# Driver.
# --------------------------------------------------------------------------------------

def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data-dir", default="data")
    ap.add_argument("--results-dir", default="results")
    ap.add_argument("--reports-dir", default="reports")
    ap.add_argument("--only", default="", help="comma-separated idea numbers")
    args = ap.parse_args(argv)

    data_dir, res_dir, rep_dir = Path(args.data_dir), Path(args.results_dir), Path(args.reports_dir)
    only = {int(x) for x in args.only.split(",") if x.strip()}
    ideas = [i for i in IDEAS if not only or i.num in only]

    rows, oos_net = [], {}
    for idea in ideas:
        try:
            frame, params, bench = (run_basket if idea.kind == "xsec" else run_single)(idea, data_dir)
        except FileNotFoundError as exc:
            print(f"[{idea.num:02d}] {idea.name}: SKIPPED — {exc}")
            continue
        row = {"num": idea.num, "idea": idea.name, "category": idea.category, "ticker": idea.ticker,
               "start": frame.index[0].date().isoformat()}
        for label, (s, e) in {"full": (None, None), "is": (None, IS_END), "oos": (OOS_START, None)}.items():
            f = slice_dates(frame, s, e)
            if len(f) < 60:
                row[f"{label}_sharpe"] = np.nan
                continue
            st = window_stats(f["net"], f["exposure"], int(f["entries"].sum()))
            row.update({f"{label}_{k}": v for k, v in st.items() if k != "days"})
            row[f"{label}_sharpe_gross"] = round(sharpe(f["gross"]), 3)
            row[f"{label}_bh_sharpe"] = round(sharpe(slice_dates(bench, s, e)), 3)
            sub = res_dir if label == "full" else res_dir / label
            write_json(sub / f"{idea.num:02d}_{idea.name}.json", idea, params, f, st)
            if label == "oos":
                oos_net[f"{idea.num:02d}_{idea.name}"] = f["net"]
        rows.append(row)
        print(f"[{idea.num:02d}] {idea.name:<26} IS Sharpe {row.get('is_sharpe', float('nan')):>6.2f}   "
              f"OOS Sharpe {row.get('oos_sharpe', float('nan')):>6.2f}  (B&H {row.get('oos_bh_sharpe', float('nan')):>5.2f})"
              f"  OOS trades {row.get('oos_trades', 0)}")

    summary = pd.DataFrame(rows).sort_values("num")
    res_dir.mkdir(parents=True, exist_ok=True)
    summary.to_csv(res_dir / "ideas_summary.csv", index=False)

    corr = pd.DataFrame(oos_net).fillna(0.0).corr()
    corr.to_csv(res_dir / "ideas_oos_correlation.csv")
    write_report(summary, corr, pd.DataFrame(oos_net).fillna(0.0), rep_dir)
    return 0


# --------------------------------------------------------------------------------------
# Report.
# --------------------------------------------------------------------------------------

def inverse_vol_blend(rets: pd.DataFrame, window: int = 60) -> pd.Series:
    """1-day-lagged inverse-vol blend (same idea as portfolio.py; weights use data <= T-1)."""
    vol = rets.rolling(window).std().shift(1)
    inv = (1 / vol).replace([np.inf, -np.inf], np.nan)
    w = inv.div(inv.sum(axis=1), axis=0).fillna(0.0)
    return (w * rets).sum(axis=1).iloc[window + 1:]


def write_report(summary: pd.DataFrame, corr: pd.DataFrame, oos: pd.DataFrame, rep_dir: Path) -> None:
    rep_dir.mkdir(parents=True, exist_ok=True)
    n = len(summary)
    s = summary.copy()
    s["beats_bh"] = s["oos_sharpe"] > s["oos_bh_sharpe"]
    s["ci_above_0"] = s["oos_sharpe_ci95"].apply(lambda x: isinstance(x, list) and x[0] > 0)
    s["held_up"] = (s["is_sharpe"] > 0.3) & (s["oos_sharpe"] > 0.3)

    off = corr.where(~np.eye(len(corr), dtype=bool))
    avg_abs_corr = float(off.abs().stack().mean()) if len(corr) > 1 else float("nan")

    # IS-only selection: ideas with IS net Sharpe > 0.3 and >= 20 IS trades -> blended OOS.
    picked = s[(s["is_sharpe"] > 0.3) & (s["is_trades"] >= 20)]
    cols = [f"{r.num:02d}_{r.idea}" for r in picked.itertuples() if f"{r.num:02d}_{r.idea}" in oos]
    port_sel = inverse_vol_blend(oos[cols]) if len(cols) >= 2 else pd.Series(dtype=float)
    port_all = inverse_vol_blend(oos) if oos.shape[1] >= 2 else pd.Series(dtype=float)
    spy = s[s["idea"] == "spy_200d_trend"]["oos_bh_sharpe"]

    def fmt_ci(x):
        return f"[{x[0]:.2f}, {x[1]:.2f}]" if isinstance(x, list) else ""

    lines = [
        "# 50-Idea Diversified Research Batch",
        "",
        f"In-sample: inception to {IS_END}. **Out-of-sample: {OOS_START} to latest** (lead number). "
        "All parameters were fixed before running; nothing was tuned. Returns are **net of costs** "
        "(5 bps per side for ETFs, 10 bps for crypto/VIX products). Flat periods earn 0% (no cash yield).",
        "",
        "## Headline",
        "",
        f"- Ideas run: **{n}**",
        f"- Positive OOS net Sharpe: **{int((s['oos_sharpe'] > 0).sum())} / {n}**",
        f"- OOS Sharpe > 0.5: **{int((s['oos_sharpe'] > 0.5).sum())}**; 95% CI entirely above 0: **{int(s['ci_above_0'].sum())}**",
        f"- Held up (Sharpe > 0.3 in BOTH IS and OOS): **{int(s['held_up'].sum())}**",
        f"- Beat buy-and-hold of the same asset (OOS Sharpe): **{int(s['beats_bh'].sum())} / {n}**",
        f"- Average absolute pairwise OOS correlation: **{avg_abs_corr:.2f}**",
        f"- With 50 tries, the best single OOS Sharpe is expected to look good by luck alone; "
        f"judge the group, not the winner.",
        "",
        "## Portfolios (out-of-sample, inverse-vol, 1-day-lagged weights)",
        "",
        "| Portfolio | Legs | OOS Sharpe | OOS CAGR | OOS Max DD |",
        "|---|---|---|---|---|",
    ]
    for label, p, k in [("All 50 ideas, equal risk", port_all, oos.shape[1]),
                        ("Chosen from IS only (IS Sharpe > 0.3, >= 20 trades)", port_sel, len(cols))]:
        if len(p):
            st = window_stats(p, pd.Series(1.0, index=p.index), 0)
            lines.append(f"| {label} | {k} | {st['sharpe']:.2f} | {st['cagr_pct']:.1f}% | {st['max_dd_pct']:.1f}% |")
    if len(spy):
        lines.append(f"| SPY buy-and-hold (reference) | 1 | {float(spy.iloc[0]):.2f} | | |")
    lines += ["", "Note: an equal-risk blend runs at low volatility; compare Sharpe and drawdown, not raw CAGR.", "",
              "## All 50 ideas", "",
              "| # | Idea | Category | Asset | IS Sharpe | **OOS Sharpe** | OOS 95% CI | OOS B&H | OOS CAGR | OOS MaxDD | OOS trades | In mkt |",
              "|---|---|---|---|---|---|---|---|---|---|---|---|"]
    for r in s.itertuples():
        lines.append(
            f"| {r.num} | {r.idea} | {r.category} | {r.ticker} | {r.is_sharpe:.2f} | **{r.oos_sharpe:.2f}** | "
            f"{fmt_ci(r.oos_sharpe_ci95)} | {r.oos_bh_sharpe:.2f} | {r.oos_cagr_pct:.1f}% | {r.oos_max_dd_pct:.1f}% | "
            f"{r.oos_trades} | {r.oos_exposure_pct:.0f}% |")
    lines += ["", "## Hypotheses", ""]
    lines += [f"{i.num}. **{i.name}** — {i.hypothesis}" for i in IDEAS if i.num in set(s["num"])]
    lines += ["", "## Caveats", "",
              "- Engine is all-in, one instrument; no position sizing. 'vol_gate' is an entry gate, not true vol targeting.",
              "- Prices are dividend/split-adjusted when fetched with --adjust (total return).",
              "- Futures references (copper, gold, yields) are only used as SIGNALS, never traded.",
              "- Basket ideas hold constant weights between rebalances (drift ignored) and earn 0% in cash.",
              "- An OOS Sharpe CI that spans 0 means the result is statistically indistinguishable from luck."]
    (rep_dir / "IDEAS_REPORT.md").write_text("\n".join(lines) + "\n")
    print(f"\nWrote {rep_dir / 'IDEAS_REPORT.md'}")


if __name__ == "__main__":
    raise SystemExit(main())
