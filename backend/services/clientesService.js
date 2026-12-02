const { pool } = require("../db");
const { crearFiltros, sinTildes, patronBusqueda, respuestaPaginada } = require("../utils");

async function obtenerTodos() {
  const { rows } = await pool.query(`
    SELECT c.id_cliente, c.id_usuario, c.fecha_registro,
           u.nombre, u.correo, u.telefono, u.estado
    FROM clientes c
    LEFT JOIN usuarios u ON c.id_usuario = u.id_usuario
    ORDER BY c.id_cliente
  `);
  return rows;
}

// Una página de clientes con búsqueda por nombre, correo o teléfono
async function obtenerPagina(paginacion, { buscar }) {
  const filtros = crearFiltros();
  if (buscar && String(buscar).trim()) {
    filtros.agregar(`(${sinTildes("u.nombre")} LIKE ? OR lower(u.correo) LIKE ? OR u.telefono LIKE ?)`, patronBusqueda(buscar));
  }
  const desde = `FROM clientes c LEFT JOIN usuarios u ON c.id_usuario = u.id_usuario ${filtros.where()}`;
  const n = filtros.valores.length;
  const [conteo, pagina] = await Promise.all([
    pool.query(`SELECT COUNT(*)::int AS total ${desde}`, filtros.valores),
    pool.query(
      `SELECT c.id_cliente, c.id_usuario, c.fecha_registro,
              u.nombre, u.correo, u.telefono, u.estado
       ${desde}
       ORDER BY c.id_cliente
       LIMIT $${n + 1} OFFSET $${n + 2}`,
      [...filtros.valores, paginacion.limite, paginacion.offset]
    ),
  ]);
  return respuestaPaginada(pagina.rows, conteo.rows[0].total, paginacion);
}

async function obtenerPorId(id) {
  const { rows } = await pool.query(
    `
    SELECT c.id_cliente, c.id_usuario, c.fecha_registro,
           u.nombre, u.correo, u.telefono, u.estado
    FROM clientes c
    LEFT JOIN usuarios u ON c.id_usuario = u.id_usuario
    WHERE c.id_cliente = $1
    `,
    [id]
  );
  return rows[0] || null;
}

async function crear({ id_usuario }) {
  const { rows } = await pool.query(
    "INSERT INTO clientes (id_usuario) VALUES ($1) RETURNING *",
    [id_usuario]
  );
  return rows[0];
}

async function actualizar(id, { id_usuario }) {
  const { rows } = await pool.query(
    "UPDATE clientes SET id_usuario = COALESCE($1, id_usuario) WHERE id_cliente = $2 RETURNING *",
    [id_usuario, id]
  );
  return rows[0] || null;
}

async function eliminar(id) {
  const { rows } = await pool.query(
    "DELETE FROM clientes WHERE id_cliente = $1 RETURNING *",
    [id]
  );
  return rows[0] || null;
}

module.exports = {
  obtenerTodos,
  obtenerPagina,
  obtenerPorId,
  crear,
  actualizar,
  eliminar,
};
