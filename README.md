# n8n-nodes-logimu

An [n8n](https://n8n.io/) community node for [Logimu](https://www.logimu.com/): Amazon (11 marketplaces) and Walmart US product data in your workflows. Look up a product by ASIN or barcode with its price, buy box, sellers, sales rank and the observed price, rank and seller history; search products; read a listing's offers, a Best Sellers list or Today's Deals.

Setup guide, credit cost of every operation and three ready workflows to import: [logimu.com/n8n](https://www.logimu.com/n8n/).

[Installation](#installation) · [Credentials](#credentials) · [Operations](#operations) · [Example](#example) · [Pricing](#pricing) · [Resources](#resources)

## Installation

In self-hosted n8n, open **Settings > Community Nodes** and choose **Install**. Enter `n8n-nodes-logimu`, review the community node notice and choose **Install**. In your workflow, add **Logimu**, create a credential of type **Logimu API** and enter your API key.

For a manual installation, run these commands as the account that runs n8n. In a container, use its persistent n8n user directory.

```sh
mkdir -p ~/.n8n/nodes
cd ~/.n8n/nodes
npm install n8n-nodes-logimu
```

Restart n8n after a manual installation. The [December 5 GitHub build](https://github.com/ncosic/n8n-nodes-logimu/releases/tag/self-hosted-20261205) also provides a downloadable archive and its checksum. Availability in n8n Cloud requires verification by n8n. [Manual installation guide](https://docs.n8n.io/integrations/community-nodes/installation-and-management/manual-installation.md)

The node is usable as a tool by n8n's AI Agent node.

## Credentials

1. Get an API key at [api.logimu.com](https://api.logimu.com/) (plans from $19/month, 14-day money-back guarantee).
2. In n8n, create a **Logimu API** credential and paste the key (`sk_live_...`). Leave **Base URL** as `https://api.logimu.com`.

The credential test calls `GET /v1/account`, which costs nothing.

## Operations

Marketplaces: Amazon US, UK, Germany, Canada, Australia, France, Italy, Spain, Japan, Mexico and Brazil, and Walmart US where noted.

| Resource | Operation | API call | What comes back |
|---|---|---|---|
| Product | Get | `GET /v1/product?asin=` | The product record: price, buy box, every observed seller, sales rank, page content, price / rank / buy-box history. Read mode: stored record, read if not held, or read the page now. Amazon and Walmart. |
| Product | Get by Barcode | `GET /v1/product?gtin=` | The same record found by UPC, EAN, GTIN or ISBN-13; other listings with the barcode in `gtin_matches`. |
| Product | Get History | `GET /v1/product?history_only=true` | The stored price, sales rank, seller and rating series alone. |
| Search | Ranked Shortlist | `GET /v1/shopping` | A ranked, grouped shortlist of products, with brand, price, stock and limit filters. Amazon and Walmart. |
| Search | Live Results Page | `GET /v1/serp` | The marketplace's own search results for a query, read now, one item per result. **Return All**, or **Limit** (default 50): the node reads the results pages it needs, at most 10, and stops when the marketplace has no more. Amazon and Walmart. |
| Offer | Get Many | `GET /v1/offers` | Every offer on the listing's offers page now: seller, price, condition, buy box, FBA or FBM, delivery; optionally as seen from a US ZIP code. |
| Best Seller | Get Many | `GET /v1/bestsellers` | The top 100 of a Best Sellers category by its URL, or the top-level categories. |
| Deal | Get Many | `GET /v1/deals` | Today's Deals, filtered by brand, price, discount or Prime Exclusive. |

Live Results Page bills every results page it reads, so a Limit costs only the pages needed to reach it: about 16 to 48 results come on a page. Each item's `position` runs across the pages, as in the API's own multi-page reads, and `page` is the results page it came from; `organic_rank` is its place among the unsponsored results of that page. Busy (503) and blocked (502) reads are not billed and are tried up to twice more before the node reports the error. Version 0.2.0 replaced this operation's Page field with Return All and Limit and returns one item per result; a workflow built on 0.1.0 that read `search_results` from a single item needs updating ([changelog](CHANGELOG.md)).

Every answer carries the time its data was read (`observed_at`, `as_of`). Full parameter reference: [api.logimu.com/docs](https://api.logimu.com/docs).

## Example

Check a supplier's barcodes against Amazon every morning:

1. **Schedule Trigger**, daily.
2. **Google Sheets**: read the rows with a `barcode` column.
3. **Logimu** → Product → Get by Barcode, Barcode `{{ $json.barcode }}`, Marketplace Amazon US.
4. **Google Sheets**: write back `asin`, `price`, `buybox_seller` and `seller_count`.

For thousands of rows, Logimu's [batch API](https://api.logimu.com/docs#batch) takes the whole list in one request.

## Pricing

Calls are billed in credits from your Logimu plan, at the prices in the [docs](https://api.logimu.com/docs#credits): a stored product record 0.5, a history lookup 0.05, a page read now 1, a ranked search 2, an offers page 0.5, a search results page, deals page or 50 best sellers 1 (a Walmart search results page 2). A lookup that finds nothing, an empty result and a failed read are not billed.

## Resources

- [Logimu API docs](https://api.logimu.com/docs) · [OpenAPI](https://api.logimu.com/openapi.json)
- [Free ASIN lookup](https://www.logimu.com/asin-lookup/) to try a product in the browser
- [Logimu MCP server](https://www.logimu.com/shopping-mcp/) for Claude, ChatGPT and other MCP clients
- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)

## Using the data

Logimu licenses its data under its [terms](https://www.logimu.com/terms/). Whether a given use complies with Amazon's or Walmart's terms and with applicable law is for you to check.

## License

[MIT](LICENSE.md)
