'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { DataTable } from './data-table';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';

import { useProducts } from '@/hooks/useProducts';
import { hasProductDetail } from '@/interfaces';
import { ProductWithIncludesNumberPrice } from '@/interfaces';

import NewProduct from './new-product';
import { ProductsFilters } from './products-filters';

const ProductsList = ({
  initialBelowCostOnly = false,
}: {
  initialBelowCostOnly?: boolean;
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [brandFilter, setBrandFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [stockFilter, setStockFilter] = useState('all');
  const [belowCostOnly, setBelowCostOnly] = useState(initialBelowCostOnly);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [itemSelected, setItemSelected] =
    useState<ProductWithIncludesNumberPrice | null>(null);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm);
    }, 400);

    return () => {
      clearTimeout(handler);
    };
  }, [searchTerm]);

  const apiFilters = useMemo(() => {
    const filters: {
      search?: string;
      categoryId?: string;
      brandId?: string;
      isActive?: boolean;
      belowCost?: boolean;
    } = {};

    if (debouncedSearchTerm) {
      filters.search = debouncedSearchTerm;
    }

    if (categoryFilter !== 'all') {
      filters.categoryId = categoryFilter;
    }

    if (brandFilter !== 'all') {
      filters.brandId = brandFilter;
    }

    if (statusFilter === 'active') {
      filters.isActive = true;
    } else if (statusFilter === 'inactive') {
      filters.isActive = false;
    }

    if (belowCostOnly) {
      filters.belowCost = true;
    }

    return filters;
  }, [debouncedSearchTerm, categoryFilter, brandFilter, statusFilter, belowCostOnly]);

  const products = useProducts(apiFilters, false, { keepPrevious: true });

  const filteredProducts = useMemo(() => {
    const detailed = (products.data ?? []).filter(hasProductDetail);
    if (stockFilter === 'all') return detailed;

    return detailed.filter((product) => {
      const { currentStock, minStock } = product;

      switch (stockFilter) {
        case 'low':
          return currentStock < minStock;
        case 'medium':
          return currentStock >= minStock && currentStock < minStock * 1.5;
        case 'good':
          return currentStock >= minStock * 1.5 && currentStock < minStock * 3;
        case 'high':
          return currentStock >= minStock * 3;
        default:
          return true;
      }
    });
  }, [products.data, stockFilter]);

  const hasActiveFilters =
    belowCostOnly ||
    searchTerm !== '' ||
    [categoryFilter, brandFilter, statusFilter, stockFilter].some(
      (filter) => filter !== 'all'
    );

  const handleClearFilters = () => {
    setSearchTerm('');
    setDebouncedSearchTerm('');
    setCategoryFilter('all');
    setBrandFilter('all');
    setStatusFilter('all');
    setStockFilter('all');
    setBelowCostOnly(false);
  };

  return (
    <div className="@container/main flex flex-1 flex-col gap-2">
      <div className="flex flex-col gap-4 py-4 md:gap-6 md:py-6">
        <div className="px-4 lg:px-6">
          <Card className="@container/card">
            <CardHeader>
              <CardTitle>Productos</CardTitle>
              <CardDescription>
                <span className="hidden @[540px]/card:block">
                  Gestiona tu inventario de productos
                </span>
              </CardDescription>

              <CardAction>
                <Button
                  onClick={() => {
                    setItemSelected(null);
                    setSheetOpen(true);
                  }}
                >
                  Crear nuevo producto
                </Button>
                <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
                  <NewProduct
                    setSheetOpen={setSheetOpen}
                    itemSelected={itemSelected}
                    setItemSelected={setItemSelected}
                  />
                </Sheet>
              </CardAction>
            </CardHeader>
            <CardContent className="space-y-6">
              <ProductsFilters
                searchTerm={searchTerm}
                onSearchChange={setSearchTerm}
                categoryFilter={categoryFilter}
                onCategoryChange={setCategoryFilter}
                brandFilter={brandFilter}
                onBrandChange={setBrandFilter}
                statusFilter={statusFilter}
                onStatusChange={setStatusFilter}
                stockFilter={stockFilter}
                onStockChange={setStockFilter}
                belowCostOnly={belowCostOnly}
                onBelowCostChange={setBelowCostOnly}
                resultCount={products.isFetching ? undefined : filteredProducts.length}
                onClearFilters={handleClearFilters}
              />

              <DataTable
                loading={products.isLoading}
                refreshing={products.isFetching}
                data={filteredProducts}
                filtered={hasActiveFilters}
                filtersKey={JSON.stringify([apiFilters, stockFilter])}
                setSheetOpen={setSheetOpen}
                setItemSelected={setItemSelected}
              />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default ProductsList;
