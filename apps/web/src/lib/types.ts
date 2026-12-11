import type { Permission } from '@pharmaflow/shared';

export type Money = string;
export interface Paged<T> { items: T[]; total: number; page: number; pageSize: number }
export interface Me {
  id: string; name: string; email: string; roleKey: string; permissions: Permission[]; pharmacyId: string;
  pharmacy: { id: string; name: string; nameEn: string | null; currency: string; timezone: string; maxDiscountPercent: string };
}
export interface Category { id: string; nameAr: string; nameEn: string | null; _count?: { products: number } }
export interface Product {
  id: string; nameAr: string; nameEn: string | null; barcode: string | null; sku: string; categoryId: string | null; category?: Category | null;
  manufacturer: string | null; dosageForm: string | null; strength: string | null; packSize: string | null; unit: string;
  purchasePrice: Money; sellingPrice: Money; minStockLevel: number; description: string | null; isActive: boolean; archivedAt: string | null;
  stock: number; expiredStock: number; batches?: Batch[];
}
export interface Batch {
  id: string; productId: string; batchNumber: string; expiryDate: string; quantity: number; initialQuantity: number; unitCost: Money;
  sellingPrice: Money | null; isActive: boolean; receivedAt: string; daysToExpiry?: number; isExpired?: boolean; value?: Money;
  product?: { id: string; nameAr: string; nameEn: string | null; sku: string }; supplier?: { id: string; name: string } | null;
  purchaseItem?: { purchase: { id: string; number: number } } | null;
}
export interface Movement {
  id: string; type: 'PURCHASE' | 'SALE' | 'RETURN' | 'ADJUSTMENT' | 'WRITE_OFF'; quantity: number; balanceAfter: number; unitCost: Money;
  reason: string | null; referenceType: string | null; referenceId: string | null; createdAt: string; userName: string;
  product: { id: string; nameAr: string; nameEn: string | null }; batch: { id: string; batchNumber: string; expiryDate: string };
}
export interface Supplier { id: string; name: string; phone: string | null; address: string | null; notes: string | null; balance: Money; isActive: boolean }
export interface PurchaseItem { id: string; productId: string; batchNumber: string; expiryDate: string; quantity: number; unitCost: Money; sellingPrice: Money | null; lineTotal: Money; product?: { id: string; nameAr: string; nameEn: string | null; sku: string } }
export interface Purchase {
  id: string; number: number; status: 'DRAFT' | 'CONFIRMED' | 'CANCELLED'; supplierId: string; supplier: { id: string; name: string }; invoiceRef: string | null;
  purchaseDate: string; subtotal: Money; discount: Money; total: Money; paidAmount: Money; notes: string | null; items?: PurchaseItem[]; _count?: { items: number }; confirmedAt: string | null;
}
export type PaymentMethod = 'CASH' | 'CARD' | 'OTHER';
export interface SaleItem { id: string; productId: string; batchId: string; productNameAr: string; productNameEn: string | null; batchNumber: string; expiryDate: string; quantity: number; returnedQuantity: number; unitPrice: Money; lineTotal: Money }
export interface Sale {
  id: string; number: number; createdAt: string; subtotal: Money; discount: Money; total: Money; totalCost: Money; amountPaid: Money; changeDue: Money;
  customerName: string | null; customerPhone: string | null; notes: string | null; cashier: { id: string; name: string }; payments: { method: PaymentMethod; amount: Money }[];
  items?: SaleItem[]; returns?: SaleReturn[]; refundedAmount?: Money; netTotal?: Money; _count?: { items: number; returns: number };
  pharmacy?: { name: string; nameEn: string | null; phone: string | null; address: string | null; currency: string; invoiceFooter: string | null };
}
export interface SaleReturn {
  id: string; number: number; createdAt: string; reason: string; refundAmount: Money; refundMethod: PaymentMethod; sale?: { id: string; number: number };
  items: { id: string; saleItemId: string; quantity: number; refundAmount: Money; disposition: 'RESTOCKED' | 'QUARANTINED'; note: string | null; saleItem?: SaleItem }[];
  _count?: { items: number };
}
export interface Role { id: string; key: string; name: string; isSystem: boolean; userCount: number; permissions: Permission[] }
export interface Employee { id: string; name: string; email: string; phone: string | null; isActive: boolean; lastLoginAt: string | null; role: { id: string; key: string; name: string } }
