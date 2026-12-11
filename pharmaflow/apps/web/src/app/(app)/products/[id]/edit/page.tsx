'use client';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { ErrorState, PageHeader, RequirePermission, TableSkeleton } from '@/components/app';
import { ProductForm } from '@/components/product-form';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { Product } from '@/lib/types';

export default function EditProductPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useI18n();
  const q = useQuery({ queryKey: ['products', id], queryFn: () => api<Product>(`/products/${id}`) });
  return (
    <RequirePermission perm="products.manage">
      <PageHeader title={t.products.editTitle} />
      {q.error ? <ErrorState error={q.error} /> : q.data ? <ProductForm product={q.data} /> : <TableSkeleton />}
    </RequirePermission>
  );
}
