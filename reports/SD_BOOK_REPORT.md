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

## Book rules from pages 6-10, one at a time and combined (limit entry, stop 0.75 ATR under the area)

Variants fixed before running. Stop placement is still not from the book.

| universe | variant | window | cagr_pct | sharpe | max_dd_pct | pct_weeks_up | pct_months_up | trades | win_rate_pct | profit_factor | avg_hold_days |
|---|---|---|---|---|---|---|---|---|---|---|---|
| all | A. book pages 1-5 (move-high target) | IS | 7.09 | 0.59 | -31.25 | 53.5 | 58.3 | 995 | 46.3 | 1.2 | 7.2 |
| all | A. book pages 1-5 (move-high target) | OOS | 9.56 | 0.65 | -32.33 | 54.5 | 58.9 | 362 | 44.8 | 1.27 | 7.3 |
| all | B. + target = next opposing supply area | IS | 10.25 | 0.76 | -27.41 | 55.2 | 59.2 | 1072 | 47.9 | 1.29 | 8.3 |
| all | B. + target = next opposing supply area | OOS | 4.61 | 0.35 | -38.68 | 51.2 | 55.4 | 365 | 40.5 | 1.13 | 8.3 |
| all | C. + original levels only | IS | 0.55 | 0.19 | -6.0 | 3.1 | 8.8 | 33 | 51.5 | 1.44 | 5.1 |
| all | C. + original levels only | OOS | -0.45 | -0.1 | -5.91 | 5.3 | 10.7 | 14 | 42.9 | 0.82 | 5.1 |
| all | D. + bigger picture: lower half of 1-year range | IS | 4.06 | 0.46 | -25.68 | 35.1 | 48.2 | 441 | 46.7 | 1.27 | 7.7 |
| all | D. + bigger picture: lower half of 1-year range | OOS | 3.26 | 0.29 | -39.1 | 51.6 | 66.1 | 239 | 42.3 | 1.11 | 7.5 |
| all | E. + bigger picture: above 200-day | IS | 2.75 | 0.28 | -34.68 | 46.9 | 52.2 | 799 | 44.9 | 1.1 | 7.1 |
| all | E. + bigger picture: above 200-day | OOS | 11.66 | 0.84 | -28.42 | 56.1 | 69.6 | 303 | 46.2 | 1.39 | 7.8 |
| all | F. + little time at level (base <= 3) | IS | 4.35 | 0.39 | -40.77 | 51.2 | 55.7 | 960 | 44.9 | 1.12 | 6.7 |
| all | F. + little time at level (base <= 3) | OOS | 11.45 | 0.78 | -31.92 | 53.7 | 64.3 | 339 | 42.8 | 1.35 | 7.2 |
| all | G. FULL BOOK: B + C + D + F | IS | 0.23 | 0.16 | -4.18 | 0.9 | 2.6 | 7 | 71.4 | 2.45 | 11.9 |
| all | G. FULL BOOK: B + C + D + F | OOS | 1.13 | 0.48 | -3.36 | 3.7 | 5.4 | 6 | 66.7 | 3.22 | 9.8 |
| all | H. FULL BOOK with trend instead: B + C + E + F | IS | -0.08 | -0.02 | -7.92 | 1.8 | 4.4 | 24 | 33.3 | 0.92 | 4.2 |
| all | H. FULL BOOK with trend instead: B + C + E + F | OOS | -0.56 | -0.13 | -7.25 | 6.1 | 10.7 | 14 | 42.9 | 0.77 | 6.7 |
| etfs | A. book pages 1-5 (move-high target) | IS | 6.85 | 0.61 | -26.31 | 52.5 | 58.3 | 849 | 46.9 | 1.21 | 7.0 |
| etfs | A. book pages 1-5 (move-high target) | OOS | -0.62 | 0.02 | -35.86 | 51.2 | 55.4 | 241 | 41.9 | 0.98 | 7.0 |
| etfs | B. + target = next opposing supply area | IS | 9.41 | 0.74 | -25.6 | 56.0 | 61.4 | 962 | 46.8 | 1.29 | 8.2 |
| etfs | B. + target = next opposing supply area | OOS | 5.95 | 0.49 | -19.77 | 53.7 | 58.9 | 253 | 41.5 | 1.2 | 8.5 |
| etfs | C. + original levels only | IS | 0.56 | 0.22 | -5.8 | 2.5 | 7.5 | 28 | 50.0 | 1.54 | 4.6 |
| etfs | C. + original levels only | OOS | 0.19 | 0.07 | -5.91 | 4.9 | 10.7 | 12 | 50.0 | 1.1 | 5.7 |
| etfs | D. + bigger picture: lower half of 1-year range | IS | 2.18 | 0.3 | -23.2 | 30.7 | 43.0 | 341 | 45.7 | 1.17 | 7.7 |
| etfs | D. + bigger picture: lower half of 1-year range | OOS | 2.41 | 0.3 | -28.51 | 32.9 | 48.2 | 95 | 40.0 | 1.18 | 7.5 |
| etfs | E. + bigger picture: above 200-day | IS | 3.69 | 0.38 | -30.23 | 45.9 | 54.8 | 695 | 44.3 | 1.15 | 6.8 |
| etfs | E. + bigger picture: above 200-day | OOS | 3.21 | 0.32 | -15.24 | 48.0 | 57.1 | 196 | 44.9 | 1.15 | 7.0 |
| etfs | F. + little time at level (base <= 3) | IS | 3.8 | 0.37 | -35.07 | 50.1 | 55.7 | 812 | 44.6 | 1.11 | 6.6 |
| etfs | F. + little time at level (base <= 3) | OOS | -7.36 | -0.54 | -41.52 | 46.7 | 42.9 | 229 | 37.6 | 0.76 | 6.3 |
| etfs | G. FULL BOOK: B + C + D + F | IS | 0.02 | 0.02 | -4.18 | 0.6 | 1.8 | 5 | 60.0 | 1.14 | 10.6 |
| etfs | G. FULL BOOK: B + C + D + F | OOS | 0.96 | 0.63 | -1.79 | 2.0 | 3.6 | 3 | 66.7 | 6.34 | 9.3 |
| etfs | H. FULL BOOK with trend instead: B + C + E + F | IS | -0.12 | -0.04 | -5.74 | 1.3 | 3.1 | 19 | 31.6 | 0.87 | 4.1 |
| etfs | H. FULL BOOK with trend instead: B + C + E + F | OOS | -0.05 | 0.0 | -4.73 | 4.9 | 8.9 | 11 | 45.5 | 0.98 | 6.9 |

## Book rules from pages 6-10, one at a time and combined (limit entry, stop 0.75 ATR under the area)

Variants fixed before running. Stop placement is still not from the book.

| universe | variant | window | cagr_pct | sharpe | max_dd_pct | pct_weeks_up | pct_months_up | trades | win_rate_pct | profit_factor | avg_hold_days |
|---|---|---|---|---|---|---|---|---|---|---|---|
| all | A. book pages 1-5 (move-high target) | IS | 7.09 | 0.59 | -31.25 | 53.5 | 58.3 | 995 | 46.3 | 1.2 | 7.2 |
| all | A. book pages 1-5 (move-high target) | OOS | 9.56 | 0.65 | -32.33 | 54.5 | 58.9 | 362 | 44.8 | 1.27 | 7.3 |
| all | I. + low-volume base (pages 11-15) | IS | 3.27 | 0.32 | -36.32 | 47.7 | 53.9 | 817 | 44.3 | 1.11 | 6.9 |
| all | I. + low-volume base (pages 11-15) | OOS | 13.49 | 0.89 | -30.25 | 56.5 | 67.9 | 320 | 46.2 | 1.42 | 6.9 |
| all | J. low-volume base + opposing supply target | IS | 3.56 | 0.34 | -29.24 | 51.5 | 54.4 | 956 | 45.1 | 1.12 | 8.1 |
| all | J. low-volume base + opposing supply target | OOS | 2.42 | 0.23 | -28.96 | 50.0 | 50.0 | 333 | 39.0 | 1.05 | 7.8 |
| etfs | A. book pages 1-5 (move-high target) | IS | 6.85 | 0.61 | -26.31 | 52.5 | 58.3 | 849 | 46.9 | 1.21 | 7.0 |
| etfs | A. book pages 1-5 (move-high target) | OOS | -0.62 | 0.02 | -35.86 | 51.2 | 55.4 | 241 | 41.9 | 0.98 | 7.0 |
| etfs | I. + low-volume base (pages 11-15) | IS | 2.68 | 0.3 | -34.0 | 44.6 | 52.6 | 690 | 43.8 | 1.09 | 6.7 |
| etfs | I. + low-volume base (pages 11-15) | OOS | -0.85 | -0.0 | -29.48 | 45.5 | 50.0 | 201 | 41.3 | 0.98 | 6.8 |
| etfs | J. low-volume base + opposing supply target | IS | 3.63 | 0.36 | -34.61 | 50.5 | 57.9 | 842 | 43.9 | 1.11 | 8.0 |
| etfs | J. low-volume base + opposing supply target | OOS | -1.94 | -0.08 | -31.03 | 47.6 | 50.0 | 222 | 38.3 | 0.93 | 7.8 |

## Book rules from pages 6-10, one at a time and combined (limit entry, stop 0.75 ATR under the area)

Variants fixed before running. Stop placement is still not from the book.

| universe | variant | window | cagr_pct | sharpe | max_dd_pct | pct_weeks_up | pct_months_up | trades | win_rate_pct | profit_factor | avg_hold_days |
|---|---|---|---|---|---|---|---|---|---|---|---|
| all | A. book pages 1-5 (move-high target) | IS | 7.09 | 0.59 | -31.25 | 53.5 | 58.3 | 995 | 46.3 | 1.2 | 7.2 |
| all | A. book pages 1-5 (move-high target) | OOS | 9.56 | 0.65 | -32.33 | 54.5 | 58.9 | 362 | 44.8 | 1.27 | 7.3 |
| all | K. BUY STOP entry, target = move high, no time exit | IS | 3.82 | 0.47 | -18.78 | 53.6 | 57.5 | 472 | 55.7 | 1.27 | 18.3 |
| all | K. BUY STOP entry, target = move high, no time exit | OOS | -6.04 | -0.47 | -30.96 | 50.4 | 44.6 | 178 | 46.6 | 0.78 | 14.7 |
| all | L. BUY STOP + target = next supply, no time exit | IS | 4.34 | 0.5 | -28.99 | 53.5 | 59.6 | 398 | 54.5 | 1.35 | 24.6 |
| all | L. BUY STOP + target = next supply, no time exit | OOS | 2.2 | 0.25 | -19.04 | 51.2 | 48.2 | 107 | 40.2 | 1.19 | 22.0 |
| all | M. BUY STOP + trailing stop only (no target, no time exit) | IS | 6.33 | 0.61 | -21.79 | 53.5 | 57.5 | 541 | 41.4 | 1.43 | 21.8 |
| all | M. BUY STOP + trailing stop only (no target, no time exit) | OOS | -1.31 | -0.02 | -33.09 | 54.1 | 48.2 | 194 | 36.1 | 0.97 | 20.0 |
| all | N. limit entry (A) with no time exit | IS | 6.52 | 0.55 | -30.14 | 53.8 | 59.2 | 625 | 40.0 | 1.22 | 13.1 |
| all | N. limit entry (A) with no time exit | OOS | 1.51 | 0.17 | -40.96 | 50.0 | 53.6 | 224 | 35.3 | 1.05 | 12.7 |
| etfs | A. book pages 1-5 (move-high target) | IS | 6.85 | 0.61 | -26.31 | 52.5 | 58.3 | 849 | 46.9 | 1.21 | 7.0 |
| etfs | A. book pages 1-5 (move-high target) | OOS | -0.62 | 0.02 | -35.86 | 51.2 | 55.4 | 241 | 41.9 | 0.98 | 7.0 |
| etfs | K. BUY STOP entry, target = move high, no time exit | IS | 2.74 | 0.36 | -18.76 | 51.9 | 58.3 | 440 | 56.6 | 1.19 | 17.5 |
| etfs | K. BUY STOP entry, target = move high, no time exit | OOS | -6.34 | -0.66 | -33.41 | 48.4 | 39.3 | 118 | 45.8 | 0.61 | 13.8 |
| etfs | L. BUY STOP + target = next supply, no time exit | IS | 1.97 | 0.26 | -36.8 | 52.0 | 53.9 | 355 | 52.1 | 1.15 | 25.6 |
| etfs | L. BUY STOP + target = next supply, no time exit | OOS | 1.96 | 0.24 | -25.19 | 54.5 | 57.1 | 98 | 48.0 | 1.2 | 22.9 |
| etfs | M. BUY STOP + trailing stop only (no target, no time exit) | IS | 5.52 | 0.56 | -28.23 | 52.0 | 57.9 | 478 | 41.2 | 1.34 | 21.4 |
| etfs | M. BUY STOP + trailing stop only (no target, no time exit) | OOS | 4.72 | 0.48 | -16.61 | 52.8 | 48.2 | 109 | 42.2 | 1.42 | 20.4 |
| etfs | N. limit entry (A) with no time exit | IS | 8.0 | 0.72 | -26.32 | 55.2 | 58.8 | 524 | 42.0 | 1.32 | 13.5 |
| etfs | N. limit entry (A) with no time exit | OOS | 4.64 | 0.4 | -27.83 | 54.9 | 57.1 | 115 | 33.9 | 1.22 | 15.8 |
