"use client"

import { useState } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"

// Muestra las listas grandes por páginas para que el navegador no se bloquee
export function usePagination<T>(items: T[], pageSize = 20) {
  const [requested, setPage] = useState(1)
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize))
  const page = Math.min(requested, totalPages)
  return {
    pageItems: items.slice((page - 1) * pageSize, page * pageSize),
    page,
    totalPages,
    total: items.length,
    setPage,
  }
}

export function Pager({
  page,
  totalPages,
  total,
  setPage,
}: {
  page: number
  totalPages: number
  total: number
  setPage: (page: number) => void
}) {
  if (totalPages <= 1) return null
  return (
    <div className="flex items-center justify-between gap-3 border-t border-white/8 px-4 py-3 text-xs text-muted-foreground">
      <span>{total.toLocaleString("es-CO")} registros</span>
      <div className="flex items-center gap-2">
        <Button type="button" size="icon" variant="ghost" aria-label="Página anterior" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft /></Button>
        <span className="tabular-nums">Página {page} de {totalPages}</span>
        <Button type="button" size="icon" variant="ghost" aria-label="Página siguiente" disabled={page >= totalPages} onClick={() => setPage(page + 1)}><ChevronRight /></Button>
      </div>
    </div>
  )
}

// Búsqueda sin distinguir mayúsculas ni tildes
export function normalizeText(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
}
