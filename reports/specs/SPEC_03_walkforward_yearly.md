# SPEC 03: Year-by-year walk-forward, same-window buy-and-hold, and deflated Sharpe

**Question:** Are the surviving systems consistently positive across different years, or did one
regime (2022+) carry them? Do they beat simply holding SPY, or an equal-weight ETF basket, over the
**same** dates?

## Systems (frozen, no parameter changes and no re-selection)
- A: S&D standard, 0.75-ATR buffer, no trend filter, universe "all" and ETFs
- B: Swing pullback+breakout, universe "all" and ETFs
- C: The SPEC 01 combined system, if it has been built

All at 1.5% risk, 5% weekly cap, $558 start, 5 bps per side.

## Method
- Run each system once over the full history. Equity compounds continuously.
- Slice the daily equity curve into **calendar years**: 2017, 2018, … 2025, and 2026 YTD.
- This is `walkforward.py --mode fixed` in spirit: nothing is fitted in any window, so each year is an
  honest out-of-sample test of rules fixed in 2021.
  - If `walkforward.py` can't take these portfolio runners, add a small `scripts/yearly_slices.py`
    that reads the saved daily equity curves.
  - Report efficiency = mean(2022+ yearly Sharpe) ÷ mean(2017–21 yearly Sharpe). A value well above
    1.5 flags a regime artifact.
- Benchmarks on identical dates:
  - SPY buy-and-hold (adjusted)
  - An equal-weight, monthly-rebalanced basket of the 24 ETFs
- **Deflated Sharpe:** apply `portfolio.deflated_sharpe(observed, n_trials=125, n_days=<OOS days>)` to
  each system's 2022+ Sharpe. Also report it with n_trials = 20 (only the swing/S&D family) to show
  the sensitivity.
- **Concentration:** the share of total P&L from the single best ticker and from the best 10 trading
  days.

## Report
For each system and year, report:
- return %, daily Sharpe, max DD
- % of weeks up
- number of trades
- the SPY return and the ETF-basket return for that year

## Pass/fail (fixed now)
**PASS** ("keep trading small, real edge plausible") requires all of the following:
1. Positive return in at least 6 of the 9 full years (2017–2025).
2. No single year contributes more than 50% of total P&L.
3. The best single ticker contributes less than 25% of P&L.
4. The ETFs-only version is positive in at least 5 of the 9 years.
5. Deflated Sharpe with n_trials = 20 is above 0.

**FAIL** means paper trade only. Nothing gets re-tuned. Separately, report whether the system's full-period Sharpe beat SPY's on the
same dates. If it didn't, say plainly that holding SPY was the simpler choice in this period.
