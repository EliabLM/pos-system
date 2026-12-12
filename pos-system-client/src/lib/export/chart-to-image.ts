'use client';

export async function chartToImage(
  chartElement: HTMLElement,
  format: 'png' | 'jpeg' = 'png',
  quality: number = 0.95
): Promise<string> {
  try {
    const html2canvas = await import('html2canvas');

    if (!chartElement) {
      throw new Error('No se encontró el gráfico');
    }

    const canvas = await html2canvas.default(chartElement, {
      scale: 2,
      logging: false,
      useCORS: true,
      allowTaint: false,
      backgroundColor: null,
    });

    const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';
    const imageData = canvas.toDataURL(mimeType, quality);

    return imageData;
  } catch (error) {
    console.error('Error converting chart to image:', error);
    throw new Error(
      error instanceof Error
        ? `Error al convertir gráfico: ${error.message}`
        : 'Error desconocido al convertir gráfico'
    );
  }
}

export async function chartToImageById(
  chartId: string,
  format: 'png' | 'jpeg' = 'png',
  quality: number = 0.95
): Promise<string> {
  const chartElement = document.getElementById(chartId);

  if (!chartElement) {
    throw new Error(`No se encontró el gráfico "${chartId}"`);
  }

  return chartToImage(chartElement, format, quality);
}

export async function downloadChartAsImage(
  chartElement: HTMLElement,
  filename: string,
  format: 'png' | 'jpeg' = 'png',
  quality: number = 0.95
): Promise<void> {
  try {
    const imageData = await chartToImage(chartElement, format, quality);

    const link = document.createElement('a');
    link.href = imageData;
    link.download = `${filename}.${format}`;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } catch (error) {
    console.error('Error downloading chart as image:', error);
    throw new Error(
      error instanceof Error
        ? `Error al descargar gráfico: ${error.message}`
        : 'Error desconocido al descargar gráfico'
    );
  }
}

export async function downloadChartAsImageById(
  chartId: string,
  filename: string,
  format: 'png' | 'jpeg' = 'png',
  quality: number = 0.95
): Promise<void> {
  const chartElement = document.getElementById(chartId);

  if (!chartElement) {
    throw new Error(`No se encontró el gráfico "${chartId}"`);
  }

  return downloadChartAsImage(chartElement, filename, format, quality);
}

export async function convertMultipleCharts(
  chartIds: string[],
  format: 'png' | 'jpeg' = 'png',
  quality: number = 0.95
): Promise<string[]> {
  const imagePromises = chartIds.map((chartId) =>
    chartToImageById(chartId, format, quality)
  );

  try {
    return await Promise.all(imagePromises);
  } catch (error) {
    console.error('Error converting multiple charts:', error);
    throw new Error(
      error instanceof Error
        ? `Error al convertir gráficos: ${error.message}`
        : 'Error desconocido al convertir gráficos'
    );
  }
}

export function getChartDimensions(chartElement: HTMLElement): {
  width: number;
  height: number;
} {
  const rect = chartElement.getBoundingClientRect();
  return {
    width: rect.width,
    height: rect.height,
  };
}

export function isChartToImageSupported(): boolean {
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}
