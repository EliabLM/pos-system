import { ApiClientError, unwrap } from '@pos/api-client';
import { useMutation } from '@tanstack/react-query';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useEffect, useRef } from 'react';

import type { ReportDefinition, ReportQuery } from './report-definition';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const XLSX_UTI = 'org.openxmlformats.spreadsheetml.sheet';

type ExcelSource = Pick<ReportDefinition<unknown>, 'slug' | 'excel'>;

class SharingFailed extends Error {}

const fileNameIn = (response: Response) =>
  /filename="([\w.-]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1];

function save(name: string, bytes: ArrayBuffer): string {
  const folder = new Directory(Paths.cache, 'reportes');
  if (folder.exists) folder.delete();
  folder.create({ intermediates: true });
  const file = new File(folder, name);
  file.write(new Uint8Array(bytes));
  return file.uri;
}

async function shareExcel({ slug, excel }: ExcelSource, query: ReportQuery, signal: AbortSignal): Promise<void> {
  const answer = excel(query, signal);
  const bytes = await unwrap(answer);
  if (signal.aborted) return;
  const name = fileNameIn((await answer).response) ?? `${slug}.xlsx`;
  try {
    await Sharing.shareAsync(save(name, bytes), { mimeType: XLSX, UTI: XLSX_UTI, dialogTitle: 'Compartir el Excel' });
  } catch {
    throw new SharingFailed();
  }
}

function messageOf(error: Error): string {
  if (error instanceof SharingFailed) return 'No se pudo compartir el Excel. Inténtalo de nuevo.';
  if (error instanceof ApiClientError) return `No se pudo generar el Excel. ${error.message}`;
  return 'No se pudo generar el Excel. Revisa tu conexión e inténtalo de nuevo.';
}

export function useExcelExport(report: ExcelSource, query: ReportQuery) {
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const { mutate, reset, isPending, error } = useMutation({
    mutationFn: () => {
      const controller = new AbortController();
      running.current = controller;
      return shareExcel(report, query, controller.signal);
    },
  });

  return {
    start: () => mutate(),
    cancel: () => {
      running.current?.abort();
      reset();
    },
    exporting: isPending,
    failure: error && messageOf(error),
  };
}
