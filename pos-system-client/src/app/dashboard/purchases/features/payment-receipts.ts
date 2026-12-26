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

export interface ReceiptPhotoAttempt<F> {
  file: F
  key: string | null
}

export interface ReceiptPhotoSteps<F, R> {
  upload: (file: F) => Promise<string>
  link: (key: string) => Promise<R>
}

export async function sendReceiptPhoto<F, R>(
  photo: ReceiptPhotoAttempt<F>,
  steps: ReceiptPhotoSteps<F, R>,
  remember: (key: string) => void,
): Promise<R> {
  let key = photo.key
  if (key === null) {
    key = await steps.upload(photo.file)
    remember(key)
  }
  return steps.link(key)
}

export const guardOpenChange =
  (busy: boolean, onOpenChange: (open: boolean) => void) =>
  (open: boolean): void => {
    if (!open && busy) return
    onOpenChange(open)
  }

export type UploadingByPayment<T extends { id: string }> = Readonly<Record<string, readonly T[]>>

export const uploadingOf = <T extends { id: string }>(state: UploadingByPayment<T>, paymentId: string): readonly T[] =>
  state[paymentId] ?? []

export const withUploading = <T extends { id: string }>(
  state: UploadingByPayment<T>,
  paymentId: string,
  tile: T,
): UploadingByPayment<T> => ({ ...state, [paymentId]: [...uploadingOf(state, paymentId), tile] })

export const withoutUploading = <T extends { id: string }>(
  state: UploadingByPayment<T>,
  paymentId: string,
  tileId: string,
): UploadingByPayment<T> => ({ ...state, [paymentId]: uploadingOf(state, paymentId).filter((tile) => tile.id !== tileId) })

export interface ReceiptTarget {
  purchaseId: string
  paymentId: string
}

export interface ReceiptTargetSteps<F, T> {
  upload: (file: F) => Promise<string>
  link: (key: string, target: T) => Promise<unknown>
}

export async function sendReceiptPhotoToTargets<F, T>(
  photo: ReceiptPhotoAttempt<F>,
  targets: readonly T[],
  steps: ReceiptTargetSteps<F, T>,
  remember: (key: string) => void,
): Promise<void> {
  let key = photo.key
  if (key === null) {
    key = await steps.upload(photo.file)
    remember(key)
  }
  for (const target of targets) await steps.link(key, target)
}

export const newPaymentIds = (before: readonly { id: string }[], after: readonly { id: string }[]): string[] => {
  const known = new Set(before.map((payment) => payment.id))
  return after.filter((payment) => !known.has(payment.id)).map((payment) => payment.id)
}

export function splitByRoom<T>(files: readonly T[], count: number): { accepted: T[]; left: number } {
  const room = Math.max(0, MAX_RECEIPTS - count)
  return { accepted: files.slice(0, room), left: Math.max(0, files.length - room) }
}

export const receiptOverflowText = (left: number, subject = "un pago"): string =>
  `${left === 1 ? "1 foto no entró" : `${left} fotos no entraron`}: ${subject} lleva máximo ${MAX_RECEIPTS} fotos.`
