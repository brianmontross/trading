# Supply & Demand (end-of-day, demand zones, long only) — $500 cash account

**Test history (so the numbers can be judged honestly):** the first run used a stop 0.05 ATR under the zone; it failed everywhere (69% of trades stopped out, 23% on the fill day; all-universe 2022+ CAGR -4% to +4%). A second test widened the stop buffer; buffers 0.25 / 0.5 / 0.75 / 1.0 ATR all worked on the combined universe in BOTH windows (in-sample Sharpe 0.51-0.79, out-of-sample 0.59-0.91), so 0.75 (the middle of that plateau) is the default. Because it was chosen after seeing results, treat it as less proven than the rules fixed in advance. ETFs alone (no survivorship bias) are weaker; the stock list is today's large, popular names and flatters any long strategy.

Standard textbook zone rules (see run_sd.py), not verified against a specific book. First touch only, buy limit at the zone top, stop 0.75 ATR under the zone, target 3R, max hold 15 days, costs 5 bps/side. In-sample through 2021-12-31; out-of-sample 2022-01-01+ (lead).

| universe | trend_filter | risk_pct | window | cagr_pct | sharpe | max_dd_pct | pct_weeks_up | pct_weeks_down | pct_months_up | worst_week_pct | trades | win_rate_pct | target_hits_% | stop_hits_% | profit_factor | avg_hold_days |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| all | True | 1.5 | OOS | 21.83 | 1.38 | -13.47 | 55.7 | 39.8 | 64.3 | -6.33 | 250 | 43.6 | 20.8 | 52.4 | 1.72 | 7.8 |
| stocks | True | 1.5 | OOS | 15.72 | 1.06 | -12.25 | 53.3 | 41.9 | 67.9 | -5.29 | 228 | 42.5 | 18.4 | 52.6 | 1.52 | 7.8 |
| all | False | 1.5 | OOS | 12.09 | 0.77 | -16.74 | 54.1 | 43.9 | 58.9 | -6.08 | 292 | 41.1 | 19.2 | 53.8 | 1.32 | 7.9 |
| stocks | False | 1.5 | OOS | 11.58 | 0.75 | -15.16 | 54.1 | 43.5 | 60.7 | -7.01 | 275 | 39.6 | 17.1 | 54.9 | 1.32 | 7.9 |
| etfs | False | 1.5 | OOS | 3.18 | 0.39 | -9.96 | 39.8 | 28.9 | 51.8 | -3.76 | 105 | 39.0 | 13.3 | 57.1 | 1.25 | 8.0 |
| etfs | True | 1.5 | OOS | 0.56 | 0.11 | -19.19 | 33.3 | 26.4 | 42.9 | -3.87 | 84 | 39.3 | 13.1 | 57.1 | 1.09 | 8.0 |
| all | False | 1.5 | IS | 8.85 | 0.79 | -21.34 | 44.9 | 34.4 | 55.7 | -7.89 | 611 | 43.0 | 18.3 | 54.0 | 1.4 | 8.0 |
| etfs | False | 1.5 | IS | 5.48 | 0.59 | -25.49 | 37.9 | 32.5 | 51.3 | -6.79 | 430 | 42.1 | 16.5 | 54.4 | 1.31 | 8.0 |
| stocks | False | 1.5 | IS | 3.84 | 0.49 | -14.29 | 23.8 | 17.9 | 31.6 | -6.78 | 322 | 41.6 | 19.3 | 56.2 | 1.29 | 7.4 |
| all | True | 1.5 | IS | 4.46 | 0.47 | -19.68 | 37.2 | 33.3 | 48.7 | -6.97 | 484 | 41.3 | 16.5 | 55.0 | 1.22 | 7.8 |
| etfs | True | 1.5 | IS | 3.47 | 0.43 | -18.06 | 31.5 | 30.1 | 45.2 | -5.99 | 348 | 41.4 | 15.8 | 54.6 | 1.25 | 8.0 |
| stocks | True | 1.5 | IS | 2.34 | 0.35 | -16.76 | 18.8 | 14.1 | 24.1 | -6.78 | 240 | 40.0 | 17.5 | 57.9 | 1.22 | 7.2 |
