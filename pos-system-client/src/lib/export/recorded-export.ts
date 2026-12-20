export const EXPORT_NOT_RECORDED_MESSAGE =
  'No se pudo registrar la exportación en la Bitácora: el archivo no se generó';

export interface RecordResult {
  status: number;
  message: string;
}

export async function deliverAfterRecord(
  record: () => Promise<RecordResult>,
  deliver: () => Promise<void>
): Promise<void> {
  const recorded = await record();
  if (recorded.status !== 201) {
    throw new Error(recorded.message || EXPORT_NOT_RECORDED_MESSAGE);
  }
  await deliver();
}
