# Changelog

## 0.2.0 (2026-12-13)

Search → Live Results Page pages for you, as n8n's verification guidelines ask of list operations.

- The Page field is gone. **Return All** reads every results page the marketplace offers, at most 10; **Limit** (default 50, shown when Return All is off) reads only the pages needed for that many results.
- The node follows the page number itself and stops when the marketplace has no further page, when a page comes back empty, or at the limit. Each page read is billed (1 credit, 2 on Walmart US), so it never reads a page it does not need.
- One output item per search result, instead of one item holding the whole page. `position` runs across the pages read (the marketplace restarts it on every page) and `page` names the results page each item came from. Workflows built on 0.1.0 that read `search_results` from that item need updating.
- A busy (503) or blocked (502) page read, which is not billed, is tried up to twice more before the node reports the error, so pages already read are not lost.

All other operations are unchanged.

## 0.1.0 (2026-12-05)

First release: Product (get, by barcode, history), Search (ranked shortlist, live results page), Offer, Best Seller and Deal.
