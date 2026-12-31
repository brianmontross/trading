# Audit Report: the systems behind the Closing Bell Board

Auditor, ai-trading-floor team. Audited 2026-09-24 against data through 2026-09-23. I changed no project scripts.
Tests are in `reports/audit_tests/` and each one saves its output next to it (`*.out`). Run everything from the repo root with `.venv/bin/python`.
Line numbers refer to the files as of this audit. `daily_board.py` is being edited by another agent, so its line numbers may drift.

## Bottom line (out-of-sample first)

- **Supply/demand, all 85 names, no trend filter, 1.5% risk:** out-of-sample (2022 to 2026) Sharpe is **0.77**, 95% CI **[-0.26, 1.80]**, from 292 trades. In-sample (2002 to 2021) it was 0.79 [0.28, 1.30] from 611 trades.
  - I found no look-ahead and no impossible fills. The backtest is mechanically honest.
  - One rule is optimistic: fills that gap through the zone are skipped. If you take them, as a resting limit order really would, **out-of-sample falls to 0.72**.
  - The stop buffer was picked after seeing both windows, so the out-of-sample number is partly contaminated. The report says so.
  - The out-of-sample result agrees with in-sample, but on its own it is **not statistically distinguishable from zero**.
- **Swing pullback+breakout, all names, 1.5%, fills at the open:** out-of-sample Sharpe 0.82 [-0.22, 1.86] from 403 trades. In-sample it was 0.44 [-0.03, 0.91].
  - Mechanically clean.
  - Out-of-sample is about 1.9x in-sample. That points to a favorable regime, not a proven edge.
- **The most important live-side bug:** the board's supply/demand section ignores the 5% weekly risk budget and the remaining buying power. Today it lists 5 buy limits risking **$41.92 in total, against a $27.91 weekly cap**.

## Summary table

| # | Item | Verdict | Severity |
|---|---|---|---|
| 1 | run_sd: zones use only bars up to the leg-out; a touch must come after it | PASS | – |
| 2 | run_sd: fill at min(Open, limit); stop and target fills realistic | PASS | – |
| 3 | run_sd: skips gap-through fills (open below the zone's bottom line) | WARNING | MEDIUM |
| 4 | run_sd: same-bar stop vs target; stop and target on the fill bar | PASS | – |
| 5 | run_sd: sizing, weekly cap, costs | PASS, with a LOW note | LOW |
| 6 | run_sd: stop buffer picked after seeing out-of-sample; trend-filter variant has out-of-sample far above in-sample | WARNING | MEDIUM |
| 7 | swing_rules / run_swing: look-ahead, next-open fills, stops, time exits | PASS | – |
| 8 | run_swing `--exec-at close`: fills at the signal bar's own close | WARNING | LOW |
| 9 | Sharpe computation and the in-sample/out-of-sample split | PASS | – |
| 10 | Small samples, confidence intervals, concentration, survivorship | WARNING | MEDIUM |
| 11 | paper_trade.update / record mechanics | PASS | – |
| 12 | paper_trade vs backtest rule mismatches | WARNING | LOW–MEDIUM |
| 13 | daily_board: supply/demand orders not counted against the weekly budget or remaining buying power | **FAIL** | HIGH |
| 14 | daily_board / paper_trade: an intraday (provisional) bar is treated as final | WARNING | MEDIUM |
| 15 | Board holdings are managed with exits that were never backtested | WARNING | MEDIUM |
| 16 | daily_board / swing_scan: live signals match the tested entry rules | PASS | – |
| 17 | Board add-ons (commit a34c289): `ohlc_upto`, zone-band lookup, stop that never moves down | PASS | – |

---

## 1. run_sd.py: no look-ahead in zones or touches (PASS)

- The leg-out filter uses the prior bar's ATR (`atr[j-1]`, `run_sd.py:59`). The base bars are all earlier than the leg-out (`run_sd.py:64-67`). The zone is therefore known at the leg-out's close.
- `first_touch` searches for a touch starting at `created + 1` (`run_sd.py:85`). A touch can never land on the leg-out bar or earlier.
- The trend filter uses the close and SMA(200) of the bar before the touch (`run_sd.py:122-123`). The SPY market filter is shifted by one bar (`run_sd.py:112`). The volume filter uses bars before the touch (`run_sd.py:125`).
- **Truncation invariance:** in 40 random (ticker, cut date) cases, `find_zones` on data cut at date D matched the full-data zones created up to D exactly. The `scan` "fresh zone" list matched too.
- **Bar-by-bar check:** for all 903 trades, the matching zone was created before the entry bar.
- Command: `.venv/bin/python reports/audit_tests/test_sd.py` (see sections [1] and [2]).

## 2. run_sd.py: fills (PASS)

- Entries fill at `min(Open, proximal)` (`run_sd.py:182`).
- Stop exits fill at `min(stop, Open)`, so a gap down fills worse. Target exits fill at `max(target, Open)` (`run_sd.py:165-168`).
- I checked all 903 trades against the raw parquet bars (tolerance 6e-5 for the 4-decimal rounding):
  - No entry filled above that bar's open or above the zone top.
  - No fill fell outside the bar's high-low range.
  - No stop exit filled better than the stop.
  - No stop was inverted.
- The result is 0 violations (`test_sd.py` [2]).

## 3. run_sd.py: skipping gap-through fills is optimistic (WARNING, MEDIUM)

- `run_sd.py:180-181` skips the trade when the fill bar opens below the zone's bottom (distal) line.
- A resting GTC buy limit cannot do that: it fills at the open. The board itself says "Good-till-cancelled buy limit" (`daily_board.py:658`).
- This rule threw away **91 zone touches**. In 34 of them the open was at or below the stop, which would have meant an immediate small loss (about the costs).
- I re-ran the backtest with those fills taken, patching an in-memory copy of the script:

  | Window | As coded (Sharpe / CAGR) | Honest fills (Sharpe / CAGR) |
  |---|---|---|
  | In-sample | 0.79 / 8.85% | 0.83 / 9.27% |
  | Out-of-sample | 0.77 / 12.09% | 0.72 / 11.43% |

- The live-equivalent out-of-sample number is about **0.72**, not 0.77.
- `paper_trade` already fills these trades, cancelling only when the open is at or below the stop (`paper_trade.py:99`). So the paper ledger and the backtest disagree here.
- **Fix:** at `run_sd.py:180`, change `if np.isnan(o) or o < dist:` to `if np.isnan(o):`. The existing `if entry <= stop: continue` (`:184`) already drops opens below the stop.
- Command: `test_sd.py` [4].

## 4. run_sd.py: same-bar ambiguity (PASS)

- When a bar touches both levels, the code checks the stop before the target (`run_sd.py:165-168`), which is the conservative choice.
- On the fill bar, a stop hit is taken (`:200-201`) and the target is ignored, which is also conservative.
- 0 of 903 trades had a bar where both the stop and the 3R target were inside the bar's range (`test_sd.py` [3]).

## 5. run_sd.py: sizing, weekly cap, costs (PASS, with a LOW note)

- Position size is risk% × equity ÷ (entry − stop), capped by available cash (`run_sd.py:186`). Costs of 5 bps are charged per side (`:186, :192, :148`).
- The weekly cap adds realized losses, the open risk of held positions from their current price, and the new trade's risk (`:189-191`).
- **LOW note:** equity for sizing is `mark(i-1)`, but it is evaluated after the same day's exits have already been credited to cash (`:175`). That mixes today's exit prices into "yesterday's equity".
  - As a result, 12 of 903 trades risk slightly more than 1.5% (maximum 1.57%).
- Realized losses went over 5% of a week's opening equity in 5 of the 355 losing weeks, worst 7.98%, in March 2020.
  - Those overshoots come from gaps through the stops. The cap limits planned risk only, and that is the expected behavior.
- Command: `test_sd.py` [5].

## 6. run_sd.py: parameter selection and regime (WARNING, MEDIUM)

- `STOP_BUFFER_ATR = 0.75` (`run_sd.py:48`) was picked after 0.05 failed. Buffers of 0.25 to 1.0 were then compared in both windows. `reports/SD_REPORT.md` discloses this honestly.
  - The plateau is reassuring (the parameter was not fit to one lucky value).
  - Even so, the out-of-sample window is no longer fully out-of-sample.
- The trend-filter variant (all names, trend filter on) has in-sample Sharpe 0.47 and out-of-sample 1.38, an efficiency of about 2.9.
  - Out-of-sample that far above in-sample is a regime artifact. **Do not use 1.38 as the expectation.**
- Command: `.venv/bin/python reports/audit_tests/test_stats.py`

## 7. swing_rules.py / run_swing.py (PASS)

- Every feature is causal.
  - The prior 20-day closing high uses `shift(1)` (`swing_rules.py:51`), and so does the prior 10-day low (`swing_rules.py:52`).
  - ATR, SMA and RSI are rolling or ewm calculations that include the current bar only.
- Truncation invariance: 50 cases matched for features, entry signals and exit signals.
- In `exec_at="open"` mode, entries fill at the next bar's open (`run_swing.py:144-146`). The stop is set from that fill minus k × ATR measured on the signal bar.
- Stops fill at `min(stop, Open)`. On the entry bar they fill at the stop (`run_swing.py:153-154`).
- I checked all 1,575 trades against the raw bars:
  - Every entry equals the open of its entry bar.
  - Every entry had a signal on the prior bar.
  - Every stop equals the open minus k × ATR of the signal bar.
  - Rule exits fill at the open.
  - No exit falls outside its bar's range.
- The result is 0 violations. Command: `.venv/bin/python reports/audit_tests/test_swing.py` [1][2].
- Realized weekly loss went over 5% in 4 of 500 losing weeks (worst 5.73%), from gaps (`test_swing.py` [4]).

## 8. run_swing.py `--exec-at close` (WARNING, LOW)

- `run_swing.py:186` fills at the close of the same bar whose close produced the signal. A trader can only approximate this with a market-on-close order placed from a near-close price.
- The difference is small. Out-of-sample Sharpe is 0.82 filling at the open and 0.85 at the close; in-sample it is 0.44 and 0.43.
- So the board's line "Buy at the close or the next open (tested: about the same)" holds up. Keep the open-fill number as the headline.
- Command: `test_swing.py` [3].

## 9. Statistics (PASS)

- Sharpe uses daily equity returns × √252 (`run_swing.py:211`), not per-trade returns.
- Trades are assigned to in-sample or out-of-sample by entry date. The equity series runs continuously across the boundary, so a few trades that straddle it land in the out-of-sample equity. This is a negligible effect.

## 10. Sample size, concentration, survivorship (WARNING, MEDIUM)

- **Confidence intervals:** both out-of-sample confidence intervals include 0 (supply/demand [-0.26, 1.80]; swing [-0.22, 1.86]).
  - Supply/demand's in-sample CI does not include 0 ([0.28, 1.30] over 19 years). Its out-of-sample result is consistent with that, but not independent proof.
- **Concentration** (`test_stats.py`):

  | System | Top ticker's share of out-of-sample P&L | Top 5 trades' share of out-of-sample P&L |
  |---|---|---|
  | Supply/demand | 15% | 44% |
  | Swing | 22% (LLY) | **65%** |

  - The swing out-of-sample result rests on a handful of trades.
- **Survivorship:** the stock list is today's winners (PLTR, SOFI, COIN, NVDA and others). Many of them have no data for most of the in-sample years.
  - The ETF-only runs are the unbiased check, and they are weaker. Supply/demand ETF-only out-of-sample Sharpe is 0.39 (`reports/SD_REPORT.md`).

## 11. paper_trade.py mechanics (PASS)

I built synthetic bars in a temporary data directory with an in-memory ledger (`paper/ledger.csv` was not touched).

| Case | Expected behavior | Result |
|---|---|---|
| Supply/demand limit | Fills at min(Open, limit) | PASS |
| Stop hit on the fill bar | Exits at the stop | PASS |
| Open at or below the stop | Order cancelled | PASS |
| Target on the fill bar | Ignored | PASS |
| Next bar gaps over the target | Fills at the open | PASS |
| Swing entry | Fills at the next open; stop = open − k × ATR | PASS |
| 15-bar time exit | Counted the same way as run_swing | PASS |
| Running `update` twice on the same data | No change | PASS |

Command: `.venv/bin/python reports/audit_tests/test_paper.py`.

## 12. paper_trade vs the backtests (WARNING, LOW–MEDIUM)

- **Gap-through fills:** paper fills when the open is between the stop and the zone bottom. The backtest skips those (see item 3). After the fix in item 3, the two agree.
- **Pending-order lifetime:** a pending supply/demand order expires after 20 bars (`paper_trade.py:44, :99`). The backtest keeps a zone for 120 bars from creation (`run_sd.py:47`). Only zones within 5% of price are logged (`paper_trade.py:156`).
- **Swing rule exits:** paper books them at that day's close (`paper_trade.py:127-131`). The backtest exits at the next open. This is disclosed, and the difference is small (item 8).
- **No portfolio rules:** paper logs every signal with no ranking, no 5-position limit and no weekly cap. Its R-multiples are a fair per-signal score, but its "equity" is not the backtested portfolio.
- `paper_trade.py:103-105` ("closed below stop" while Low > limit) can never trigger. It is harmless.

## 13. daily_board.py: supply/demand orders bypass the weekly risk budget and buying power (FAIL, HIGH)

- The swing buys correctly check `used + risk > budget` and then deduct from the running `used` and `bp` (`daily_board.py:355-359`).
- The supply/demand loop (`daily_board.py:369-381`) does neither.
  - It never checks or adds to `used`.
  - It sizes each card against the original `args.buying_power`, not the buying power left after other orders.
- Today it recommends 5 buy limits (HYG, SOFI, XLF, EPD, MU) at 1.5% each: **$41.92 total risk against a $27.91 weekly cap (7.5% of equity)**.
  - Each card is sized down to the full buying power separately, so their costs add up to several times the cash available.
  - This breaks the tested rule (`run_sd.py:189-191`) and the user's 5% weekly limit.
- **Minimal fix**, in the loop at `daily_board.py:375-381`:
  - Replace `args.buying_power` with the running `bp`.
  - Then add: `if z["cost"] < 5: z["note"] = "Needs buying power."` / `elif used + z["risk"] > budget: z["note"] = "Weekly risk budget is used up."` / `else: used += z["risk"]; bp -= z["cost"]`.
  - Show blocked cards as blocked, the way the swing buys are shown.
- Reproduce: `.venv/bin/python -c "import sys;from pathlib import Path;sys.path.insert(0,'.claude/skills/the-trading-floor/scripts');import run_sd,run_swing as rs;z=run_sd.scan(rs.load(Path('data'),rs.UNIVERSES['all']),558.21,0.015);z=z[(z.pct_above_zone>=0)&(z.pct_above_zone<=5)].drop_duplicates('ticker');print(len(z),(z.shares*(z.buy_limit-z.stop)).sum())"`

## 14. Provisional (intraday) bars treated as final (WARNING, MEDIUM)

- `--provisional` (`daily_board.py:277`) only changes the badge (`:561`). Every signal is still computed from the last bar as if it were final.
  - This includes swing setups, which read the intraday "close".
  - It also includes new supply/demand zones: a leg-out candle that is still forming can create a zone, and the intraday low decides whether a zone counts as "fresh".
- Without the flag, the board shows "Final: official closing prices" and never checks the bar's timestamp.
- In `paper_trade.update`, a provisional bar moves `last_date` forward (`paper_trade.py:89-90, :132`). When the final bar replaces it, that bar is never reprocessed. An intraday bar becomes permanent in the forward test.
- **Fix:**
  - When `--provisional` is set (or the last bar's date is today and it is before 16:00 ET), drop the last bar before computing supply/demand zones, or label the output "not actionable".
  - In paper_trade, skip any bar dated today before the close.

## 15. Holdings exits are untested (WARNING, MEDIUM)

- Board holdings use a chandelier stop (22-day highest close − 3 × ATR) plus a close below the 50-day average (`swing_scan.py:42-62`).
- No backtest in `scripts/` tests that exit combination. The tested swing exits are different: a close above the 5-day average, the prior 10-day low, 15 bars, or the initial ATR stop.
- Trades opened from board signals should follow the exits shown on their card. Those exits match the tested rules (`daily_board.py:613-624`).

## 16. Live entry signals match the tested rules (PASS)

- `daily_board.analyze` and `swing_scan` call the same `swing_rules.entry_signal` on the last bar, and rank by the same score.
- Supply/demand cards come from `run_sd.scan`. Scan uses the same `find_zones` and `STOP_BUFFER_ATR` (0.75) and a 3R target.
- Small differences:
  - The displayed stop is close − k × ATR. The tested stop is open − k × ATR, and the board tells the user to re-check it from the actual fill.
  - The supply/demand target is 3R from the limit price, not from a gapped fill.
  - Neither swing list enforces the 5-position maximum.

## 17. Board add-ons from commit a34c289 (PASS)

- **`ohlc_upto`** (`daily_board.py:54-64`) filters to `Date <= ASOF`. With asof set to 2024-03-15 and to 2025-12-31, no returned bar was after the cut date.
  - It only feeds the charts. Signals don't use it.
- **Zone-band lookup** (the loop that re-calls `run_sd.find_zones` and matches on `proximal.round(2) == buy_limit`) uses the same causal zone finder.
  - For all 5 of today's cards, the matched zone is the scanned fresh zone: same age, same stop, exactly one candidate each.
  - A collision with an older zone at the same rounded price could only change the drawn band, not the order.
- **`holding_plan(..., current_stop)`** (`swing_scan.py:42-62`) keeps a working stop only when it is above the chandelier stop.
  - A lower stop is ignored, so a stop is never lowered, and NaN is ignored.
  - `daily_board.py:317` passes the CSV's optional `stop` column.
  - The exit logic itself is still untested (item 15).
- Command: `.venv/bin/python reports/audit_tests/test_board_addons.py`

---

## Overall assessment

The two backtests are **mechanically clean**:
- no look-ahead (the truncation tests pass);
- no impossible fills (2,478 trades checked against raw bars);
- no inverted stops;
- conservative handling when stop and target fall in the same bar;
- Sharpe computed from daily returns.

The honest expectations are a range, not a point:
- **Supply/demand:** out-of-sample Sharpe about 0.7, with a wide CI that includes 0. It is the more credible system because its in-sample record over 2002–2021 is significant.
- **Swing:** out-of-sample about 0.8, but in-sample is only about 0.4 and 65% of the out-of-sample P&L comes from 5 trades.

Neither result is proven by out-of-sample alone. The forward paper test is the right next evidence.

**Fix before relying on the board:**
1. Item 13: add the weekly budget and running buying-power check to the supply/demand cards.
2. Item 14: stop treating an intraday bar as final.
3. Item 3: include gap-through fills in the supply/demand backtest, so it matches the GTC order the user actually places and the paper ledger.
