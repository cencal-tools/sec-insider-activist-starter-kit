#!/usr/bin/env node
// Quickstart: pull SEC Form 4 insider, Schedule 13D activist and 8-K material-event signals from
// cencal-tools/sec-insider-activist-signal-monitor on Apify.
//
//   npm install
//   export APIFY_TOKEN=your_apify_api_token
//   node quickstart.mjs                        # daily monitor: new filings since the last run
//   node quickstart.mjs 2026-12-23             # backfill one filing day
//   node quickstart.mjs 2026-12-23 AAPL,MSFT   # backfill one day for a ticker watchlist
//
// PPE cost: $0.025 insider signal, $0.040 activist signal, $0.025 material-event signal,
// $0.008 per non-signal filing in all_filings mode. A signal filing is charged once, as the signal.
import { writeFileSync } from 'node:fs';
import { ApifyClient } from 'apify-client';

const ACTOR_ID = 'cencal-tools/sec-insider-activist-signal-monitor';
const SIGNAL_TYPES = new Set([
    'insider_open_market_buy',
    'insider_cluster_buy',
    'insider_large_sale',
    'activist_new_stake',
    'activist_stake_change',
    'material_event_8k',
]);

const token = process.env.APIFY_TOKEN;
if (!token) {
    console.error('Set APIFY_TOKEN to your Apify API token (Console > Settings > API & Integrations).');
    process.exit(1);
}

const [day, tickers] = process.argv.slice(2);
const input = day
    ? { mode: 'backfill', dateFrom: day, dateTo: day, outputMode: 'signals' }
    : { mode: 'monitor', monitorName: 'node-quickstart', outputMode: 'signals' };
if (tickers) input.watchTickers = tickers.split(',').map((t) => t.trim().toUpperCase()).filter(Boolean);

const client = new ApifyClient({ token });
const run = await client.actor(ACTOR_ID).call(input, { memory: 512, maxTotalChargeUsd: 1.0 });
if (run.status !== 'SUCCEEDED') {
    console.error(`Run did not succeed: ${run.status}`);
    process.exit(1);
}

const { items } = await client.dataset(run.defaultDatasetId).listItems();
const signals = items
    .filter((i) => SIGNAL_TYPES.has(i.recordType))
    .sort((a, b) => (b.signalScore ?? 0) - (a.signalScore ?? 0));

console.log(`Run ${run.id}: ${signals.length} signals`);
for (const s of signals.slice(0, 25)) {
    const who = s.insiderName ?? (s.reportingPersons ?? []).map((p) => p.name).filter(Boolean).join(', ');
    const value = s.dollarValue ?? s.clusterTotalUsd;
    const detail = value != null ? `value=${Math.round(value).toLocaleString('en-US')} USD`
        : s.maxPercentOfClass != null ? `${s.maxPercentOfClass}% of class` : '';
    console.log(
        `  [${String(s.signalScore ?? 0).padStart(3)} ${(s.signalTier ?? '').padEnd(6)}] ${s.recordType.padEnd(24)} ` +
            `${(s.ticker ?? '').padEnd(6)} ${s.issuerName} | ${who} ${detail}`,
    );
}

const columns = [
    'recordType', 'filingDate', 'ticker', 'issuerName', 'insiderName', 'insiderTitle',
    'transactionCode', 'shares', 'pricePerShare', 'dollarValue', 'clusterOwnerCount',
    'clusterTotalUsd', 'maxPercentOfClass', 'percentOfClassDelta', 'matchedItems',
    'signalScore', 'signalTier', 'filingIndexUrl',
];
const esc = (v) => {
    if (v == null) return '';
    const s = Array.isArray(v) ? v.join(' ') : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = [columns.join(','), ...signals.map((s) => columns.map((c) => esc(s[c])).join(','))].join('\n');
writeFileSync('insider_activist_signals.csv', csv + '\n');
console.log(`Wrote ${signals.length} rows to insider_activist_signals.csv`);

const summary = await client.keyValueStore(run.defaultKeyValueStoreId).getRecord('RUN_SUMMARY');
if (summary) console.log('RUN_SUMMARY charges:', summary.value.charges);
