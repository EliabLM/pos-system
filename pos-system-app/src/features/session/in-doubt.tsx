import { useMutation } from '@tanstack/react-query';
import { Text } from 'react-native';

import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { useColors } from '@/ui/theme';

interface InDoubtProps {
  write: { isPending: boolean; retry: () => void; forget: () => void };
  review: string;
  reread: () => Promise<unknown>;
  onRetry?: () => void;
  onDiscarded: () => void;
  explained?: boolean;
}

export function InDoubt({ write, review, reread, onRetry, onDiscarded, explained = false }: InDoubtProps) {
  const colors = useColors();
  const discard = useMutation({
    mutationFn: reread,
    onSuccess: () => {
      write.forget();
      onDiscarded();
    },
  });

  function retry() {
    discard.reset();
    if (onRetry) onRetry();
    else write.retry();
  }

  return (
    <>
      {!explained && (
        <Text style={{ color: colors.textMuted }}>
          No sabemos si se guardó. Reintenta, o descártalo y revisa {review} antes de registrarlo otra vez.
        </Text>
      )}
      {discard.isError && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          No se pudo revisar {review}, así que todavía no se puede descartar. {failureOf(discard.error)}
        </Text>
      )}
      {!discard.isPending && <Button title="Reintentar" loading={write.isPending} onPress={retry} />}
      {!write.isPending && (
        <Button title="Descartar" variant="outline" loading={discard.isPending} onPress={() => discard.mutate()} />
      )}
    </>
  );
}
