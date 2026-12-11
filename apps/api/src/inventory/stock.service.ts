import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InventoryBatch, Prisma, StockMovementType } from '@prisma/client';
import { Tx } from '../prisma/prisma.service';

export interface StockRef { userId: string; referenceType?: string; referenceId?: string; reason?: string }

/**
 * The only place inventory quantities change. Every change writes a StockMovement in the same
 * transaction, and decrements use a conditional UPDATE so concurrent sales cannot oversell.
 */
@Injectable()
export class StockService {
  async receive(tx: Tx, data: {
    pharmacyId: string; productId: string; supplierId?: string; purchaseItemId?: string;
    batchNumber: string; expiryDate: Date; quantity: number; unitCost: Prisma.Decimal.Value; sellingPrice?: Prisma.Decimal.Value | null;
  }, ref: StockRef) {
    const batch = await tx.inventoryBatch.create({ data: { ...data, initialQuantity: data.quantity } });
    await this.movement(tx, batch, 'PURCHASE', data.quantity, batch.quantity, ref);
    return batch;
  }

  async change(tx: Tx, pharmacyId: string, batchId: string, delta: number, type: StockMovementType, ref: StockRef) {
    if (!Number.isInteger(delta) || delta === 0) throw new ConflictException('Quantity change must be a non-zero whole number');
    const where: Prisma.InventoryBatchWhereInput = { id: batchId, pharmacyId, ...(delta < 0 && { quantity: { gte: -delta } }) };
    const { count } = await tx.inventoryBatch.updateMany({ where, data: { quantity: { increment: delta } } });
    if (count !== 1) {
      const exists = await tx.inventoryBatch.findFirst({ where: { id: batchId, pharmacyId } });
      if (!exists) throw new NotFoundException('Batch not found');
      throw new ConflictException(`Insufficient quantity in batch ${exists.batchNumber} (available ${exists.quantity})`);
    }
    const batch = await tx.inventoryBatch.findUniqueOrThrow({ where: { id: batchId } });
    await this.movement(tx, batch, type, delta, batch.quantity, ref);
    return batch;
  }

  /** FEFO: take from the batch that expires first. Expired and inactive batches are never used. */
  async allocateFefo(tx: Tx, pharmacyId: string, productId: string, quantity: number, today: Date) {
    const batches = await tx.inventoryBatch.findMany({
      where: { pharmacyId, productId, isActive: true, quantity: { gt: 0 }, expiryDate: { gt: today } },
      orderBy: [{ expiryDate: 'asc' }, { receivedAt: 'asc' }],
    });
    const available = batches.reduce((s, b) => s + b.quantity, 0);
    if (available < quantity) throw new ConflictException({ message: 'Insufficient stock', productId, requested: quantity, available });
    const plan: { batch: InventoryBatch; quantity: number }[] = [];
    let left = quantity;
    for (const b of batches) {
      if (left === 0) break;
      const take = Math.min(left, b.quantity);
      plan.push({ batch: b, quantity: take });
      left -= take;
    }
    return plan;
  }

  private movement(tx: Tx, batch: InventoryBatch, type: StockMovementType, quantity: number, balanceAfter: number, ref: StockRef) {
    return tx.stockMovement.create({
      data: {
        pharmacyId: batch.pharmacyId, productId: batch.productId, batchId: batch.id, type, quantity, balanceAfter,
        unitCost: batch.unitCost, userId: ref.userId, referenceType: ref.referenceType, referenceId: ref.referenceId, reason: ref.reason,
      },
    });
  }
}
