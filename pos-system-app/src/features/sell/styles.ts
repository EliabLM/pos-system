import { StyleSheet } from 'react-native';

import { radius } from '@/ui/theme';

/** Styles shared by the pieces of the Vender tab. */
export const styles = StyleSheet.create({
  title: { fontSize: 20, fontWeight: '600' },
  subtitle: { fontSize: 17, fontWeight: '600' },
  list: { gap: 12 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  lineText: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: '500' },
  quantity: { minWidth: 28, textAlign: 'center', fontSize: 16, fontWeight: '600' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  step: { width: 40, height: 40, borderWidth: 1, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' },
  field: { gap: 8 },
  label: { fontSize: 14, fontWeight: '500' },
  input: { borderWidth: 1, borderRadius: radius.control, minHeight: 44, paddingHorizontal: 12, fontSize: 16 },
  result: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: radius.control, padding: 12, gap: 8 },
  add: { fontSize: 22, fontWeight: '600' },
  badge: { fontSize: 12, fontWeight: '500', borderRadius: radius.control, paddingHorizontal: 8, paddingVertical: 2 },
  disabled: { opacity: 0.5 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, paddingVertical: 10 },
  payment: { borderWidth: 1, borderRadius: radius.control, padding: 12, gap: 8 },
  error: { fontSize: 14 },
});
