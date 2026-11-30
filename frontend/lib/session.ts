import type { UsuarioAuth, VistaApp } from "@/lib/api"

const SESSION_KEY = "navaja_session"

export interface Session {
  usuario: UsuarioAuth
  token: string
  mode: VistaApp
}

export function readSession(): Session | null {
  try {
    const saved = localStorage.getItem(SESSION_KEY)
    if (!saved) return null
    const parsed = JSON.parse(saved)
    if (!parsed?.usuario?.rol || !parsed?.token) return null
    return { usuario: parsed.usuario, token: parsed.token, mode: parsed.mode || parsed.usuario.rol }
  } catch {
    return null
  }
}

export function saveSession(session: Session) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  } catch {
    // El navegador bloqueó el almacenamiento: la sesión dura solo mientras la pestaña esté abierta
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY)
  } catch {}
}
