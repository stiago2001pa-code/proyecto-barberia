"use client"

import { useMemo, useState } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { FormSelect } from "@/components/form-controls"
import { StatusBadge } from "@/components/status-badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import type { Barbero, Barberia, Cita, Cliente, EstadoCita, Servicio } from "@/lib/api"
import { formatDateLong, formatTime, todayKey } from "@/lib/format"

interface AppointmentCalendarProps {
  citas: Cita[]
  clientes: Cliente[]
  barberos: Barbero[]
  servicios: Servicio[]
  barberias: Barberia[]
  onUpdateAppointment: (id: number, estado: EstadoCita) => void
}

const weekDays = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"]
const isOpen = (cita: Cita) => cita.estado === "Pendiente" || cita.estado === "Confirmada"

function dateKey(year: number, month: number, day: number) {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`
}

export function AppointmentCalendar({
  citas,
  clientes,
  barberos,
  servicios,
  barberias,
  onUpdateAppointment,
}: AppointmentCalendarProps) {
  const today = todayKey()
  const [selected, setSelected] = useState(today)
  const [month, setMonth] = useState(() => ({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) - 1 }))
  const [statusFilter, setStatusFilter] = useState("todas")
  const [barberFilter, setBarberFilter] = useState("todos")

  const clientById = useMemo(() => new Map(clientes.map((item) => [item.id_cliente, item])), [clientes])
  const barberById = new Map(barberos.map((item) => [item.id_barbero, item]))
  const serviceById = new Map(servicios.map((item) => [item.id_servicio, item]))
  const branchById = new Map(barberias.map((item) => [item.id_barberia, item]))

  const byDay = useMemo(() => {
    const days = new Map<string, Cita[]>()
    for (const cita of citas) {
      if (barberFilter !== "todos" && cita.id_barbero !== Number(barberFilter)) continue
      if (statusFilter === "poratender" ? !isOpen(cita) : statusFilter !== "todas" && cita.estado !== statusFilter) continue
      const list = days.get(cita.fecha)
      if (list) list.push(cita)
      else days.set(cita.fecha, [cita])
    }
    return days
  }, [citas, statusFilter, barberFilter])

  const daysInMonth = new Date(month.year, month.month + 1, 0).getDate()
  const leadingBlanks = (new Date(month.year, month.month, 1).getDay() + 6) % 7
  const monthKeys = Array.from({ length: daysInMonth }, (_, index) => dateKey(month.year, month.month, index + 1))
  const monthAppointments = monthKeys.flatMap((key) => byDay.get(key) ?? [])
  const monthTitle = new Intl.DateTimeFormat("es-CO", { month: "long", year: "numeric" }).format(new Date(month.year, month.month, 1))
  const dayAppointments = [...(byDay.get(selected) ?? [])].sort((a, b) => a.hora.localeCompare(b.hora))

  function moveMonth(offset: number) {
    const next = new Date(month.year, month.month + offset, 1)
    setMonth({ year: next.getFullYear(), month: next.getMonth() })
    setSelected(dateKey(next.getFullYear(), next.getMonth(), 1))
  }

  function goToToday() {
    setMonth({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) - 1 })
    setSelected(today)
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <FormSelect
          id="calendar-status"
          label="Estado de las citas"
          options={[
            { value: "todas", label: "Todas" },
            { value: "poratender", label: "Por atender (pendientes y confirmadas)" },
            { value: "Pendiente", label: "Pendientes" },
            { value: "Confirmada", label: "Confirmadas" },
            { value: "Atendida", label: "Atendidas" },
            { value: "Cancelada", label: "Canceladas" },
            { value: "No asistio", label: "No asistió" },
          ]}
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
        />
        <FormSelect
          id="calendar-barber"
          label="Barbero"
          options={[{ value: "todos", label: "Todos los barberos" }, ...barberos.map((item) => ({ value: String(item.id_barbero), label: item.barbero_nombre }))]}
          value={barberFilter}
          onChange={(event) => setBarberFilter(event.target.value)}
        />
      </div>

      <Card className="gap-0 border-white/8 bg-card/55">
        <CardContent className="p-3 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl first-letter:uppercase">{monthTitle}</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {monthAppointments.length.toLocaleString("es-CO")} citas en el mes · {monthAppointments.filter(isOpen).length.toLocaleString("es-CO")} por atender
              </p>
            </div>
            <div className="flex items-center gap-1">
              <Button size="icon" variant="outline" aria-label="Mes anterior" onClick={() => moveMonth(-1)}><ChevronLeft /></Button>
              <Button size="sm" variant="outline" onClick={goToToday}>Hoy</Button>
              <Button size="icon" variant="outline" aria-label="Mes siguiente" onClick={() => moveMonth(1)}><ChevronRight /></Button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {weekDays.map((day) => <span key={day} className="py-1 text-center text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">{day}</span>)}
            {Array.from({ length: leadingBlanks }, (_, index) => <span key={`blank-${index}`} aria-hidden="true" />)}
            {monthKeys.map((key, index) => {
              const list = byDay.get(key) ?? []
              const open = list.filter(isOpen).length
              const active = key === selected
              return (
                <button
                  key={key}
                  type="button"
                  data-date={key}
                  aria-pressed={active}
                  aria-label={`${formatDateLong(key)}: ${list.length} citas, ${open} por atender`}
                  onClick={() => setSelected(key)}
                  className={`flex min-h-16 min-w-0 flex-col items-start gap-1 rounded-lg border p-1.5 text-left transition-colors sm:min-h-24 sm:p-2 ${active ? "border-primary/70 bg-primary/10" : "border-white/8 bg-background/40 hover:border-white/25"}`}
                >
                  <span className={`flex size-6 items-center justify-center rounded-full text-xs tabular-nums ${key === today ? "bg-primary font-semibold text-primary-foreground" : "text-foreground"}`}>{index + 1}</span>
                  {list.length ? <span className="text-[10px] text-muted-foreground sm:text-xs">{list.length}<span className="hidden sm:inline"> citas</span></span> : null}
                  {open ? <span className="rounded-md bg-warning/15 px-1 text-[10px] font-medium text-warning sm:text-xs">{open}<span className="hidden lg:inline"> por atender</span></span> : null}
                </button>
              )
            })}
          </div>
        </CardContent>
      </Card>

      <Card className="gap-0 border-white/8 bg-card/55">
        <CardContent className="p-4 sm:p-5">
          <p className="text-[10px] font-semibold tracking-[0.18em] text-primary">AGENDA DEL DÍA</p>
          <h3 className="mt-2 font-display text-xl first-letter:uppercase">{formatDateLong(selected)} de {selected.slice(0, 4)}</h3>
          <p className="mt-1 text-xs text-muted-foreground">{dayAppointments.length} citas · {dayAppointments.filter(isOpen).length} por atender</p>

          {dayAppointments.length ? (
            <ul className="mt-4 flex flex-col gap-2">
              {dayAppointments.map((cita) => {
                const client = clientById.get(cita.id_cliente)
                const service = serviceById.get(cita.id_servicio)
                return (
                  <li key={cita.id_cita} className="flex flex-col gap-3 rounded-xl border border-white/8 bg-background/40 p-3 sm:flex-row sm:items-center">
                    <span className="w-16 shrink-0 font-display text-xl tabular-nums text-primary">{formatTime(cita.hora)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-foreground">{client?.nombre ?? "Cliente"} <span className="font-normal text-muted-foreground">{client?.telefono}</span></p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {service?.nombre ?? "Servicio"}{service ? ` (${service.duracion_minutos} min)` : ""} · {barberById.get(cita.id_barbero)?.barbero_nombre ?? "Sin asignar"} · {branchById.get(cita.id_barberia)?.nombre.replace("Navaja · ", "") ?? "Sede"}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {cita.creada_en ? `Reservada el ${cita.creada_en.slice(0, 10)} a las ${cita.creada_en.slice(11, 16)}` : null}
                        {cita.hora_llegada ? ` · Llegó a las ${formatTime(cita.hora_llegada)}` : null}
                        {cita.observaciones ? ` · ${cita.observaciones}` : null}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                      <StatusBadge status={cita.estado} />
                      {cita.estado === "Pendiente" ? <Button size="sm" variant="outline" onClick={() => onUpdateAppointment(cita.id_cita, "Confirmada")}>Confirmar</Button> : null}
                      {isOpen(cita) && cita.fecha <= today ? (
                        <>
                          <Button size="sm" variant="outline" onClick={() => onUpdateAppointment(cita.id_cita, "Atendida")}>Atendida</Button>
                          <Button size="sm" variant="ghost" onClick={() => onUpdateAppointment(cita.id_cita, "No asistio")}>No asistió</Button>
                        </>
                      ) : null}
                      {isOpen(cita) ? <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => onUpdateAppointment(cita.id_cita, "Cancelada")}>Cancelar</Button> : null}
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="mt-4 rounded-xl border border-dashed border-white/12 px-4 py-8 text-center text-sm text-muted-foreground">No hay citas para este día con los filtros elegidos.</p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
