# Supply & Demand, book rules (end-of-day, demand areas, long only) — $500 cash account

Rules transcribed from the user's photographed book pages (see run_sd_book.py): origin of a strong rally (extended-range candle or gap), lines on top of the base and at the lowest wick, fresh first retrace only, profit margin >= 2x the area height, target = the furthest point of the move away. Stop placement and max hold are NOT on those pages: stop = lower line minus the buffer shown, 15-day max hold. 1.5% risk, 5% weekly cap, 5 bps/side. In-sample through 2021-12-31; out-of-sample 2022-01-01+ (lead).

| universe | entry | stop_buffer_atr | window | cagr_pct | sharpe | max_dd_pct | pct_weeks_up | pct_months_up | worst_week_pct | trades | win_rate_pct | target_hits_% | stop_hits_% | profit_factor | avg_hold_days |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| all | limit | 0.75 | OOS | 9.56 | 0.65 | -32.33 | 54.5 | 58.9 | -8.59 | 362 | 44.8 | 25.1 | 50.3 | 1.27 | 7.3 |
| stocks | limit | 0.75 | OOS | 9.05 | 0.62 | -29.87 | 56.1 | 60.7 | -10.84 | 310 | 44.8 | 25.8 | 50.0 | 1.25 | 7.8 |
| all | limit | 0.05 | OOS | 9.24 | 0.51 | -38.27 | 53.3 | 57.1 | -10.51 | 408 | 29.9 | 17.6 | 69.1 | 1.19 | 5.0 |
| stocks | limit | 0.05 | OOS | 4.97 | 0.34 | -32.04 | 51.6 | 51.8 | -10.5 | 350 | 32.0 | 18.0 | 66.3 | 1.1 | 5.5 |
| etfs | limit | 0.75 | OOS | -0.62 | 0.02 | -35.86 | 51.2 | 55.4 | -4.87 | 241 | 41.9 | 26.6 | 53.9 | 0.98 | 7.0 |
| etfs | limit | 0.05 | OOS | -1.8 | -0.04 | -40.24 | 49.2 | 48.2 | -6.75 | 249 | 28.5 | 21.3 | 69.5 | 0.93 | 4.7 |
| etfs | reversal | 0.05 | OOS | -1.12 | -0.06 | -24.14 | 37.4 | 51.8 | -5.2 | 129 | 33.3 | 24.0 | 63.6 | 0.94 | 5.1 |
| all | reversal | 0.05 | OOS | -4.29 | -0.2 | -33.83 | 50.0 | 53.6 | -9.19 | 300 | 32.7 | 21.7 | 63.7 | 0.89 | 5.1 |
| all | reversal | 0.75 | OOS | -4.32 | -0.28 | -35.53 | 51.2 | 50.0 | -5.21 | 273 | 41.4 | 26.4 | 49.5 | 0.87 | 7.4 |
| etfs | reversal | 0.75 | OOS | -3.76 | -0.35 | -23.12 | 39.4 | 39.3 | -4.26 | 129 | 41.9 | 24.8 | 53.5 | 0.81 | 7.2 |
| stocks | reversal | 0.75 | OOS | -6.36 | -0.44 | -37.97 | 48.0 | 46.4 | -5.8 | 235 | 41.3 | 25.1 | 48.5 | 0.79 | 7.9 |
| stocks | reversal | 0.05 | OOS | -9.43 | -0.53 | -40.78 | 44.7 | 48.2 | -8.79 | 247 | 32.0 | 22.3 | 64.0 | 0.76 | 5.1 |
| etfs | limit | 0.75 | IS | 6.85 | 0.61 | -26.31 | 52.5 | 58.3 | -6.79 | 849 | 46.9 | 28.4 | 50.5 | 1.21 | 7.0 |
| all | limit | 0.75 | IS | 7.09 | 0.59 | -31.25 | 53.5 | 58.3 | -7.14 | 995 | 46.3 | 27.7 | 50.7 | 1.2 | 7.2 |
| all | limit | 0.05 | IS | 7.7 | 0.56 | -23.76 | 52.6 | 56.1 | -11.21 | 1017 | 33.7 | 20.6 | 65.4 | 1.17 | 4.9 |
| etfs | limit | 0.05 | IS | 6.7 | 0.54 | -29.42 | 49.6 | 55.3 | -7.09 | 869 | 33.8 | 21.1 | 65.4 | 1.17 | 4.8 |
| stocks | reversal | 0.75 | IS | 1.56 | 0.26 | -13.2 | 17.0 | 23.2 | -8.74 | 239 | 49.4 | 31.8 | 43.1 | 1.22 | 7.7 |
| stocks | reversal | 0.05 | IS | 1.59 | 0.24 | -16.53 | 15.7 | 21.5 | -8.25 | 257 | 38.1 | 28.0 | 57.2 | 1.18 | 5.6 |
| all | reversal | 0.05 | IS | 1.89 | 0.22 | -30.34 | 40.2 | 49.1 | -9.18 | 687 | 40.3 | 28.2 | 56.2 | 1.09 | 5.4 |
| stocks | limit | 0.05 | IS | 0.69 | 0.12 | -21.75 | 20.6 | 30.3 | -6.17 | 379 | 31.9 | 17.4 | 67.0 | 1.05 | 5.0 |
| stocks | limit | 0.75 | IS | 0.54 | 0.11 | -34.15 | 20.6 | 31.1 | -7.94 | 362 | 44.2 | 21.5 | 53.6 | 1.05 | 7.5 |
| all | reversal | 0.75 | IS | -0.26 | 0.03 | -41.85 | 43.0 | 48.7 | -11.78 | 675 | 47.7 | 30.8 | 45.0 | 0.99 | 7.3 |
| etfs | reversal | 0.05 | IS | -1.15 | -0.07 | -35.47 | 35.9 | 46.1 | -10.07 | 513 | 40.0 | 27.5 | 56.7 | 0.94 | 5.5 |
| etfs | reversal | 0.75 | IS | -2.72 | -0.26 | -52.36 | 38.7 | 45.2 | -9.04 | 528 | 45.6 | 29.7 | 47.0 | 0.83 | 7.0 |
