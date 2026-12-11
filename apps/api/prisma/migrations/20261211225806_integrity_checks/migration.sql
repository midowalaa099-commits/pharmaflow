-- Database-level guards so a bug in application code can never produce negative stock
-- or over-returned sale lines.
ALTER TABLE "InventoryBatch" ADD CONSTRAINT "InventoryBatch_quantity_nonnegative" CHECK ("quantity" >= 0);
ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_returned_le_quantity" CHECK ("returnedQuantity" >= 0 AND "returnedQuantity" <= "quantity");
ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_quantity_positive" CHECK ("quantity" > 0);
