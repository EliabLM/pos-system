import React, { useEffect, useState } from 'react';
import { yupResolver } from '@hookform/resolvers/yup';
import type { Resolver } from 'react-hook-form';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetFooter,
  SheetClose,
} from '@/components/ui/sheet';
import {
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
  Form,
} from '@/components/ui/form';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  IconUser,
  IconMail,
  IconLock,
  IconShield,
  IconBuildingStore,
  IconInfoCircle,
  IconAlertTriangle,
  IconEye,
  IconEyeOff,
} from '@tabler/icons-react';

import { useUpdateUser } from '@/hooks/useUsers';
import { useActiveStores } from '@/hooks/useStores';
import type { UserWithTenancy } from '@/actions/user/user.actions';
import { editUserSchema, type EditUserFormData } from './edit-user-schema';

interface UserFormSheetProps {
  setSheetOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setItemSelected: React.Dispatch<React.SetStateAction<UserWithTenancy | null>>;
  itemSelected: UserWithTenancy | null;
}

export default function UserFormSheet({
  setSheetOpen,
  itemSelected,
  setItemSelected,
}: UserFormSheetProps) {
  const updateMutation = useUpdateUser();
  const { data: activeStores } = useActiveStores();

  const isAdmin = itemSelected?.role === 'ADMIN';
  // #183: `updateUser` rejects an owner's password, one's own included.
  const canChangePassword = isAdmin;
  // #193: an active owner is never deactivated from here; an inactive one can be reactivated.
  const canChangeStatus = !(itemSelected?.role === 'OWNER' && itemSelected.isActive);

  const role =
    itemSelected?.role === 'OWNER'
      ? { label: 'Propietario', access: 'Acceso completo al negocio', Icon: IconShield }
      : { label: 'Administrador', access: 'Acceso limitado a operaciones de venta', Icon: IconUser };

  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Edit only: admins join by invitation (#20, invite-admin-dialog.tsx).
  const form = useForm<EditUserFormData>({
    criteriaMode: 'firstError',
    defaultValues: {
      name: itemSelected?.name ?? '',
      email: itemSelected?.email ?? '',
      storeId: itemSelected?.storeId ?? null,
      active: itemSelected?.isActive ?? true,
      password: '',
      confirmPassword: '',
    },
    mode: 'all',
    reValidateMode: 'onChange',
    resolver: yupResolver(editUserSchema) as unknown as Resolver<EditUserFormData>,
  });

  const onSubmit = async (data: EditUserFormData) => {
    try {
      setIsLoading(true);

      if (!itemSelected) return;
      // Role/store go to the membership
      await updateMutation.mutateAsync({
        userId: itemSelected.id,
        updateData: {
          name: data.name,
          // #410: an administrator who already has no store keeps being editable.
          ...(isAdmin && !data.storeId ? {} : { storeId: data.storeId }),
          ...(canChangeStatus ? { isActive: data.active } : {}),
          ...(data.password ? { password: data.password } : {}),
        },
      });

      toast.success(
        data.password
          ? 'Contraseña cambiada: se cerraron las sesiones y se desconectaron los asistentes del usuario'
          : 'Usuario actualizado exitosamente'
      );

      form.reset();
      setSheetOpen(false);
      setItemSelected(null);
    } catch (error) {
      console.error('🚀 ~ onSubmit ~ error:', error);
      if (error instanceof Error) {
        toast.error(error.message);
      } else {
        toast.error('Ha ocurrido un error guardando el usuario');
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (itemSelected) {
      form.setValue('name', itemSelected.name);
      form.setValue('email', itemSelected.email);
      form.setValue('storeId', itemSelected.storeId ?? null);
      form.setValue('active', itemSelected.isActive);
    }
  }, [itemSelected, form]);

  // This component stays mounted while the sheet is closed: a typed password
  // must not survive and end up saved on the next user that gets edited.
  const clearPassword = () => {
    form.resetField('password');
    form.resetField('confirmPassword');
    setShowPassword(false);
  };

  return (
    <SheetContent
      className="sm:max-w-xl overflow-y-scroll"
      onCloseAutoFocus={clearPassword}
    >
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)}>
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <IconUser className="size-5" />
              Editar usuario
            </SheetTitle>
            <SheetDescription>
              Actualiza la información del usuario seleccionado
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 space-y-6 px-4 py-6">
            {/* SECTION 1: Personal Information */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base font-medium flex items-center gap-2">
                  <IconUser className="h-5 w-5" />
                  Información Personal
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nombre *</FormLabel>
                      <FormControl>
                        <Input placeholder="Juan Pérez" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            {/* SECTION 2: Authentication */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base font-medium flex items-center gap-2">
                  <IconLock className="h-5 w-5" />
                  Credenciales de Acceso
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Email *</FormLabel>
                      <div className="relative">
                        <IconMail
                          className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
                          aria-hidden="true"
                        />
                        <FormControl>
                          <Input
                            type="email"
                            placeholder="usuario@ejemplo.com"
                            {...field}
                            disabled={!!itemSelected}
                            className="pl-10"
                          />
                        </FormControl>
                      </div>
                      {itemSelected && (
                        <p className="text-xs text-muted-foreground">
                          El email no se puede editar en usuarios existentes
                        </p>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {canChangePassword && (
                  <>
                    <Separator />

                    {(['password', 'confirmPassword'] as const).map((name) => (
                      <FormField
                        key={name}
                        control={form.control}
                        name={name}
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>
                              {name === 'password'
                                ? 'Nueva contraseña (opcional)'
                                : 'Confirmar nueva contraseña'}
                            </FormLabel>
                            <div className="relative">
                              <FormControl>
                                <Input
                                  type={showPassword ? 'text' : 'password'}
                                  // Keeps password managers from filling the owner's own one.
                                  autoComplete="new-password"
                                  {...field}
                                  disabled={isLoading}
                                  className="pr-10"
                                />
                              </FormControl>
                              {name === 'password' && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="absolute right-0 top-0 h-full px-3 hover:bg-transparent"
                                  onClick={() => setShowPassword(!showPassword)}
                                  aria-label={
                                    showPassword
                                      ? 'Ocultar contraseña'
                                      : 'Mostrar contraseña'
                                  }
                                >
                                  {showPassword ? (
                                    <IconEyeOff className="size-4" />
                                  ) : (
                                    <IconEye className="size-4" />
                                  )}
                                </Button>
                              )}
                            </div>
                            {name === 'password' && (
                              <p className="text-xs text-muted-foreground">
                                Mínimo 8 caracteres, con mayúscula, minúscula,
                                número y símbolo. Al cambiarla se cierran las
                                sesiones abiertas del usuario.
                              </p>
                            )}
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    ))}
                  </>
                )}
              </CardContent>
            </Card>

            {/* SECTION 3: Role & Permissions */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base font-medium flex items-center gap-2">
                  <IconShield className="h-5 w-5" />
                  Rol y Permisos
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormItem>
                  <FormLabel>Rol del Usuario</FormLabel>
                  <div className="flex items-center gap-2 p-3 bg-muted/50 rounded-lg">
                    <role.Icon className="size-5 text-muted-foreground" />
                    <div className="flex-1">
                      <p className="font-medium">{role.label}</p>
                      <p className="text-xs text-muted-foreground">
                        {role.access}
                      </p>
                    </div>
                  </div>
                </FormItem>

                <Separator />

                <FormField
                  control={form.control}
                  name="storeId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        <div className="flex items-center gap-2">
                          <IconBuildingStore className="size-4" />
                          {isAdmin ? 'Tienda' : 'Tienda (opcional)'}
                        </div>
                      </FormLabel>
                      <Select
                        onValueChange={(value) => {
                          field.onChange(value === 'none' ? null : value);
                        }}
                        // '' shows the placeholder: an administrator has no "Ninguna".
                        value={field.value ?? (isAdmin ? '' : 'none')}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Seleccionar tienda" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {!isAdmin && <SelectItem value="none">Ninguna</SelectItem>}
                          {activeStores?.map((store) => (
                            <SelectItem key={store.id} value={store.id}>
                              {store.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground">
                        Asigna una tienda específica para este usuario
                      </p>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            {/* SECTION 4: Account Status */}
            {canChangeStatus && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base font-medium flex items-center gap-2">
                    <IconInfoCircle className="h-5 w-5" />
                    Estado de la Cuenta
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <FormField
                    control={form.control}
                    name="active"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
                        <div className="space-y-0.5">
                          <FormLabel className="text-base">Usuario Activo</FormLabel>
                          <div className="text-sm text-muted-foreground">
                            {field.value
                              ? 'El usuario puede acceder al sistema'
                              : 'El usuario no podrá iniciar sesión'}
                          </div>
                        </div>
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />

                  {!form.watch('active') && (
                    <Alert>
                      <IconAlertTriangle className="h-4 w-4" />
                      <AlertDescription>
                        Los usuarios inactivos no podrán iniciar sesión en el
                        sistema hasta que se reactive su cuenta.
                      </AlertDescription>
                    </Alert>
                  )}
                </CardContent>
              </Card>
            )}
          </div>

          <SheetFooter className="mt-6">
            <div className="flex gap-4 flex-row-reverse w-full">
              <Button type="submit" disabled={isLoading} className="flex-1 sm:flex-initial">
                {isLoading
                  ? 'Guardando...'
                  : itemSelected
                  ? 'Actualizar usuario'
                  : 'Crear usuario'}
              </Button>
              <SheetClose asChild>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isLoading}
                  onClick={() => setItemSelected(null)}
                  className="flex-1 sm:flex-initial"
                >
                  Cancelar
                </Button>
              </SheetClose>
            </div>
          </SheetFooter>
        </form>
      </Form>
    </SheetContent>
  );
}
