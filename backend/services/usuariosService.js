const { pool } = require("../db");
const bcrypt = require("bcryptjs");
const { crearError, transaccion, crearFiltros, sinTildes, patronBusqueda, respuestaPaginada } = require("../utils");

// El login busca el correo en minúsculas, así que se guarda igual
const normalizar = (correo) => (correo ? correo.toLowerCase().trim() : correo);

// Todo usuario con rol Cliente necesita su fila en la tabla clientes
async function asegurarPerfilCliente(db, id_usuario) {
  await db.query(
    `INSERT INTO clientes (id_usuario)
     SELECT u.id_usuario FROM usuarios u
     INNER JOIN roles r ON r.id_rol = u.id_rol
     WHERE u.id_usuario = $1 AND r.nombre = 'Cliente'
     ON CONFLICT (id_usuario) DO NOTHING`,
    [id_usuario]
  );
}

async function obtenerTodos() {
  const { rows } = await pool.query(
    `SELECT u.id_usuario, u.id_rol, r.nombre AS rol, u.nombre, u.correo, u.telefono, u.estado, u.created_at, u.ultimo_login
     FROM usuarios u
     LEFT JOIN roles r ON u.id_rol = r.id_rol
     ORDER BY u.id_usuario`
  );
  return rows;
}

// Una página de usuarios con búsqueda y filtros resueltos en la base de datos
async function obtenerPagina(paginacion, { buscar, id_rol, rol, estado, sin_perfil_barbero }) {
  const filtros = crearFiltros();
  if (buscar && String(buscar).trim()) filtros.agregar(`(${sinTildes("u.nombre")} LIKE ? OR lower(u.correo) LIKE ?)`, patronBusqueda(buscar));
  if (id_rol) filtros.agregar("u.id_rol = ?", parseInt(id_rol, 10) || 0);
  if (rol) filtros.agregar("r.nombre = ?", String(rol));
  if (estado) filtros.agregar("u.estado::text = ?", String(estado));
  if (sin_perfil_barbero === "1" || sin_perfil_barbero === "true") {
    filtros.agregar("NOT EXISTS (SELECT 1 FROM barberos b WHERE b.id_usuario = u.id_usuario)");
  }
  const desde = `FROM usuarios u LEFT JOIN roles r ON u.id_rol = r.id_rol ${filtros.where()}`;
  const n = filtros.valores.length;
  const [conteo, pagina] = await Promise.all([
    pool.query(`SELECT COUNT(*)::int AS total ${desde}`, filtros.valores),
    pool.query(
      `SELECT u.id_usuario, u.id_rol, r.nombre AS rol, u.nombre, u.correo, u.telefono, u.estado, u.created_at, u.ultimo_login
       ${desde}
       ORDER BY u.id_usuario
       LIMIT $${n + 1} OFFSET $${n + 2}`,
      [...filtros.valores, paginacion.limite, paginacion.offset]
    ),
  ]);
  return respuestaPaginada(pagina.rows, conteo.rows[0].total, paginacion);
}

// Total de cuentas y cuántas hay por rol, para los contadores del panel
async function resumen() {
  const { rows } = await pool.query("SELECT id_rol, COUNT(*)::int AS total FROM usuarios GROUP BY id_rol ORDER BY id_rol");
  return { total: rows.reduce((suma, fila) => suma + fila.total, 0), por_rol: rows };
}

async function obtenerPorId(id) {
  const { rows } = await pool.query(
    `SELECT u.id_usuario, u.id_rol, r.nombre AS rol, u.nombre, u.correo, u.telefono, u.estado, u.created_at, u.ultimo_login
     FROM usuarios u
     LEFT JOIN roles r ON u.id_rol = r.id_rol
     WHERE u.id_usuario = $1`,
    [id]
  );
  return rows[0] || null;
}

async function crear({ id_rol, nombre, correo, telefono, password, estado }) {
  if (!id_rol || !nombre || !correo || !password) {
    throw crearError(400, "Rol, nombre, correo y contraseña son obligatorios");
  }
  const hashedPassword = await bcrypt.hash(password, 10);
  return transaccion(pool, async (db) => {
    const { rows } = await db.query(
      `INSERT INTO usuarios (id_rol, nombre, correo, telefono, password, estado)
       VALUES ($1, $2, $3, $4, $5, COALESCE($6, 'Activo')::estado_usuario)
       RETURNING id_usuario, id_rol, nombre, correo, telefono, estado, created_at`,
      [id_rol, nombre, normalizar(correo), telefono, hashedPassword, estado]
    );
    await asegurarPerfilCliente(db, rows[0].id_usuario);
    return rows[0];
  });
}

async function actualizar(id, { id_rol, nombre, correo, telefono, password, estado }) {
  let hashedPassword = null;
  if (password) {
    hashedPassword = await bcrypt.hash(password, 10);
  }

  return transaccion(pool, async (db) => {
    const { rows } = await db.query(
      `UPDATE usuarios
       SET id_rol = COALESCE($1, id_rol),
           nombre = COALESCE($2, nombre),
           correo = COALESCE($3, correo),
           telefono = COALESCE($4, telefono),
           password = COALESCE($5, password),
           estado = COALESCE($6, estado)
       WHERE id_usuario = $7
       RETURNING id_usuario, id_rol, nombre, correo, telefono, estado, created_at, ultimo_login`,
      [id_rol, nombre, normalizar(correo), telefono, hashedPassword, estado, id]
    );
    if (!rows[0]) return null;
    await asegurarPerfilCliente(db, id);
    return rows[0];
  });
}

// Elimina la cuenta junto con sus citas y su perfil de cliente o barbero
async function eliminar(id) {
  return transaccion(pool, async (db) => {
    const sedes = await db.query("SELECT 1 FROM barberias WHERE id_admin = $1", [id]);
    if (sedes.rowCount > 0) {
      throw crearError(409, "Este usuario administra una barbería y no se puede eliminar");
    }
    await db.query(
      `DELETE FROM citas
       WHERE id_cliente IN (SELECT id_cliente FROM clientes WHERE id_usuario = $1)
          OR id_barbero IN (SELECT id_barbero FROM barberos WHERE id_usuario = $1)`,
      [id]
    );
    await db.query("DELETE FROM clientes WHERE id_usuario = $1", [id]);
    await db.query("DELETE FROM barberos WHERE id_usuario = $1", [id]);
    const { rows } = await db.query(
      "DELETE FROM usuarios WHERE id_usuario = $1 RETURNING id_usuario, nombre, correo",
      [id]
    );
    return rows[0] || null;
  });
}

module.exports = {
  obtenerTodos,
  obtenerPagina,
  resumen,
  obtenerPorId,
  crear,
  actualizar,
  eliminar,
};
