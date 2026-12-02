'use client';

import React from 'react';
import { toast } from 'sonner';
import { IconDotsVertical } from '@tabler/icons-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import type { Seller } from '@/generated/prisma';
import { useUpdateSeller } from '@/hooks/useSellers';

export const ActionComponent = ({
  item,
  setItemSelected,
  setSheetOpen,
}: {
  item: Seller;
  setSheetOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setItemSelected: React.Dispatch<React.SetStateAction<Seller | null>>;
}) => {
  const updateMutation = useUpdateSeller();

  const handleEdit = () => {
    setItemSelected(item);
    setSheetOpen(true);
  };

  const handleToggleActive = async () => {
    try {
      await updateMutation.mutateAsync({
        sellerId: item.id,
        sellerData: { isActive: !item.isActive },
      });
    } catch (error) {
      console.error('Error cambiando el estado del vendedor:', error);
      toast.error('No se pudo cambiar el estado del vendedor');
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant='ghost'
          className='data-[state=open]:bg-muted text-muted-foreground flex size-8'
          size='icon'
        >
          <IconDotsVertical />
          <span className='sr-only'>Abrir menú</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end' className='w-40'>
        <DropdownMenuItem onClick={handleEdit}>Editar</DropdownMenuItem>
        <DropdownMenuItem onClick={handleToggleActive}>
          {item.isActive ? 'Desactivar' : 'Activar'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
