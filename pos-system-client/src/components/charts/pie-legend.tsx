export interface PieLegendItem {
  name: string;
  detail?: string;
  color: string;
}

export function PieLegend({ items }: { items: PieLegendItem[] }) {
  return (
    <ul className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm">
      {items.map((item) => (
        <li key={item.name} className="flex min-w-0 items-center gap-2">
          <span
            className="size-3 shrink-0 rounded-full"
            style={{ backgroundColor: item.color }}
            aria-hidden="true"
          />
          <span className="min-w-0 [overflow-wrap:anywhere]">{item.detail ? `${item.name}: ${item.detail}` : item.name}</span>
        </li>
      ))}
    </ul>
  );
}
