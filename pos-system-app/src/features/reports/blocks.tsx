import { useState, type ReactNode } from 'react';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/ui/button';
import { radius, useColors, type Colors, type SeriesColor } from '@/ui/theme';

export type Tone = 'positive' | 'info' | 'warning' | 'negative' | 'neutral';

const SHOWN = 5;
const PAGE = 100;

const textOf = (tone: Tone | undefined, colors: Colors) =>
  tone === undefined
    ? colors.text
    : {
        positive: colors.successText,
        info: colors.blue,
        warning: colors.warningText,
        negative: colors.down,
        neutral: colors.textMuted,
      }[tone];

export const toneOfProfit = (value: number): Tone => (value < 0 ? 'negative' : 'positive');

export const Stats = ({ children }: { children: ReactNode }) => <View style={styles.stats}>{children}</View>;

interface StatProps {
  label: string;
  value: string;
  note?: string;
  tone?: Tone;
  wide?: boolean;
  lines?: number;
  link?: LinkProps;
}

export function Stat({ label, value, note, tone, wide = false, lines = 1, link }: StatProps) {
  const colors = useColors();
  return (
    <View
      accessibilityLabel={label}
      style={[styles.card, styles.stat, wide && styles.wide, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.small, { color: colors.textMuted }]}>{label}</Text>
      <Text adjustsFontSizeToFit minimumFontScale={0.7} numberOfLines={lines} style={[styles.figure, { color: textOf(tone, colors) }]}>
        {value}
      </Text>
      {note && <Text style={[styles.note, { color: colors.textMuted }]}>{note}</Text>}
      {link && <Link {...link} />}
    </View>
  );
}

interface LinkProps {
  label: string;
  onPress: () => void;
}

export function Link({ label, onPress }: LinkProps) {
  const colors = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={12} onPress={onPress} style={styles.link}>
      <Text style={[styles.linkText, { color: colors.successText }]}>{label}</Text>
    </Pressable>
  );
}

interface SectionProps {
  title: string;
  description?: string;
  aside?: string;
  children: ReactNode;
}

export function Section({ title, description, aside, children }: SectionProps) {
  const colors = useColors();
  return (
    <View
      accessibilityLabel={title}
      style={[styles.card, styles.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.heading}>
        <View style={styles.titles}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            {title}
          </Text>
          {aside && <Text style={[styles.aside, { color: colors.textMuted }]}>{aside}</Text>}
        </View>
        {description && <Text style={[styles.small, styles.paragraph, { color: colors.textMuted }]}>{description}</Text>}
      </View>
      {children}
    </View>
  );
}

export interface BarRow {
  key: string;
  label: string;
  size: number;
  value: string;
  note?: string;
  color?: SeriesColor;
}

export function Bars({ rows }: { rows: readonly BarRow[] }) {
  const colors = useColors();
  const largest = Math.max(...rows.map((row) => Math.abs(row.size)), 0);
  return (
    <View style={styles.bars}>
      {rows.map(({ key, label, size, value, note, color = 'blue' }) => (
        <View key={key} style={styles.bar}>
          <View style={styles.titles}>
            <Text numberOfLines={2} style={[styles.barLabel, { color: colors.text }]}>
              {label}
            </Text>
            <Text style={[styles.barValue, { color: size < 0 ? colors.down : colors.text }]}>{value}</Text>
          </View>
          <View style={[styles.track, { backgroundColor: colors.page }]}>
            <View
              style={[
                styles.fill,
                {
                  width: `${largest > 0 ? (Math.abs(size) / largest) * 100 : 0}%`,
                  backgroundColor: colors.series[size < 0 ? 'red' : color],
                },
              ]}
            />
          </View>
          {note && <Text style={[styles.note, { color: colors.textMuted }]}>{note}</Text>}
        </View>
      ))}
    </View>
  );
}

export interface ListRow {
  key: string;
  title: string;
  detail: string;
  value?: string;
  valueTone?: Tone;
  note?: string;
  badge?: { text: string; label: string; tone: Tone };
}

interface ReportListProps {
  rows: readonly ListRow[];
  seeAll?: (total: number) => string;
  ranked?: boolean;
}

export function ReportList({ rows, seeAll, ranked = true }: ReportListProps) {
  const [shown, setShown] = useState(SHOWN);
  const next = Math.min(rows.length, shown + PAGE);
  return (
    <View>
      {(seeAll ? rows.slice(0, shown) : rows).map((row, index) => (
        <Row key={row.key} row={row} position={ranked ? index + 1 : undefined} />
      ))}
      {seeAll && rows.length > SHOWN && (
        <View style={styles.more}>
          <Button
            title={shown >= rows.length ? 'Ver menos' : next === rows.length ? seeAll(rows.length) : `Ver ${PAGE} más`}
            variant="outline"
            onPress={() => setShown(shown >= rows.length ? SHOWN : shown + PAGE)}
          />
        </View>
      )}
    </View>
  );
}

function Row({ row, position }: { row: ListRow; position?: number | undefined }) {
  const colors = useColors();
  const podium = position !== undefined && position <= 3;
  return (
    <View style={[styles.row, { borderColor: colors.border }]}>
      {position !== undefined && (
        <View style={[styles.position, { backgroundColor: podium ? colors.warning : colors.page }]}>
          <Text style={[styles.positionText, { color: podium ? colors.warningText : colors.textMuted }]}>{position}</Text>
        </View>
      )}
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, { color: colors.text }]}>{row.title}</Text>
        <Text style={[styles.small, styles.paragraph, { color: colors.textMuted }]}>{row.detail}</Text>
        {row.badge && <Badge {...row.badge} />}
      </View>
      {row.value !== undefined && (
        <View style={styles.rowValue}>
          <Text style={[styles.amount, { color: textOf(row.valueTone, colors) }]}>{row.value}</Text>
          {row.note && <Text style={[styles.note, styles.right, { color: colors.textMuted }]}>{row.note}</Text>}
        </View>
      )}
    </View>
  );
}

function Badge({ text, label, tone }: NonNullable<ListRow['badge']>) {
  const colors = useColors();
  const look = {
    positive: { backgroundColor: colors.accentSoft, color: colors.successText },
    info: { backgroundColor: colors.page, color: colors.blue },
    warning: { backgroundColor: colors.warning, color: colors.warningText },
    negative: { backgroundColor: colors.destructive, color: colors.destructiveText },
    neutral: { backgroundColor: colors.page, color: colors.text },
  }[tone];
  return (
    <View style={[styles.badge, { backgroundColor: look.backgroundColor }]}>
      <Text accessibilityLabel={label} style={[styles.note, { color: look.color }]}>
        {text}
      </Text>
    </View>
  );
}

export interface LedgerRow {
  key: string;
  label: string;
  value: string;
  note?: string;
  tone?: Tone;
  strong?: boolean;
  indent?: boolean;
}

export function Ledger({ rows }: { rows: readonly LedgerRow[] }) {
  const colors = useColors();
  return (
    <View>
      {rows.map(({ key, label, value, note, tone, strong, indent }) => (
        <View key={key} style={[styles.entry, { borderColor: colors.border }]}>
          <Text
            style={[
              styles.entryLabel,
              indent && styles.indent,
              strong && styles.strong,
              { color: indent ? colors.textMuted : colors.text },
            ]}>
            {label}
          </Text>
          <View style={styles.entryValue}>
            <Text style={[styles.entryAmount, strong && styles.strong, { color: textOf(tone, colors) }]}>{value}</Text>
            {note && <Text style={[styles.note, styles.right, { color: colors.textMuted }]}>{note}</Text>}
          </View>
        </View>
      ))}
    </View>
  );
}

export function Footnote({ text }: { text: string }) {
  const colors = useColors();
  return (
    <View style={styles.footnote}>
      <SymbolView name={{ ios: 'info.circle', android: 'info' }} tintColor={colors.textMuted} size={16} />
      <Text style={[styles.small, styles.paragraph, styles.footnoteText, { color: colors.textMuted }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  link: { alignSelf: 'flex-start' },
  linkText: { fontSize: 13, fontWeight: '500' },
  entry: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 10, borderTopWidth: 1 },
  entryLabel: { flex: 1, fontSize: 14 },
  indent: { paddingLeft: 14 },
  strong: { fontSize: 15, fontWeight: '700' },
  entryValue: { alignItems: 'flex-end', gap: 2 },
  entryAmount: { fontSize: 14, fontVariant: ['tabular-nums'] },
  footnote: { flexDirection: 'row', gap: 8, paddingHorizontal: 14 },
  footnoteText: { flex: 1 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: { borderWidth: 1, borderRadius: radius.card, padding: 14 },
  stat: { flexGrow: 1, flexBasis: '45%', gap: 4 },
  wide: { flexBasis: '100%' },
  section: { gap: 12 },
  small: { fontSize: 13 },
  note: { fontSize: 12 },
  paragraph: { lineHeight: 20 },
  figure: { fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
  heading: { gap: 4 },
  titles: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  title: { flexShrink: 1, fontSize: 16, fontWeight: '600' },
  aside: { flexShrink: 1, fontSize: 13, textAlign: 'right' },
  bars: { gap: 14 },
  bar: { gap: 6 },
  barLabel: { flexShrink: 1, fontSize: 14 },
  barValue: { flexShrink: 0, fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  more: { marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: 1 },
  position: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  positionText: { fontSize: 12, fontWeight: '600' },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 15 },
  rowValue: { maxWidth: '45%', alignItems: 'flex-end', gap: 2 },
  right: { textAlign: 'right' },
  amount: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  badge: { alignSelf: 'flex-start', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2, marginTop: 2 },
});
