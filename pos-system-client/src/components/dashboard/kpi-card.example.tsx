import { KpiCard } from './kpi-card';
import {
  IconCash,
  IconShoppingCart,
  IconUsers,
  IconTrendingUp,
  IconPackage,
} from '@tabler/icons-react';

export function KpiCardExamples() {
  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
      <KpiCard
        title="Ventas del Día"
        value={1250000}
        prefix="$"
        icon={<IconCash className="h-5 w-5" />}
        trend={{ value: 15.5, label: 'vs ayer' }}
      />

      <KpiCard
        title="Transacciones"
        value={45}
        icon={<IconShoppingCart className="h-5 w-5" />}
        trend={{ value: -8.2, label: 'vs semana pasada' }}
      />

      <KpiCard
        title="Clientes Nuevos"
        value={12}
        icon={<IconUsers className="h-5 w-5" />}
        trend={{ value: 0, label: 'vs mes anterior' }}
      />

      <KpiCard
        title="Productos Vendidos"
        value={237}
        icon={<IconPackage className="h-5 w-5" />}
      />

      <KpiCard
        title="Tasa de Conversión"
        value={68.5}
        suffix="%"
        icon={<IconTrendingUp className="h-5 w-5" />}
        trend={{ value: 3.2, label: 'vs ayer' }}
      />

      <KpiCard
        title="Estado del Sistema"
        value="Activo"
        icon={<IconCash className="h-5 w-5" />}
      />

      <KpiCard
        title="Cargando..."
        value={0}
        icon={<IconCash className="h-5 w-5" />}
        loading={true}
      />

      <KpiCard
        title="Inventario Total"
        value={9876543.21}
        prefix="$"
        icon={<IconPackage className="h-5 w-5" />}
        trend={{ value: 25.8, label: 'vs trimestre anterior' }}
        className="border-primary/20"
      />
    </div>
  );
}

