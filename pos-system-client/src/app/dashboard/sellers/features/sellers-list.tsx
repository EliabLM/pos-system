'use client';

import React, { useState } from 'react';
import { IconUserPlus } from '@tabler/icons-react';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';

import type { Seller } from '@/generated/prisma';
import { useSellers } from '@/hooks/useSellers';

import { ActionComponent } from './action-component';
import NewSeller from './new-seller';

/**
 * Pantalla del propietario: crear, renombrar y desactivar vendedores (#75).
 * El administrador no llega aquí (lib/rbac.ts).
 */
const SellersList = () => {
  const sellers = useSellers();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [itemSelected, setItemSelected] = useState<Seller | null>(null);

  const openCreate = () => {
    setItemSelected(null);
    setSheetOpen(true);
  };

  return (
    <div className='@container/main flex flex-1 flex-col gap-2'>
      <div className='flex flex-col gap-4 py-4 md:gap-6 md:py-6'>
        <div className='px-4 lg:px-6'>
          <Card className='@container/card'>
            <CardHeader>
              <CardTitle>Vendedores</CardTitle>
              <CardDescription>
                Personas a las que se atribuyen las ventas. No tienen cuenta ni
                entran a POS; el administrador elige uno en cada venta.
              </CardDescription>

              <CardAction>
                <Button onClick={openCreate}>
                  <IconUserPlus className='mr-2 size-4' />
                  Nuevo vendedor
                </Button>
                <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
                  <NewSeller
                    setSheetOpen={setSheetOpen}
                    itemSelected={itemSelected}
                    setItemSelected={setItemSelected}
                  />
                </Sheet>
              </CardAction>
            </CardHeader>
            <CardContent>
              {sellers.isLoading ? (
                <div className='space-y-2'>
                  {[...Array(3)].map((_, index) => (
                    <Skeleton key={index} className='h-10 w-full' />
                  ))}
                </div>
              ) : !sellers.data || sellers.data.sellers.length === 0 ? (
                <p className='py-8 text-center text-sm text-muted-foreground'>
                  Todavía no hay vendedores. Crea el primero para poder
                  atribuir ventas.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nombre</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead className='w-12' />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sellers.data.sellers.map((seller) => (
                      <TableRow key={seller.id}>
                        <TableCell className='font-medium'>{seller.name}</TableCell>
                        <TableCell>
                          <Badge variant={seller.isActive ? 'default' : 'secondary'}>
                            {seller.isActive ? 'Activo' : 'Inactivo'}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <ActionComponent
                            item={seller}
                            setItemSelected={setItemSelected}
                            setSheetOpen={setSheetOpen}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              <p className='mt-4 text-xs text-muted-foreground'>
                Un vendedor inactivo deja de aparecer al registrar ventas, pero
                sus ventas anteriores lo conservan.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default SellersList;
