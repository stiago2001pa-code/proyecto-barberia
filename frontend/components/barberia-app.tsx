"use client"

import { useCallback, useEffect, useState } from "react"
import { AlertCircle, CheckCircle2, LoaderCircle } from "lucide-react"
import { AdminPanel } from "@/components/admin-panel"
import { AuthDialog } from "@/components/auth-dialog"
import { BarberPanel } from "@/components/barber-panel"
import { ClientPanel } from "@/components/client-panel"
import { PublicHome } from "@/components/public-home"
import { SiteHeader } from "@/components/site-header"
import type {
  AuthResponse,
  Barbero,
  BarberoCreate,
  BarberoUpdate,
  Barberia,
  BarberiaCreate,
  Cita,
  CitaCreate,
  Cliente,
  EstadoCita,
  Horario,
  HorarioCreate,
  RolCatalogo,
  RolCreate,
  Servicio,
  ServicioCreate,
  UsuarioAuth,
  UsuarioCreate,
  UsuarioPerfil,
  UsuarioUpdate,
  VistaApp,
} from "@/lib/api"
import { api, ApiError } from "@/lib/api"
import { clearSession, readSession, saveSession } from "@/lib/session"

function userFromProfile(perfil: UsuarioPerfil): UsuarioAuth {
  return {
    id_usuario: perfil.id_usuario,
    nombre: perfil.nombre,
    correo: perfil.correo,
    telefono: perfil.telefono ?? "",
    rol: perfil.rol,
    id_rol: perfil.id_rol,
    id_cliente: perfil.id_cliente,
    id_barbero: perfil.id_barbero,
    id_barberia: perfil.id_barberia_barbero ?? perfil.id_barberia_administrada,
    created_at: perfil.created_at,
  }
}

export function BarberiaApp() {
  const [mode, setMode] = useState<VistaApp>("public")
  const [user, setUser] = useState<UsuarioAuth | null>(null)
  const [apiToken, setApiToken] = useState<string | null>(null)
  // Evita pintar la vista de visitante antes de haber leído la sesión guardada
  const [ready, setReady] = useState(false)
  const [loadingData, setLoadingData] = useState(true)
  const [authOpen, setAuthOpen] = useState(false)
  const [clientInitialSection, setClientInitialSection] = useState("overview")
  const [notice, setNotice] = useState<{ id: number; message: string; error: boolean } | null>(null)

  const [barberias, setBarberias] = useState<Barberia[]>([])
  const [barberos, setBarberos] = useState<Barbero[]>([])
  const [servicios, setServicios] = useState<Servicio[]>([])
  const [horarios, setHorarios] = useState<Horario[]>([])
  // Sube cada vez que se guarda algo, para que las tablas paginadas en el servidor se vuelvan a pedir
  const [dataVersion, setDataVersion] = useState(0)
  const [clientes, setClientes] = useState<Cliente[]>([])
  const [citas, setCitas] = useState<Cita[]>([])
  const [roles, setRoles] = useState<RolCatalogo[]>([])

  const notify = useCallback((message: string, error = false) => {
    setNotice({ id: Date.now(), message, error })
  }, [])

  const endSession = useCallback(() => {
    clearSession()
    setUser(null)
    setApiToken(null)
    setMode("public")
    setClientes([])
    setCitas([])
    setRoles([])
  }, [])

  const handleError = useCallback((error: unknown) => {
    if (error instanceof ApiError && error.status === 401) {
      endSession()
      notify("Tu sesión expiró. Inicia sesión nuevamente.", true)
      return
    }
    notify(error instanceof Error ? error.message : "Ocurrió un error inesperado.", true)
  }, [endSession, notify])

  const loadPublicData = useCallback(async () => {
    const [nuevasBarberias, nuevosBarberos, nuevosServicios, nuevosHorarios] = await Promise.all([
      api.barberias.list(),
      api.barberos.list(),
      api.servicios.list(),
      api.horarios.list(),
    ])
    setBarberias(nuevasBarberias)
    setBarberos(nuevosBarberos)
    setServicios(nuevosServicios)
    setHorarios(nuevosHorarios)
  }, [])

  // Cada rol solo pide la información que tiene permiso de ver
  const loadPrivateData = useCallback(async (token: string, current: UsuarioAuth) => {
    const isAdmin = current.rol === "Administrador"
    // Los usuarios ya no se descargan completos: el panel los pide por páginas
    const [nuevasCitas, nuevosClientes, nuevosRoles] = await Promise.all([
      api.citas.list(token),
      isAdmin || current.rol === "Barbero" ? api.clientes.list(token) : Promise.resolve(null),
      isAdmin ? api.roles.list(token) : Promise.resolve([]),
    ])
    setCitas(nuevasCitas)
    setClientes(nuevosClientes ?? (current.id_cliente ? [{
      id_cliente: current.id_cliente,
      id_usuario: current.id_usuario,
      fecha_registro: (current.created_at ?? new Date().toISOString()).slice(0, 10),
      nombre: current.nombre,
      correo: current.correo,
      telefono: current.telefono,
      estado: "Activo",
    }] : []))
    setRoles(nuevosRoles)
  }, [])

  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(null), 3800)
    return () => window.clearTimeout(timeout)
  }, [notice])

  // Restaurar la sesión desde localStorage al cargar o refrescar la página
  useEffect(() => {
    const session = readSession()
    if (session) {
      setUser(session.usuario)
      setApiToken(session.token)
      setMode(session.mode)
    }
    setReady(true)
    if (!session) return

    // Confirmar con el servidor que el token sigue siendo válido
    api.auth.perfil(session.token).then(({ usuario }) => {
      if (usuario.estado !== "Activo") {
        endSession()
        return
      }
      setUser(userFromProfile(usuario))
    }).catch((error) => {
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        endSession()
        notify("Tu sesión expiró. Inicia sesión nuevamente.", true)
      }
    })
  }, [endSession, notify])

  // Guardar la sesión (y la vista actual) cada vez que cambie
  useEffect(() => {
    if (ready && user && apiToken) saveSession({ usuario: user, token: apiToken, mode })
  }, [ready, user, apiToken, mode])

  // Datos públicos de la base de datos
  useEffect(() => {
    loadPublicData()
      .catch(() => notify("No fue posible conectar con el servidor. Recarga en unos segundos.", true))
      .finally(() => setLoadingData(false))
  }, [loadPublicData, notify])

  // Datos privados del usuario autenticado
  useEffect(() => {
    if (!apiToken || !user) return
    loadPrivateData(apiToken, user).catch(handleError)
  }, [apiToken, user, loadPrivateData, handleError])

  /** Envía un cambio al servidor y vuelve a leer los datos guardados. */
  async function run(action: (token: string) => Promise<unknown>, success: string) {
    if (!apiToken || !user) {
      setAuthOpen(true)
      notify("Debes iniciar sesión para continuar.", true)
      return false
    }
    try {
      await action(apiToken)
    } catch (error) {
      handleError(error)
      return false
    }
    notify(success)
    setDataVersion((version) => version + 1)
    Promise.all([loadPublicData(), loadPrivateData(apiToken, user)]).catch(handleError)
    return true
  }

  function handleModeChange(nextMode: VistaApp) {
    setAuthOpen(false)
    if (nextMode === "public") {
      setMode("public")
      return
    }

    if (!user) {
      setAuthOpen(true)
      notify("Debes iniciar sesión para acceder a este panel.", true)
      return
    }

    if (user.rol !== nextMode) {
      notify(`Acceso denegado: Tu cuenta tiene rol de ${user.rol} y no tiene permisos para el panel de ${nextMode}.`, true)
      return
    }

    setMode(nextMode)
    setClientInitialSection("overview")
  }

  function handleLogout() {
    endSession()
    notify("Has cerrado sesión exitosamente.")
  }

  function openBooking() {
    if (!user) {
      setAuthOpen(true)
      notify("Inicia sesión o crea una cuenta para reservar tu cita.")
      return
    }

    setMode(user.rol)
    if (user.rol === "Cliente") setClientInitialSection("booking")
    if (user.rol === "Administrador") notify("Como administrador puedes gestionar citas directamente en tu panel.")
    if (user.rol === "Barbero") notify("Como barbero puedes consultar tu agenda de citas asignadas.")
  }

  function startSession(response: AuthResponse, message: string) {
    setCitas([])
    setClientInitialSection("overview")
    setUser(response.usuario)
    setApiToken(response.token)
    setMode(response.usuario.rol)
    saveSession({ usuario: response.usuario, token: response.token, mode: response.usuario.rol })
    setAuthOpen(false)
    notify(message)
  }

  async function handleLogin(credentials: { correo: string; password: string }) {
    const response = await api.auth.login({
      correo: credentials.correo.toLowerCase().trim(),
      password: credentials.password,
    })
    startSession(response, `Bienvenido, ${response.usuario.nombre}. Acceso concedido como ${response.usuario.rol}.`)
  }

  async function handleRegister(details: { nombre: string; correo: string; telefono: string; password: string }) {
    const response = await api.auth.registro({
      nombre: details.nombre.trim(),
      correo: details.correo.toLowerCase().trim(),
      telefono: details.telefono.trim(),
      password: details.password,
    })
    startSession(response, `Bienvenido, ${response.usuario.nombre}. Tu cuenta ha sido creada exitosamente.`)
  }

  const createBarberia = (body: BarberiaCreate) =>
    run((token) => api.barberias.create(body, token), "La barbería se creó correctamente.")

  const updateBarberia = (id: number, changes: Partial<Barberia>) =>
    run((token) => api.barberias.update(id, changes, token), "La información de la sede se actualizó.")

  const deleteBarberia = (id: number) =>
    run((token) => api.barberias.delete(id, token), "La sede y sus elementos se eliminaron.")

  const createBarbero = (body: BarberoCreate) =>
    run((token) => api.barberos.create(body, token), "El perfil del barbero quedó asociado a su sede.")

  const updateBarbero = (id: number, changes: BarberoUpdate) =>
    run((token) => api.barberos.update(id, changes, token), "El perfil del barbero se actualizó.")

  const deleteBarbero = (id: number) =>
    run((token) => api.barberos.delete(id, token), "El perfil del barbero se eliminó.")

  const createServicio = (body: ServicioCreate) =>
    run((token) => api.servicios.create(body, token), "El servicio se agregó a la carta.")

  const createHorario = (body: HorarioCreate) =>
    run((token) => api.horarios.create(body, token), "El horario se agregó a la sede.")

  const createAppointment = (body: CitaCreate) =>
    run((token) => api.citas.create(body, token), "Cita agendada. Quedó pendiente de confirmación.")

  const createUsuario = (body: UsuarioCreate) =>
    run((token) => api.usuarios.create(body, token), "El usuario se creó correctamente.")

  async function updateUsuario(id: number, changes: UsuarioUpdate) {
    const ok = await run((token) => api.usuarios.update(id, changes, token), "La cuenta se actualizó.")
    if (ok && user?.id_usuario === id) {
      setUser({
        ...user,
        nombre: changes.nombre ?? user.nombre,
        correo: changes.correo?.toLowerCase() ?? user.correo,
        telefono: changes.telefono ?? user.telefono,
      })
    }
  }

  const deleteUsuario = (id: number) =>
    run((token) => api.usuarios.delete(id, token), "La cuenta se eliminó.")

  const createRole = (body: RolCreate) =>
    run((token) => api.roles.create(body, token), "El rol se agregó al catálogo.")

  const updateRole = (id: number, changes: Partial<RolCatalogo>) =>
    run((token) => api.roles.update(id, changes, token), "El rol se actualizó.")

  const deleteRole = (id: number) =>
    run((token) => api.roles.delete(id, token), "El rol se eliminó.")

  const updateAppointment = (id: number, status: EstadoCita) => {
    const messages: Record<EstadoCita, string> = {
      Pendiente: "La cita quedó pendiente.",
      Confirmada: "Cita confirmada.",
      Atendida: "Cita marcada como atendida.",
      Cancelada: "La cita se canceló.",
      "No asistio": "La cita se marcó como no asistida.",
    }
    return run((token) => api.citas.updateEstado(id, status, token), messages[status])
  }

  async function updateProfile(changes: { nombre: string; telefono: string }) {
    if (!user) return
    await updateUsuario(user.id_usuario, changes)
  }

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <LoaderCircle className="size-6 animate-spin text-primary" aria-label="Cargando" />
      </div>
    )
  }

  return (
    <div className="min-h-screen">
      <SiteHeader
        mode={mode}
        user={user}
        onModeChange={handleModeChange}
        onLogin={() => setAuthOpen(true)}
        onLogout={handleLogout}
        onHome={() => setMode("public")}
        onBook={openBooking}
      />

      {loadingData ? (
        <p role="status" className="flex items-center justify-center gap-2 px-4 py-2 text-xs text-muted-foreground">
          <LoaderCircle className="size-3.5 animate-spin text-primary" />
          Cargando información. El servidor puede tardar hasta un minuto en despertar.
        </p>
      ) : null}

      {mode === "public" ? (
        <PublicHome
          barberias={barberias}
          barberos={barberos}
          servicios={servicios}
          horarios={horarios}
          onBook={openBooking}
          onLogin={() => setAuthOpen(true)}
        />
      ) : null}

      {mode === "Cliente" && user?.rol === "Cliente" ? (
        <ClientPanel
          key={user.id_usuario}
          user={user}
          initialSection={clientInitialSection}
          barberias={barberias}
          barberos={barberos}
          servicios={servicios}
          horarios={horarios}
          citas={citas}
          clientes={clientes}
          onCreateAppointment={createAppointment}
          onUpdateProfile={updateProfile}
        />
      ) : null}

      {mode === "Barbero" && user?.rol === "Barbero" ? (
        <BarberPanel
          user={user}
          barberias={barberias}
          barberos={barberos}
          servicios={servicios}
          citas={citas}
          clientes={clientes}
          onUpdateBarber={updateBarbero}
          onUpdateAppointment={updateAppointment}
        />
      ) : null}

      {mode === "Administrador" && user?.rol === "Administrador" ? (
        <AdminPanel
          userId={user.id_usuario}
          userName={user.nombre}
          barberias={barberias}
          barberos={barberos}
          servicios={servicios}
          horarios={horarios}
          token={apiToken ?? ""}
          dataVersion={dataVersion}
          onLoadError={handleError}
          clientes={clientes}
          citas={citas}
          roles={roles}
          onCreateBarberia={createBarberia}
          onUpdateBarberia={updateBarberia}
          onDeleteBarberia={deleteBarberia}
          onCreateBarbero={createBarbero}
          onUpdateBarbero={updateBarbero}
          onDeleteBarbero={deleteBarbero}
          onCreateServicio={createServicio}
          onCreateHorario={createHorario}
          onCreateCita={createAppointment}
          onCreateUsuario={createUsuario}
          onUpdateUsuario={updateUsuario}
          onDeleteUsuario={deleteUsuario}
          onCreateRole={createRole}
          onUpdateRole={updateRole}
          onDeleteRole={deleteRole}
          onUpdateAppointment={updateAppointment}
        />
      ) : null}

      <AuthDialog
        open={authOpen}
        onOpenChange={setAuthOpen}
        onLogin={handleLogin}
        onRegister={handleRegister}
      />

      {notice ? (
        <div
          key={notice.id}
          role={notice.error ? "alert" : "status"}
          aria-live={notice.error ? "assertive" : "polite"}
          className="fixed right-4 bottom-4 z-50 flex max-w-sm items-start gap-3 rounded-xl border border-white/12 bg-popover px-4 py-3 text-sm text-foreground shadow-2xl shadow-black/40 sm:right-6 sm:bottom-6"
        >
          {notice.error ? <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" /> : <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />}
          <span>{notice.message}</span>
        </div>
      ) : null}
    </div>
  )
}
