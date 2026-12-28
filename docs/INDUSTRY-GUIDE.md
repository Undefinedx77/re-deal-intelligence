# Industry guide: the terms this tool uses

Not legal or financial advice. Rules differ by state and change. Talk to a local real estate attorney before you make offers or assign contracts.

## Listing signals

- **DOM (days on market).** How long a listing has been active. Long DOM often means the price is wrong or the property has problems, and the seller may be more open to a lower cash offer. The score uses 60, 120 and 180 days as thresholds.
- **Price reductions.** Each cut is a sign the seller is adjusting to the market. The score counts up to three.
- **Agent remarks.** Phrases like "probate", "trust sale", "sold as-is", "bring all offers", "cash only" or "investor special" point to a motivated seller or a property that won't finance. Negated phrases ("not vacant", "no repairs needed") don't count.
- **Vacancy.** Empty properties cost the owner money every month, which raises motivation.
- **Discount to the neighborhood median.** A list price well below the median is a signal. The median is a rough benchmark and not a valuation.

## The numbers

- **ARV (after-repair value).** What the property should sell for once repaired. The best source is recent sold comparables near the property. This tool uses a provided ARV first, then comps price per sqft × sqft, and falls back to the neighborhood median, flagging that as low confidence.
- **Repair estimate.** Without a walkthrough, it is a guess. The tool estimates $15 / $30 / $55 per square foot for light, medium and heavy work, from listing language, and says it is an estimate.
- **MAO (maximum allowable offer).** The common "70% rule": `MAO = ARV × 0.70 − repairs − your fee`. The 30% covers the end buyer's holding, selling and financing costs and profit. Your market may support a different percentage.
- **Suggested offer.** 95% of MAO, rounded down, to leave room to negotiate up without passing MAO.
- **Buyer price.** What the end buyer pays: your contract price plus your assignment fee. Buyer max prices are checked against this.

## How a wholesale deal closes

- **Assignment.** You sign a purchase contract with the seller, then assign your rights in that contract to an end buyer for a fee. The end buyer closes with the seller.
- **Double close.** You buy the property and resell it, often the same day. It costs more in closing fees but keeps the two prices separate.
- **Cash buyers and buy boxes.** Active investors describe what they buy: areas (ZIP codes), price range, rehab level, bedrooms and strategy (flip or rental). Matching a deal to the right buy box before you contract it is what makes a wholesale deal work.

## Disclosure and licensing

- A growing number of states regulate wholesaling. Requirements include written disclosure to the seller that you intend to assign or sell your contract interest, cancellation rights, or a real estate license when you market a property you don't own. Check your state's current rules before any outreach.
- Every offer letter this tool writes says that you are an investor, that you may close with a partner or assign the contract, and that the closing buyer may pay more than your price. That clause can't be turned off (see `docs/DECISIONS.md`, ADR-003).
- Track disclosure per contract. The `active_contracts` schema in `examples/data-model/` has an `Assignment Disclosed to Seller` field for that.
- Get listing data from a source whose terms allow your use. This tool reads files you provide and doesn't scrape any website.
