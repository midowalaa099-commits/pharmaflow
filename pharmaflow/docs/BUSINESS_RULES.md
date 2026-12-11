# Business rules

## Inventory and FEFO

- Stock lives in **batches**. A product's sellable stock is the sum of its batches that are active, not expired, and have quantity > 0.
- **FEFO**: sales take from the batch with the earliest expiry date first; ties go to the batch received first. Expired and blocked (inactive) batches are never allocated.
- The server allocates batches on `POST /sales/quote` and again inside the `POST /sales` transaction. The client never chooses a batch.
- **Adjustments** (+/−) and **write-offs** need a reason of at least 3 characters and write a stock movement.
- Blocking a batch removes it from sale without changing its quantity.
- Expiry screen windows: expired, ≤ 30, ≤ 60 and ≤ 90 days.

## Purchases

- A **draft** never touches stock or the supplier balance. It can be edited or cancelled.
- **Confirming** a draft (permission `purchases.confirm`):
  - happens in one transaction, and only if the purchase is still DRAFT, so a double confirm is impossible;
  - is rejected if any item is already expired;
  - creates one batch per item, at the item's unit cost and optional batch selling price;
  - updates the product's last purchase price;
  - adds `total − paidAmount` to the supplier balance and records `paidAmount` as a supplier payment.
- `subtotal = Σ quantity × unitCost`, `total = subtotal − discount`. The discount can't exceed the subtotal, and the amount paid can't exceed the total.
- A supplier payment can't exceed the outstanding balance.

## Sales (POS)

- Unit price = the batch's selling price if set, otherwise the product's selling price. The name, price, batch and unit cost are saved on the sale item, so later price changes don't alter history.
- Discounts need `sales.discount` and are capped at `maxDiscountPercent` (pharmacy setting) of the subtotal.
- For cash, the amount tendered must be ≥ total; change = tendered − total. For card or other methods, amount paid = total.
- Overselling is impossible (see Architecture → Stock integrity). Archived or inactive products can't be sold.
- Users without `sales.viewAll` see only their own sales.

## Returns

- A return references the original sale, which itself is never modified, except for `SaleItem.returnedQuantity`.
- Per line, the return quantity must be ≤ sold − already returned. This is enforced by a conditional update and a CHECK constraint.
- **Refund per line** = `unitPrice × quantity × (sale.total / sale.subtotal)`: the invoice discount is prorated. Total refunds for a sale are capped at `sale.total`.
- **Restocking**: if requested AND the batch is active and not expired, the units go back to the **same batch** with a RETURN movement. Otherwise the line is **QUARANTINED**: refunded, but not put back into sellable stock.

## Financial formulas (`GET /reports/summary`)

| Figure | Formula |
|---|---|
| Gross sales | Σ sale.subtotal |
| Discounts | Σ sale.discount |
| Refunds | Σ return.refundAmount |
| **Net revenue** | gross sales − discounts − refunds |
| **COGS** | Σ sale.totalCost − cost of restocked returned units |
| **Gross profit** | net revenue − COGS |
| Gross margin % | gross profit / net revenue × 100 |
| Expenses | Σ expense.amount (rent, salaries…, entered manually) |
| **Net profit (estimate)** | gross profit − expenses |
| Stock losses | Σ cost of write-offs and negative adjustments (reported separately, not subtracted above) |

All date ranges are inclusive calendar days in the pharmacy's time zone. Product performance figures are line totals before the invoice discount. Roles without `reports.financial` never receive cost or profit columns: they are removed by the server, not just hidden in the UI.

## AI assistant rules

- Read-only. It can't change stock, prices or records, and it can't create sales, purchases or products.
- It only states numbers that come from tool results; the verified data is shown next to its answer.
- No medical advice: no dosing, diagnosis, prescribing, therapeutic substitutions or medication-safety decisions. The system prompt enforces this, and the WhatsApp channel adds a keyword refusal.
- Restock suggestions are data (low stock + 30-day sales rate). The owner decides what to order.
