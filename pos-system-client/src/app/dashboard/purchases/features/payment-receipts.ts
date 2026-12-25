export const MAX_RECEIPTS = 3
export const MAX_RECEIPT_MB = 5
export const RECEIPT_ACCEPT = "image/jpeg,image/png,image/webp"
export const RECEIPT_HINT = `Opcional. Hasta ${MAX_RECEIPTS} fotos del recibo firmado o de la transferencia. JPG, PNG o WEBP, máximo ${MAX_RECEIPT_MB} MB cada una.`

const ACCEPTED = new Set(RECEIPT_ACCEPT.split(","))
const RULE = `Sube una foto JPG, PNG o WEBP de máximo ${MAX_RECEIPT_MB} MB.`

export interface ReceiptFile {
  name: string
  type: string
  size: number
}

export function receiptFileProblem(file: ReceiptFile): string | null {
  if (!ACCEPTED.has(file.type)) return `«${file.name}» no es una imagen. ${RULE}`
  if (file.size > MAX_RECEIPT_MB * 1024 * 1024) return `«${file.name}» pesa más de ${MAX_RECEIPT_MB} MB. ${RULE}`
  return null
}

export const canAddReceipt = (count: number): boolean => count < MAX_RECEIPTS

export const receiptCountLabel = (count: number): string => `${count} de ${MAX_RECEIPTS}`

export const failedUploadText = (failed: number): string =>
  failed === 1
    ? "El pago quedó guardado, pero 1 foto no subió."
    : `El pago quedó guardado, pero ${failed} fotos no subieron.`

export const receiptSrc = (url: string): string => new URL(url, "http://localhost").pathname
