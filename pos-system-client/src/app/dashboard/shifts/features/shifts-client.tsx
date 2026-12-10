'use client';

import React, { useMemo, useState } from 'react';
import { NumericFormat } from 'react-number-format';
import { toast } from 'sonner';
import {
  IconAlertCircle,
  IconArrowDown,
  IconArrowUp,
  IconCash,
  IconClock,
  IconLock,
  IconPlus,
  IconReceipt,
  IconWallet,
} from '@tabler/icons-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import {
  useCloseShift,
  useCountShift,
  useMyOpenShift,
  useOpenShift,
  useRecordShiftMovement,
  useShiftOptions,
  useShiftReport,
  useShifts,
  type ShiftClosePreview,
  type ShiftCloseReport,
  type ShiftWithRelations,
} from '@/hooks/useShifts';
import { cancelledOnCloseNotice } from '@/app/dashboard/sales/features/pending-sale-status';
import { moneyInputProps } from '@/lib/money-input';
import { useStore } from '@/store';
import { ShiftReportView } from './shift-report';
import { dateTime, money } from './shift-format';

const errorMessage = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const STATUS_LABEL = { OPEN: 'Abierto', CLOSING: 'En cierre', CLOSED: 'Cerrado' } as const;

/** The arqueo already stored in a shift in closing; null while it is open. */
const storedCount = (shift: ShiftWithRelations): ShiftClosePreview | null =>
  shift.status === 'CLOSING' &&
  shift.countedCash !== null &&
  shift.expectedCash !== null &&
  shift.difference !== null
    ? { countedCash: shift.countedCash, expectedCash: shift.expectedCash, difference: shift.difference }
    : null;

export const ShiftsClient = () => {
  const user = useStore((state) => state.user);
  const openShiftQuery = useMyOpenShift();
  const optionsQuery = useShiftOptions();
  // Day view (#82): the OWNER sees every shift of a caja on a day, an ADMIN its own.
  const [historyDate, setHistoryDate] = useState('');
  const [historyRegisterId, setHistoryRegisterId] = useState('all');
  const historyQuery = useShifts({
    date: historyDate || undefined,
    cashRegisterId: historyRegisterId === 'all' ? undefined : historyRegisterId,
  });
  const openShiftMutation = useOpenShift();
  const closeMutation = useCloseShift();
  const countMutation = useCountShift();
  const movementMutation = useRecordShiftMovement();

  const [cashRegisterId, setCashRegisterId] = useState('');
  const [base, setBase] = useState<number | undefined>(undefined);
  const [closeOpen, setCloseOpen] = useState(false);
  // Cierre forzado: the OWNER closes the open shift of another person.
  const [forceTarget, setForceTarget] = useState<{
    id: string;
    label: string;
    count: ShiftClosePreview | null;
  } | null>(null);
  const [counted, setCounted] = useState<number | undefined>(undefined);
  const [note, setNote] = useState('');
  const [movementOpen, setMovementOpen] = useState(false);
  const [movementType, setMovementType] = useState<'WITHDRAWAL' | 'DEPOSIT'>('WITHDRAWAL');
  const [movementAmount, setMovementAmount] = useState<number | undefined>(undefined);
  const [movementReason, setMovementReason] = useState('');
  const [countResult, setCountResult] = useState<ShiftClosePreview | null>(null);
  const [closedReport, setClosedReport] = useState<ShiftCloseReport | null>(null);
  const [reportTargetId, setReportTargetId] = useState<string | null>(null);
  const reportOpen = reportTargetId !== null || closedReport !== null;
  const reportQuery = useShiftReport(reportTargetId);
  const cancelledNotice = closedReport && cancelledOnCloseNotice(closedReport.cancelledPendingSales);

  const currentShift = openShiftQuery.data?.shift ?? null;
  const currentMovements = openShiftQuery.data?.movements ?? [];
  const closeShiftId = forceTarget?.id ?? currentShift?.id ?? null;
  const inClosing = currentShift?.status === 'CLOSING';
  // The count just registered, or the one stored when the close is resumed.
  const preview =
    countResult ?? (forceTarget ? forceTarget.count : currentShift ? storedCount(currentShift) : null);
  const options = useMemo(() => optionsQuery.data ?? [], [optionsQuery.data]);
  const selectedOption = useMemo(
    () => options.find((option) => option.id === cashRegisterId) ?? null,
    [options, cashRegisterId]
  );
  const freeOptions = useMemo(() => options.filter((option) => !option.openShift), [options]);
  // Only a reference: the base starts empty so the person counts it (#305).
  const lastCountedCash = selectedOption?.lastCountedCash ?? null;
  const baseDifference =
    lastCountedCash !== null && base !== undefined ? base - lastCountedCash : null;

  const handleOpenShift = async () => {
    if (!cashRegisterId) {
      toast.error('Selecciona una caja');
      return;
    }
    if (base === undefined) {
      toast.error('Escribe la base con la que arranca la caja');
      return;
    }
    try {
      await openShiftMutation.mutateAsync({ cashRegisterId, base });
      toast.success('Turno abierto');
      setCashRegisterId('');
      setBase(undefined);
    } catch (error) {
      toast.error(errorMessage(error, 'No se pudo abrir el turno'));
    }
  };

  const handleCount = async () => {
    if (!closeShiftId) return;
    if (counted === undefined) {
      toast.error('Escribe el efectivo contado');
      return;
    }
    try {
      setCountResult(await countMutation.mutateAsync({ shiftId: closeShiftId, countedCash: counted }));
    } catch (error) {
      toast.error(errorMessage(error, 'No se pudo registrar el conteo'));
    }
  };

  const handleMovement = async () => {
    if (!currentShift) return;
    if (movementAmount === undefined || movementAmount <= 0) {
      toast.error('Escribe un monto mayor que cero');
      return;
    }
    if (!movementReason.trim()) {
      toast.error('Escribe el motivo del movimiento');
      return;
    }
    try {
      await movementMutation.mutateAsync({
        shiftId: currentShift.id,
        input: {
          type: movementType,
          amount: movementAmount,
          reason: movementReason.trim(),
        },
      });
      toast.success(movementType === 'WITHDRAWAL' ? 'Retiro registrado' : 'Ingreso registrado');
      setMovementOpen(false);
      setMovementAmount(undefined);
      setMovementReason('');
    } catch (error) {
      toast.error(errorMessage(error, 'No se pudo registrar el movimiento'));
    }
  };

  const handleClose = async () => {
    if (!closeShiftId || !preview) return;
    if (preview.difference !== 0 && !note.trim()) {
      toast.error('Escribe una nota que explique el descuadre');
      return;
    }
    try {
      const report = await closeMutation.mutateAsync({
        shiftId: closeShiftId,
        input: { note: note.trim() || null },
      });
      setCloseOpen(false);
      setForceTarget(null);
      setClosedReport(report);
      setReportTargetId(null);
      setCountResult(null);
      setCounted(undefined);
      setNote('');
      toast.success('Turno cerrado');
    } catch (error) {
      toast.error(errorMessage(error, 'No se pudo cerrar el turno'));
    }
  };

  // The count stays in the server: only the dialog is forgotten.
  const dismissClose = () => {
    setCloseOpen(false);
    setForceTarget(null);
    setCountResult(null);
    setCounted(undefined);
    setNote('');
  };

  const openHistoryReport = (shiftId: string) => {
    setClosedReport(null);
    setReportTargetId(shiftId);
  };

  const loading = openShiftQuery.isLoading || optionsQuery.isLoading;
  const readError = openShiftQuery.isError || optionsQuery.isError;

  return (
    <div className="@container/main flex flex-1 flex-col gap-2">
      <div className="flex flex-col gap-4 py-4 md:gap-6 md:py-6">
        <div className="px-4 lg:px-6">
          <Card>
            <CardHeader>
              <CardTitle>Turnos</CardTitle>
              <CardDescription>
                Abre una caja contando la base, vende y cierra con el arqueo. Un turno cerrado no se reabre.
              </CardDescription>
            </CardHeader>
          </Card>
        </div>

        {readError ? (
          <div className="px-4 lg:px-6">
            <Alert variant="destructive">
              <IconAlertCircle />
              <AlertTitle>No se pudieron cargar los turnos</AlertTitle>
              <AlertDescription>
                {openShiftQuery.error instanceof Error
                  ? openShiftQuery.error.message
                  : optionsQuery.error instanceof Error
                    ? optionsQuery.error.message
                    : 'Intenta de nuevo en unos segundos.'}
              </AlertDescription>
            </Alert>
          </div>
        ) : loading ? (
          <div className="px-4 lg:px-6">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : currentShift ? (
          <div className="px-4 lg:px-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <IconClock className="size-4" />
                  {inClosing ? 'Turno en cierre' : 'Turno abierto'}
                </CardTitle>
                <CardDescription>
                  {currentShift.cashRegister.name} · {currentShift.cashRegister.store.name}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {inClosing && (
                  <Alert>
                    <IconLock />
                    <AlertTitle>Este turno está en cierre</AlertTitle>
                    <AlertDescription>
                      El conteo ya quedó registrado. No admite ventas, abonos, retiros ni ingresos: solo falta
                      cerrarlo.
                    </AlertDescription>
                  </Alert>
                )}
                <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-muted-foreground">Responsable</dt>
                    <dd className="font-medium">{currentShift.openedBy.name}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Base</dt>
                    <dd className="font-medium">{money(currentShift.base)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Apertura</dt>
                    <dd className="font-medium">{dateTime(currentShift.openedAt)}</dd>
                  </div>
                </dl>

                <Separator />

                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium">Retiros, ingresos y devoluciones</p>
                      <p className="text-muted-foreground text-xs">
                        El retiro baja el efectivo esperado; el ingreso lo sube.
                      </p>
                    </div>
                    {!inClosing && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setMovementOpen(true)}
                      >
                        <IconPlus />
                        Registrar
                      </Button>
                    )}
                  </div>
                  {currentMovements.length === 0 ? (
                    <p className="text-muted-foreground text-sm">
                      Sin retiros, ingresos ni devoluciones en este turno.
                    </p>
                  ) : (
                    <ul className="flex flex-col divide-y text-sm" data-testid="shift-movements">
                      {currentMovements.map((entry) => (
                        <li
                          key={entry.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2"
                        >
                          <span className="flex items-center gap-2">
                            {entry.type !== 'DEPOSIT' ? (
                              <IconArrowDown className="size-4 text-red-600" />
                            ) : (
                              <IconArrowUp className="size-4 text-emerald-600" />
                            )}
                            <Badge variant={entry.type !== 'DEPOSIT' ? 'destructive' : 'secondary'}>
                              {entry.type === 'DEPOSIT' ? 'Ingreso' : entry.type === 'REFUND' ? 'Devolución' : 'Retiro'}
                            </Badge>
                            <span>{entry.reason}</span>
                          </span>
                          <span className="flex items-center gap-3">
                            <span className="text-muted-foreground text-xs">
                              {entry.createdBy.name}
                            </span>
                            <span
                              className={
                                entry.type !== 'DEPOSIT'
                                  ? 'font-medium text-red-600'
                                  : 'font-medium text-emerald-600'
                              }
                            >
                              {entry.type !== 'DEPOSIT' ? '−' : '+'}
                              {money(entry.amount)}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <Separator />

                <div>
                  <Button type="button" onClick={() => setCloseOpen(true)}>
                    <IconLock />
                    {inClosing ? 'Terminar cierre' : 'Cerrar turno'}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        ) : (
          <div className="px-4 lg:px-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <IconWallet className="size-4" />
                  Abrir turno
                </CardTitle>
                <CardDescription>
                  Elige una caja libre y cuenta la base. Lo contado en el último cierre de esa caja se muestra solo como referencia.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {freeOptions.length === 0 ? (
                  <p className="text-muted-foreground text-sm">
                    No hay cajas libres para abrir un turno. Cierra el turno abierto de otra caja o pide al
                    propietario que agregue una.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="flex flex-col gap-2">
                        <Label htmlFor="shift-register">Caja</Label>
                        <Select
                          value={cashRegisterId}
                          onValueChange={(value) => {
                            setCashRegisterId(value);
                            setBase(undefined);
                          }}
                        >
                          <SelectTrigger id="shift-register" aria-label="Seleccionar caja">
                            <SelectValue placeholder="Selecciona una caja" />
                          </SelectTrigger>
                          <SelectContent>
                            {freeOptions.map((option) => (
                              <SelectItem key={option.id} value={option.id}>
                                {option.name} · {option.store.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="flex flex-col gap-2">
                        <Label htmlFor="shift-base">Base inicial</Label>
                        <NumericFormat
                          id="shift-base"
                          aria-label="Base inicial"
                          customInput={Input}
                          {...moneyInputProps}
                          prefix="$"
                          decimalScale={2}
                          allowNegative={false}
                          value={base ?? ''}
                          onValueChange={(values) => setBase(values.floatValue)}
                        />
                      </div>
                    </div>

                    {selectedOption && lastCountedCash !== null && (
                      <p className="text-muted-foreground text-sm">
                        Último cierre de esta caja (referencia): {money(lastCountedCash)}
                        {baseDifference !== null && baseDifference !== 0 && (
                          <span className="ml-2 font-medium text-amber-600">
                            Diferencia: {money(baseDifference)}
                          </span>
                        )}
                      </p>
                    )}

                    <div>
                      <Button
                        type="button"
                        onClick={() => void handleOpenShift()}
                        disabled={openShiftMutation.isPending}
                      >
                        <IconCash />
                        {openShiftMutation.isPending ? 'Abriendo…' : 'Abrir turno'}
                      </Button>
                    </div>
                  </>
                )}

                {options.some((option) => option.openShift) && (
                  <div className="text-muted-foreground flex flex-col gap-1 text-xs">
                    {options
                      .filter((option) => option.openShift)
                      .map((option) => (
                        <span key={option.id}>
                          {option.name} · {option.store.name}: turno de {option.openShift?.openedBy.name}
                        </span>
                      ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        <div className="px-4 lg:px-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <IconReceipt className="size-4" />
                {historyDate ? 'Turnos del día' : 'Turnos recientes'}
              </CardTitle>
              <CardDescription>
                {user?.role === 'ADMIN' ? 'Tus turnos.' : 'Todos los turnos de la organización.'}
              </CardDescription>
              <div className="flex flex-wrap items-end gap-3 pt-2">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="shift-history-date">Día</Label>
                  <Input
                    id="shift-history-date"
                    type="date"
                    value={historyDate}
                    onChange={(event) => setHistoryDate(event.target.value)}
                    className="w-44"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="shift-history-register">Caja</Label>
                  <Select value={historyRegisterId} onValueChange={setHistoryRegisterId}>
                    <SelectTrigger id="shift-history-register" aria-label="Filtrar por caja" className="w-56">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todas las cajas</SelectItem>
                      {(optionsQuery.data ?? []).map((option) => (
                        <SelectItem key={option.id} value={option.id}>
                          {option.name} · {option.store.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {(historyDate || historyRegisterId !== 'all') && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setHistoryDate('');
                      setHistoryRegisterId('all');
                    }}
                  >
                    Quitar filtros
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {historyQuery.isLoading ? (
                <Skeleton className="h-20 w-full" />
              ) : (historyQuery.data ?? []).length === 0 ? (
                <p className="text-muted-foreground text-sm">{historyDate || historyRegisterId !== 'all' ? 'No hay turnos con ese filtro.' : 'Todavía no hay turnos.'}</p>
              ) : (
                <ul className="flex flex-col divide-y">
                  {(historyQuery.data ?? []).map((shift) => (
                    <li key={shift.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                      <div>
                        <p className="text-sm font-medium">
                          {shift.cashRegister.name} · {shift.cashRegister.store.name}
                        </p>
                        <p className="text-muted-foreground text-xs">
                          {shift.openedBy.name} · {dateTime(shift.openedAt)}
                          {shift.closedAt ? ` → ${dateTime(shift.closedAt)}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant={shift.status === 'CLOSED' ? 'secondary' : 'default'}>
                          {STATUS_LABEL[shift.status]}
                        </Badge>
                        {shift.forced && <Badge variant="destructive">Cierre forzado</Badge>}
                        {shift.status !== 'CLOSED' &&
                          user?.role === 'OWNER' &&
                          shift.openedById !== user.id && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setForceTarget({
                                  id: shift.id,
                                  label: `${shift.openedBy.name} (${shift.cashRegister.name})`,
                                  count: storedCount(shift),
                                });
                                setCloseOpen(true);
                              }}
                            >
                              Cerrar a la fuerza
                            </Button>
                          )}
                        {shift.status === 'CLOSED' && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openHistoryReport(shift.id)}
                          >
                            Ver reporte
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {historyQuery.hasNextPage && (
                <div className="flex justify-center pt-4">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => historyQuery.fetchNextPage()}
                    disabled={historyQuery.isFetchingNextPage}
                  >
                    {historyQuery.isFetchingNextPage ? 'Cargando...' : 'Cargar más turnos'}
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <Dialog
        open={movementOpen}
        onOpenChange={(open) => {
          setMovementOpen(open);
          if (!open) {
            setMovementAmount(undefined);
            setMovementReason('');
            setMovementType('WITHDRAWAL');
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Registrar retiro o ingreso</DialogTitle>
            <DialogDescription>
              Solo el responsable del turno puede mover efectivo de la caja. El motivo es obligatorio.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="shift-movement-type">Tipo</Label>
              <Select
                value={movementType}
                onValueChange={(value) => setMovementType(value as 'WITHDRAWAL' | 'DEPOSIT')}
              >
                <SelectTrigger id="shift-movement-type" aria-label="Tipo de movimiento">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="WITHDRAWAL">Retiro (sale efectivo)</SelectItem>
                  <SelectItem value="DEPOSIT">Ingreso (entra efectivo)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="shift-movement-amount">Monto</Label>
              <NumericFormat
                id="shift-movement-amount"
                aria-label="Monto del movimiento"
                customInput={Input}
                {...moneyInputProps}
                prefix="$"
                decimalScale={2}
                allowNegative={false}
                value={movementAmount ?? ''}
                onValueChange={(values) => setMovementAmount(values.floatValue)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="shift-movement-reason">Motivo</Label>
              <Textarea
                id="shift-movement-reason"
                aria-label="Motivo del movimiento"
                placeholder="Por qué entra o sale este efectivo"
                value={movementReason}
                onChange={(event) => setMovementReason(event.target.value)}
                maxLength={500}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setMovementOpen(false)}>
              Cancelar
            </Button>
            <Button type="button" onClick={() => void handleMovement()} disabled={movementMutation.isPending}>
              {movementMutation.isPending ? 'Registrando…' : 'Registrar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={closeOpen}
        onOpenChange={(open) => {
          if (open) setCloseOpen(true);
          else dismissClose();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{forceTarget ? 'Cierre forzado' : 'Cerrar turno'}</DialogTitle>
            <DialogDescription>
              {forceTarget
                ? preview
                  ? `Vas a cerrar el turno de ${forceTarget.label} con el conteo ya registrado. Quedará marcado como cierre forzado.`
                  : `Vas a cerrar con tu conteo el turno de ${forceTarget.label}. Quedará marcado como cierre forzado. `
                : ''}
              {preview
                ? forceTarget
                  ? ''
                  : 'El conteo ya quedó registrado y no se puede cambiar. Agrega la nota y cierra el turno.'
                : 'Cuenta el efectivo de la caja. Hasta registrar el conteo no verás el efectivo esperado. El conteo queda fijo y el turno ya no admite ventas.'}
            </DialogDescription>
          </DialogHeader>

          {preview ? (
            <div className="flex flex-col gap-4">
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-muted-foreground">Efectivo esperado</dt>
                  <dd className="font-medium">{money(preview.expectedCash)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Contado</dt>
                  <dd className="font-medium">{money(preview.countedCash)}</dd>
                </div>
              </dl>
              <p className="text-sm font-medium">
                Descuadre: {money(preview.difference)}{' '}
                <Badge variant={preview.difference === 0 ? 'secondary' : 'destructive'}>
                  {preview.difference === 0 ? 'Cuadra' : preview.difference > 0 ? 'Sobrante' : 'Faltante'}
                </Badge>
              </p>
              <Separator />
              <div className="flex flex-col gap-2">
                <Label htmlFor="shift-note">
                  Nota {preview.difference !== 0 && <span className="text-destructive">*</span>}
                </Label>
                <Textarea
                  id="shift-note"
                  aria-label="Nota del descuadre"
                  placeholder={
                    preview.difference === 0
                      ? 'Opcional'
                      : 'Explica la diferencia entre lo esperado y lo contado'
                  }
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  maxLength={2000}
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={dismissClose}>
                  Cerrar más tarde
                </Button>
                <Button type="button" onClick={() => void handleClose()} disabled={closeMutation.isPending}>
                  {closeMutation.isPending ? 'Cerrando…' : 'Cerrar turno'}
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="shift-counted">Efectivo contado</Label>
                <NumericFormat
                  id="shift-counted"
                  aria-label="Efectivo contado"
                  customInput={Input}
                  {...moneyInputProps}
                  prefix="$"
                  decimalScale={2}
                  allowNegative={false}
                  value={counted ?? ''}
                  onValueChange={(values) => setCounted(values.floatValue)}
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={dismissClose}>
                  Cancelar
                </Button>
                <Button type="button" onClick={() => void handleCount()} disabled={countMutation.isPending}>
                  {countMutation.isPending ? 'Registrando…' : 'Registrar conteo'}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={reportOpen}
        onOpenChange={(open) => {
          if (!open) {
            setReportTargetId(null);
            setClosedReport(null);
          }
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Reporte de cierre</DialogTitle>
            <DialogDescription>Resumen del arqueo del turno.</DialogDescription>
          </DialogHeader>
          {cancelledNotice && (
            <Alert>
              <IconAlertCircle />
              <AlertTitle>{cancelledNotice}</AlertTitle>
              <AlertDescription>El turno se cerró sin que el propietario las aprobara.</AlertDescription>
            </Alert>
          )}
          {closedReport ? (
            <ShiftReportView report={closedReport} />
          ) : reportQuery.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : reportQuery.data ? (
            <ShiftReportView report={reportQuery.data} />
          ) : (
            <p className="text-muted-foreground text-sm">
              {reportQuery.error instanceof Error ? reportQuery.error.message : 'No se pudo cargar el reporte.'}
            </p>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};
