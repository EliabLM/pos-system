import type { Me } from '@pos/dto-types';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { signOut, useKnownMe } from '@/features/session/app-session';
import { warnBeforeLeaving } from '@/features/session/leave-warning';
import { Button } from '@/ui/button';
import { IconTile } from '@/ui/icon-tile';
import { Card, Screen } from '@/ui/screen';
import { useColors } from '@/ui/theme';
import { BUSINESS_SECTIONS, sectionsFor, type MoreSection } from './sections';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join('');

const ROLES: Record<Me['role'], string> = { OWNER: 'Propietario', ADMIN: 'Administrador' };

export function MoreScreen() {
  const me = useKnownMe() ?? undefined;
  return (
    <Screen>
      <ProfileCard me={me} />
      <BusinessSections sections={BUSINESS_SECTIONS} role={me?.role} />
      <SignOut />
    </Screen>
  );
}

function SignOut() {
  const [leaving, setLeaving] = useState(false);
  return (
    <Button
      title="Cerrar sesión"
      variant="outline"
      loading={leaving}
      onPress={() =>
        warnBeforeLeaving(() => {
          setLeaving(true);
          void signOut();
        })
      }
    />
  );
}

export function ProfileCard({ me }: { me: Me | undefined }) {
  const colors = useColors();
  return (
    <Card>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={me ? `Mi perfil, ${me.user.name}, ${ROLES[me.role]}` : 'Mi perfil'}
        onPress={() => router.push('/profile')}
        style={styles.row}>
        <View style={[styles.avatar, { backgroundColor: colors.page }]}>
          <Text style={[styles.initials, { color: colors.text }]}>{me ? initials(me.user.name) : ''}</Text>
        </View>
        <View style={styles.text}>
          <Text style={[styles.title, { color: colors.text }]}>{me?.user.name ?? 'Mi perfil'}</Text>
          <Text style={{ color: colors.textMuted }}>{me ? `${ROLES[me.role]} · ` : ''}Mi perfil y asistentes</Text>
        </View>
        <Text style={[styles.chevron, { color: colors.textMuted }]}>›</Text>
      </Pressable>
    </Card>
  );
}

export function BusinessSections({ sections, role }: { sections: readonly MoreSection[]; role: Me['role'] | undefined }) {
  const colors = useColors();
  const tints = { plain: colors.text, accent: colors.successText, destructive: colors.destructive };
  const visible = sectionsFor(sections, role);
  if (visible.length === 0) return null;
  return (
    <View style={styles.group}>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.textMuted }]}>
        {role === 'ADMIN' ? 'Tu tienda' : 'Tu negocio'}
      </Text>
      <Card>
        {visible.map((section, index) => (
          <Pressable
            key={section.key}
            accessibilityRole="button"
            accessibilityLabel={section.description ? `${section.title}, ${section.description}` : section.title}
            onPress={() => router.push(section.href)}
            style={[styles.row, index > 0 && { borderTopWidth: 1, borderTopColor: colors.border }]}>
            <IconTile
              name={section.icon}
              color={tints[section.tone ?? 'plain']}
              background={section.tone === 'accent' ? colors.accentSoft : colors.page}
            />
            <View style={styles.text}>
              <Text style={[styles.title, { color: colors.text }]}>{section.title}</Text>
              {section.description && <Text style={{ color: colors.textMuted }}>{section.description}</Text>}
            </View>
            <Text style={[styles.chevron, { color: colors.textMuted }]}>›</Text>
          </Pressable>
        ))}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  heading: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase' },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 16, fontWeight: '500' },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  initials: { fontSize: 16, fontWeight: '600' },
  chevron: { fontSize: 24 },
});
