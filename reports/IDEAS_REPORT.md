# 50-Idea Diversified Research Batch

In-sample: inception to 2017-12-31. **Out-of-sample: 2018-01-01 to latest** (lead number). All parameters were fixed before running; nothing was tuned. Returns are **net of costs** (5 bps per side for ETFs, 10 bps for crypto/VIX products). Flat periods earn 0% (no cash yield).

## Headline

- Ideas run: **50**
- Positive OOS net Sharpe: **35 / 50**
- OOS Sharpe > 0.5: **14**; 95% CI entirely above 0: **7**
- Held up (Sharpe > 0.3 in BOTH IS and OOS): **15**
- Beat buy-and-hold of the same asset (OOS Sharpe): **10 / 50**
- Average absolute pairwise OOS correlation: **0.14**
- With 50 tries, the best single OOS Sharpe is expected to look good by luck alone; judge the group, not the winner.

## Portfolios (out-of-sample, inverse-vol, 1-day-lagged weights)

| Portfolio | Legs | OOS Sharpe | OOS CAGR | OOS Max DD |
|---|---|---|---|---|
| All 50 ideas, equal risk | 50 | 0.48 | 1.6% | -7.3% |
| Chosen from IS only (IS Sharpe > 0.3, >= 20 trades) | 23 | 0.73 | 2.9% | -6.7% |
| SPY buy-and-hold (reference) | 1 | 0.81 | | |

Note: an equal-risk blend runs at low volatility; compare Sharpe and drawdown, not raw CAGR.

## All 50 ideas

| # | Idea | Category | Asset | IS Sharpe | **OOS Sharpe** | OOS 95% CI | OOS B&H | OOS CAGR | OOS MaxDD | OOS trades | In mkt |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | spy_200d_trend | Trend | SPY | 0.63 | **0.81** | [0.14, 1.47] | 0.81 | 9.8% | -19.5% | 25 | 83% |
| 2 | tlt_200d_trend | Trend | TLT | 0.30 | **-0.31** | [-0.98, 0.35] | -0.08 | -3.8% | -49.3% | 60 | 50% |
| 3 | gld_turtle_ls | Trend | GLD | -0.17 | **0.50** | [-0.17, 1.16] | 0.86 | 6.2% | -27.6% | 28 | 68% |
| 4 | oil_tsmom_12m | Trend | USO | -0.09 | **0.28** | [-0.38, 0.94] | 0.33 | 3.8% | -74.2% | 94 | 100% |
| 5 | dollar_tsmom_6m | Trend | UUP | 0.23 | **0.38** | [-0.28, 1.05] | 0.62 | 2.4% | -13.5% | 39 | 100% |
| 6 | btc_ema_trend | Trend | BTC-USD | nan | **0.86** | [-0.04, 1.76] | 0.84 | 21.9% | -35.4% | 6 | 56% |
| 7 | yen_tsmom_3m | Trend | FXY | 0.39 | **0.10** | [-0.57, 0.76] | -0.44 | 0.5% | -15.3% | 100 | 100% |
| 8 | ags_keltner_ls | Trend | DBA | 0.02 | **-0.32** | [-0.99, 0.34] | 0.56 | -3.6% | -43.2% | 74 | 50% |
| 9 | copper_tsmom_6m | Trend | CPER | 0.52 | **0.12** | [-0.55, 0.78] | 0.43 | -0.1% | -38.8% | 88 | 100% |
| 10 | energy_adx_ls | Trend | XLE | -0.28 | **0.33** | [-0.34, 0.99] | 0.49 | 4.1% | -35.5% | 48 | 31% |
| 11 | spy_rsi2_pullback | Mean reversion | SPY | 0.44 | **0.42** | [-0.24, 1.09] | 0.81 | 2.6% | -12.8% | 78 | 16% |
| 12 | qqq_ibs_bounce | Mean reversion | QQQ | 0.54 | **0.76** | [0.10, 1.43] | 0.90 | 11.4% | -17.8% | 261 | 47% |
| 13 | iwm_3_down_days | Mean reversion | IWM | 0.46 | **-0.28** | [-0.94, 0.39] | 0.47 | -2.6% | -31.5% | 109 | 14% |
| 14 | xlu_bollinger_mr | Mean reversion | XLU | -0.09 | **0.45** | [-0.22, 1.11] | 0.49 | 2.0% | -7.9% | 20 | 6% |
| 15 | gld_rsi2_ls | Mean reversion | GLD | -0.19 | **-0.22** | [-0.89, 0.44] | 0.86 | -3.2% | -32.6% | 222 | 48% |
| 16 | euro_zscore_ls | Mean reversion | FXE | -0.26 | **0.22** | [-0.45, 0.88] | -0.03 | 1.0% | -8.4% | 84 | 56% |
| 17 | tlt_williams_r | Mean reversion | TLT | 0.41 | **-0.10** | [-0.76, 0.57] | -0.08 | -1.6% | -33.9% | 72 | 47% |
| 18 | spy_bear_rally_short | Mean reversion | SPY | 0.31 | **-0.10** | [-0.76, 0.57] | 0.81 | -0.6% | -13.0% | 20 | 5% |
| 19 | ewj_stoch_bounce | Mean reversion | EWJ | 0.17 | **0.54** | [-0.13, 1.20] | 0.50 | 6.1% | -24.4% | 61 | 35% |
| 20 | btc_crash_buy | Mean reversion | BTC-USD | nan | **0.27** | [-0.63, 1.17] | 0.84 | 2.6% | -19.2% | 4 | 4% |
| 21 | spy_calm_vol_curve | Volatility | SPY | 0.51 | **0.88** | [0.22, 1.55] | 0.81 | 10.8% | -23.8% | 122 | 78% |
| 22 | spy_vol_spike_buy | Volatility | SPY | 0.13 | **-0.07** | [-0.74, 0.59] | 0.81 | -1.3% | -32.2% | 11 | 4% |
| 23 | short_vol_carry | Volatility | VIXY | 1.22 | **0.38** | [-0.29, 1.04] | -0.37 | 6.9% | -66.7% | 122 | 78% |
| 24 | qqq_vol_gate | Volatility | QQQ | 0.25 | **0.66** | [-0.00, 1.33] | 0.90 | 7.0% | -17.0% | 54 | 51% |
| 25 | tlt_flight_to_safety | Cross-asset | TLT | 0.29 | **-0.22** | [-0.89, 0.44] | -0.08 | -2.8% | -39.5% | 68 | 31% |
| 26 | spy_credit_signal | Cross-asset | SPY | 0.52 | **0.75** | [0.09, 1.42] | 0.81 | 8.8% | -33.3% | 78 | 71% |
| 27 | spy_copper_gold | Cross-asset | SPY | 0.51 | **0.49** | [-0.17, 1.16] | 0.81 | 4.8% | -31.5% | 94 | 50% |
| 28 | eem_weak_dollar | Cross-asset | EEM | 0.23 | **0.64** | [-0.03, 1.30] | 0.40 | 7.4% | -21.1% | 38 | 34% |
| 29 | xlf_rising_rates | Cross-asset | XLF | 0.15 | **0.28** | [-0.39, 0.94] | 0.53 | 2.9% | -32.2% | 77 | 51% |
| 30 | gld_breakeven | Cross-asset | GLD | 0.20 | **0.19** | [-0.48, 0.85] | 0.86 | 1.6% | -26.5% | 76 | 63% |
| 31 | iwm_relative_strength | Cross-asset | IWM | 0.35 | **0.17** | [-0.49, 0.84] | 0.47 | 1.4% | -36.0% | 59 | 39% |
| 32 | qqq_semis_lead | Cross-asset | QQQ | 0.60 | **0.69** | [0.03, 1.36] | 0.90 | 10.0% | -30.2% | 86 | 62% |
| 33 | spy_turn_of_month | Calendar | SPY | 0.14 | **0.42** | [-0.25, 1.08] | 0.81 | 3.1% | -10.9% | 105 | 24% |
| 34 | iwm_halloween | Calendar | IWM | 0.54 | **0.21** | [-0.46, 0.87] | 0.47 | 2.1% | -41.1% | 8 | 49% |
| 35 | tlt_month_end | Calendar | TLT | 0.41 | **0.35** | [-0.32, 1.01] | -0.08 | 2.1% | -13.8% | 105 | 29% |
| 36 | tlt_quarter_end_rebal | Calendar | TLT | 0.30 | **-0.25** | [-0.91, 0.42] | -0.08 | -0.9% | -12.5% | 27 | 7% |
| 37 | spy_opex_week | Calendar | SPY | 0.29 | **-0.25** | [-0.92, 0.41] | 0.81 | -2.3% | -29.4% | 105 | 28% |
| 38 | xlk_obv_trend | Volume/pattern | XLK | 0.48 | **0.93** | [0.26, 1.59] | 0.95 | 13.6% | -17.7% | 81 | 60% |
| 39 | iwm_volume_capitulation | Volume/pattern | IWM | 0.14 | **-0.13** | [-0.80, 0.53] | 0.47 | -2.1% | -38.2% | 12 | 5% |
| 40 | qqq_nr7 | Volume/pattern | QQQ | -0.62 | **-0.22** | [-0.88, 0.45] | 0.90 | -3.9% | -44.4% | 270 | 48% |
| 41 | slv_squeeze | Volume/pattern | SLV | -0.08 | **0.45** | [-0.21, 1.12] | 0.61 | 4.9% | -13.6% | 19 | 12% |
| 42 | eth_vs_btc | Crypto | ETH-USD | nan | **0.80** | [-0.10, 1.70] | 0.44 | 20.4% | -32.5% | 35 | 39% |
| 43 | xly_defensive_short | Short | XLY | -0.26 | **-0.35** | [-1.01, 0.32] | 0.55 | -6.4% | -55.7% | 62 | 44% |
| 44 | qqq_downtrend_short | Short | QQQ | -0.17 | **-0.12** | [-0.79, 0.54] | 0.90 | -1.4% | -27.3% | 15 | 10% |
| 45 | sector_momentum | Cross-sectional | UNIV | 0.66 | **0.51** | [-0.16, 1.17] | 0.73 | 7.9% | -31.3% | 75 | 99% |
| 46 | country_momentum | Cross-sectional | UNIV | 0.38 | **0.47** | [-0.19, 1.14] | 0.57 | 8.1% | -45.6% | 73 | 94% |
| 47 | lowvol_sectors | Cross-sectional | UNIV | 0.77 | **0.60** | [-0.07, 1.26] | 0.73 | 8.5% | -29.7% | 54 | 100% |
| 48 | sector_reversal | Cross-sectional | UNIV | 0.51 | **0.49** | [-0.17, 1.16] | 0.73 | 9.1% | -50.4% | 433 | 100% |
| 49 | pairs_ko_pep | Cross-sectional | UNIV | 0.30 | **-0.31** | [-0.97, 0.36] | 0.51 | -2.2% | -26.2% | 66 | 51% |
| 50 | gtaa5 | Cross-sectional | UNIV | 0.64 | **0.78** | [0.11, 1.44] | 0.72 | 5.5% | -9.1% | 58 | 98% |

## Hypotheses

1. **spy_200d_trend** — US stocks: own them only above the 200-day average (sidesteps long bear markets).
2. **tlt_200d_trend** — Long Treasuries: same 200-day filter on bonds (avoids rate-hiking cycles).
3. **gld_turtle_ls** — Gold: 55/20-day turtle breakout, long AND short.
4. **oil_tsmom_12m** — Crude oil: 12-month time-series momentum, long/short.
5. **dollar_tsmom_6m** — US dollar index: 6-month momentum, long/short (FX trends persist).
6. **btc_ema_trend** — Bitcoin: 20/100-day EMA trend, long or cash.
7. **yen_tsmom_3m** — Japanese yen: 3-month momentum, long/short.
8. **ags_keltner_ls** — Agriculture basket: Keltner-channel breakout, long/short.
9. **copper_tsmom_6m** — Copper: 6-month momentum, long/short (industrial cycle).
10. **energy_adx_ls** — Energy stocks: trade only strong ADX trends, both directions.
11. **spy_rsi2_pullback** — S&P 500: buy RSI(2)<10 dips inside an uptrend, sell above 5-day average.
12. **qqq_ibs_bounce** — Nasdaq-100: buy closes near the day's low (IBS<0.2), sell near highs.
13. **iwm_3_down_days** — Small caps: buy after 3 straight down closes, sell on the first up close.
14. **xlu_bollinger_mr** — Utilities: buy lower-Bollinger-band stretches with an RSI filter.
15. **gld_rsi2_ls** — Gold: fade RSI(2) extremes in both directions.
16. **euro_zscore_ls** — Euro FX: fade 2-sigma moves from the 20-day mean, long/short.
17. **tlt_williams_r** — Long Treasuries: buy Williams %R < -90 oversold.
18. **spy_bear_rally_short** — S&P 500: SHORT overbought RSI(2) rallies while below the 200-day.
19. **ewj_stoch_bounce** — Japan equities: stochastic oversold cross-up buy.
20. **btc_crash_buy** — Bitcoin: buy a 15% 5-day crash, hold 10 days.
21. **spy_calm_vol_curve** — S&P 500 only while short-term VIX futures lag mid-term ones (VIXY/VIXM below its 20-day avg: calm term structure).
22. **spy_vol_spike_buy** — Buy S&P 500 for 5 days when the VIX futures ETF (VIXY) spikes 20% above its 10-day average.
23. **short_vol_carry** — SHORT the VIX futures ETF (VIXY) while the vol curve is calm (VIXY/VIXM below its 20-day avg).
24. **qqq_vol_gate** — Nasdaq-100 trend, but sit out when realized vol > 20% (entry gate, unsized).
25. **tlt_flight_to_safety** — Hold Treasuries only while stocks (SPY) are below their 50-day.
26. **spy_credit_signal** — Hold S&P 500 while junk bonds outperform Treasuries (HYG/IEF rising).
27. **spy_copper_gold** — Hold S&P 500 while copper outperforms gold (CPER/GLD rising: growth > fear).
28. **eem_weak_dollar** — Hold emerging markets while the dollar is below its 100-day.
29. **xlf_rising_rates** — Hold banks while rates are rising (IEF below its 60-day average).
30. **gld_breakeven** — Hold gold while inflation expectations rise (TIP/IEF rising).
31. **iwm_relative_strength** — Hold small caps only while they outperform large caps (IWM/SPY).
32. **qqq_semis_lead** — Hold Nasdaq-100 while semiconductors lead it (SMH/QQQ rising).
33. **spy_turn_of_month** — S&P 500 only over the turn of the month (last day + first 3).
34. **iwm_halloween** — Small caps Nov-Apr only ('sell in May').
35. **tlt_month_end** — Treasuries in the last 5 trading days of the month (index-extension buying).
36. **tlt_quarter_end_rebal** — Treasuries into quarter-end when they lagged stocks QTD (pension rebalancing).
37. **spy_opex_week** — S&P 500 only during monthly options-expiration week.
38. **xlk_obv_trend** — Tech: long when on-balance volume AND price are above their 50-day.
39. **iwm_volume_capitulation** — Small caps: buy a -2% day on 2x volume, hold 5 days.
40. **qqq_nr7** — Nasdaq-100: trade 3 days in the close direction after an NR7 range contraction.
41. **slv_squeeze** — Silver: Bollinger-inside-Keltner squeeze release, long/short.
42. **eth_vs_btc** — Hold Ether only while it outperforms Bitcoin (ETH/BTC rising).
43. **xly_defensive_short** — SHORT consumer discretionary while it lags staples (XLY/XLP falling).
44. **qqq_downtrend_short** — SHORT Nasdaq-100 in confirmed downtrends (50<200 EMA, price < 50 EMA).
45. **sector_momentum** — Monthly: top-3 of 9 sector ETFs by 6-month return (cash if negative).
46. **country_momentum** — Monthly: top-3 of 12 country ETFs by 12-1 month momentum.
47. **lowvol_sectors** — Monthly: the 3 least-volatile sectors (low-volatility anomaly).
48. **sector_reversal** — Weekly: buy the 2 worst sectors of the past week (short-term reversal).
49. **pairs_ko_pep** — Market-neutral KO vs PEP spread reversion (2-sigma entry).
50. **gtaa5** — Faber GTAA: 5 asset classes, each held only above its 200-day.

## Caveats

- Engine is all-in, one instrument; no position sizing. 'vol_gate' is an entry gate, not true vol targeting.
- Prices are dividend/split-adjusted when fetched with --adjust (total return).
- Futures references (copper, gold, yields) are only used as SIGNALS, never traded.
- Basket ideas hold constant weights between rebalances (drift ignored) and earn 0% in cash.
- An OOS Sharpe CI that spans 0 means the result is statistically indistinguishable from luck.
