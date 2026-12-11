'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { errMsg, Field, NativeSelect, Spinner } from '@/components/app';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import type { Dictionary } from '@/lib/dictionaries';
import { useI18n } from '@/lib/i18n';
import type { Category, Product } from '@/lib/types';

const moneyRe = /^\d+(\.\d{1,2})?$/;
export const productSchema = (t: Dictionary) => z.object({
  nameAr: z.string().trim().min(1, t.common.required).max(200),
  nameEn: z.string().trim().max(200).optional(),
  sku: z.string().trim().min(1, t.common.required).max(64),
  barcode: z.string().trim().max(64).optional(),
  categoryId: z.string().optional(),
  manufacturer: z.string().max(120).optional(),
  dosageForm: z.string().max(60).optional(),
  strength: z.string().max(60).optional(),
  packSize: z.string().max(60).optional(),
  unit: z.string().max(30).optional(),
  purchasePrice: z.string().regex(moneyRe, t.common.required),
  sellingPrice: z.string().regex(moneyRe, t.common.required),
  minStockLevel: z.string().regex(/^\d+$/),
  description: z.string().max(2000).optional(),
  isActive: z.boolean(),
});
export type ProductFormValues = z.infer<ReturnType<typeof productSchema>>;

/** Converts form strings to the API payload (empty optional strings are omitted). */
export function toPayload(v: ProductFormValues) {
  const clean = (s?: string) => (s && s.trim() ? s.trim() : undefined);
  return {
    nameAr: v.nameAr, nameEn: clean(v.nameEn), sku: v.sku, barcode: clean(v.barcode) ?? '', categoryId: clean(v.categoryId),
    manufacturer: clean(v.manufacturer), dosageForm: clean(v.dosageForm), strength: clean(v.strength), packSize: clean(v.packSize), unit: clean(v.unit),
    purchasePrice: Number(v.purchasePrice), sellingPrice: Number(v.sellingPrice), minStockLevel: Number(v.minStockLevel), description: clean(v.description), isActive: v.isActive,
  };
}

export function ProductForm({ product }: { product?: Product }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api<Category[]>('/categories') });
  const { register, handleSubmit, formState: { errors } } = useForm<ProductFormValues>({
    resolver: zodResolver(productSchema(t)),
    defaultValues: product ? {
      nameAr: product.nameAr, nameEn: product.nameEn ?? '', sku: product.sku, barcode: product.barcode ?? '', categoryId: product.categoryId ?? '',
      manufacturer: product.manufacturer ?? '', dosageForm: product.dosageForm ?? '', strength: product.strength ?? '', packSize: product.packSize ?? '', unit: product.unit,
      purchasePrice: String(product.purchasePrice), sellingPrice: String(product.sellingPrice), minStockLevel: String(product.minStockLevel), description: product.description ?? '', isActive: product.isActive,
    } : { unit: 'box', minStockLevel: '0', isActive: true, purchasePrice: '', sellingPrice: '' },
  });
  const save = useMutation({
    mutationFn: (v: ProductFormValues) => product ? api<Product>(`/products/${product.id}`, { method: 'PATCH', body: toPayload(v) }) : api<Product>('/products', { body: toPayload(v) }),
    onSuccess: (p) => { qc.invalidateQueries({ queryKey: ['products'] }); toast.success(t.common.saved); router.push(`/products/${p.id}`); },
    onError: (e) => toast.error(errMsg(e, t.common.error)),
  });
  const e = (k: keyof ProductFormValues) => errors[k]?.message;
  return (
    <Card>
      <CardContent>
        <form onSubmit={handleSubmit((v) => save.mutate(v))} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" noValidate>
          <Field label={t.products.nameAr} error={e('nameAr')} htmlFor="nameAr"><Input id="nameAr" {...register('nameAr')} /></Field>
          <Field label={t.products.nameEn} error={e('nameEn')} htmlFor="nameEn"><Input id="nameEn" dir="ltr" {...register('nameEn')} /></Field>
          <Field label={t.products.category} htmlFor="categoryId">
            <NativeSelect id="categoryId" {...register('categoryId')}>
              <option value="">{t.products.noCategory}</option>
              {cats.data?.map((c) => <option key={c.id} value={c.id}>{lang === 'en' && c.nameEn ? c.nameEn : c.nameAr}</option>)}
            </NativeSelect>
          </Field>
          <Field label={t.products.sku} error={e('sku')} htmlFor="sku"><Input id="sku" dir="ltr" {...register('sku')} /></Field>
          <Field label={t.products.barcode} error={e('barcode')} htmlFor="barcode"><Input id="barcode" dir="ltr" inputMode="numeric" {...register('barcode')} /></Field>
          <Field label={t.products.manufacturer} htmlFor="manufacturer"><Input id="manufacturer" {...register('manufacturer')} /></Field>
          <Field label={t.products.dosageForm} htmlFor="dosageForm"><Input id="dosageForm" {...register('dosageForm')} /></Field>
          <Field label={t.products.strength} htmlFor="strength"><Input id="strength" dir="ltr" {...register('strength')} /></Field>
          <Field label={t.products.packSize} htmlFor="packSize"><Input id="packSize" {...register('packSize')} /></Field>
          <Field label={t.products.unit} htmlFor="unit"><Input id="unit" {...register('unit')} /></Field>
          <Field label={t.products.purchasePrice} error={e('purchasePrice')} htmlFor="purchasePrice"><Input id="purchasePrice" dir="ltr" inputMode="decimal" {...register('purchasePrice')} /></Field>
          <Field label={t.products.sellingPrice} error={e('sellingPrice')} htmlFor="sellingPrice"><Input id="sellingPrice" dir="ltr" inputMode="decimal" {...register('sellingPrice')} /></Field>
          <Field label={t.products.minStock} error={e('minStockLevel')} htmlFor="minStockLevel"><Input id="minStockLevel" dir="ltr" inputMode="numeric" {...register('minStockLevel')} /></Field>
          <Field label={t.products.description} className="sm:col-span-2 lg:col-span-3" htmlFor="description"><Textarea id="description" rows={3} {...register('description')} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[var(--primary)]" {...register('isActive')} />{t.common.active}</label>
          <div className="flex justify-end gap-2 sm:col-span-2 lg:col-span-3">
            <Button type="button" variant="outline" onClick={() => router.back()}>{t.common.cancel}</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending && <Spinner />}{t.common.save}</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
