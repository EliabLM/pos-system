import type { ListRow, Tone } from '../blocks';
import { percent } from '../format';

const HEALTHY_MARGIN = 15;

const toneOf = (margin: number): Tone => (margin < 0 ? 'negative' : margin < HEALTHY_MARGIN ? 'warning' : 'positive');

export const marginBadge = (margin: number): NonNullable<ListRow['badge']> => ({
  text: percent(margin),
  label: `Margen ${percent(margin)}`,
  tone: toneOf(margin),
});
