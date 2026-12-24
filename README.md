# SEC Insider & Activist Signals Starter Kit

Python and Node.js quickstarts, a ticker watchlist example, CSV export, a daily schedule, webhook alerts, an MCP setup, and n8n + Clay blueprints for the Apify Actor **[SEC Insider & Activist Signal Monitor](https://apify.com/cencal-tools/sec-insider-activist-signal-monitor)** (`cencal-tools/sec-insider-activist-signal-monitor`).

The Actor reads official SEC EDGAR Form 4, Schedule 13D / 13D-A and Form 8-K filings and returns **scored signals**:

- `insider_open_market_buy`: Form 4 open-market purchase (code `P`)
- `insider_cluster_buy`: two or more distinct insiders buying at the same company within a rolling window
- `insider_large_sale`: large insider sale (default >= $1,000,000), with 10b5-1 flag
- `activist_new_stake` / `activist_stake_change`: Schedule 13D and 13D/A stakes and amendment changes
- `material_event_8k`: 8-K filings matching high-signal item numbers (1.01, 1.02, 1.03, 2.01, 2.05, 2.06, 4.01, 4.02, 5.02)

Each record includes `ticker`, `issuerName`, `insiderName`, `insiderTitle`, `transactionCode`, `shares`, `pricePerShare`, `dollarValue`, `clusterOwnerCount`, `clusterTotalUsd`, `maxPercentOfClass`, `percentOfClassDelta`, `eightKItems`, `matchedItems`, `signalScore` (0-100), `signalTier`, `signalReasons`, and `filingIndexUrl`.

## Pricing (pay per event)

| Event | Price | Charged for |
| --- | --- | --- |
| `insider-signal` | $0.025 ($25 / 1,000) | One scored Form 4 insider signal: open-market buy, cluster buy, or large sale |
| `activist-signal` | $0.040 ($40 / 1,000) | One scored Schedule 13D or 13D/A activist stake signal |
| `material-event-signal` | $0.025 ($25 / 1,000) | One 8-K or 8-K/A matching the selected material item numbers |
| `filing-parsed` | $0.008 ($8 / 1,000) | One parsed filing returned in `all_filings` mode that is not a signal |

A filing that becomes a signal is charged once, as the signal. Baseline and error records are never charged. Apify platform usage (compute) is billed separately by Apify. Use `maxTotalChargeUsd` to cap a run.

## Python quickstart

```bash
cd python
pip install -r requirements.txt
export APIFY_TOKEN=your_apify_api_token
python quickstart.py                        # monitor mode: only filings not delivered by earlier runs
python quickstart.py 2026-12-23             # backfill one filing day
python quickstart.py 2026-12-23 AAPL,MSFT   # backfill one day for a ticker watchlist
```

Prints the top signals and writes `insider_activist_signals.csv`.

## Node.js quickstart

```bash
cd node
npm install
export APIFY_TOKEN=your_apify_api_token
node quickstart.mjs
node quickstart.mjs 2026-12-23 AAPL,MSFT
```

## Watchlist example

Limit any run to specific companies by ticker or CIK:

```json
{
  "mode": "monitor",
  "monitorName": "my-watchlist",
  "watchTickers": ["AAPL", "MSFT", "NVDA"],
  "watchCiks": [],
  "filingTypes": ["form4", "schedule13d", "eightK"],
  "outputMode": "signals",
  "minSignalScore": 45
}
```

## Daily schedule (Apify Schedule)

Create a schedule with `POST https://api.apify.com/v2/schedules` (or Console > Schedules). 07:00 UTC Tuesday-Saturday runs after EDGAR has published the previous trading day's daily index:

```json
{
  "name": "daily-insider-cluster-buys-activist-13d",
  "cronExpression": "0 7 * * 2-6",
  "timezone": "UTC",
  "isEnabled": true,
  "actions": [
    {
      "type": "RUN_ACTOR",
      "actorId": "cencal-tools/sec-insider-activist-signal-monitor",
      "runInput": {
        "body": "{\"mode\": \"monitor\", \"monitorName\": \"daily-insider-activist\", \"filingTypes\": [\"form4\", \"schedule13d\", \"eightK\"], \"outputMode\": \"signals\"}",
        "contentType": "application/json; charset=utf-8"
      },
      "runOptions": { "memoryMbytes": 512 }
    }
  ]
}
```

`monitor` mode is stateful: each filing is delivered once, and cluster-buy history carries across runs. Use a distinct `monitorName` per independent schedule or watchlist.

## Webhook alerts

Set `webhookUrl` in the input (optionally `webhookMinScore`, default 45). The Actor POSTs JSON only when at least one new signal scores at or above the threshold (and `dryRun` is false):

```json
{
  "actor": "cencal-tools/sec-insider-activist-signal-monitor",
  "runId": "...",
  "monitorName": "daily-insider-activist",
  "generatedAt": "2026-12-24T07:00:12.000Z",
  "counts": { "insider_open_market_buy": 3, "insider_cluster_buy": 1, "activist_new_stake": 1 },
  "datasetUrl": "https://api.apify.com/v2/datasets/<datasetId>/items",
  "topSignals": [
    { "key": "...", "recordType": "insider_cluster_buy", "ticker": "BRNX", "issuerName": "...", "signalScore": 90, "signalTier": "high", "filingIndexUrl": "..." }
  ]
}
```

- **Custom endpoint:** use its URL directly as `webhookUrl`.
- **Slack / Discord:** incoming webhooks expect their own message format (`{"text": "..."}` for Slack, `{"content": "..."}` for Discord), so point `webhookUrl` at a small relay (for example the n8n workflow below) that reformats the payload.

## MCP (Claude Desktop, Cursor, other MCP clients)

Scope the Apify MCP server to this Actor so the agent gets it as a dedicated tool (`cencal-tools--sec-insider-activist-signal-monitor`):

```json
{
  "mcpServers": {
    "apify-insider-activist": {
      "url": "https://mcp.apify.com?tools=cencal-tools/sec-insider-activist-signal-monitor",
      "headers": { "Authorization": "Bearer <APIFY_TOKEN>" }
    }
  }
}
```

Clients with OAuth support can omit the header and sign in to Apify on first connection. Example prompt: *"List insider cluster buys and new Schedule 13D stakes filed yesterday with signalScore of 70 or more."* Cost: $0.025 per insider signal, $0.040 per activist signal, $0.025 per material 8-K signal.

## Automation blueprints

- [`blueprints/n8n-workflow.json`](blueprints/n8n-workflow.json): n8n workflow. Import via n8n > Workflows > Import from file. Daily schedule > HTTP Request to Apify `run-sync-get-dataset-items` > keep signal records > keep `signalScore >= 70` > build message > POST to Slack/Discord/webhook. Add a Header Auth credential (`Authorization: Bearer <APIFY_TOKEN>`) on the Apify node and replace the notify URL. Add `watchTickers` to the Actor input for a watchlist.
- [`blueprints/clay-blueprint.json`](blueprints/clay-blueprint.json): Clay HTTP API enrichment and webhook-ingestion recipe with exact endpoints, headers and bodies. Clay has no public JSON import format for HTTP API columns, so copy the fields into a Clay HTTP API column.

## Sample output

[`sample-output/dec-23-sample.json`](sample-output/dec-23-sample.json) contains real, unmodified dataset items from local runs over SEC EDGAR filing date 2026-12-23 (Form 4 insider and cluster buys and large sales, all Schedule 13D / 13D-A signals of the day, and the highest-scored 8-K material events), plus each run's input and `RUN_SUMMARY`.

## License

MIT. See [LICENSE](LICENSE). Data comes from public SEC EDGAR filings. Signals are heuristics, not investment advice.
