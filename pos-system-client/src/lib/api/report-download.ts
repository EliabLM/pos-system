import { api } from './client';
import { callApi } from './call';
import { exportFileName, REPORT_EXPORT_PATHS, toExportQuery, type ReportExportRecord, type ReportRangeQuery } from './reports';

export interface ReportFile {
  blob: Blob;
  fileName: string;
}

export async function fetchReportExcel(record: ReportExportRecord): Promise<ReportFile> {
  const request = api.GET(REPORT_EXPORT_PATHS[record.report], {
    params: { query: toExportQuery(record) as unknown as ReportRangeQuery },
    parseAs: 'blob',
  });
  const blob = (await callApi(request)) as unknown as Blob;
  const { response } = await request;
  return { blob, fileName: exportFileName(response.headers.get('content-disposition'), record.report) };
}

export function saveFile({ blob, fileName }: ReportFile): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
