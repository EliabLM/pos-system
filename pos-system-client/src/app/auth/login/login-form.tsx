'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Loader2Icon } from 'lucide-react';
import { IconEye, IconEyeOff } from '@tabler/icons-react';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { authClient } from '@/lib/auth/auth-client';
import { invitationReturnPath } from '@/lib/auth/invitation-link';
import { authErrorMessage, deniedSignInMessage } from '@/lib/auth/auth-messages';
import { fetchCurrentUser } from '@/lib/api/current-user';
import { useStore } from '@/store';
import { ACCOUNTS_RECEIVABLE_PATH, OVERDUE_SALES_PATH } from '@/lib/auth/return-path';
import { loginSchema, type LoginFormData } from './login-schema';

export function LoginForm({
  className,
  invitationId = null,
  returnPath = null,
  ...props
}: React.ComponentProps<'div'> & {
  invitationId?: string | null;
  returnPath?: string | null;
}) {
  const setUser = useStore((state) => state.setUser);

  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingGoogle] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [denied, setDenied] = useState<string | null>(null);

  const form = useForm<LoginFormData>({
    criteriaMode: 'firstError',
    defaultValues: {
      email: '',
      password: '',
    },
    mode: 'all',
    reValidateMode: 'onChange',
    resolver: yupResolver(loginSchema),
  });

  const returnTo = invitationReturnPath(invitationId) ?? returnPath;

  const handleLoginWithEmailAndPassword = async (data: LoginFormData) => {
    try {
      setIsLoading(true);
      setDenied(null);

      const { error } = await authClient.signIn.email({
        email: data.email.trim().toLowerCase(),
        password: data.password,
      });

      if (error) {
        const reason = deniedSignInMessage(error);
        if (reason) setDenied(reason);
        else toast.error(authErrorMessage(error));
        return;
      }

      const current = await fetchCurrentUser();
      if (current.status === 'unauthenticated') {
        toast.error(authErrorMessage(null));
        return;
      }
      if (current.status === 'ok') setUser(current.user);

      toast.success('Inicio de sesión exitoso');

      window.location.href = returnTo ?? (current.status === 'no-organization' ? '/onboarding' : '/dashboard');
    } catch (error) {
      if (error && typeof error === 'object' && 'digest' in error) {
        throw error;
      }

      console.error('Login error:', error);
      toast.error('Ocurrió un error inesperado. Por favor intente nuevamente.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className={cn('flex flex-col gap-6', className)} {...props}>
      {denied && (
        <p role="alert" className="border-destructive/50 text-destructive rounded-md border bg-background p-3 text-sm">
          {denied}
        </p>
      )}
      <Card>
        <CardHeader className="text-center">
          <CardTitle className="text-xl">Bienvenido</CardTitle>
          <CardDescription>
            {returnPath === OVERDUE_SALES_PATH
              ? 'Después de entrar verás tus ventas vencidas.'
              : returnPath === ACCOUNTS_RECEIVABLE_PATH
                ? 'Después de entrar verás tus cuentas por cobrar.'
                : 'Inicia sesión con tu cuenta de google'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(handleLoginWithEmailAndPassword)}>
              <div className="grid gap-6">
                <div className="flex flex-col gap-4">
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    disabled
                  >
                    {isLoadingGoogle ? (
                      <>
                        <Loader2Icon className="animate-spin" /> Cargando
                      </>
                    ) : (
                      <>
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          viewBox="0 0 24 24"
                        >
                          <path
                            d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"
                            fill="currentColor"
                          />
                        </svg>
                        Ingresar con Google
                      </>
                    )}
                  </Button>
                </div>
                <div className="after:border-border relative text-center text-sm after:absolute after:inset-0 after:top-1/2 after:z-0 after:flex after:items-center after:border-t">
                  <span className="bg-card text-muted-foreground relative z-10 px-2">
                    O continua con
                  </span>
                </div>
                <div className="grid gap-6">
                  <div className="grid gap-3">
                    <FormField
                      control={form.control}
                      name="email"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Correo electrónico</FormLabel>
                          <FormControl>
                            <Input
                              type="email"
                              placeholder="nombre@ejemplo.com"
                              {...field}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                  <div className="grid gap-3">
                    <FormField
                      control={form.control}
                      name="password"
                      render={({ field }) => (
                        <FormItem>
                          <div className="flex items-center">
                            <FormLabel>Contraseña</FormLabel>
                            <a
                              href="#"
                              className="ml-auto text-sm underline-offset-4 hover:underline"
                            >
                              ¿Olvidaste tu contraseña?
                            </a>
                          </div>
                          <div className="relative">
                            <FormControl>
                              <Input
                                type={showPassword ? 'text' : 'password'}
                                className="pr-10"
                                {...field}
                              />
                            </FormControl>
                            <button
                              type="button"
                              onClick={() => setShowPassword(!showPassword)}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                              aria-label={
                                showPassword
                                  ? 'Ocultar contraseña'
                                  : 'Mostrar contraseña'
                              }
                            >
                              {showPassword ? (
                                <IconEyeOff size={20} />
                              ) : (
                                <IconEye size={20} />
                              )}
                            </button>
                          </div>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                  <Button type="submit" className="w-full" disabled={isLoading}>
                    {isLoading ? (
                      <>
                        <Loader2Icon className="animate-spin" /> Cargando
                      </>
                    ) : (
                      'Iniciar sesión'
                    )}
                  </Button>
                </div>
                <div className="text-center text-sm">
                  ¿No tienes una cuenta?{' '}
                  <Link
                    href={invitationId ? `/auth/register?invitacion=${invitationId}` : '/auth/register'}
                    className="underline underline-offset-4"
                  >
                    Registrarse
                  </Link>
                </div>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>
      <div className="text-muted-foreground *:[a]:hover:text-primary text-center text-xs text-balance *:[a]:underline *:[a]:underline-offset-4">
        Al dar click en continuar, usted acepta los{' '}
        <a href="#">Términos y condiciones </a> y la{' '}
        <a href="#">Política de privacidad</a>.
      </div>
    </div>
  );
}
