'use server';

import {
  parseISO,
  differenceInDays,
} from 'date-fns';
import { businessDayRange } from '@/lib/time';
import { ActionResponse } from '@/interfaces';
import {
  InventoryReportFilters,
  StockSummary,
  StockMovementData,
} from '@/interfaces/reports';
import { prisma } from '../utils';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { invalidInput } from '../common.schemas';
import {
  REPORT_INPUT_ERROR,
  REPORT_ROLES,
  ScopedReportFilters,
  InventoryReportInput,
  scopeReportFilters,
  inventoryReportFiltersSchema,
} from './reports.schemas';
import { Prisma } from '@/generated/prisma/client';
import { STOCK_MOVEMENT_ORDER } from '../stock-movement/stock-movement-list';
import { reportableSales } from './report-sql';

/**
 * Inventory Reports Server Actions
 *
 * Comprehensive server actions for inventory analytics and reporting.
 * All actions follow strict TypeScript typing (ZERO `any` types).
 */

// ===========================
// TYPE DEFINITIONS
// ===========================

/**
 * Stock status product data
 */
interface StockStatusProduct {
  productId: string;
  productName: string;
  sku: string | null;
  currentStock: number;
  minStock: number;
  costPrice: number;
  stockValue: number;
  category?: string;
  brand?: string;
  unitMeasure?: string; // Unit measure abbreviation
  status: 'OK' | 'LOW' | 'OUT';
}

/**
 * Inventory valuation data
 */
interface InventoryValuationData {
  productId: string;
  productName: string;
  sku: string | null;
  currentStock: number;
  costPrice: number;
  totalValue: number;
  category?: string;
  brand?: string;
  unitMeasure?: string; // Unit measure abbreviation
}

/**
 * Inventory rotation data
 */
interface InventoryRotationData {
  productId: string;
  productName: string;
  sku: string | null;
  currentStock: number;
  totalSold: number;
  daysInInventory: number;
  rotationRate: number;
  classification: 'A' | 'B' | 'C';
  category?: string;
  brand?: string;
  unitMeasure?: string; // Unit measure abbreviation
}

/**
 * Movement summary data
 */
/** Movements the stock movements report lists in detail (the summary counts all of them). */
const MOVEMENTS_REPORT_LIMIT = 1000;

interface MovementSummary {
  totalMovements: number;
  totalIn: number;
  totalOut: number;
  totalAdjustments: number;
}

/**
 * Valuation summary data
 */
interface ValuationSummary {
  totalInventoryValue: number;
  totalProducts: number;
  valueByCategory: Record<string, number>;
  valueByBrand: Record<string, number>;
}

/**
 * Rotation summary data
 */
interface RotationSummary {
  averageRotationRate: number;
  fastMovingCount: number;
  slowMovingCount: number;
  noMovementCount: number;
}

// ===========================
// HELPER FUNCTIONS
// ===========================

/**
 * Parse date string to Date object
 */
function parseDate(dateString: string): Date {
  try {
    return parseISO(dateString);
  } catch {
    return new Date(dateString);
  }
}

/**
 * Build base where clause for product queries
 */
function buildProductWhereClause(filters: ScopedReportFilters<InventoryReportInput>): Prisma.ProductWhereInput {
  const whereClause: Prisma.ProductWhereInput = {
    organizationId: filters.organizationId,
    isDeleted: false,
    isActive: true,
  };

  // Note: Product model doesn't have storeId field in this POS system
  // Products are organization-scoped, not store-scoped

  if (filters.categoryId) {
    whereClause.categoryId = filters.categoryId;
  }

  if (filters.brandId) {
    whereClause.brandId = filters.brandId;
  }

  if (filters.productId) {
    whereClause.id = filters.productId;
  }

  return whereClause;
}

/**
 * Determine stock status based on current and minimum stock levels
 */
function getStockStatus(currentStock: number, minStock: number): 'OK' | 'LOW' | 'OUT' {
  if (currentStock === 0) return 'OUT';
  if (currentStock <= minStock) return 'LOW';
  return 'OK';
}

/**
 * Calculate ABC classification based on rotation rate
 * A: Fast moving (rotation > 10)
 * B: Medium moving (rotation 5-10)
 * C: Slow moving (rotation < 5)
 */
function getABCClassification(rotationRate: number): 'A' | 'B' | 'C' {
  if (rotationRate >= 10) return 'A';
  if (rotationRate >= 5) return 'B';
  return 'C';
}

// ===========================
// SERVER ACTIONS
// ===========================

/**
 * Get stock status report with current inventory levels
 *
 * @param filters - Inventory report filters
 * @returns ActionResponse with stock status data
 */
export async function getStockStatusReport(
  rawFilters: InventoryReportFilters
): Promise<ActionResponse<{
  summary: StockSummary;
  data: StockStatusProduct[];
  alerts: StockStatusProduct[];
}>> {
  try {
    const actor = await requireActor({ roles: REPORT_ROLES });
    const filters = scopeReportFilters(actor, inventoryReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);

    const whereClause = buildProductWhereClause(filters);

    // Apply additional filters - filter in memory since we can't compare to minStock field directly
    // We'll fetch all products and filter programmatically

    // Fetch products with stock data
    const products = await prisma.product.findMany({
      where: whereClause,
      include: {
        category: {
          select: { id: true, name: true },
        },
        brand: {
          select: { id: true, name: true },
        },
        unitMeasure: {
          select: { id: true, name: true, abbreviation: true },
        },
      },
      orderBy: { name: 'asc' },
    });

    // Calculate summary metrics
    let totalStockValue = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let totalStockLevel = 0;

    const data: StockStatusProduct[] = [];
    const alerts: StockStatusProduct[] = [];

    for (const product of products) {
      const currentStock = product.currentStock;
      const minStock = product.minStock;
      const costPrice = Number(product.costPrice);
      const stockValue = currentStock * costPrice;
      const status = getStockStatus(currentStock, minStock);

      // Apply filters programmatically
      if (filters.lowStock && status !== 'LOW' && status !== 'OUT') continue;
      if (filters.outOfStock && status !== 'OUT') continue;

      totalStockValue += stockValue;
      totalStockLevel += currentStock;

      if (status === 'OUT') {
        outOfStockCount++;
      } else if (status === 'LOW') {
        lowStockCount++;
      }

      const productData: StockStatusProduct = {
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        currentStock,
        minStock,
        costPrice,
        stockValue: Number(stockValue.toFixed(2)),
        category: product.category?.name,
        brand: product.brand?.name,
        unitMeasure: product.unitMeasure?.abbreviation,
        status,
      };

      data.push(productData);

      // Add to alerts if low or out of stock
      if (status === 'LOW' || status === 'OUT') {
        alerts.push(productData);
      }
    }

    const averageStockLevel = products.length > 0 ? totalStockLevel / products.length : 0;

    const summary: StockSummary = {
      totalProducts: products.length,
      totalStockValue: Number(totalStockValue.toFixed(2)),
      lowStockCount,
      outOfStockCount,
      averageStockLevel: Number(averageStockLevel.toFixed(2)),
    };

    // Sort alerts by severity (OUT first, then LOW)
    alerts.sort((a, b) => {
      if (a.status === 'OUT' && b.status !== 'OUT') return -1;
      if (a.status !== 'OUT' && b.status === 'OUT') return 1;
      return 0;
    });

    return {
      status: 200,
      message: 'Reporte de estado de inventario generado exitosamente',
      data: { summary, data, alerts },
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error generating stock status report:', error);
    return {
      status: 500,
      message: 'Error al generar el reporte de estado de inventario',
      data: null,
    };
  }
}

/**
 * Get stock movements report with detailed transaction history
 *
 * @param filters - Inventory report filters
 * @returns ActionResponse with stock movement data
 */
export async function getStockMovementsReport(
  rawFilters: InventoryReportFilters
): Promise<ActionResponse<{
  summary: MovementSummary;
  data: StockMovementData[];
}>> {
  try {
    const actor = await requireActor({ roles: REPORT_ROLES });
    const filters = scopeReportFilters(actor, inventoryReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);

    // Build where clause for stock movements
    const whereClause: Prisma.StockMovementWhereInput = {
      organizationId: filters.organizationId,
      createdAt: {
        ...businessDayRange(filters.dateRange.startDate, filters.dateRange.endDate),
      },
    };

    if (filters.storeId) {
      whereClause.storeId = filters.storeId;
    }

    if (filters.productId) {
      whereClause.productId = filters.productId;
    }

    // The most recent movements for the detail; the summary counts all of them
    const [movements, totalsByType] = await Promise.all([
      prisma.stockMovement.findMany({
        where: whereClause,
        include: {
          product: {
            select: {
              id: true,
              name: true,
            },
          },
          user: {
            select: {
              name: true,
            },
          },
        },
        orderBy: [...STOCK_MOVEMENT_ORDER],
        take: MOVEMENTS_REPORT_LIMIT,
      }),
      prisma.stockMovement.groupBy({
        by: ['type'],
        where: whereClause,
        _count: { _all: true },
        _sum: { quantity: true },
      }),
    ]);

    const data: StockMovementData[] = movements.map((movement) => {
      const quantity = movement.quantity;

      return {
        movementId: movement.id,
        productId: movement.productId,
        productName: movement.product.name,
        type: movement.type as 'IN' | 'OUT' | 'ADJUSTMENT',
        quantity,
        previousStock: movement.previousStock,
        newStock: movement.newStock,
        reason: movement.reason || '',
        date: movement.createdAt,
        userName: movement.user ? movement.user.name : 'Sistema',
      };
    });

    const sumOf = (type: 'IN' | 'OUT' | 'ADJUSTMENT') =>
      totalsByType.find((group) => group.type === type)?._sum.quantity ?? 0;

    const summary: MovementSummary = {
      totalMovements: totalsByType.reduce((sum, group) => sum + group._count._all, 0),
      totalIn: sumOf('IN'),
      totalOut: sumOf('OUT'),
      // Adjustment quantities are absolute stock values (never negative)
      totalAdjustments: sumOf('ADJUSTMENT'),
    };

    return {
      status: 200,
      message: 'Reporte de movimientos de inventario generado exitosamente',
      data: { summary, data },
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error generating stock movements report:', error);
    return {
      status: 500,
      message: 'Error al generar el reporte de movimientos de inventario',
      data: null,
    };
  }
}

/**
 * Get inventory valuation report with total value by category and brand
 *
 * @param filters - Inventory report filters
 * @returns ActionResponse with inventory valuation data
 */
export async function getInventoryValuationReport(
  rawFilters: InventoryReportFilters
): Promise<ActionResponse<{
  summary: ValuationSummary;
  data: InventoryValuationData[];
}>> {
  try {
    const actor = await requireActor({ roles: REPORT_ROLES });
    const filters = scopeReportFilters(actor, inventoryReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);

    const whereClause = buildProductWhereClause(filters);

    // Fetch products with stock and cost data
    const products = await prisma.product.findMany({
      where: whereClause,
      include: {
        category: {
          select: { id: true, name: true },
        },
        brand: {
          select: { id: true, name: true },
        },
        unitMeasure: {
          select: { id: true, name: true, abbreviation: true },
        },
      },
      orderBy: { name: 'asc' },
    });

    // Calculate valuation metrics
    let totalInventoryValue = 0;
    const valueByCategory: Record<string, number> = {};
    const valueByBrand: Record<string, number> = {};

    const data: InventoryValuationData[] = products.map((product) => {
      const currentStock = product.currentStock;
      const costPrice = Number(product.costPrice);
      const totalValue = currentStock * costPrice;

      totalInventoryValue += totalValue;

      // Aggregate by category
      const categoryName = product.category?.name || 'Sin Categoría';
      valueByCategory[categoryName] = (valueByCategory[categoryName] || 0) + totalValue;

      // Aggregate by brand
      const brandName = product.brand?.name || 'Sin Marca';
      valueByBrand[brandName] = (valueByBrand[brandName] || 0) + totalValue;

      return {
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        currentStock,
        costPrice,
        totalValue: Number(totalValue.toFixed(2)),
        category: product.category?.name,
        brand: product.brand?.name,
        unitMeasure: product.unitMeasure?.abbreviation,
      };
    });

    // Sort by total value descending
    data.sort((a, b) => b.totalValue - a.totalValue);

    const summary: ValuationSummary = {
      totalInventoryValue: Number(totalInventoryValue.toFixed(2)),
      totalProducts: products.length,
      valueByCategory,
      valueByBrand,
    };

    return {
      status: 200,
      message: 'Reporte de valoración de inventario generado exitosamente',
      data: { summary, data },
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error generating inventory valuation report:', error);
    return {
      status: 500,
      message: 'Error al generar el reporte de valoración de inventario',
      data: null,
    };
  }
}

/**
 * Get inventory rotation report with ABC analysis
 *
 * @param filters - Inventory report filters
 * @returns ActionResponse with inventory rotation data
 */
export async function getInventoryRotationReport(
  rawFilters: InventoryReportFilters
): Promise<ActionResponse<{
  summary: RotationSummary;
  data: InventoryRotationData[];
}>> {
  try {
    const actor = await requireActor({ roles: REPORT_ROLES });
    const filters = scopeReportFilters(actor, inventoryReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);

    const whereClause = buildProductWhereClause(filters);

    // Fetch products with stock data
    const products = await prisma.product.findMany({
      where: whereClause,
      include: {
        category: {
          select: { name: true },
        },
        brand: {
          select: { name: true },
        },
        unitMeasure: {
          select: { id: true, name: true, abbreviation: true },
        },
      },
    });

    // Units sold per product in the range, grouped in the database
    const sold = products.length
      ? await prisma.saleItem.groupBy({
          by: ['productId'],
          where: {
            isDeleted: false,
            productId: { in: products.map((p) => p.id) },
            sale: {
              organizationId: filters.organizationId,
              ...reportableSales,
              saleDate: {
                ...businessDayRange(filters.dateRange.startDate, filters.dateRange.endDate),
              },
            },
          },
          _sum: { quantity: true },
        })
      : [];
    const soldByProduct = new Map(sold.map((g) => [g.productId, g._sum.quantity ?? 0]));

    // Calculate rotation metrics
    const daysDifference = differenceInDays(
      parseDate(filters.dateRange.endDate.toISOString()),
      parseDate(filters.dateRange.startDate.toISOString())
    ) || 1;

    let totalRotationRate = 0;
    let fastMovingCount = 0;
    let slowMovingCount = 0;
    let noMovementCount = 0;

    const data: InventoryRotationData[] = products.map((product) => {
      const currentStock = product.currentStock;
      const totalSold = soldByProduct.get(product.id) ?? 0;

      // Calculate rotation rate (times inventory turned over in the period)
      const averageInventory = (currentStock + totalSold) / 2;
      const rotationRate = averageInventory > 0 ? (totalSold / averageInventory) * (365 / daysDifference) : 0;

      // Calculate days in inventory
      const daysInInventory = rotationRate > 0 ? 365 / rotationRate : 0;

      // ABC Classification
      const classification = getABCClassification(rotationRate);

      totalRotationRate += rotationRate;

      if (rotationRate >= 10) {
        fastMovingCount++;
      } else if (rotationRate > 0) {
        slowMovingCount++;
      } else {
        noMovementCount++;
      }

      return {
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        currentStock,
        totalSold,
        daysInInventory: Number(daysInInventory.toFixed(0)),
        rotationRate: Number(rotationRate.toFixed(2)),
        classification,
        category: product.category?.name,
        brand: product.brand?.name,
        unitMeasure: product.unitMeasure?.abbreviation,
      };
    });

    // Sort by rotation rate descending
    data.sort((a, b) => b.rotationRate - a.rotationRate);

    const averageRotationRate = products.length > 0 ? totalRotationRate / products.length : 0;

    const summary: RotationSummary = {
      averageRotationRate: Number(averageRotationRate.toFixed(2)),
      fastMovingCount,
      slowMovingCount,
      noMovementCount,
    };

    return {
      status: 200,
      message: 'Reporte de rotación de inventario generado exitosamente',
      data: { summary, data },
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error generating inventory rotation report:', error);
    return {
      status: 500,
      message: 'Error al generar el reporte de rotación de inventario',
      data: null,
    };
  }
}
