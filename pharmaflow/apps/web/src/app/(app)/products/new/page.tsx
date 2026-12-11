'use client';
import { PageHeader, RequirePermission } from '@/components/app';
import { ProductForm } from '@/components/product-form';
import { useI18n } from '@/lib/i18n';

export default function NewProductPage() {
  const { t } = useI18n();
  return <RequirePermission perm="products.manage"><PageHeader title={t.products.new} /><ProductForm /></RequirePermission>;
}
