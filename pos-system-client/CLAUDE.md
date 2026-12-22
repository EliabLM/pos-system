# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development Commands

This project uses **pnpm** as the package manager (version 10.7.1+):

```bash
# Development
pnpm dev          # Start Next.js dev server with Turbopack

# Build & Production
pnpm build        # Build for production (prisma generate + core build first)
pnpm start        # Start production server

# Code Quality
pnpm lint         # Run ESLint

# Database Operations
# ⚠️ Fase 1: the Prisma schema lives in ../pos-system-server/prisma/schema.prisma
# (the server owns it). The client is generated in ../packages/core and consumed from @pos/core.
pnpm db:generate          # Generate the Prisma client and recompile the core
# Migrations run from ../pos-system-server/:
#   pnpm db:migrate -- --name <change>   (prisma migrate dev)
#   pnpm db:deploy                       (prisma migrate deploy)
```

## Architecture Overview

This is a **multi-tenant Point of Sale (POS) system** with the following stack:

- **Framework**: Next.js 15.4.6 (App Router) with React 19.1.0
- **Authentication**: Better Auth 1.7 (email and password, sessions in the DB; replaced the custom JWT in #19)
- **Database**: PostgreSQL 17 (recurso propio de Coolify) with Prisma ORM 7.10.1 (driver adapter `@prisma/adapter-pg`)
- **UI Components**: shadcn/ui (New York style) + Radix UI primitives
- **State Management**: Zustand 5.0.7 with sessionStorage persistence
- **Data Fetching**: TanStack Query (React Query) 5.85.6
- **Forms**: React Hook Form 7.62.0 + Yup 1.7.0 / Zod 4.0.17 validation
- **Styling**: Tailwind CSS v4 with tw-animate-css
- **Icons**: Tabler Icons React 3.34.1 (not Lucide)
- **File Uploads**: the core's `ImageStorage` port (`@pos/core/images`, OCI Object Storage over S3) through `src/lib/storage/`, + `sharp` (WebP) in the core
- **Notifications**: Sonner 2.0.7 & SweetAlert2 11.22.4
- **Tables**: TanStack Table 9 — `useTable` with the shared `features` of `src/lib/table-features.ts` (a feature or function not registered there does nothing, with no error); column types are `AppColumnDef<T>`
- **Charts**: Recharts 3.11.3
- **Drag & Drop**: @dnd-kit/core 6.3.1 with sortable, modifiers, and utilities
- **Additional**:
  - date-fns 4.1.0 (date utilities)
  - react-number-format 5.4.4 (number formatting)
  - next-themes 0.4.6 (theme management)
  - vaul 1.1.2 (drawer component)
  - bcrypt 6.0.0 (password hashing)
  - better-auth 1.7.28 (authentication)

## Project Structure

### Important Path Mappings

TypeScript path aliases defined in `tsconfig.json`:
- `@/*` maps to `./src/*`

shadcn/ui configuration (`components.json`):
- Components: `@/components`
- UI components: `@/components/ui`
- Utils: `@/lib/utils`
- Hooks: `@/hooks`

### Key Directories

```
src/
├── actions/           # Server actions (grouped by entity)
│   ├── auth/          # Authentication actions
│   ├── customer/      # Customer CRUD actions
│   ├── dashboard/     # Dashboard analytics actions
│   ├── organization/  # Organization management actions
│   ├── stock-movement/ # Inventory tracking actions
│   ├── user/          # User management actions
│   └── utils.ts       # Shared Prisma instance and helper utilities
├── app/              # Next.js App Router pages
│   ├── api/          # forward to the API, health, ready
│   ├── auth/         # Authentication pages (login, register, etc.)
│   ├── dashboard/    # Main app (protected routes)
│   │   ├── brands/
│   │   ├── categories/
│   │   ├── movements/  # Stock movements
│   │   ├── payment-methods/
│   │   ├── products/
│   │   ├── sales/
│   │   │   └── new/   # New sale form
│   │   ├── stores/
│   │   ├── users/
│   │   └── page.tsx   # Dashboard home
│   ├── onboarding/   # User onboarding flow
│   └── providers/    # React context providers
├── components/       # React components
│   ├── dashboard/    # Dashboard-specific components
│   │   ├── dashboard-header.tsx
│   │   ├── kpi-card.tsx
│   │   └── period-selector.tsx
│   ├── products/     # Product-specific components
│   │   └── stock-adjustment-dialog.tsx
│   ├── ui/           # shadcn/ui components
│   ├── app-sidebar.tsx  # Main navigation sidebar
│   ├── site-header.tsx  # Top header bar
│   └── product-filter-combobox.tsx
├── hooks/            # Custom React hooks
│   └── (entity hooks)  # useBrands, useCategories, etc.
├── interfaces/       # TypeScript interfaces
├── lib/              # Utility functions
│   ├── auth/         # Authentication utilities
│   │   ├── actor.ts        # getActor/requireActor: web entry of the core's actor
│   │   ├── api-session.ts  # reads the session from the API's get-session
│   │   ├── auth-client.ts  # Browser client (signIn, signUp)
│   │   └── auth-messages.ts # Spanish messages for auth errors
│   ├── rbac.ts       # Role-based access control
│   ├── date-utils.ts # Date formatting utilities
│   └── utils.ts      # General utilities (cn, etc.)
├── store/            # Zustand store slices
│   ├── slices/       # Feature-based state slices
│   ├── types.ts      # Store type definitions
│   └── index.ts      # Store creation with middleware
└── utils/            # Helper utilities
```

## Database & Prisma

### Custom Prisma Client Location

**CRITICAL**: The Prisma client is generated to `packages/core/src/generated/prisma` (not the default `node_modules/.prisma/client`).

Always import from `@pos/core/prisma/client` (server) or `@pos/core/prisma/browser` (client components):
```typescript
import { Prisma } from '@pos/core/prisma/client'
```
Build a client only with `createPrismaClient()` from `@pos/core/prisma-client`.

### ⛔ CRITICAL RESTRICTION: PRISMA SCHEMA FIELDS ONLY

**ABSOLUTELY FORBIDDEN - ZERO TOLERANCE POLICY:**

**YOU MUST NEVER, UNDER ANY CIRCUMSTANCES, INVENT OR CREATE FIELDS THAT DO NOT EXIST IN THE PRISMA SCHEMA.**

This is a **STRICT** and **NON-NEGOTIABLE** rule that applies to:
- ✅ All Claude Code interactions
- ✅ All subagents (ui-ux-designer, pos-fullstack-dev, database-architect, etc.)
- ✅ All code generation
- ✅ All database operations
- ✅ All TypeScript interfaces for database models

**Rules:**
1. **ALWAYS** reference `../pos-system-server/prisma/schema.prisma` (schema owned by the server since Fase 1) before working with any database model
2. **ONLY** use fields that are explicitly defined in the Prisma schema
3. **NEVER** assume a field exists - verify it in the schema first
4. **NEVER** create "helpful" or "logical" fields that seem to make sense
5. **NEVER** add fields based on business logic assumptions

**Why this is critical:**
- Invented fields cause runtime errors in production
- TypeScript type safety is compromised
- Database operations fail silently
- Data integrity is violated
- Migrations become impossible

**Example of FORBIDDEN behavior:**
```typescript
// ❌ FORBIDDEN - "presentation" field does NOT exist in Product schema
const productData = {
  name: "Cerveza Corona",
  presentation: "Botella de vidrio"  // THIS FIELD DOESN'T EXIST!
}

// ❌ FORBIDDEN - "maxStock" field does NOT exist in Product schema
const productData = {
  name: "Nike Air Max",
  maxStock: 1000  // THIS FIELD DOESN'T EXIST!
}
```

**Correct approach:**
```typescript
// ✅ CORRECT - Only use fields defined in prisma/schema.prisma
// Product model fields: name, categoryId, brandId, unitMeasureId,
// costPrice, salePrice, minStock, currentStock, image, barcode, sku,
// description, alcoholGrade, volume, size, color, model, isActive, etc.

const productData = {
  name: "Cerveza Corona",
  volume: 355,           // ✅ EXISTS in schema
  alcoholGrade: 4.5,     // ✅ EXISTS in schema
  // NO "presentation" field - it doesn't exist!
}
```

**How to verify fields:**
1. Open `../pos-system-server/prisma/schema.prisma`
2. Find the model (e.g., `model Product`)
3. Check ONLY the fields listed in that model
4. If a field is not there, you CANNOT use it

**Consequences of violating this rule:**
- Code will fail in production
- Pull requests will be rejected
- Critical bugs will be introduced
- Data corruption may occur

**This applies to ALL models:** User, Organization, Product, Category, Brand, Sale, Purchase, StockMovement, etc.

**If you need a new field:**
1. Do NOT create it in code
2. Ask the user if they want to add it to the Prisma schema
3. Wait for schema update and migration
4. THEN use the field in code

### Soft Delete Pattern

All entities use soft deletes with these fields:
- `isDeleted: Boolean` - Soft delete flag
- `isActive: Boolean` - Active/inactive status
- `deletedAt: DateTime?` - Deletion timestamp

Unique constraints include `deletedAt` to allow name reuse after deletion:
```prisma
@@unique([organizationId, name, deletedAt], name: "unique_category_name_per_org")
```

### Multi-Tenant Organization Model

Most entities are scoped to an `organizationId`:
- Organization → Stores → Products, Categories, Brands, etc.
- Users belong to Organizations and optionally to Stores
- Sales are scoped to both Organization and Store

### Authentication Models (Better Auth since #19)

> Outdated detail below (pre-#19). Current tables: `users`, `sessions` (Better Auth token), `accounts` (`credential` holds the bcrypt password), `verifications` (Better Auth `value`). See `pos-system-server/prisma/schema.prisma`.

The system includes comprehensive authentication tables:

- **Session** - Better Auth session rows:
  - Session token (`token`), looked up on every request
  - Expiration tracking
  - Metadata (IP address, user agent)
  - Revocation: logout or deleting the row

- **PasswordReset** - Secure password reset flow:
  - Unique tokens with expiration
  - Usage tracking (used/unused)
  - IP and user agent logging
  - One-time use enforcement

- **EmailVerification** - Email verification system:
  - Verification tokens with expiration
  - Support for email change verification
  - IP and user agent tracking
  - Verification status tracking

- **AuditLog** - Comprehensive audit trail:
  - Authentication events (login, logout, failed attempts, etc.)
  - CRUD operations (create, read, update, delete, restore)
  - User role and organization changes
  - Session management events
  - Before/after state tracking (oldValues, newValues)
  - Entity-based filtering
  - IP address and user agent logging

## Authentication & Authorization

### Better Auth (#19)

The custom JWT was replaced by Better Auth (email and password).

- Since #669 (ADR 0068) the only Better Auth is the API's: `src/app/api/[...path]/route.ts` forwards `/api/*` to it (`API_INTERNAL_URL`); login and register call it from the browser with `authClient` through that forward so the per-IP attempt limit applies (5 per minute, `AUTH_SIGN_IN_MAX_ATTEMPTS` of the API).
- Sessions are rows in `sessions` (cookie `pos-api.session_token`, `__Secure-` prefix under HTTPS), with the `channel` (WEB/APP) the API set at sign-in. Logout or deleting the row revokes the session at once (no cookie cache).
- Passwords: bcrypt in `accounts.password` (provider `credential`). The user module (OWNER changes an ADMIN's password, never an owner's, #183) and the seed write that account directly.
- Env of the web: `API_INTERNAL_URL` (the `BETTER_AUTH_*` variables belong to the API now).

### Middleware and redirects

1. `src/middleware.ts` only checks that the session cookie exists; without it, protected routes redirect to `/auth/login`.
2. `src/app/dashboard/layout.tsx` (server) calls `getActor()`: no session → login, no membership → `/onboarding`. The client shell redirects by role (`lib/rbac.ts`) for UI only.
3. `src/app/onboarding/layout.tsx` sends users who already have a membership to `/dashboard`.
4. No identity headers are added (`x-user-*` removed in #11); server code uses `getActor()` from `@/lib/auth/actor`.

### User Roles

Defined in Prisma schema (`UserRole` enum):
- `OWNER` (propietario) - Full access to organization settings and parametrization. Never changes the role or e-mail of, deactivates or removes another owner (#193)
- `ADMIN` (administrador) - Limited to sales operations in its assigned store (`membership.defaultStoreId`, required to sell)

### User Security Features

- Password hashing with bcrypt
- Sign-in attempts are limited per IP by Better Auth (there is no per-account lockout)
- Password change tracking (`passwordChangedAt`)
- Email verification flow (`emailVerified`)
- Last login tracking (`lastLoginAt`)
- Soft delete support with unique constraints on `deletedAt`

### Role Checking Pattern

Every exported server action gets identity, organization and role from the session with `requireActor()` (`src/lib/auth/actor.ts`). Never take `organizationId`/`userId` from parameters; `test/actions-guard.test.mjs` enforces it for every module (no pending modules since #15), and `test/route-handlers-guard.test.mjs` does the same for route handlers (`src/app/**/route.ts` must check the session themselves). `checkAdminRole`, `checkAdminOrSellerRole`, `checkOrgId` and `emptyOrgIdResponse` are gone: the guard test rejects them, so never use them in new code.

```typescript
import { MembershipRole } from '@pos/core/prisma/client'
import { actorErrorResponse, requireActor } from '@/lib/auth/actor'

const actor = await requireActor({ roles: [MembershipRole.OWNER] }) // throws 401/403
// filter every query and every update/delete by actor.organizationId
// in catch: const denied = actorErrorResponse(error); if (denied) return denied
```

## Server Actions Pattern

All server actions follow this structure:

1. Located in `src/actions/{entity}/*.ts`
2. Exported from `src/actions/{entity}/index.ts`
3. Return type: `ActionResponse` from `@/interfaces`

```typescript
interface ActionResponse<T = any> {
  status: number      // HTTP status code
  message: string     // User-friendly message
  data: T | null      // Response data (typed)
}
```

### Available Action Modules

The following server action modules are available:
- `auth` - Login, register, logout, password reset, email verification, token refresh, get current user
- `customer` - Customer management
- `stock-movement` - Inventory movement tracking

### Shared Prisma Instance

Import the shared Prisma client from `src/actions/utils.ts`:
```typescript
import { prisma } from '@/actions/utils'
```

Do NOT create new `PrismaClient` instances in actions.

PostgreSQL also isolates by organization (#26): `prisma` runs every query with the organization set by `getActor()`/`requireActor()` (call the guard directly in the action). `systemDb` from `@pos/core/db` is only for auth and onboarding. See `../docs/deployment/aislamiento-bd.md`.

### Helper Utilities

- `src/actions/common.schemas.ts` - shared Zod pieces (`idSchema`, `name`, `optionalText`, `businessDateInput`...), `scopedStoreId()` (an ADMIN only reads its assigned store; without one it reads nothing) and `invalidInput()`/`internalError()` responses
- `src/actions/utils.ts` - `prisma`, `serializeDecimals()`

## State Management

### Zustand Store

Global state managed by Zustand in `src/store/`:
- `index.ts` - Store creation with devtools and persist middleware
- `slices/` - Feature slices (auth, login, etc.)
- `types.ts` - TypeScript types

**Storage**: Uses `sessionStorage` (not localStorage)

Usage:
```typescript
import { useStore } from '@/store'

const user = useStore((state) => state.user)
const setUser = useStore((state) => state.setUser)
```

## Custom Hooks Pattern

Located in `src/hooks/`, named by entity (e.g., `useCategories.ts`, `useBrands.ts`).

### Available Custom Hooks

All hooks use TanStack Query (React Query) for data fetching and mutations:
- `useBrands`, `useCategories`, `useUnitMeasures`, `usePaymentMethods` - Catalogues through `@pos/api-client` (`src/lib/api/catalog.ts`), every page of the API in one list
- `useStores`, `useCashRegisters`, `useBusinessType` - Stores, cajas and the business type through the API (`src/lib/api/configuration.ts`)
- `useProducts` - Products through the API (`src/lib/api/catalog.ts`): list with its filters, detail with the last stock movements, create, edit, deactivate and delete
- `useCustomers` - Customer management
- `useUsers`, `useSellers`, `useInvitations`, `useOrganizations` - Team, invitations and the business sign-up through `@pos/api-client` (`src/lib/api/team.ts`)
- `useSales` - Sales (list, detail, create, cancel) through `@pos/api-client` (`src/lib/api/sales.ts`), with an `Idempotency-Key` per attempt
- `useSalePayments` - Abonos: add, correct and delete through the API, with an `Idempotency-Key`
- `useShifts` - Shifts (current, options, history, report, open, count, close, retiros and ingresos) through the API with an `Idempotency-Key` per money write (`src/lib/api/shifts.ts`)
- `usePendingSales` - Ventas pendientes de aprobación: send, withdraw, approve and reject through the API (`src/lib/api/pending-sales.ts`)
- `useStockMovement` - Inventory tracking
- `useDashboard`, `useSalesReports`, `useFinancialReports`, `useInventoryReports`, `useCustomerReports`, `useExport` - Dashboard and reports through the API (`src/lib/api/dashboard.ts`, `reports.ts`); the Excel comes from the API
- `use-mobile` - Responsive breakpoint detection

Pattern:
```typescript
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'

// Query for fetching data
const { data, isLoading, error } = useQuery({
  queryKey: ['entity', filters],
  queryFn: () => fetchAction(params)
})

// Mutation for creating/updating/deleting
const mutation = useMutation({
  mutationFn: (data) => createAction(data),
  onSuccess: () => {
    queryClient.invalidateQueries({ queryKey: ['entity'] })
  }
})
```

## Dashboard Layout

The dashboard uses a persistent sidebar layout (`src/app/dashboard/layout.tsx`):
- `AppSidebar` - Main navigation (from `@/components/app-sidebar.tsx`)
- `SiteHeader` - Top header bar
- Client-side layout that fetches user data on mount
- Displays organization name in sidebar header

Navigation sections:
1. **Main Nav**: Dashboard, Sales, Products, Movements, Users
2. **Parametrization**: Categories, Brands, Payment Methods, Stores
3. **Secondary**: Settings, Help, Search

## Form Components Pattern

Forms typically live in `features/` subdirectories within page routes:

Example structure for `/dashboard/categories`:
```
categories/
├── page.tsx                    # Main page component
└── features/
    ├── categories-list.tsx     # List view
    ├── new-category.tsx        # Create form (Sheet/Dialog)
    ├── action-component.tsx    # Edit/Delete actions
    └── data-table.tsx          # TanStack Table integration
```

## Image Uploads

Product images live behind the core's `ImageStorage` port (`@pos/core/images`, ADR 0005, #347); `getStorage()` in `src/lib/storage/` picks the bucket of the `S3_*` variables (reading from the old `UPLOADS_DIR` volume what is not copied yet) or, without them, the volume as before. Business code never touches disk paths or the bucket.
- Upload and discard go through the API (#670): `POST /api/v1/images` (OWNER only; the core's `readUploadedImage` + `uploadProductImage`, magic bytes, `sharp` → WebP ≤1600 px) and `DELETE /api/v1/images/<key>`, with `uploadImage`/`discardImage` of `@pos/api-client`. Keys are `<orgId>/products/<uuid>.webp`; a product stores `/api/images/<key>`.
- Serve: the web has no image routes; the forward (`src/lib/api/forward.ts`) maps `/api/images/<key>` to `/api/v1/images/<key>`, so saved links keep working.
- Product actions validate that `image` belongs to the org and delete the old file via `src/lib/images/product-image-refs.ts`.
- Client helper: `src/lib/images/upload-client.ts` (`uploadProductImageFile`, `discardUploadedProductImage`). See `../docs/deployment/imagenes-producto.md`.

## UI Component Library

### shadcn/ui Configuration

Style: **New York**
Icon library: **Lucide** (configured, but **Tabler Icons** is used throughout the project)

Add components using:
```bash
npx shadcn@latest add [component-name]
```

### Available shadcn/ui Components

The project includes these shadcn/ui components:
- Layout: `sidebar`, `sheet`, `dialog`, `drawer`, `separator`, `scroll-area`
- Forms: `input`, `textarea`, `label`, `select`, `checkbox`, `switch`, `form`
- Display: `card`, `table`, `avatar`, `badge`, `tabs`, `chart`, `progress`, `alert`
- Interactive: `button`, `dropdown-menu`, `toggle`, `toggle-group`, `tooltip`
- Feedback: `sonner` (toast), `skeleton`
- Navigation: `breadcrumb`

### Custom UI Components

- `image-picker.tsx` - Image picker (upload goes through the API's `/api/v1/images`)
- `sonner.tsx` - Toast notifications configured from 'sonner' library
- `product-filter-combobox.tsx` - Product search/filter dropdown
- `dashboard/kpi-card.tsx` - KPI metric display card
- `dashboard/period-selector.tsx` - Date period selection component
- `dashboard/dashboard-header.tsx` - Dashboard page header with filters
- `products/stock-adjustment-dialog.tsx` - Stock adjustment dialog
- `app-sidebar.tsx` - Main application sidebar navigation
- `site-header.tsx` - Top application header
- `nav-main.tsx`, `nav-parametrization.tsx`, `nav-secondary.tsx`, `nav-user.tsx` - Navigation components
- `theme-provider.tsx` - Next.js theme provider wrapper

### Icon Usage

**IMPORTANT**: Always use **Tabler Icons** (`@tabler/icons-react`), not Lucide React:

```typescript
import { IconUser, IconHome, IconSettings } from '@tabler/icons-react'
```

### Styling with Tailwind CSS v4

- Custom theme variables defined in `globals.css` using oklch color space
- Dark mode support via `next-themes`
- Animation utilities via `tw-animate-css`
- Supports both `@layer` directives and inline `@theme`
- Border radius customization: `--radius` (default: 0.65rem)

## Drag and Drop

The project includes **@dnd-kit** for drag-and-drop functionality:
- `@dnd-kit/core` - Core drag and drop library
- `@dnd-kit/sortable` - Sortable lists and grids
- `@dnd-kit/modifiers` - Drag modifiers (restrict to axis, etc.)
- `@dnd-kit/utilities` - Utility functions

Use for reorderable lists, sortable tables, or drag-and-drop interfaces.

## Sales Flow

Key pages:
- `/dashboard/sales` - Sales list with data table
- `/dashboard/sales/new` - New sale form

Sales workflow:
1. Sale items (products with quantities and prices)
2. Sale payments (multiple payment methods per sale)
3. Stock movement tracking (automatic on sale creation)
4. Sale number auto-generation per store (`saleNumberPrefix` + `lastSaleNumber`)

## Stock Movement Tracking

The system tracks all inventory changes through the `StockMovement` model:
- **Types**: IN (additions), OUT (sales/removals), ADJUSTMENT (manual corrections)
- **Automatic tracking**: Stock movements are created automatically on sales
- **Audit trail**: Includes previous stock, new stock, reason, user, and reference
- **Page**: `/dashboard/movements` - View all stock movements

## Available Dashboard Pages

- `/dashboard` - Dashboard home with charts, KPIs, and analytics
- `/dashboard/sales` - Sales list with data table
- `/dashboard/sales/new` - New sale form
- `/dashboard/products` - Product catalog management
- `/dashboard/movements` - Stock movements tracking
- `/dashboard/users` - User administration (OWNER only)
- `/dashboard/categories` - Category parametrization (OWNER only)
- `/dashboard/brands` - Brand management (OWNER only)
- `/dashboard/payment-methods` - Payment methods configuration (OWNER only)
- `/dashboard/stores` - Store management (OWNER only)

## Dashboard Features

### Dashboard Analytics (`/dashboard`)

The main dashboard page includes:
- **KPI Cards**: Total sales, active products, pending sales, low stock items
- **Sales Chart**: Interactive area chart showing sales trends by period (week/month/year)
- **Top Products**: Best-selling products table
- **Stock Alerts**: Products below minimum stock levels
- **Cash Status**: Current cash position
- **Period Selector**: Filter data by week, month, or year

The dashboard and the 15 reports read the API (`src/lib/api/dashboard.ts`, `reports.ts`, `report-requests.ts`; hooks `useDashboard` and `use*Reports`). Each report's Excel is downloaded from the API's `/export` endpoint (`src/lib/api/report-download.ts`, `useExport`); the web builds no workbook.

## Data Models Overview

### Core Entities
- **Organization** - Top-level tenant entity
- **Store** - Physical locations per organization
- **User** - System users with role-based access
- **Product** - Items for sale with stock tracking
- **Customer** - Customer database

### Parametrization
- **Category** - Product categorization
- **Brand** - Product brands with logo support
- **UnitMeasure** - Units of measurement (kg, L, unit, etc.)
- **PaymentMethod** - Payment types (Cash, Card, Transfer, etc.)
- **SystemConfig** - Flexible key-value configuration per organization

### Transactions
- **Sale** - Sales header with customer, totals, and status
- **SaleItem** - Individual line items in a sale
- **SalePayment** - Payment records (supports split payments)
- **Purchase** - Purchase orders from suppliers
- **PurchaseItem** - Purchase order line items
- **StockMovement** - Inventory audit trail (IN, OUT, ADJUSTMENT)

### Authentication & Security
- **Session** - Better Auth sessions (token, expiry, IP, user agent)
- **PasswordReset** - Password reset token management
- **EmailVerification** - Email verification tokens
- **AuditLog** - Comprehensive audit trail

### Enums
- `MembershipRole`: OWNER, ADMIN
- `StockMovementType`: IN, OUT, ADJUSTMENT
- `PaymentType`: CASH, CARD, TRANSFER, CREDIT, CHECK, OTHER
- `SaleStatus`: PAID, PENDING, OVERDUE, CANCELLED
- `PurchaseStatus`: PENDING, RECEIVED, CANCELLED
- `AuditAction`: LOGIN, LOGOUT, CREATE, UPDATE, DELETE, etc.

## Utility Libraries

### Date Utilities (`src/lib/date-utils.ts`)

Helper functions for date formatting and manipulation using date-fns.

### Authentication Library (`src/lib/auth/`)

Comprehensive authentication utilities:
- `actor.ts` - `getActor()`/`requireActor({ roles })`: user, organization, role and store from the session (the only identity source for server actions), `actorErrorResponse()`, `requireOnboardingUser()`
- `api-session.ts` - reads the session (user, active organization, channel) from the API's `get-session`; `session.ts` - `signOut()` and the session person
- `auth-client.ts` - Browser client; `auth-messages.ts` - Spanish error messages
- Email and password validation: `@pos/core/validation`

### RBAC (`src/lib/rbac.ts`)

Role-based access control utilities for checking user permissions.

### Logout Cleanup (`src/lib/logout-cleanup.ts`)

Utility for cleaning up user session data on logout.

## Testing & Type Safety

- TypeScript 5 with strict mode enabled
- ESLint 9 configured with flat config
- No test framework currently configured
- Prisma generates full TypeScript types for database models

### CRITICAL: Strict TypeScript Typing Rules

**ABSOLUTELY FORBIDDEN - NO EXCEPTIONS:**

1. **NEVER use `any` type** - This is strictly prohibited in all circumstances
2. **NEVER bypass type checking** with:
   - `as any`
   - `@ts-ignore`
   - `@ts-expect-error`
   - `// eslint-disable-next-line @typescript-eslint/no-explicit-any`
   - Any other method to circumvent TypeScript type checking

3. **ALL code must be explicitly typed:**
   - Function parameters must have explicit types
   - Function return types must be declared
   - Variables must have inferred or explicit types
   - Object properties must be typed
   - Array elements must have specific types

4. **Proper type casting:**
   - Use `unknown` for truly unknown types, then narrow with type guards
   - Use proper type assertions: `as unknown as TargetType` (double assertion pattern)
   - Import and use proper types from React Hook Form, Prisma, etc.

5. **ONLY use Prisma schema fields:**
   - NEVER invent fields that don't exist in `../pos-system-server/prisma/schema.prisma`
   - ALWAYS verify field existence in the Prisma schema before using
   - Type interfaces for database models must EXACTLY match Prisma schema
   - See "⛔ CRITICAL RESTRICTION: PRISMA SCHEMA FIELDS ONLY" section for details

**Correct patterns:**

```typescript
// ✅ CORRECT - Proper typing with Resolver
import { useForm, Resolver } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';

const form = useForm<FormData>({
  resolver: yupResolver(schema) as unknown as Resolver<FormData>,
});

// ✅ CORRECT - Using unknown for Prisma relations
type EntityWithIncludes = Entity & {
  relations?: unknown[];
  _count?: {
    relations: number;
  };
};

// ✅ CORRECT - Proper type narrowing
const items = (data as Record<string, unknown>[]).map((item) => ({
  id: String(item.id ?? ''),
  name: String(item.name ?? ''),
}));

// ✅ CORRECT - Explicit function typing
export async function createEntity(
  data: EntityData
): Promise<ActionResponse<Entity>> {
  // implementation
}
```

**Incorrect patterns:**

```typescript
// ❌ FORBIDDEN - Using any
const data: any = fetchData();

// ❌ FORBIDDEN - Bypassing type checking
const form = useForm({
  resolver: yupResolver(schema) as any, // NEVER DO THIS
});

// ❌ FORBIDDEN - ts-ignore
// @ts-ignore
const value = someFunction();

// ❌ FORBIDDEN - Disabling ESLint rule
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const result: any = compute();
```

**Consequences of violating these rules:**
- Code will not pass production build
- Pull requests will be rejected
- Runtime type errors are unacceptable
- Type safety is non-negotiable for system reliability

**If you encounter a typing challenge:**
1. Use `unknown` and narrow the type with type guards
2. Create proper interface/type definitions
3. Use generics when appropriate
4. Import proper types from libraries (React Hook Form, TanStack Query, etc.)
5. Use the double assertion pattern: `as unknown as TargetType`

This is a **ZERO TOLERANCE** policy. Type safety is critical for the reliability and maintainability of this production POS system.

## Environment Variables

Required in `.env`:
- `DATABASE_URL` - Postgres runtime URL (role `pos_app`; no external pooler)
- `DIRECT_URL` - Direct Postgres connection for migrations
- `BETTER_AUTH_SECRET` - Better Auth secret (≥ 32 chars); `BETTER_AUTH_URL` - public origin of the app
- `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` - Product images' bucket (all five or none)
- `UPLOADS_DIR` - The old images volume: read-only fallback with the bucket; the storage without it (required in production then)
- `MAX_IMAGE_UPLOAD_MB` - Upload size limit in MB (default 5)

**Deprecated** (Clerk migration - remove these if still present):
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`
- `CLERK_SECRET_KEY`
- `CLERK_WEBHOOK_SECRET`

## Common Patterns & Best Practices

### Page Structure Pattern

Most feature pages follow this structure:
```
feature-name/
├── page.tsx                    # Main page component
└── features/                   # Feature-specific components
    ├── feature-list.tsx        # List/table view
    ├── new-feature.tsx         # Create form (Sheet/Dialog)
    ├── edit-feature.tsx        # Edit form
    ├── action-component.tsx    # Row actions (edit/delete)
    └── data-table.tsx          # TanStack Table integration
```

### Server Action Pattern

1. Always use `"use server"` directive
2. Import shared Prisma instance from `@/actions/utils`
3. Call `requireActor({ roles? })` first; identity, organization and role come only from it, never from parameters
4. Validate every input with Zod (whitelist, no spreading client objects); IDs with `idSchema`
5. Return `ActionResponse<T>` type
6. Handle errors with try-catch: `actorErrorResponse(error)` for 401/403, otherwise `internalError()`

Real reference: `src/actions/customer/customer.actions.ts`.

Example:
```typescript
"use server"

import { ActionResponse } from "@/interfaces"
import { MembershipRole } from "@pos/core/prisma/client"
import { actorErrorResponse, requireActor } from "@/lib/auth/actor"
import { prisma } from "@/actions/utils"
import { firstIssue, internalError, invalidInput } from "@/actions/common.schemas"

export async function createEntity(input: EntityInput): Promise<ActionResponse<Entity>> {
  try {
    const actor = await requireActor({ roles: [MembershipRole.OWNER] })
    const parsed = entityInputSchema.safeParse(input) // Zod whitelist
    if (!parsed.success) return invalidInput(firstIssue(parsed.error))
    const data = { ...parsed.data, organizationId: actor.organizationId }

    const entity = await prisma.entity.create({ data })

    return {
      status: 201,
      message: "Entity created successfully",
      data: entity
    }
  } catch (error) {
    const denied = actorErrorResponse(error)
    if (denied) return denied
    console.error("Error creating entity:", error)
    return internalError()
  }
}

// By id: validate with idSchema before querying, and filter by organization
// const id = idSchema.safeParse(entityId)
// if (!id.success) return invalidInput("ID requerido")
// prisma.entity.findFirst({ where: { id: id.data, organizationId: actor.organizationId, isDeleted: false } })
```

### TanStack Query Hook Pattern

```typescript
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'

export function useEntities() {
  const queryClient = useQueryClient()

  // Fetch query
  const { data, isLoading, error } = useQuery({
    queryKey: ['entities'],
    queryFn: () => getEntities() // the action reads the organization from the session
  })

  // Create mutation
  const createMutation = useMutation({
    mutationFn: createEntity,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['entities'] })
      toast.success('Entity created')
    },
    onError: (error) => {
      toast.error('Failed to create entity')
    }
  })

  return { data, isLoading, error, createMutation }
}
```

### Form Validation Pattern

Use React Hook Form with Yup or Zod:

```typescript
import { useForm } from 'react-hook-form'
import { yupResolver } from '@hookform/resolvers/yup'
import * as yup from 'yup'

const schema = yup.object({
  name: yup.string().required('Name is required'),
  email: yup.string().email('Invalid email').required('Email is required')
})

function MyForm() {
  const form = useForm({
    resolver: yupResolver(schema),
    defaultValues: { name: '', email: '' }
  })

  const onSubmit = (data) => {
    // Handle form submission
  }

  return <form onSubmit={form.handleSubmit(onSubmit)}>...</form>
}
```

### Soft Delete Pattern

Always use soft deletes for data integrity:

```typescript
// Delete operation
await prisma.entity.update({
  where: { id },
  data: {
    isDeleted: true,
    deletedAt: new Date()
  }
})

// Query active entities
const entities = await prisma.entity.findMany({
  where: {
    organizationId,
    isDeleted: false,
    isActive: true
  }
})
```

### Multi-tenant Query Pattern

Always filter by `organizationId` and soft delete flags:

```typescript
const entities = await prisma.entity.findMany({
  where: {
    organizationId: user.organizationId,
    isDeleted: false
  },
  include: {
    relatedEntity: true
  }
})
```

## Development Workflow

1. **Database Changes**:
   - Edit `../pos-system-server/prisma/schema.prisma` (the server owns the schema)
   - Run `pnpm db:migrate -- --name description_of_change` from `../pos-system-server/`
   - Regenerate the client here with `pnpm db:generate` (outputs to `packages/core/src/generated/prisma`)

2. **Adding New Features**:
   - Create server actions in `src/actions/entity-name/`
   - Create custom hook in `src/hooks/useEntityName.ts`
   - Create page components in `src/app/dashboard/entity-name/`
   - Add navigation link in `src/components/app-sidebar.tsx`

3. **Adding shadcn/ui Components**:
   - Run `npx shadcn@latest add component-name`
   - Component added to `src/components/ui/`
   - Import and use: `import { Component } from '@/components/ui/component'`

4. **Building for Production**:
   - Run `pnpm build` (generates the Prisma client and compiles the core first)
   - Migrations are applied by the `migrate` image (`prisma migrate deploy`), never by the app entrypoint.

5. **Troubleshooting Charts (Recharts)**:
   - See `.claude/RECHARTS_CHARTS_TROUBLESHOOTING.md` for common chart issues
   - Horizontal BarChart requires `layout="vertical"` (counterintuitive)
   - Use `<Cell>` components for dynamic colors in charts
   - Recharts 3: set axis label size in `tick={{ fontSize: 12 }}` (an axis `className` no longer reaches the labels)
   - Recharts 3: `<Legend>` sorts alphabetically unless `itemSorter={null}`; pie `label` gets `name`/`percent`/`payload`, not the data fields
   - Theme variables are full `oklch()` colors: write `var(--primary)`, never `hsl(var(--primary))` (paints black, #178)
   - Reference existing reports for working examples
