# Architecture

```
pharmaflow/
├─ apps/api        NestJS REST API (one module per domain)
│  ├─ prisma/      schema, migrations, development seed
│  ├─ src/common/  guards, money (Decimal), dates (pharmacy time zone), CSV, pagination, error filter
│  ├─ src/<domain> auth, users, pharmacy, categories, products, inventory, suppliers,
│  │               purchases, sales, returns, reports, ai, whatsapp
│  └─ test/        Jest + Supertest (real PostgreSQL)
├─ apps/web        Next.js App Router
│  ├─ src/app/(app)/…  protected pages (one folder per screen)
│  ├─ src/components/  app shell, shared UI pieces, shadcn/ui primitives
│  └─ src/lib/         API client, auth context, i18n dictionaries, formatting, calculators
└─ packages/shared permissions, default role → permission map, enums
```

## Request path

Browser → Next (same origin) → rewrite `/api/*` → NestJS. In NestJS each request runs these global guards in order:

1. **Throttler**: login is limited to 10 requests per minute.
2. **JwtAuthGuard**: verifies the access JWT (`typ: access`, 15 min). It then reloads the user, role and permissions from the database, so a deactivated user or a changed role takes effect on the next request.
3. **PermissionsGuard**: checks `@RequirePermissions(...)` against the permissions loaded in step 2.

Validation uses class-validator with `whitelist` and `forbidNonWhitelisted`, so unknown fields are rejected. Errors are returned as safe JSON: Prisma unique and foreign-key errors map to 409, a missing row to 404, and stack traces never reach clients.

## Auth

- **Access token**: kept only in memory in the browser.
- **Refresh token**: 48 random bytes, stored as a SHA-256 hash and sent as an `httpOnly`, `SameSite=Strict` cookie scoped to `/api/auth`.
  - Each refresh rotates the token.
  - Presenting an already-rotated token revokes the whole token family (reuse detection).
  - Changing a password, resetting it, or deactivating a user revokes all of that user's refresh tokens.
- **Login**: compares against a dummy hash when the email is unknown, so response timing doesn't reveal which emails exist.

## Tenancy

Every business table carries `pharmacyId`. Services always filter on the caller's `pharmacyId`, so a record that belongs to another pharmacy returns 404, never 403. Uniqueness is per pharmacy: SKU, barcode and role key. Document numbers come from per-pharmacy counters on `Pharmacy` (`saleSeq`, `purchaseSeq`, `returnSeq`), incremented inside the same transaction as the document they number.

## Data model (main tables)

- **Pharmacy**
  - Role ↔ Permission (many-to-many)
  - User → RefreshToken
- **Product** (Category)
  - InventoryBatch: batch number, expiry date, quantity, unit cost, optional selling price, active flag
  - StockMovement: signed quantity, balance after, type, reference, user
- **Supplier**
  - Purchase (DRAFT / CONFIRMED / CANCELLED) → PurchaseItem → creates InventoryBatch on confirm
  - SupplierPayment
- **Sale**
  - SaleItem: name and price snapshot, batch, returnedQuantity
  - Payment
  - SaleReturn → SaleReturnItem: disposition RESTOCKED or QUARANTINED
- **Expense**, **AuditLog**, **AIConversation** → AIMessage (stores the verified tool data)

Money is `Decimal(12,2)` throughout and is computed with `Prisma.Decimal`, rounding half-up. Expiry dates are `DATE` columns. "Today" is computed in the pharmacy's time zone (default `Africa/Cairo`).

## Stock integrity

`StockService` is the only code that changes `InventoryBatch.quantity`.

- **Decrements** use a conditional `UPDATE … WHERE quantity >= n` and check the affected row count. Two concurrent sales can't both take the last units; a test runs 6 parallel sales against 8 units and expects exactly 4 to succeed.
- **Movements**: every change writes a `StockMovement` with the resulting balance, in the same transaction.
- **Database checks**: CHECK constraints block negative stock and over-returns.
- **Tests**: integration tests assert that each batch's quantity equals the sum of its movements.

## AI assistant

- `LlmProvider` interface with one `AnthropicProvider`. The API key stays server-side.
- Tools are read-only functions over the reports service. Each is described by a Zod schema that is converted to JSON Schema for the model. Before every call (from the model or from the "quick insights" buttons), the server checks the user's permissions and validates the input.
- The chat loop is capped at 6 tool rounds.
- Responses return `toolRuns`, the raw verified data. The UI shows it separately from the model's interpretation.
