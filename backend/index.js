require("dotenv").config();
const express = require("express");
const { pool, crearTablas } = require("./db");

const authService = require("./services/authService");
const rolesService = require("./services/rolesService");
const usuariosService = require("./services/usuariosService");
const barberiasService = require("./services/barberiasService");
const clientesService = require("./services/clientesService");
const barberosService = require("./services/barberosService");
const citasService = require("./services/citasService");
const { responderError, leerPaginacion } = require("./utils");
const { verificarToken, autorizarRoles } = require("./middlewares/authMiddleware");

const app = express();
const PORT = process.env.PORT || 3000;

app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, Authorization");
  if (req.method === "OPTIONS") {
    return res.sendStatus(200);
  }
  next();
});

app.use(express.json());

// Helper para endpoints que todavía no tienen capa de servicio separada
async function listar(res, sql) {
  try {
    const { rows } = await pool.query(sql);
    res.json(rows);
  } catch (error) {
    responderError(res, error);
  }
}

async function crear(res, sql, valores) {
  try {
    const { rows } = await pool.query(sql, valores);
    res.status(201).json(rows[0]);
  } catch (error) {
    responderError(res, error);
  }
}

app.get("/", (_req, res) => {
  res.json({ mensaje: "API de Barbería funcionando correctamente" });
});

// ==========================================
// 0. AUTENTICACIÓN
// ==========================================
app.post("/auth/registro", async (req, res) => {
  try {
    const data = await authService.registro(req.body);
    res.status(201).json(data);
  } catch (error) {
    responderError(res, error);
  }
});

app.post("/auth/login", async (req, res) => {
  try {
    const { correo, password } = req.body;
    const data = await authService.login(correo, password);
    res.json(data);
  } catch (error) {
    responderError(res, error);
  }
});

app.get("/auth/perfil", verificarToken, async (req, res) => {
  try {
    const perfil = await authService.obtenerPerfil(req.usuario.id_usuario);
    if (!perfil) {
      return res.status(404).json({ error: "Usuario no encontrado" });
    }
    res.json({ usuario: perfil });
  } catch (error) {
    responderError(res, error);
  }
});

// ==========================================
// 1. ROLES
// ==========================================
app.get("/roles", async (_req, res) => {
  try {
    const roles = await rolesService.obtenerTodos();
    res.json(roles);
  } catch (error) {
    responderError(res, error);
  }
});

app.get("/roles/:id", async (req, res) => {
  try {
    const rol = await rolesService.obtenerPorId(req.params.id);
    if (!rol) return res.status(404).json({ mensaje: "Rol no encontrado" });
    res.json(rol);
  } catch (error) {
    responderError(res, error);
  }
});

app.post("/roles", verificarToken, autorizarRoles("Administrador"), async (req, res) => {
  try {
    const nuevoRol = await rolesService.crear(req.body);
    res.status(201).json(nuevoRol);
  } catch (error) {
    responderError(res, error);
  }
});

app.put("/roles/:id", verificarToken, autorizarRoles("Administrador"), async (req, res) => {
  try {
    const rolActualizado = await rolesService.actualizar(req.params.id, req.body);
    if (!rolActualizado) return res.status(404).json({ mensaje: "Rol no encontrado" });
    res.json(rolActualizado);
  } catch (error) {
    responderError(res, error);
  }
});

app.delete("/roles/:id", verificarToken, autorizarRoles("Administrador"), async (req, res) => {
  try {
    const rolEliminado = await rolesService.eliminar(req.params.id);
    if (!rolEliminado) return res.status(404).json({ mensaje: "Rol no encontrado" });
    res.json({ mensaje: "Rol eliminado con éxito", rol: rolEliminado });
  } catch (error) {
    responderError(res, error);
  }
});

// ==========================================
// 2. USUARIOS
// ==========================================
// Con ?pagina= responde { datos, total, pagina, limite, totalPaginas }; sin ella, la lista completa
app.get("/usuarios", verificarToken, autorizarRoles("Administrador"), async (req, res) => {
  try {
    const paginacion = leerPaginacion(req.query);
    if (paginacion) return res.json(await usuariosService.obtenerPagina(paginacion, req.query));
    const usuarios = await usuariosService.obtenerTodos();
    res.json(usuarios);
  } catch (error) {
    responderError(res, error);
  }
});

app.get("/usuarios/resumen", verificarToken, autorizarRoles("Administrador"), async (_req, res) => {
  try {
    res.json(await usuariosService.resumen());
  } catch (error) {
    responderError(res, error);
  }
});

app.get("/usuarios/:id", verificarToken, async (req, res) => {
  try {
    // Un usuario solo puede verse a sí mismo salvo que sea Administrador
    if (req.usuario.rol !== "Administrador" && req.usuario.id_usuario !== parseInt(req.params.id)) {
      return res.status(403).json({ error: "No tienes permiso para ver este usuario" });
    }
    const usuario = await usuariosService.obtenerPorId(req.params.id);
    if (!usuario) return res.status(404).json({ mensaje: "Usuario no encontrado" });
    res.json(usuario);
  } catch (error) {
    responderError(res, error);
  }
});

app.post("/usuarios", verificarToken, autorizarRoles("Administrador"), async (req, res) => {
  try {
    const nuevoUsuario = await usuariosService.crear(req.body);
    res.status(201).json(nuevoUsuario);
  } catch (error) {
    responderError(res, error);
  }
});

app.put("/usuarios/:id", verificarToken, async (req, res) => {
  try {
    // Un usuario solo puede modificarse a sí mismo salvo que sea Administrador
    if (req.usuario.rol !== "Administrador" && req.usuario.id_usuario !== parseInt(req.params.id)) {
      return res.status(403).json({ error: "No tienes permiso para modificar este usuario" });
    }
    let cambios = req.body;
    if (req.usuario.rol !== "Administrador") {
      const { nombre, telefono, password } = req.body;
      cambios = { nombre, telefono, password };
    } else if (req.usuario.id_usuario === parseInt(req.params.id)) {
      cambios = { ...req.body, id_rol: undefined, estado: undefined };
    }
    const usuarioActualizado = await usuariosService.actualizar(req.params.id, cambios);
    if (!usuarioActualizado) return res.status(404).json({ mensaje: "Usuario no encontrado" });
    res.json(usuarioActualizado);
  } catch (error) {
    responderError(res, error);
  }
});

app.delete("/usuarios/:id", verificarToken, autorizarRoles("Administrador"), async (req, res) => {
  try {
    if (req.usuario.id_usuario === parseInt(req.params.id)) {
      return res.status(409).json({ error: "No puedes eliminar tu propia cuenta" });
    }
    const usuarioEliminado = await usuariosService.eliminar(req.params.id);
    if (!usuarioEliminado) return res.status(404).json({ mensaje: "Usuario no encontrado" });
    res.json({ mensaje: "Usuario eliminado con éxito", usuario: usuarioEliminado });
  } catch (error) {
    responderError(res, error);
  }
});

// ==========================================
// 3. BARBERÍAS
// ==========================================
app.get("/barberias", async (_req, res) => {
  try {
    const barberias = await barberiasService.obtenerTodos();
    res.json(barberias);
  } catch (error) {
    responderError(res, error);
  }
});

app.get("/barberias/:id", async (req, res) => {
  try {
    const barberia = await barberiasService.obtenerPorId(req.params.id);
    if (!barberia) return res.status(404).json({ mensaje: "Barbería no encontrada" });
    res.json(barberia);
  } catch (error) {
    responderError(res, error);
  }
});

app.post("/barberias", verificarToken, autorizarRoles("Administrador"), async (req, res) => {
  try {
    const nuevaBarberia = await barberiasService.crear(req.body);
    res.status(201).json(nuevaBarberia);
  } catch (error) {
    responderError(res, error);
  }
});

app.put("/barberias/:id", verificarToken, autorizarRoles("Administrador"), async (req, res) => {
  try {
    const barberiaActualizada = await barberiasService.actualizar(req.params.id, req.body);
    if (!barberiaActualizada) return res.status(404).json({ mensaje: "Barbería no encontrada" });
    res.json(barberiaActualizada);
  } catch (error) {
    responderError(res, error);
  }
});

app.delete("/barberias/:id", verificarToken, autorizarRoles("Administrador"), async (req, res) => {
  try {
    const barberiaEliminada = await barberiasService.eliminar(req.params.id);
    if (!barberiaEliminada) return res.status(404).json({ mensaje: "Barbería no encontrada" });
    res.json({ mensaje: "Barbería eliminada con éxito", barberia: barberiaEliminada });
  } catch (error) {
    responderError(res, error);
  }
});

// ==========================================
// 4. CLIENTES
// ==========================================
app.get("/clientes", verificarToken, autorizarRoles("Administrador", "Barbero"), async (req, res) => {
  try {
    const paginacion = leerPaginacion(req.query);
    if (paginacion) return res.json(await clientesService.obtenerPagina(paginacion, req.query));
    const clientes = await clientesService.obtenerTodos();
    res.json(clientes);
  } catch (error) {
    responderError(res, error);
  }
});

app.get("/clientes/:id", verificarToken, autorizarRoles("Administrador", "Barbero"), async (req, res) => {
  try {
    const cliente = await clientesService.obtenerPorId(req.params.id);
    if (!cliente) return res.status(404).json({ mensaje: "Cliente no encontrado" });
    res.json(cliente);
  } catch (error) {
    responderError(res, error);
  }
});

app.post("/clientes", verificarToken, autorizarRoles("Administrador"), async (req, res) => {
  try {
    const nuevoCliente = await clientesService.crear(req.body);
    res.status(201).json(nuevoCliente);
  } catch (error) {
    responderError(res, error);
  }
});

app.put("/clientes/:id", verificarToken, autorizarRoles("Administrador"), async (req, res) => {
  try {
    const clienteActualizado = await clientesService.actualizar(req.params.id, req.body);
    if (!clienteActualizado) return res.status(404).json({ mensaje: "Cliente no encontrado" });
    res.json(clienteActualizado);
  } catch (error) {
    responderError(res, error);
  }
});

app.delete("/clientes/:id", verificarToken, autorizarRoles("Administrador"), async (req, res) => {
  try {
    const clienteEliminado = await clientesService.eliminar(req.params.id);
    if (!clienteEliminado) return res.status(404).json({ mensaje: "Cliente no encontrado" });
    res.json({ mensaje: "Cliente eliminado con éxito", cliente: clienteEliminado });
  } catch (error) {
    responderError(res, error);
  }
});

// ==========================================
// 5. BARBEROS
// ==========================================
app.get("/barberos", async (_req, res) => {
  try {
    const barberos = await barberosService.obtenerTodos();
    res.json(barberos);
  } catch (error) {
    responderError(res, error);
  }
});

app.get("/barberos/:id", async (req, res) => {
  try {
    const barbero = await barberosService.obtenerPorId(req.params.id);
    if (!barbero) return res.status(404).json({ mensaje: "Barbero no encontrado" });
    res.json(barbero);
  } catch (error) {
    responderError(res, error);
  }
});

app.post("/barberos", verificarToken, autorizarRoles("Administrador"), async (req, res) => {
  try {
    const nuevoBarbero = await barberosService.crear(req.body);
    res.status(201).json(nuevoBarbero);
  } catch (error) {
    responderError(res, error);
  }
});

app.put("/barberos/:id", verificarToken, autorizarRoles("Administrador", "Barbero"), async (req, res) => {
  try {
    let cambios = req.body;
    if (req.usuario.rol === "Barbero") {
      const actual = await barberosService.obtenerPorId(req.params.id);
      if (actual && actual.id_usuario !== req.usuario.id_usuario) {
        return res.status(403).json({ error: "Solo puedes modificar tu propio perfil" });
      }
      const { especialidad, estado } = req.body;
      cambios = { especialidad, estado };
    }
    const barberoActualizado = await barberosService.actualizar(req.params.id, cambios);
    if (!barberoActualizado) return res.status(404).json({ mensaje: "Barbero no encontrado" });
    res.json(barberoActualizado);
  } catch (error) {
    responderError(res, error);
  }
});

app.delete("/barberos/:id", verificarToken, autorizarRoles("Administrador"), async (req, res) => {
  try {
    const barberoEliminado = await barberosService.eliminar(req.params.id);
    if (!barberoEliminado) return res.status(404).json({ mensaje: "Barbero no encontrado" });
    res.json({ mensaje: "Barbero eliminado con éxito", barbero: barberoEliminado });
  } catch (error) {
    responderError(res, error);
  }
});

// ==========================================
// 6. SERVICIOS DE BARBERÍA
// ==========================================
app.get("/servicios", (_req, res) => listar(res, "SELECT * FROM servicios ORDER BY id_servicio"));

app.post("/servicios", verificarToken, autorizarRoles("Administrador"), (req, res) => {
  const { id_barberia, nombre, descripcion, precio, duracion_minutos } = req.body;
  return crear(
    res,
    `INSERT INTO servicios (id_barberia, nombre, descripcion, precio, duracion_minutos)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [id_barberia, nombre, descripcion, precio, duracion_minutos]
  );
});

// ==========================================
// 7. HORARIOS
// ==========================================
app.get("/horarios", (_req, res) => listar(res, "SELECT * FROM horarios ORDER BY id_horario"));

app.post("/horarios", verificarToken, autorizarRoles("Administrador"), async (req, res) => {
  const { id_barberia, dia_semana, hora_apertura, hora_cierre } = req.body;
  if (hora_apertura >= hora_cierre) {
    return res.status(400).json({ error: "La hora de cierre debe ser posterior a la de apertura" });
  }
  try {
    const repetido = await pool.query(
      "SELECT 1 FROM horarios WHERE id_barberia = $1 AND dia_semana = $2",
      [id_barberia, dia_semana]
    );
    if (repetido.rowCount > 0) {
      return res.status(409).json({ error: "Esa sede ya tiene un horario para ese día" });
    }
  } catch (error) {
    return responderError(res, error);
  }
  return crear(
    res,
    `INSERT INTO horarios (id_barberia, dia_semana, hora_apertura, hora_cierre)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [id_barberia, dia_semana, hora_apertura, hora_cierre]
  );
});

// ==========================================
// 8. CITAS
// ==========================================
app.get("/citas", verificarToken, async (req, res) => {
  try {
    res.json(await citasService.listar(req.usuario));
  } catch (error) {
    responderError(res, error);
  }
});

app.post("/citas", verificarToken, autorizarRoles("Administrador", "Cliente"), async (req, res) => {
  try {
    res.status(201).json(await citasService.crear(req.usuario, req.body));
  } catch (error) {
    responderError(res, error);
  }
});

app.put("/citas/:id", verificarToken, autorizarRoles("Administrador", "Barbero"), async (req, res) => {
  try {
    res.json(await citasService.cambiarEstado(req.usuario, req.params.id, req.body.estado));
  } catch (error) {
    responderError(res, error);
  }
});

async function iniciar() {
  await crearTablas();
  app.listen(PORT, () => {
    console.log(`Servidor en http://localhost:${PORT}`);
  });
}

iniciar().catch((error) => {
  console.error("No se pudo iniciar:", error.message);
  process.exit(1);
});
