import { IconAlertTriangle } from '@tabler/icons-react';
import { Badge } from '@/components/ui/badge';

/** Amber mark of a cart line that asks for more than what is left (#232). */
export const StockLeftBadge = ({ left }: { left: number }) => (
  <Badge
    variant="outline"
    className="border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100"
  >
    <IconAlertTriangle aria-hidden="true" />
    {left === 1 ? 'Queda' : 'Quedan'} {left}
  </Badge>
);
