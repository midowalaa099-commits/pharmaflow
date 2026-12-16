export const PERMS = {
  sell: 'البيع وتوصيل الطلبات',
  discount: 'عمل خصم',
  returns: 'مرتجع المبيعات',
  sales: 'رؤية كل الفواتير',
  products: 'إضافة وتعديل الأصناف',
  stock: 'الجرد والصلاحية والتوالف',
  purchases: 'المشتريات والموردين وسعر الشراء',
  customers: 'حسابات العملاء الآجلة',
  cash: 'الخزينة والمصروفات',
  reports: 'التقارير والأرباح',
  admin: 'المستخدمين والإعدادات',
} as const;
export type Perm = keyof typeof PERMS;

export const ROLES: Record<string, { name: string; perms: Perm[] }> = {
  owner: { name: 'صاحب الصيدلية', perms: Object.keys(PERMS) as Perm[] },
  manager: { name: 'مدير', perms: ['sell', 'discount', 'returns', 'sales', 'products', 'stock', 'purchases', 'customers', 'cash', 'reports'] },
  pharmacist: { name: 'صيدلي', perms: ['sell', 'discount', 'returns', 'sales', 'products', 'stock', 'customers'] },
  cashier: { name: 'بائع', perms: ['sell'] },
};

export interface SessionUser { id: number; name: string; role: string; perms: Perm[] }

export const ACCOUNTS = { drawer: 'درج الكاشير', safe: 'الخزينة الرئيسية', bank: 'فيزا ومحافظ' } as const;
export type Account = keyof typeof ACCOUNTS;

export const CASH_TYPES: Record<string, string> = {
  sale: 'مبيعات', refund: 'مرتجع مبيعات', customer: 'تحصيل من عميل', supplier: 'دفع لمورد', purchase: 'فاتورة شراء',
  supplier_refund: 'مرتجع لمورد', expense: 'مصروف', transfer: 'تحويل', deposit: 'إيداع', withdraw: 'سحب', difference: 'فرق جرد الدرج',
};

export const MOVE_TYPES: Record<string, string> = {
  opening: 'رصيد افتتاحي', purchase: 'شراء', purchase_cancel: 'إلغاء شراء', sale: 'بيع', return: 'مرتجع بيع',
  supplier_return: 'مرتجع لمورد', count: 'جرد', damage: 'تالف', expired: 'منتهي الصلاحية',
};
