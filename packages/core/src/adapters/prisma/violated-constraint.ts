/**
 * What a P2002 or P2003 error violated, as text: the index name
 * (`products_organization_id_sku_key`) or the columns. Prisma 7 reports it
 * inside the driver adapter error, no longer in `meta.target`/`field_name`.
 */
export const violatedConstraint = (meta: Record<string, unknown> | undefined): string => {
  const { driverAdapterError } = (meta ?? {}) as {
    driverAdapterError?: { cause?: { constraint?: { index?: string; fields?: string[] } } };
  };
  const constraint = driverAdapterError?.cause?.constraint;
  return constraint?.index ?? constraint?.fields?.join(',') ?? '';
};
