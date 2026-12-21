import type { Invitation } from '@pos/dto-types';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ReadFailure } from '@/features/customers/read-failure';
import { announce } from '@/features/expenses/notice';
import { failureOf } from '@/features/shift/failure';
import { radius, useColors } from '@/ui/theme';
import { expiryOf } from './format';
import { copyLink } from './invitation-link';
import { useInvitations, useRevokeInvitation } from './use-invitations';

export function PendingInvitations() {
  const colors = useColors();
  const invitations = useInvitations();
  const revoke = useRevokeInvitation();
  const items = invitations.data ?? [];

  if (items.length === 0 && !invitations.isError && !revoke.isError) return null;

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Invitaciones pendientes
        </Text>
        <Text style={[styles.small, { color: colors.textMuted }]}>{items.length}</Text>
      </View>
      {revoke.error && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failureOf(revoke.error)}
        </Text>
      )}
      {invitations.isError && <ReadFailure read={invitations} />}
      {items.map((invitation) => (
        <PendingInvitation
          key={invitation.id}
          invitation={invitation}
          busy={revoke.isPending}
          onRevoke={() => revoke.mutate(invitation.id, { onSuccess: () => announce('Invitación revocada') })}
        />
      ))}
    </View>
  );
}

function PendingInvitation({
  invitation,
  busy,
  onRevoke,
}: {
  invitation: Invitation;
  busy: boolean;
  onRevoke: () => void;
}) {
  const colors = useColors();
  const expiry = expiryOf(invitation.expiresAt);
  return (
    <View style={[styles.item, { borderTopColor: colors.border }]}>
      <Text style={[styles.email, { color: colors.text }]}>{invitation.email}</Text>
      <Text style={[styles.line, { color: colors.textMuted }]}>
        {invitation.store ? `${invitation.store.name} · ${expiry}` : expiry}
      </Text>
      <View style={styles.actions}>
        <Action
          label="Copiar enlace"
          accessibilityLabel={`Copiar el enlace de ${invitation.email}`}
          icon={{ ios: 'doc.on.doc', android: 'content_copy', web: 'content_copy' }}
          color={colors.text}
          onPress={() => void copyLink(invitation.url)}
        />
        <Action
          label="Revocar"
          accessibilityLabel={`Revocar la invitación de ${invitation.email}`}
          icon={{ ios: 'xmark', android: 'close', web: 'close' }}
          color={colors.destructive}
          disabled={busy}
          onPress={onRevoke}
        />
      </View>
    </View>
  );
}

function Action({
  label,
  accessibilityLabel,
  icon,
  color,
  disabled = false,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  icon: SymbolViewProps['name'];
  color: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.action, { borderColor: colors.border }, disabled && styles.disabled]}>
      <SymbolView name={icon} tintColor={color} size={16} />
      <Text style={[styles.actionText, { color }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 10, marginBottom: 12 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { flexShrink: 1, fontSize: 16, fontWeight: '600' },
  small: { fontSize: 13 },
  item: { borderTopWidth: 1, paddingTop: 10, gap: 4 },
  email: { fontSize: 15 },
  line: { fontSize: 13 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 4 },
  action: {
    flexGrow: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.control,
    paddingHorizontal: 12,
  },
  actionText: { fontSize: 14, fontWeight: '500' },
  disabled: { opacity: 0.45 },
});
