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
import type { Seller } from '@/generated/prisma/browser';
import Swal from 'sweetalert2';
import { useDeleteSeller, useUpdateSeller } from '@/hooks/useSellers';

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
  const deleteMutation = useDeleteSeller();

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
      console.error('Error toggling seller status:', error);
      toast.error('No se pudo cambiar el estado del vendedor');
    }
  };

  const handleDelete = () => {
    Swal.fire({
      icon: 'warning',
      title: '¿Eliminar vendedor?',
      text: `¿Estás seguro de eliminar a ${item.name}? Dejará de aparecer en la lista y al vender; sus ventas anteriores lo conservan.`,
      confirmButtonText: 'Sí, eliminar',
      cancelButtonText: 'Cancelar',
      showCancelButton: true,
      showLoaderOnConfirm: true,
      confirmButtonColor: '#dc2626',
      preConfirm: async () => {
        try {
          await deleteMutation.mutateAsync(item.id);
        } catch (error) {
          Swal.showValidationMessage(
            error instanceof Error ? error.message : 'Error al eliminar el vendedor'
          );
          return false;
        }
      },
      allowOutsideClick: () => !Swal.isLoading(),
    });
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
        <DropdownMenuItem variant='destructive' onClick={handleDelete}>
          Eliminar
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
