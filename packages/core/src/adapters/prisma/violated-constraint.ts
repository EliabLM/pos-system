export const violatedConstraint = (meta: Record<string, unknown> | undefined): string => {
  const { driverAdapterError } = (meta ?? {}) as {
    driverAdapterError?: { cause?: { constraint?: { index?: string; fields?: string[] } } };
  };
  const constraint = driverAdapterError?.cause?.constraint;
  return constraint?.index ?? constraint?.fields?.join(',') ?? '';
};
