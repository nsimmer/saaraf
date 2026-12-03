# Saraaf · Supplier Decision Tool

A web app that helps Saraaf, a B2B commodity trader working across Central and South Asia, decide **which supplier to commit each purchase order to**. It weighs each supplier's price against its track record, quality, capacity, the land or sea route, working capital and price risk, then recommends one supplier for the best risk-adjusted profit.

Built for the Optimizing & Risk Modeling project by Maryam Aftab, Martin Boakye, Hasnain Mankani, Rakshith Narayanaswamy and Nyssa Simmerman.

## Features

- **Supplier ranking**: expected profit, margin, chance of a loss and a bad-case result (1 in 20) for every supplier.
- **Trust-adjusted track records**: reliability and defect rates are blended with cautious defaults according to how many orders each supplier has completed, so new suppliers face a higher bar.
- **Land or sea**: each route has its own freight cost, transit time, chance of disruption and extra cost and days if disrupted, plus a "Land border closed" switch. The route can be picked automatically or forced.
- **Working capital and credit**: checks whether the order can be funded from cash plus a credit line that requires collateral (20–30%), and shows how much is borrowed and how much cash the bank holds.
- **Risk appetite slider**: sets the highest chance of losing money you accept.
- **Editable suppliers**: add and remove suppliers, and change any figure.
- **Copy summary** and **Download ranking (CSV)**.
- Inputs are saved in the browser, and **Reset to example data** restores the sample figures.
- Works on phones, and supports dark mode.

The example figures are illustrative. Replace them with Saraaf's own data.

## How the model works

| Step | Formula |
|---|---|
| Adjusted rate | (orders × supplier's rate + N × default rate) ÷ (orders + N) |
| Profit if delivered | revenue − purchase − defective tons × cost per defective ton − freight − financing − late penalty |
| Financing | cost of capital × (advance × days from order to buyer payment + balance and freight × days from shipment to buyer payment) |
| Loss if supplier fails | penalty to buyer + unrecovered advance + financing on the advance |
| Expected profit | reliability × profit if delivered − (1 − reliability) × loss if failed, averaged over route disruption |
| Borrowing | if cash need > cash: borrow = (need − cash) ÷ (1 − collateral %) |
| Risk | 4,000 seeded simulations per supplier and route (delivery, disruption, defect rate, price and currency swing) |
| Recommendation | highest expected profit among suppliers with enough capacity, within the credit line, and within the risk appetite |

## Tests

```bash
npm test                 # 13 unit tests of the engine (Node 18+, no dependencies)
```

End-to-end browser test (60 checks covering every input, the buttons, saved data, edge cases, mobile widths and dark mode):

```bash
pip install playwright && playwright install chromium
python3 -m http.server 8123 &    # serve the site
python3 tests/e2e.py
```

## Files

```
index.html                    page markup
css/styles.css                theme (matches the presentation deck)
js/engine.js                  decision model (pure functions, also used by the tests)
js/app.js                     user interface
favicon.svg
tests/engine.test.js          unit tests
tests/e2e.py                  browser tests
.github/workflows/pages.yml   tests and deploys to GitHub Pages
```
