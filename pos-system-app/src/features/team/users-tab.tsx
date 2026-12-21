import { ApiClientError } from '@pos/api-client';
import type { Member } from '@pos/dto-types';
import { router, Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { Notice } from '@/features/expenses/notice';
import { useKnownMe } from '@/features/session/app-session';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { initialsOf, lastAccessOf, ROLE_LABELS } from './format';
import { PendingInvitations } from './pending-invitations';
import { useInvitations } from './use-invitations';
import { PAGE_SIZE, useMembers, type MemberStatusFilter } from './use-members';

const STATUSES: { value: MemberStatusFilter; label: string }[] = [
  { value: 'active', label: 'Activos' },
  { value: 'inactive', label: 'Inactivos' },
  { value: 'all', label: 'Todos' },
];

export function UsersTab() {
  const colors = useColors();
  const myId = useKnownMe()?.user.id;
  const [status, setStatus] = useState<MemberStatusFilter>('active');
  const members = useMembers(status);
  const invitations = useInvitations();
  const items = members.data?.pages.flatMap((page) => page.data) ?? [];
  const failure = members.error instanceof ApiClientError ? members.error.message : OFFLINE_MESSAGE;
  const retry = () => void (members.isFetchNextPageError ? members.fetchNextPage() : members.refetch());

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <Stack.Screen options={{ headerRight: () => <InviteLink /> }} />
      <View style={styles.statuses}>
        {STATUSES.map(({ value, label }) => {
          const selected = status === value;
          return (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              onPress={() => setStatus(value)}
              style={[
                styles.chip,
                {
                  borderColor: selected ? colors.primary : colors.border,
                  backgroundColor: selected ? colors.accentSoft : colors.card,
                },
              ]}>
              <Text style={[styles.chipText, { color: selected ? colors.successText : colors.text }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      {members.isError && (
        <View style={styles.banner}>
          <Text accessibilityRole="alert" style={[styles.failure, { color: colors.destructive }]}>
            {failure}
          </Text>
          <Button title="Reintentar" loading={members.isFetching} onPress={retry} />
        </View>
      )}

      {(!members.isError || items.length > 0) && (
        <FlatList
          accessibilityLabel="Lista de usuarios"
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={({ item, index }) => (
            <MemberRow member={item} mine={item.id === myId} first={index === 0} last={index === items.length - 1} />
          )}
          contentContainerStyle={styles.list}
          ListHeaderComponent={<PendingInvitations />}
          initialNumToRender={PAGE_SIZE}
          onEndReachedThreshold={0.5}
          onEndReached={() => {
            if (members.hasNextPage && !members.isFetchingNextPage && !members.isError) void members.fetchNextPage();
          }}
          refreshing={members.isRefetching && !members.isFetchingNextPage}
          onRefresh={() => {
            void members.refetch();
            void invitations.refetch();
          }}
          ListEmptyComponent={
            members.isPending ? (
              <ActivityIndicator color={colors.primary} style={styles.loading} />
            ) : (
              <Text style={[styles.empty, { color: colors.textMuted }]}>No hay usuarios</Text>
            )
          }
          ListFooterComponent={
            members.isFetchingNextPage ? <ActivityIndicator color={colors.primary} style={styles.loading} /> : undefined
          }
        />
      )}
      <Notice />
    </View>
  );
}

function InviteLink() {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Invitar"
      onPress={() => router.push('/team/invite')}
      style={styles.invite}>
      <SymbolView name={{ ios: 'plus', android: 'add', web: 'add' }} tintColor={colors.successText} size={18} />
      <Text style={[styles.inviteText, { color: colors.successText }]}>Invitar</Text>
    </Pressable>
  );
}

function MemberRow({ member, mine, first, last }: { member: Member; mine: boolean; first: boolean; last: boolean }) {
  const colors = useColors();
  const inactive = member.status !== 'ACTIVE';
  const muted = { color: colors.textMuted };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={member.name}
      onPress={() => router.push({ pathname: '/team/[id]', params: { id: member.id } })}
      style={[
        styles.row,
        { backgroundColor: colors.card, borderColor: colors.border },
        first && styles.firstRow,
        last && styles.lastRow,
      ]}>
      <View style={[styles.avatar, { backgroundColor: colors.page, borderColor: colors.border }]}>
        <Text style={[styles.initials, { color: inactive ? colors.textMuted : colors.text }]}>
          {initialsOf(member.name)}
        </Text>
      </View>
      <View style={styles.details}>
        <View style={styles.nameLine}>
          <Text style={[styles.name, { color: inactive ? colors.textMuted : colors.text }]}>{member.name}</Text>
          {mine && <Text style={[styles.badge, { color: colors.text, backgroundColor: colors.page }]}>Tú</Text>}
        </View>
        <Text style={[styles.line, muted]}>{member.email}</Text>
        <Text
          style={[
            styles.badge,
            member.role === 'OWNER'
              ? { color: colors.successText, backgroundColor: colors.accentSoft }
              : { color: colors.successText, backgroundColor: colors.success },
          ]}>
          {ROLE_LABELS[member.role]}
        </Text>
        <Text style={[styles.small, muted]}>
          {`${member.store?.name ?? 'Sin tienda'} · ${lastAccessOf(member.lastLoginAt)}`}
        </Text>
        {!member.emailVerified && (
          <Text style={[styles.badge, { color: colors.warningText, backgroundColor: colors.warning }]}>
            Email sin verificar
          </Text>
        )}
        {inactive && <Text style={[styles.badge, { color: colors.text, backgroundColor: colors.page }]}>Inactivo</Text>}
      </View>
      <Text style={[styles.chevron, muted]}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  statuses: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 16, paddingBottom: 8 },
  chip: { minHeight: 40, justifyContent: 'center', borderWidth: 1, borderRadius: 20, paddingHorizontal: 14 },
  chipText: { fontSize: 14, fontWeight: '500' },
  invite: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingHorizontal: 4 },
  inviteText: { fontSize: 16 },
  banner: { paddingHorizontal: 16, paddingBottom: 8, gap: 8 },
  failure: { fontSize: 14 },
  list: { padding: 16, paddingTop: 4, flexGrow: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderTopWidth: 0, padding: 12 },
  firstRow: { borderTopWidth: 1, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  lastRow: { borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card },
  avatar: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  initials: { fontSize: 14, fontWeight: '600' },
  details: { flex: 1, minWidth: 0, gap: 2 },
  nameLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  name: { fontSize: 15, fontWeight: '500', flexShrink: 1 },
  line: { fontSize: 13 },
  small: { fontSize: 12 },
  badge: { alignSelf: 'flex-start', fontSize: 12, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  chevron: { fontSize: 22 },
  loading: { padding: 24 },
  empty: { textAlign: 'center', padding: 24, fontSize: 14 },
});
