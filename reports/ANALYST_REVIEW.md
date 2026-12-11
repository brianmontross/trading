# Analyst Review: what the evidence supports for a ~$558 cash account

*Strategy Analyst, 2026-09-24. Plain-English read of the existing reports. No new backtests were run
for this review. Every number below is a historical backtest result from the stated universe and
period. None of it is a forecast.*

## The short version

1. **Two systems are worth continuing, and only as small, rule-based trades:**
   standard supply & demand (S&D) demand zones and the swing breakout / pullback+breakout
   setups. Nothing we tested is proven. Both are "promising, not proven."
2. **Plan for about 0–12% a year and a 15–25% drawdown.** Don't plan for steady weekly gains.
   In the tests, 40–46% of weeks lost money.
3. **Position size is the biggest risk right now.** Putting about 70% of the account in one name
   with a stop about 10% away risks about 7% of the account on one trade. That is 4–5x your own
   1.5% rule, and more than your whole 5% weekly budget in a single trade.
4. After roughly **125 variants tested**, the best numbers are inflated by luck. When we correct
   for that, none of the systems clearly beats "could be luck" on its own. The next tests (below)
   are designed to settle this without more tuning.

## What held up, and what didn't

The swing and S&D reports use data from 2017 on. In-sample (IS) is 2017–2021 and out-of-sample (OOS)
is 2022–Sep 2026, about 4.7 years. All results assume 1.5% risk per trade, a 5% weekly cap,
fractional shares, and costs of 5 bps per side.

| System (universe "all" = 24 ETFs + 61 stocks) | IS Sharpe | OOS Sharpe | OOS CAGR | OOS max DD | Verdict |
|---|---|---|---|---|---|
| S&D standard, 0.75-ATR stop buffer, no trend filter | 0.79 | 0.77 | 12.1% | -16.7% | Most consistent across both windows. **Caveat:** the buffer was picked after seeing both windows. |
| S&D standard, ETFs only (no survivorship bias) | 0.59 | 0.39 | 3.2% | -10.0% | Weaker. This is the most honest number for S&D. |
| Swing pullback+breakout | 0.44 | 0.82 | 11.5% | -24.7% | OOS is almost 2x IS, which points to the 2022+ market, not a proven edge. |
| Swing breakout only | 0.18 | 0.87 | 12.6% | -21.8% | Same issue: weak IS, strong OOS. |
| Swing pullback only | 0.26 | -0.09 | -1.7% | -21.3% | **Failed.** Don't trade it alone. |
| S&D + 200-day trend filter | 0.47 | 1.38 | 21.8% | -13.5% | Looks great OOS, but IS was weak. Don't adopt it because of the OOS number. |
| Book variants A–N | mixed | mixed | — | up to -41% | None beat the standard rules in both windows. The full book rules (G/H) produced only 3–33 trades, too few to judge. |
| Overnight / "close predicts the open" | — | — | — | — | Edges of about 0.1% per night, smaller than trading costs. **Not tradeable.** |
| 50-idea batch (2018+ OOS) | — | 0.48–0.73 blended | 1.6–2.9% | — | Only 10 of 50 beat buy-and-hold. SPY buy-and-hold alone had a Sharpe of 0.81. |

**How to read this:**
- A Sharpe of about 0.8 over 4.7 years has a 95% range of roughly **-0.1 to +1.7**, so on its own it
  could be zero.
- SPY buy-and-hold had a Sharpe of about 0.8 in 2018+. Our best systems roughly **matched** simply
  holding the index on a risk-adjusted basis. They did not clearly beat it. (The windows differ;
  spec 3 compares them on the same dates.)
- The stock list is today's popular survivors, which flatters any stock result. On ETFs alone, the
  results are consistently weaker: S&D OOS 0.39, and swing pullback+breakout IS 0.34 / OOS 0.76.
- In the swing IS results, the stock-only rows show about 20% of weeks up and 25% down. Most weeks had
  no stock trade, so treat stock-only IS numbers as thin.

## Expected ranges for this account (bounded to 2017–2026, these universes)

These are the ranges seen across the IS and OOS rows of the systems worth continuing, not a
forecast.

- **Yearly:** about 3–12% in the average year, and a bad multi-year stretch could come out near zero.
  The IS years (2017–21) of pullback+breakout returned about 4%/yr. On $558, that is about **$20–$70 in
  a year**, before any real-world slippage beyond the modeled 5 bps.
- **Drawdown:** a -13% to -25% decline from a peak happened in every system. On $558, that is **$75–$140
  down** before a recovery, and recoveries took months.
- **Weekly:** the average week was +0.2% (**about $1**). Up weeks were 51–56%, and down weeks were
  35–46%. The worst week was about -5% to -6% (**about -$30**), and the worst month was -7% to -10%.
- **Trades:** about 4–7 a month across the whole universe. A win rate of 40–55% is normal for these
  systems, so losing streaks of 5–8 trades should be expected.

**Is "steady weekly gains" realistic?** No, not at the weekly level. Even the best systems lost money
in about 2 of every 5 weeks. The edge, if real, appears over months: up months were about 55–65%.
At $500, a whole year's expected gain is smaller than one bad week can be. The honest goal for this
account is to **follow the rules, keep losses small, and learn**. A few dollars a week is not a
realistic target. Anything that promises smooth weekly income would have to take hidden risk.

## Position concentration: the most important practical issue

The rule is 1.5% risk per trade, which is **about $8.40** on $558. Position size = risk dollars ÷ stop
distance.

| Stop distance | Position size at 1.5% risk | Share of account |
|---|---|---|
| 10% below entry | $84 | ~15% |
| 5% below entry | $167 | ~30% |
| 3% below entry | $279 | ~50% |

A position of about 70% (~$390) with a stop 10% away risks **about $39, or 7% of equity**. That is 4–5x the
1.5% rule and more than the whole 5% weekly budget in one trade. It is also not what was backtested:
every result above assumes 1.5–2% risk per trade.

**Stops don't cap overnight gaps.** The backtests fill a gapped stop at the worse open price, so the
real loss on a gap day can go past the stop. A single 70% position turns one bad earnings gap into a
double-digit account loss.

**Recommendation:** size every position from the stop, not from conviction. If the math gives a tiny
position, that's the rule working. Fractional shares make this possible on Webull.

## The multiple-testing caveat

We have tested about 50 ideas, 18 swing configurations, 6 S&D configurations, about 38 book configurations,
and 12 overnight conditions, so roughly **125 variants**. When you pick the best of that many, luck
alone produces impressive numbers.

The kit's deflated-Sharpe check is `portfolio.deflated_sharpe`. With about 1,190 OOS days, an expected
"best of pure noise" is roughly **0.9 Sharpe for 20 tries and about 1.15 for 100 tries** (an
approximate value from the kit's formula). Every OOS Sharpe we observed at 0.77–0.87 sits at or below
that bar, and the 1.38 trend-filter result doesn't clear it convincingly.

What counts in the systems' favor:
- They are simple, and their rules were mostly fixed before testing.
- The S&D standard rules gave similar numbers in two separate windows.

That is supporting evidence, not proof. **We should stop generating new variants.** The next step is
to test the few survivors in ways that can fail, using rules fixed in advance.

## Next tests (specs written, criteria fixed before running)

- `reports/specs/SPEC_01_combined_budget.md`: S&D standard + swing pullback+breakout sharing one
  1.5%/5% risk budget, the way the account would actually trade them together.
- `reports/specs/SPEC_02_dividend_universe.md`: the same unchanged rules on dividend payers with a
  trailing yield of 2.5% or more, using a point-in-time yield with no look-ahead.
- `reports/specs/SPEC_03_walkforward_yearly.md`: year-by-year walk-forward, a same-window
  buy-and-hold comparison, and a deflated Sharpe for the surviving systems.

If a system fails its spec, it goes to **paper trading only**. It doesn't get re-tuned.
