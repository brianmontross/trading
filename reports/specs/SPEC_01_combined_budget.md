# SPEC 01: S&D + swing under one shared risk budget

**Question:** The account can't run the two systems separately. Do the S&D standard rules and swing
pullback+breakout still hold up when they compete for the same cash and the same weekly risk budget,
starting from $558?

**Runner:** This needs a new portfolio runner, `scripts/run_combined.py`. `simulate()` can't do it
because it has no sizing and no ranking. Reuse the signal and fill logic from `run_sd.py` and
`swing_rules.py`/`run_swing.py` unchanged. **Don't modify those files.**

## Universe & data
- Daily adjusted bars from `./data`. Use `run_swing.py` ETFS (24) + STOCKS (61) = "all". Also run ETFS
  alone as the survivorship-free check.
- Starting capital: $558 cash account. Fractional shares. Cash earns 0%. Proceeds settle T+1 (as in
  `run_swing.py`).

## Entry (unchanged from existing reports)
- **S&D leg:** `run_sd.py` standard demand zones, first touch only. Place a buy limit at the proximal
  line, fill at min(Open, proximal). Skip the zone if the bar opens below the distal line. **No trend
  filter.**
- **Swing leg:** `swing_rules.py` setups pullback and breakout. The signal is taken at the close and
  filled at the next open.

## Exit & stop (unchanged)
- **S&D:** the stop is the distal line minus 0.75 × ATR(14). The target is 3R. Exit at the close after a
  15-bar max hold. Check the stop before the target.
- **Swing:** the stop is the fill minus 2.5 ATR (pullback) or 2.0 ATR (breakout). Exit as the rules
  say. Max hold is 15 bars.
- A gapped stop fills at min(stop, Open). Assert `stop < entry` on every trade.

## Sizing & shared budget
- Risk 1.5% of current equity per trade. Shares = risk dollars ÷ (entry − stop), capped by the cash
  available. Minimum order is $5.
- **One** weekly cap for both legs combined: realized loss this week + open risk + new risk must be
  5% or less of the equity at the start of the week.
- Hold at most 5 positions in total, and only one position per ticker across both legs.
- Priority when both legs signal on the same day, fixed before the run:
  1. S&D limit fills first, because they are resting orders.
  2. Then swing entries by their existing rank.
- Costs are 5 bps per side.

## Windows
- IS: 2017-01-01 to 2021-12-31
- OOS: 2022-01-01 to latest (lead number)
- Parameter neighbors, reported only and not used for selection: S&D buffer 0.5 / 0.75 / 1.0 ATR.

## Report
For each window and universe, report:
- CAGR, daily Sharpe with 95% CI, and max DD
- % of weeks and months up
- Worst week and worst month
- Trades, trades per month, and win rate
- Share of P&L by leg
- Correlation of weekly returns between the two legs, computed on standalone runs
- The largest single-position % of equity and the largest single-trade loss as % of equity

## Pass/fail (fixed now)
**PASS** requires all of the following:
1. Universe "all": combined daily Sharpe is 0.5 or more in **both** IS and OOS, with at least 100
   trades in each window.
2. Combined OOS max DD is no worse than the better single leg's OOS max DD + 5 points.
3. ETFs only: combined Sharpe is above 0.3 in both windows.
4. All three S&D buffer neighbors are positive in both windows.

**Otherwise FAIL.** On a fail, report as-is, don't adjust priority or caps, and fall back to paper
trading.
