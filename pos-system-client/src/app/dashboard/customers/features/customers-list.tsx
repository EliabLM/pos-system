'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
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
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { IconX, IconSearch } from '@tabler/icons-react';

import { useAllCustomers } from '@/hooks/useCustomers';
import type { CustomerView } from '@/hooks/useCustomers';

import CustomerForm from './customer-form';
import { SEARCH_MAX_LENGTH } from '@/lib/search-limit';

type CustomerWithIncludes = CustomerView;

const CustomersList = () => {
  const initialSearch = useSearchParams().get('buscar') ?? '';
  const [searchTerm, setSearchTerm] = useState(initialSearch);
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState(initialSearch);
  const [cityFilter, setCityFilter] = useState('all');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [sheetOpen, setSheetOpen] = useState(false);
  const [itemSelected, setItemSelected] = useState<CustomerWithIncludes | null>(null);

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
      city?: string;
      department?: string;
      isActive?: boolean;
    } = {};

    if (debouncedSearchTerm) {
      filters.search = debouncedSearchTerm;
    }

    if (cityFilter !== 'all') {
      filters.city = cityFilter;
    }

    if (departmentFilter !== 'all') {
      filters.department = departmentFilter;
    }

    if (statusFilter === 'active') {
      filters.isActive = true;
    } else if (statusFilter === 'inactive') {
      filters.isActive = false;
    }

    return filters;
  }, [debouncedSearchTerm, cityFilter, departmentFilter, statusFilter]);

  const { data: customersResponse, isLoading, isFetching } = useAllCustomers(apiFilters);

  const customers = useMemo(() => {
    return customersResponse?.customers ?? [];
  }, [customersResponse]);

  const uniqueCities = useMemo(() => {
    if (!customers || customers.length === 0) return [];
    const cities = customers
      .map((c) => c.city)
      .filter((city): city is string => !!city);
    return Array.from(new Set(cities)).sort();
  }, [customers]);

  const uniqueDepartments = useMemo(() => {
    if (!customers || customers.length === 0) return [];
    const departments = customers
      .map((c) => c.department)
      .filter((dept): dept is string => !!dept);
    return Array.from(new Set(departments)).sort();
  }, [customers]);

  const handleClearFilters = () => {
    setSearchTerm('');
    setDebouncedSearchTerm('');
    setCityFilter('all');
    setDepartmentFilter('all');
    setStatusFilter('all');
  };

  const hasActiveFilters =
    searchTerm ||
    cityFilter !== 'all' ||
    departmentFilter !== 'all' ||
    statusFilter !== 'all';

  return (
    <div className="@container/main flex flex-1 flex-col gap-2">
      <div className="flex flex-col gap-4 py-4 md:gap-6 md:py-6">
        <div className="px-4 lg:px-6">
          <Card className="@container/card">
            <CardHeader>
              <CardTitle>Clientes</CardTitle>
              <CardDescription>
                <span className="hidden @[540px]/card:block">
                  Gestiona tu base de datos de clientes
                </span>
              </CardDescription>

              <CardAction>
                <Button
                  onClick={() => {
                    setItemSelected(null);
                    setSheetOpen(true);
                  }}
                >
                  Crear nuevo cliente
                </Button>
                <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
                  <CustomerForm
                    setSheetOpen={setSheetOpen}
                    itemSelected={itemSelected}
                    setItemSelected={setItemSelected}
                  />
                </Sheet>
              </CardAction>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-4">
                <div className="flex flex-col gap-4 @[800px]/card:flex-row">
                  <div className="relative flex-1">
                    <IconSearch className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      placeholder="Buscar por nombre, email, teléfono o documento..."
                      value={searchTerm}
                      maxLength={SEARCH_MAX_LENGTH}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="pl-10"
                    />
                  </div>

                  <Select value={cityFilter} onValueChange={setCityFilter}>
                    <SelectTrigger className="w-full @[800px]/card:w-[180px]">
                      <SelectValue placeholder="Ciudad" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todas las ciudades</SelectItem>
                      {uniqueCities.map((city) => (
                        <SelectItem key={city} value={city}>
                          {city}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Select
                    value={departmentFilter}
                    onValueChange={setDepartmentFilter}
                  >
                    <SelectTrigger className="w-full @[800px]/card:w-[180px]">
                      <SelectValue placeholder="Departamento" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">
                        Todos los departamentos
                      </SelectItem>
                      {uniqueDepartments.map((dept) => (
                        <SelectItem key={dept} value={dept}>
                          {dept}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Select value={statusFilter} onValueChange={setStatusFilter}>
                    <SelectTrigger className="w-full @[800px]/card:w-[180px]">
                      <SelectValue placeholder="Estado" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todos los estados</SelectItem>
                      <SelectItem value="active">Activos</SelectItem>
                      <SelectItem value="inactive">Inactivos</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {hasActiveFilters && (
                  <div className="flex items-center justify-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleClearFilters}
                    >
                      <IconX className="size-4" />
                      Limpiar filtros
                    </Button>
                  </div>
                )}
              </div>

              <DataTable
                loading={isLoading}
                refreshing={isFetching}
                data={customers}
                filtered={Boolean(hasActiveFilters)}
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

export default CustomersList;
