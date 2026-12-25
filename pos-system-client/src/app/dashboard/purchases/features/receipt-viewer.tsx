"use client"

import { useRef, useState } from "react"
import Image from "next/image"
import { IconChevronLeft, IconChevronRight, IconMinus, IconPlus, IconTrash, IconX } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"

export interface ViewerPhoto {
  id: string
  src: string
}

interface ReceiptViewerProps {
  photos: ViewerPhoto[]
  index: number | null
  description: string
  onIndexChange: (index: number | null) => void
  onRemove: (photo: ViewerPhoto) => void
}

const MIN_ZOOM = 1
const MAX_ZOOM = 4
const STEP = 0.3

const clampZoom = (value: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 10) / 10))

export default function ReceiptViewer({ photos, index, description, onIndexChange, onRemove }: ReceiptViewerProps) {
  const open = index !== null && index < photos.length
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onIndexChange(null)}>
      {open && (
        <ViewerContent
          key={photos[index]?.id}
          photos={photos}
          index={index}
          description={description}
          onIndexChange={onIndexChange}
          onRemove={onRemove}
        />
      )}
    </Dialog>
  )
}

function ViewerContent({
  photos,
  index,
  description,
  onIndexChange,
  onRemove,
}: Omit<ReceiptViewerProps, "index"> & { index: number }) {
  const [zoom, setZoom] = useState(MIN_ZOOM)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const drag = useRef<{ x: number; y: number; from: { x: number; y: number } } | null>(null)
  const photo = photos[index]
  if (!photo) return null

  const zoomTo = (value: number) => {
    const next = clampZoom(value)
    setZoom(next)
    if (next === MIN_ZOOM) setOffset({ x: 0, y: 0 })
  }
  const go = (step: number) => onIndexChange((index + step + photos.length) % photos.length)

  return (
    <DialogContent
      showCloseButton={false}
      className="top-0 left-0 flex h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 bg-neutral-950/95 p-0 text-white shadow-none sm:max-w-none"
      onKeyDown={(event) => {
        if (event.key === "+" || event.key === "=") zoomTo(zoom + STEP)
        if (event.key === "-") zoomTo(zoom - STEP)
        if (event.key === "ArrowRight" && photos.length > 1) go(1)
        if (event.key === "ArrowLeft" && photos.length > 1) go(-1)
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="min-w-0">
          <DialogTitle className="text-sm font-semibold text-white">
            Soporte del pago · {index + 1} de {photos.length}
          </DialogTitle>
          <DialogDescription className="text-xs text-white/75">{description}</DialogDescription>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="bg-white text-neutral-900 hover:bg-white/90 hover:text-neutral-900"
            onClick={() => zoomTo(zoom - STEP)}
            disabled={zoom <= MIN_ZOOM}
            aria-label="Alejar"
          >
            <IconMinus className="h-4 w-4" />
          </Button>
          <span className="w-12 text-center text-xs tabular-nums" aria-live="polite">
            {Math.round(zoom * 100)} %
          </span>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="bg-white text-neutral-900 hover:bg-white/90 hover:text-neutral-900"
            onClick={() => zoomTo(zoom + STEP)}
            disabled={zoom >= MAX_ZOOM}
            aria-label="Acercar"
          >
            <IconPlus className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            className="bg-white text-destructive hover:bg-white/90 hover:text-destructive"
            onClick={() => onRemove(photo)}
          >
            <IconTrash className="h-4 w-4" />
            Quitar foto
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="bg-white text-neutral-900 hover:bg-white/90 hover:text-neutral-900"
            onClick={() => onIndexChange(null)}
            aria-label="Cerrar el visor"
          >
            <IconX className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <div
        className="relative min-h-0 flex-1 touch-none overflow-hidden select-none"
        onWheel={(event) => zoomTo(zoom + (event.deltaY < 0 ? STEP : -STEP))}
        onPointerDown={(event) => {
          if (zoom === MIN_ZOOM) return
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { x: event.clientX, y: event.clientY, from: offset }
        }}
        onPointerMove={(event) => {
          const start = drag.current
          if (!start) return
          setOffset({ x: start.from.x + event.clientX - start.x, y: start.from.y + event.clientY - start.y })
        }}
        onPointerUp={() => {
          drag.current = null
        }}
      >
        <div
          className="absolute inset-4 sm:inset-x-20 sm:inset-y-6"
          style={{
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
            cursor: zoom > MIN_ZOOM ? "grab" : "default",
          }}
        >
          <Image src={photo.src} alt={`Soporte de pago, foto ${index + 1}`} fill unoptimized sizes="100vw" className="object-contain" draggable={false} />
        </div>
        {photos.length > 1 && (
          <>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="absolute top-1/2 left-3 h-11 w-11 -translate-y-1/2 rounded-full bg-white text-neutral-900 hover:bg-white/90 hover:text-neutral-900 sm:left-6"
              onClick={() => go(-1)}
              aria-label="Foto anterior"
            >
              <IconChevronLeft className="h-5 w-5" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="absolute top-1/2 right-3 h-11 w-11 -translate-y-1/2 rounded-full bg-white text-neutral-900 hover:bg-white/90 hover:text-neutral-900 sm:right-6"
              onClick={() => go(1)}
              aria-label="Foto siguiente"
            >
              <IconChevronRight className="h-5 w-5" />
            </Button>
          </>
        )}
      </div>
      <p className="px-4 py-3 text-center text-xs text-white/75">
        Rueda del ratón o + y − para acercar. Arrastra para moverte.
      </p>
    </DialogContent>
  )
}
