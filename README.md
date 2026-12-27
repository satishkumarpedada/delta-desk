# Delta desk

Live market desk for Delta Exchange India perpetuals: BTCUSD, PAXGUSD, XAUTUSD and SILVERUSD.

**Open it:** https://satishkumarpedada.github.io/delta-desk/

Tabs: Board, Overview, Technicals, Fibonacci, Charts, Entries, History, News and Ask. Every chart has crosshairs.

Entries: long and short entries and exits from two models, a weighted score across 11 charts and the Direction score alone, with their past results on every timeframe. `scripts/optimize-model.mjs` reruns the weight search and the checks (SRC=delta pulls a longer history from Delta). `scripts/study-rules.mjs` reruns the test that chose them (run it with Node; it reads the published candles). Past results are not a forecast.

News: the scheduled workflow saves recent headlines for each market and for macro themes from Google News RSS (Bing News RSS as a fallback) into `site/data/news_*.json`. No keys are used.

Ask: works without a key using built-in answers from the desk's own readings. To have Claude answer, paste your own Anthropic API key in the Ask tab. The key is kept only in that browser's local storage and sent only to Anthropic; it is never in this repository or the page's code. Each question is billed to the Console account that owns the key. Use Forget key to remove it.

## How it works

- `site/index.html` is the whole app. Live prices come straight from Delta's public websocket in your browser.
- Every 15 minutes a GitHub Action runs `scripts/fetch-history.mjs`, which pulls about 1020 candles, plus funding-rate and open-interest history, for each of the four markets on 11 timeframes (1m to 1w) from Delta's public candles API and publishes them with the page as `data/<SYMBOL>_<tf>.json`. The page loads that saved copy first, then tops it up from Delta directly when your browser can reach it.
- If Delta can't be reached during a run, the previously published file is kept.
- Public market data only: no API keys, no sign-in, no orders.

To refresh by hand: Actions → Publish desk → Run workflow.

GitHub pauses scheduled workflows in a repository with no commits for 60 days; if that happens, re-enable it from the Actions tab (the page keeps working, using live data from your browser).
