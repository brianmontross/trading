# SPEC 02: Dividend-payer sub-universe (point-in-time yield of 2.5% or more)

**Question:** The user prefers dividend payers. Do the **unchanged** S&D standard and swing
pullback+breakout rules work on names that actually yielded 2.5% or more *at the time of the signal*?

## Universe & data
- Candidates are every ticker in `run_swing.py` ETFS + STOCKS.
- Data Engineer: fetch each ticker's cash-dividend history (ex-dates and amounts) from Yahoo into
  `./data/dividends/<T>.parquet`.
- **Don't** use `data/fundamentals.json`. It holds today's yield, which is look-ahead, and it's an
  account file.
- **Point-in-time yield** at bar t = sum of the dividends with an ex-date in (t − 365 days, t] ÷ the
  *unadjusted* Close at t.
  - A ticker is eligible on bar t only if that yield is 2.5% or more **and** at least 4 dividends were
    paid in the prior 400 days, which drops one-off specials.
  - Eligibility is checked at the signal bar, using data to t only.
- Expected eligible names include O, MAIN, ARCC, VZ, T, MO, PFE, ABBV, ENB, EPD, LTC, WHF, KO, PM,
  DUK, SO, XLU, HYG, TLT, IEF, and VNQ. The actual list is whatever the rule gives on each date.
- **Caveats to print:** price and dividend data can be split/dividend-adjusted, and the yield must use
  unadjusted prices. The stock list is still today's survivors, and high-yield names that cut or
  delisted are missing, which flatters the results.

## Entry / exit / stop (unchanged, nothing re-tuned)
- **S&D:** `run_sd.py` standard rules. Stop at 0.75 ATR under the distal line, 3R target, 15-bar max
  hold, no trend filter.
- **Swing:** `swing_rules.py` pullback and breakout, with their existing stops and exits. Max hold is
  15 bars.
- Run each system separately (same as the existing reports). Also run the SPEC 01 combined runner if it
  already exists.

## Sizing
- 1.5% risk per trade, 5% weekly cap, at most 5 positions, $558 start, fractional shares, 5 bps per
  side.
- Dividends received while holding count as return on the ex-date in both the dividend universe and
  the "all" baseline, so the comparison is fair. If the runner can't credit dividends, say so and use
  adjusted closes for P&L consistently in both.

## Windows
- IS: 2017–2021
- OOS: 2022 to latest (lead number)

## Report
For each system and window, report the same columns as `SD_REPORT.md`, plus:
- the average number of eligible names per day
- the share of trades in ETFs vs stocks

## Pass/fail (fixed now)
**PASS** requires all of the following:
1. Daily Sharpe is 0.4 or more in **both** IS and OOS.
2. At least 60 trades in each window. With fewer, the verdict is "insufficient data", not pass.
3. OOS Sharpe is no more than 0.2 below the same system on the full "all" universe.

A pass means a dividend filter is *acceptable* for this user's preference. It doesn't mean dividend
stocks are *better*. Don't claim they are better unless the dividend OOS Sharpe beats "all" by 0.3 or
more **and** the IS Sharpe does too.
