"use client"

import { useEffect, useRef, useState } from "react"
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

// Devuelve el valor solo cuando deja de cambiar durante "delay" ms (evita una consulta por tecla)
export function useDebouncedValue<T>(value: T, delay = 300) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timeout = window.setTimeout(() => setDebounced(value), delay)
    return () => window.clearTimeout(timeout)
  }, [value, delay])
  return debounced
}

// Pide datos a la API cada vez que cambia "key"; con key null no consulta.
// Mientras llega la respuesta nueva conserva la anterior para que la tabla no parpadee.
export function useRemoteData<T>(key: string | null, load: () => Promise<T>, onError: (error: unknown) => void) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(false)
  const loadRef = useRef(load)
  const errorRef = useRef(onError)
  useEffect(() => {
    loadRef.current = load
    errorRef.current = onError
  })
  useEffect(() => {
    if (key === null) return
    let cancelled = false
    setLoading(true)
    loadRef.current()
      .then((result) => { if (!cancelled) setData(result) })
      .catch((error) => { if (!cancelled) errorRef.current(error) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [key])
  return { data, loading }
}
