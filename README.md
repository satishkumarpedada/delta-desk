# Delta desk

Live market desk for Delta Exchange India perpetuals: BTCUSD, PAXGUSD, XAUTUSD and SILVERUSD.

**Open it:** https://satishkumarpedada.github.io/delta-desk/

Tabs: Board, Overview, Technicals, Fibonacci, Charts, History, Signal test, Ask, plus the strategy library, builder, guardrails, paper terminal and journal.

## How it works

- `site/index.html` is the whole app. Live prices come straight from Delta's public websocket in your browser.
- Every 15 minutes a GitHub Action runs `scripts/fetch-history.mjs`, which pulls about 520 candles for each of the four markets on 11 timeframes (1m to 1w) from Delta's public candles API and publishes them with the page as `data/<SYMBOL>_<tf>.json`. The page loads that saved copy first, then tops it up from Delta directly when your browser can reach it.
- If Delta can't be reached during a run, the previously published file is kept.
- Public market data only: no API keys, no sign-in, no orders.

To refresh by hand: Actions → Publish desk → Run workflow.

GitHub pauses scheduled workflows in a repository with no commits for 60 days; if that happens, re-enable it from the Actions tab (the page keeps working, using live data from your browser).
