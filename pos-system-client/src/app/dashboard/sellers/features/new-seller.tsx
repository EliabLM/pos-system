'use client';

import React, { useEffect, useState } from 'react';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { Resolver, useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import {
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import type { Seller } from '@/generated/prisma/browser';
import { useCreateSeller, useUpdateSeller } from '@/hooks/useSellers';

const schema = yup.object().shape({
  name: yup
    .string()
    .trim()
    .min(1, 'El nombre es requerido')
    .max(255, 'Máximo 255 caracteres')
    .required('El nombre es requerido'),
  active: yup.bool().default(true),
});

type SellerFormData = yup.InferType<typeof schema>;

const NewSeller = ({
  setSheetOpen,
  itemSelected,
  setItemSelected,
}: {
  setSheetOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setItemSelected: React.Dispatch<React.SetStateAction<Seller | null>>;
  itemSelected: Seller | null;
}) => {
  const createMutation = useCreateSeller();
  const updateMutation = useUpdateSeller();
  const [isLoading, setIsLoading] = useState(false);

  const form = useForm<SellerFormData>({
    defaultValues: {
      name: itemSelected?.name ?? '',
      active: itemSelected?.isActive ?? true,
    },
    mode: 'onChange',
    resolver: yupResolver(schema) as unknown as Resolver<SellerFormData>,
  });

  useEffect(() => {
    form.setValue('name', itemSelected?.name ?? '');
    form.setValue('active', itemSelected?.isActive ?? true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemSelected]);

  const onSubmit = async (data: SellerFormData) => {
    try {
      setIsLoading(true);
      if (itemSelected) {
        await updateMutation.mutateAsync({
          sellerId: itemSelected.id,
          sellerData: { name: data.name, isActive: data.active },
        });
      } else {
        await createMutation.mutateAsync({ name: data.name });
      }
      setSheetOpen(false);
      setItemSelected(null);
    } catch (error) {
      console.error('Error saving seller:', error);
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar el vendedor');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <SheetContent>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)}>
          <SheetHeader>
            <SheetTitle>{itemSelected ? 'Editar vendedor' : 'Nuevo vendedor'}</SheetTitle>
            <SheetDescription>
              El vendedor es solo un nombre: no tiene cuenta ni entra a POS.
            </SheetDescription>
          </SheetHeader>
          <div className='grid flex-1 auto-rows-min gap-6 px-4'>
            <div className='grid gap-3'>
              <FormField
                control={form.control}
                name='name'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Nombre</FormLabel>
                    <FormControl>
                      <Input id='name' type='text' placeholder='Nombre del vendedor' {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            {itemSelected && (
              <div className='grid gap-3'>
                <FormField
                  control={form.control}
                  name='active'
                  render={({ field }) => (
                    <FormItem className='flex flex-row items-center justify-between rounded-lg border p-3 shadow-sm'>
                      <div className='space-y-0.5'>
                        <FormLabel>Activo</FormLabel>
                      </div>
                      <FormControl>
                        <Switch checked={field.value} onCheckedChange={field.onChange} />
                      </FormControl>
                    </FormItem>
                  )}
                />
              </div>
            )}
          </div>
          <SheetFooter>
            <Button type='submit' disabled={isLoading}>
              {isLoading ? 'Guardando...' : 'Guardar cambios'}
            </Button>
            <SheetClose asChild>
              <Button type='button' variant='outline' onClick={() => setItemSelected(null)}>
                Cerrar
              </Button>
            </SheetClose>
          </SheetFooter>
        </form>
      </Form>
    </SheetContent>
  );
};

export default NewSeller;
