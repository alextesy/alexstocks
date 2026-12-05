# AlexStocks visual language

Open [the interactive specimens](../web/public/design-system/index.html) in a browser. With the web app running, browse to `/design-system/index.html`. The preview uses illustrative data and requires no account or database.

## Foundations

Warm paper is the canvas. Ink carries text and price. Cobalt marks mentions, links, and interactive selections. Rust marks agent highlights and dated follow-ups. Positive and negative sentiment use distinct secondary colors with signs and text labels. `tokens.css` defines the palette, typography, spacing, focus color, and control radius.

Georgia headlines give narrative and company pages an editorial hierarchy. Use system sans for reading and controls, and tabular monospace for tickers, values, and dates. Thin rules, whitespace, and direct labels organize the page.

## Components and data

| Component | Treatment |
| --- | --- |
| Primary action | Ink-filled button with a direct verb. Use one for the main action in a group. |
| Secondary action | Outlined button. Toggles expose their pressed state. |
| Navigation | Cobalt links with visible focus and underlines. |
| Search and empty state | Visible field label and clear action. Report an empty result after filtering. |
| Stock row | Ticker and company, mentions for the selected window, signed sentiment with a label, observed price with its own date. |
| Selected ticker | Put price, mentions, engagement, and sentiment on the same page. Label each period and source where available. |
| Shared timeline | One date ruler and independently labeled scales. Ink line for observed price, cobalt bars for mention counts, signs for sentiment. Break price lines at known missing observations. Use hatching for missing coverage and explicit zero marks for recorded zeroes. |
| Agent annotation | Rust marker on the event date. The margin note states what changed, what to watch, and dated follow-ups. |
| Narrative relay and forks | Rows for observed sources and columns for dates. Selecting a phrase exposes competing arguments. Selecting an argument exposes its attributed excerpt. |

## Production data mapping

On the overview, bind the specimens to `getDashboard` results. On a ticker page, use `getTicker` price dates, source and currency, along with discussion dates, counts, engagement, and nullable sentiment. Preserve the distinction between Finnhub daily closes and legacy observed prices. Prefer “Unavailable” when the provider or stored observations cannot supply a value.

Narrative records need a ticker, timestamp, selected phrase or claim, source provenance, competing arguments, and source excerpts. Highlights also need a durable ID, a watch item, and dated follow-up observations. Use the first observed timestamp from the available data and distinguish observation order from influence.

## Current homepage

The production overview uses the shared paper/ink/cobalt tokens, editorial typography, real source counts and a recent event stream. Its rolling seven-day window is anchored to current UTC time, not the last historical record. Source counts are unique stored events, grouped by normalized provider (including Federal Reserve versus Finnhub within the news family). The 24-hour count is publication-time based, not ingestion throughput. Ticker counts are candidate links, not verified sentiment or complete mentions. Search can still locate a company in the ticker reference catalog with zero new linked records. No archived price or sentiment is substituted; ticker detail pages retain explicitly labeled archive access. Agent notes and narrative forks remain specimens until real annotations exist. Source rows filter the ranking and stream; global source counts remain visible. Zero records and unavailable database coverage have distinct states.
