#!/usr/bin/env python3
"""Quickstart: pull SEC Form 4 insider, Schedule 13D activist and 8-K material-event signals from
cencal-tools/sec-insider-activist-signal-monitor on Apify.

    pip install -r requirements.txt
    export APIFY_TOKEN=your_apify_api_token
    python quickstart.py                       # daily monitor: new filings since the last run
    python quickstart.py 2026-12-23            # backfill one filing day
    python quickstart.py 2026-12-23 AAPL,MSFT  # backfill one day for a ticker watchlist

PPE cost: $0.025 insider signal, $0.040 activist signal, $0.025 material-event signal,
$0.008 per non-signal filing in all_filings mode. A signal filing is charged once, as the signal.
"""
import csv
import os
import sys

from apify_client import ApifyClient

ACTOR_ID = "cencal-tools/sec-insider-activist-signal-monitor"
SIGNAL_TYPES = {
    "insider_open_market_buy",
    "insider_cluster_buy",
    "insider_large_sale",
    "activist_new_stake",
    "activist_stake_change",
    "material_event_8k",
}


def main() -> None:
    token = os.environ.get("APIFY_TOKEN")
    if not token:
        sys.exit("Set APIFY_TOKEN to your Apify API token (Console > Settings > API & Integrations).")

    if len(sys.argv) > 1:
        run_input = {
            "mode": "backfill",
            "dateFrom": sys.argv[1],
            "dateTo": sys.argv[1],
            "outputMode": "signals",
        }
    else:
        run_input = {"mode": "monitor", "monitorName": "python-quickstart", "outputMode": "signals"}
    if len(sys.argv) > 2:
        run_input["watchTickers"] = [t.strip().upper() for t in sys.argv[2].split(",") if t.strip()]

    client = ApifyClient(token)
    run = client.actor(ACTOR_ID).call(
        run_input=run_input,
        memory_mbytes=512,
        max_total_charge_usd=1.00,  # hard cap on PPE charges for this run
    )
    if run is None or run.status != "SUCCEEDED":
        sys.exit(f"Run did not succeed: {getattr(run, 'status', None)}")

    items = list(client.dataset(run.default_dataset_id).iterate_items())
    signals = [i for i in items if i.get("recordType") in SIGNAL_TYPES]
    signals.sort(key=lambda i: i.get("signalScore") or 0, reverse=True)

    print(f"Run {run.id}: {len(signals)} signals")
    for s in signals[:25]:
        who = s.get("insiderName") or ", ".join(
            p.get("name", "") for p in (s.get("reportingPersons") or []) if isinstance(p, dict)
        )
        value = s.get("dollarValue") if s.get("dollarValue") is not None else s.get("clusterTotalUsd")
        pct = s.get("maxPercentOfClass")
        detail = f"value={value:,.0f} USD" if value is not None else (f"{pct}% of class" if pct is not None else "")
        print(
            f"  [{s.get('signalScore') or 0:>3} {s.get('signalTier') or '':<6}] {s['recordType']:<24} "
            f"{s.get('ticker') or '':<6} {s.get('issuerName')} | {who} {detail}"
        )

    columns = [
        "recordType", "filingDate", "ticker", "issuerName", "insiderName", "insiderTitle",
        "transactionCode", "shares", "pricePerShare", "dollarValue", "clusterOwnerCount",
        "clusterTotalUsd", "maxPercentOfClass", "percentOfClassDelta", "matchedItems",
        "signalScore", "signalTier", "filingIndexUrl",
    ]
    with open("insider_activist_signals.csv", "w", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=columns, extrasaction="ignore")
        writer.writeheader()
        for s in signals:
            row = dict(s)
            if isinstance(row.get("matchedItems"), list):
                row["matchedItems"] = " ".join(row["matchedItems"])
            writer.writerow(row)
    print(f"Wrote {len(signals)} rows to insider_activist_signals.csv")

    summary = client.key_value_store(run.default_key_value_store_id).get_record("RUN_SUMMARY")
    if summary:
        print("RUN_SUMMARY charges:", summary["value"].get("charges"))


if __name__ == "__main__":
    main()
