'use client';
import { PageHeader, RequirePermission } from '@/components/app';
import { PurchaseForm } from '@/components/purchase-form';
import { useI18n } from '@/lib/i18n';

export default function NewPurchasePage() {
  const { t } = useI18n();
  return <RequirePermission perm="purchases.manage"><PageHeader title={t.purchases.new} description={t.purchases.draftNote} /><PurchaseForm /></RequirePermission>;
}
