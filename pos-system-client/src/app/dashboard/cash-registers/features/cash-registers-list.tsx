'use client';

import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { IconAlertCircle, IconCash, IconCheck, IconPencil, IconPlus, IconX } from '@tabler/icons-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';

import type { CashRegisterWithStore } from '@/actions/cash-register/cash-register.actions';
import { useCreateCashRegister, useUpdateCashRegister, useCashRegisters } from '@/hooks/useCashRegisters';
import { useAllStores } from '@/hooks/useStores';
import { useStore } from '@/store';

interface StoreGroup {
  id: string;
  name: string;
  registers: CashRegisterWithStore[];
}

/**
 * Cash registers screen: the owner adds, renames and deactivates the registers
 * of each store; an ADMIN only sees the ones of its assigned store, read-only.
 */
const CashRegistersList = () => {
  const user = useStore((state) => state.user);
  const isOwner = user?.role === 'OWNER';

  const registers = useCashRegisters();
  const stores = useAllStores();
  const createMutation = useCreateCashRegister();
  const updateMutation = useUpdateCashRegister();

  const [draftNames, setDraftNames] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

  const groups = useMemo<StoreGroup[]>(() => {
    const byStore = new Map<string, StoreGroup>();
    for (const store of stores.data ?? []) {
      byStore.set(store.id, { id: store.id, name: store.name, registers: [] });
    }
    for (const register of registers.data ?? []) {
      const group = byStore.get(register.store.id) ?? {
        id: register.store.id,
        name: register.store.name,
        registers: [],
      };
      group.registers.push(register);
      byStore.set(group.id, group);
    }
    // The admin reads its own store only; the owner also sees stores without cajas yet.
    return [...byStore.values()].filter((group) => group.registers.length > 0 || isOwner);
  }, [stores.data, registers.data, isOwner]);

  const errorMessage = (error: unknown, fallback: string) =>
    error instanceof Error && error.message ? error.message : fallback;

  const handleCreate = async (storeId: string) => {
    const name = (draftNames[storeId] ?? '').trim();
    if (!name) {
      toast.error('Escribe el nombre de la caja');
      return;
    }
    try {
      await createMutation.mutateAsync({ storeId, name });
      setDraftNames((current) => ({ ...current, [storeId]: '' }));
      toast.success('Caja creada');
    } catch (error) {
      toast.error(errorMessage(error, 'No se pudo crear la caja'));
    }
  };

  const handleRename = async () => {
    if (!editing) return;
    const name = editing.name.trim();
    if (!name) {
      toast.error('Escribe el nombre de la caja');
      return;
    }
    try {
      await updateMutation.mutateAsync({ cashRegisterId: editing.id, input: { name } });
      setEditing(null);
      toast.success('Caja renombrada');
    } catch (error) {
      toast.error(errorMessage(error, 'No se pudo renombrar la caja'));
    }
  };

  const handleToggle = async (register: CashRegisterWithStore) => {
    try {
      await updateMutation.mutateAsync({ cashRegisterId: register.id, input: { isActive: !register.isActive } });
      toast.success(register.isActive ? 'Caja desactivada' : 'Caja activada');
    } catch (error) {
      toast.error(errorMessage(error, 'No se pudo cambiar el estado de la caja'));
    }
  };

  const loading = registers.isFetching && !registers.data;

  // A failed read (403 because the admin has no store, 500, offline) is shown as
  // an error with retry, never as an empty list.
  const errorView = registers.isError && (
    <div className="px-4 lg:px-6">
      <Alert variant="destructive">
        <IconAlertCircle />
        <AlertTitle>No se pudieron cargar las cajas</AlertTitle>
        <AlertDescription>
          <p>
            {registers.error instanceof Error && registers.error.message
              ? registers.error.message
              : 'Intenta de nuevo en unos segundos.'}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={registers.isFetching}
            onClick={() => void registers.refetch()}
          >
            {registers.isFetching ? 'Reintentando…' : 'Reintentar'}
          </Button>
        </AlertDescription>
      </Alert>
    </div>
  );

  return (
    <div className="@container/main flex flex-1 flex-col gap-2">
      <div className="flex flex-col gap-4 py-4 md:gap-6 md:py-6">
        <div className="px-4 lg:px-6">
          <Card>
            <CardHeader>
              <CardTitle>Cajas</CardTitle>
              <CardDescription>
                {isOwner
                  ? 'Puntos de cobro de cada tienda. Toda tienda nace con su Caja principal.'
                  : 'Cajas de tu tienda asignada.'}
              </CardDescription>
            </CardHeader>
          </Card>
        </div>

        {registers.isError ? (
          errorView
        ) : loading ? (
          <div className="flex flex-col gap-4 px-4 lg:px-6">
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : groups.length === 0 ? (
          <div className="px-4 lg:px-6">
            <p className="text-muted-foreground text-sm">Todavía no hay cajas para mostrar.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 px-4 lg:grid-cols-2 lg:px-6">
            {groups.map((group) => (
              <Card key={group.id}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <IconCash className="size-4" />
                    {group.name}
                  </CardTitle>
                  <CardDescription>
                    {group.registers.length === 1 ? '1 caja' : `${group.registers.length} cajas`}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  {group.registers.length === 0 ? (
                    <p className="text-muted-foreground text-sm">Esta tienda no tiene cajas.</p>
                  ) : (
                    group.registers.map((register) => (
                      <React.Fragment key={register.id}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {editing?.id === register.id ? (
                            <div className="flex flex-1 items-center gap-2">
                              <Input
                                aria-label={`Nuevo nombre para ${register.name}`}
                                value={editing.name}
                                maxLength={255}
                                onChange={(event) => setEditing({ id: register.id, name: event.target.value })}
                                onKeyDown={(event) => {
                                  if (event.key === 'Enter') void handleRename();
                                  if (event.key === 'Escape') setEditing(null);
                                }}
                              />
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                aria-label="Guardar nombre"
                                onClick={() => void handleRename()}
                              >
                                <IconCheck />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                aria-label="Cancelar"
                                onClick={() => setEditing(null)}
                              >
                                <IconX />
                              </Button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <span className="font-medium">{register.name}</span>
                              <Badge variant={register.isActive ? 'default' : 'secondary'}>
                                {register.isActive ? 'Activa' : 'Inactiva'}
                              </Badge>
                            </div>
                          )}

                          {isOwner && editing?.id !== register.id && (
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => setEditing({ id: register.id, name: register.name })}
                              >
                                <IconPencil />
                                Renombrar
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant={register.isActive ? 'outline' : 'default'}
                                disabled={updateMutation.isPending}
                                onClick={() => void handleToggle(register)}
                              >
                                {register.isActive ? 'Desactivar' : 'Activar'}
                              </Button>
                            </div>
                          )}
                        </div>
                        <Separator />
                      </React.Fragment>
                    ))
                  )}

                  {isOwner && (
                    <CardAction className="w-full">
                      <div className="flex items-center gap-2">
                        <Input
                          aria-label={`Nueva caja para ${group.name}`}
                          placeholder="Nombre de la caja"
                          maxLength={255}
                          value={draftNames[group.id] ?? ''}
                          onChange={(event) =>
                            setDraftNames((current) => ({ ...current, [group.id]: event.target.value }))
                          }
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') void handleCreate(group.id);
                          }}
                        />
                        <Button
                          type="button"
                          disabled={createMutation.isPending}
                          onClick={() => void handleCreate(group.id)}
                        >
                          <IconPlus />
                          Agregar
                        </Button>
                      </div>
                    </CardAction>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default CashRegistersList;
