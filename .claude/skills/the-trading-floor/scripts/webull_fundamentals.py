#!/usr/bin/env python3
"""Build data/fundamentals.json for the Closing Bell Board from saved Webull connector results.

The book's scan metrics: dividend yield (> 2.5%), EPS, P/E and price-to-book, plus the earnings
calendar and analyst upgrades/downgrades. Webull gives:
  * get_stock_snapshot     -> pe_ratio, pb_ratio, eps, eps_ttm, yield (many symbols per call)
  * get_stock_earnings_calendar (per symbol) -> past report dates; the next date is ESTIMATED as
    the last report + 91 days (Webull does not return the confirmed future date)
  * get_analyst_rating (per symbol) -> today's rating counts; an upgrade/downgrade is detected by
    comparing with the previous run (data/ratings_history.json)

Put each saved result in a folder as JSON files and point --in at it:
    snapshot_*.json            (a snapshot result: list of per-symbol dicts)
    earnings_<SYMBOL>.json     (an earnings-calendar result)
    rating_<SYMBOL>.json       (an analyst-rating result)

Usage:
    python webull_fundamentals.py --in /path/to/folder [--out data/fundamentals.json]
"""
from __future__ import annotations

import argparse
import json
from datetime import date, timedelta
from pathlib import Path

SCORE = {"strong_buy": 2, "buy": 1, "hold": 0, "under_perform": -1, "sell": -2}


def _f(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def rating_score(r: dict) -> float | None:
    n = sum(int(r.get(k, 0) or 0) for k in SCORE)
    return round(sum(SCORE[k] * int(r.get(k, 0) or 0) for k in SCORE) / n, 2) if n else None


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--in", dest="indir", required=True)
    ap.add_argument("--out", default="data/fundamentals.json")
    ap.add_argument("--history", default="data/ratings_history.json")
    args = ap.parse_args(argv)
    indir, out = Path(args.indir), Path(args.out)
    fund = json.loads(out.read_text()) if out.exists() else {}

    for p in sorted(indir.glob("snapshot_*.json")):
        payload = json.loads(p.read_text())
        rows = payload if isinstance(payload, list) else payload.get("result", [])
        for r in rows:
            d = fund.setdefault(r["symbol"], {})
            d.update({"pe": _f(r.get("pe_ratio")), "pb": _f(r.get("pb_ratio")), "eps": _f(r.get("eps")),
                      "eps_ttm": _f(r.get("eps_ttm")), "yield_pct": round((_f(r.get("yield")) or 0) * 100, 2),
                      "price": _f(r.get("price"))})

    for p in sorted(indir.glob("earnings_*.json")):
        sym = p.stem.split("_", 1)[1]
        rows = json.loads(p.read_text())
        dates = sorted(r["expected_publish_date"] for r in rows if r.get("expected_publish_date"))
        past = [x for x in dates if x <= date.today().isoformat()]
        future = [x for x in dates if x > date.today().isoformat()]
        d = fund.setdefault(sym, {})
        if future:
            d["next_earnings"], d["next_earnings_estimated"] = future[0], False
        elif past:
            d["next_earnings"] = (date.fromisoformat(past[-1]) + timedelta(days=91)).isoformat()
            d["next_earnings_estimated"] = True
        if rows:
            last = [r for r in rows if r.get("eps_actual") not in (None, "")]
            if last:
                a, e = _f(last[-1]["eps_actual"]), _f(last[-1].get("eps_est"))
                d["last_eps_surprise"] = None if a is None or not e else round((a / e - 1) * 100, 1)

    hist_path = Path(args.history)
    hist = json.loads(hist_path.read_text()) if hist_path.exists() else {}
    for p in sorted(indir.glob("rating_*.json")):
        sym = p.stem.split("_", 1)[1]
        r = json.loads(p.read_text())
        sc = rating_score(r)
        d = fund.setdefault(sym, {})
        prev = hist.get(sym)
        d["analyst_score"] = sc  # -2 (all sell) .. +2 (all strong buy)
        d["analysts"] = int(r.get("number", 0) or 0)
        d["analyst_change"] = None if prev is None or sc is None else round(sc - prev["score"], 2)
        hist[sym] = {"score": sc, "date": date.today().isoformat()}

    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(fund, indent=1, sort_keys=True))
    hist_path.write_text(json.dumps(hist, indent=1, sort_keys=True))
    print(f"Wrote {out} ({len(fund)} symbols)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
