# Does the close predict the next morning?

Pooled over the swing universe (24 ETFs + 61 stocks). overnight = next open vs today's close; t = t-statistic of the overnight mean (|t| > 2 is roughly 'unlikely to be luck', before accounting for testing 12 conditions and for overlapping tickers moving together).

| Condition at the close | Window | n | Overnight avg % | Overnight up % | t | Next day avg % | Next 5 days avg % |
|---|---|---|---|---|---|---|---|
| all_days (baseline) | IS 2017-21 | 186,089 | +0.061 | 54.4 | +23.4 | +0.066 | +0.321 |
| all_days (baseline) | OOS 2022-26 | 100,300 | +0.040 | 51.8 | +9.3 | +0.066 | +0.335 |
| pullback_setup | IS 2017-21 | 4,434 | +0.041 | 55.5 | +2.8 | +0.071 | +0.233 |
| pullback_setup | OOS 2022-26 | 2,585 | +0.112 | 54.5 | +3.4 | +0.132 | +0.541 |
| breakout_setup | IS 2017-21 | 2,685 | +0.118 | 52.8 | +4.2 | +0.020 | +0.148 |
| breakout_setup | OOS 2022-26 | 1,355 | +0.115 | 51.7 | +1.9 | +0.077 | +0.744 |
| rsi2_below_10 | IS 2017-21 | 18,873 | +0.111 | 56.1 | +11.0 | +0.192 | +0.543 |
| rsi2_below_10 | OOS 2022-26 | 12,067 | +0.048 | 53.8 | +3.4 | +0.094 | +0.490 |
| rsi2_above_90 | IS 2017-21 | 30,761 | +0.066 | 52.5 | +12.1 | +0.021 | +0.193 |
| rsi2_above_90 | OOS 2022-26 | 15,714 | +0.026 | 51.3 | +2.5 | +0.032 | +0.272 |
| close_near_low | IS 2017-21 | 37,125 | +0.113 | 57.8 | +17.4 | +0.184 | +0.537 |
| close_near_low | OOS 2022-26 | 21,048 | +0.070 | 55.1 | +7.5 | +0.124 | +0.328 |
| close_near_high | IS 2017-21 | 47,673 | +0.015 | 51.5 | +2.9 | -0.031 | +0.195 |
| close_near_high | OOS 2022-26 | 24,866 | +0.018 | 49.3 | +2.2 | +0.071 | +0.203 |
| down_3_days | IS 2017-21 | 16,892 | +0.097 | 56.6 | +10.1 | +0.170 | +0.539 |
| down_3_days | OOS 2022-26 | 11,077 | +0.074 | 53.8 | +5.5 | +0.110 | +0.542 |
| up_3_days | IS 2017-21 | 26,556 | +0.059 | 53.0 | +10.1 | +0.031 | +0.205 |
| up_3_days | OOS 2022-26 | 13,924 | +0.014 | 51.0 | +1.2 | +0.026 | +0.220 |
| big_down_day | IS 2017-21 | 6,086 | +0.146 | 57.0 | +4.3 | +0.510 | +0.943 |
| big_down_day | OOS 2022-26 | 4,954 | -0.060 | 50.4 | -1.7 | +0.001 | +0.636 |
| big_up_day | IS 2017-21 | 5,994 | +0.001 | 49.8 | +0.0 | -0.286 | -0.041 |
| big_up_day | OOS 2022-26 | 5,221 | +0.113 | 50.8 | +3.7 | +0.157 | +0.401 |
| high_volume_down | IS 2017-21 | 2,615 | +0.161 | 56.6 | +3.1 | +0.378 | +0.452 |
| high_volume_down | OOS 2022-26 | 1,135 | +0.009 | 53.1 | +0.1 | +0.252 | +1.012 |
| high_volume_up | IS 2017-21 | 1,582 | +0.024 | 50.9 | +0.3 | -0.438 | -0.347 |
| high_volume_up | OOS 2022-26 | 1,031 | +0.153 | 49.1 | +1.7 | -0.105 | +0.177 |
