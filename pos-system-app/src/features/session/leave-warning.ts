import { usePreventRemove } from 'expo-router';
import { useEffect, useId, useRef, useState } from 'react';
import { Alert } from 'react-native';

const unresolved = new Set<string>();

function warn(leave: () => void) {
  Alert.alert(
    'No sabemos si se guardó',
    'Si sales ahora no podrás reintentarlo. Revisa si quedó guardado antes de registrarlo otra vez.',
    [
      { text: 'Quedarme', style: 'cancel' },
      { text: 'Salir', style: 'destructive', onPress: leave },
    ],
  );
}

export function warnBeforeLeaving(leave: () => void): void {
  if (unresolved.size === 0) leave();
  else warn(leave);
}

export function useLeaveWarning(active: boolean): () => void {
  const id = useId();
  const [leaving, setLeaving] = useState(false);
  const allowed = useRef(false);

  useEffect(() => {
    if (!active) return;
    unresolved.add(id);
    return () => void unresolved.delete(id);
  }, [active, id]);

  usePreventRemove(active && !leaving, ({ repeat }) => {
    if (allowed.current) {
      repeat();
      return;
    }
    warn(() => {
      setLeaving(true);
      repeat();
    });
  });

  return () => {
    allowed.current = true;
    unresolved.delete(id);
  };
}
