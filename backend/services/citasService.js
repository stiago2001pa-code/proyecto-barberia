const { pool } = require("../db");
const { crearError } = require("../utils");

const ESTADOS = ["Pendiente", "Confirmada", "Atendida", "Cancelada", "No asistio"];

// Los identificadores se consultan en la base de datos para no depender de un token antiguo
async function idDePerfil(tabla, columna, id_usuario) {
  const { rows } = await pool.query(`SELECT ${columna} FROM ${tabla} WHERE id_usuario = $1`, [id_usuario]);
  return rows[0]?.[columna] ?? null;
}

// Administrador: todas. Barbero: las suyas. Cliente (u otro rol): solo las propias.
async function listar(usuario) {
  const orden = "ORDER BY fecha DESC, hora DESC";
  if (usuario.rol === "Administrador") {
    return (await pool.query(`SELECT * FROM citas ${orden}`)).rows;
  }
  const [tabla, columna] = usuario.rol === "Barbero" ? ["barberos", "id_barbero"] : ["clientes", "id_cliente"];
  const id = await idDePerfil(tabla, columna, usuario.id_usuario);
  if (!id) return [];
  return (await pool.query(`SELECT * FROM citas WHERE ${columna} = $1 ${orden}`, [id])).rows;
}

async function crear(usuario, datos) {
  const { id_barberia, id_barbero, id_servicio, fecha, hora, observaciones } = datos;
  const id_cliente = usuario.rol === "Administrador"
    ? datos.id_cliente
    : await idDePerfil("clientes", "id_cliente", usuario.id_usuario);

  if (!id_cliente) throw crearError(400, "Se necesita un cliente para registrar la cita");
  if (!id_barberia || !id_barbero || !id_servicio || !fecha || !hora) {
    throw crearError(400, "Sede, servicio, barbero, fecha y hora son obligatorios");
  }

  const coherente = await pool.query(
    `SELECT 1 FROM barberos b
     INNER JOIN servicios s ON s.id_barberia = b.id_barberia
     WHERE b.id_barbero = $1 AND s.id_servicio = $2 AND b.id_barberia = $3`,
    [id_barbero, id_servicio, id_barberia]
  );
  if (coherente.rowCount === 0) {
    throw crearError(400, "El barbero y el servicio deben pertenecer a la sede elegida");
  }

  const ocupado = await pool.query(
    "SELECT 1 FROM citas WHERE id_barbero = $1 AND fecha = $2 AND hora = $3 AND estado <> 'Cancelada'",
    [id_barbero, fecha, hora]
  );
  if (ocupado.rowCount > 0) throw crearError(409, "Ese horario ya está reservado. Elige otra hora.");

  const { rows } = await pool.query(
    `INSERT INTO citas (id_barberia, id_cliente, id_barbero, id_servicio, fecha, hora, observaciones)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [id_barberia, id_cliente, id_barbero, id_servicio, fecha, hora, observaciones || null]
  );
  return rows[0];
}

async function cambiarEstado(usuario, id, estado) {
  if (!ESTADOS.includes(estado)) throw crearError(400, "Estado de cita inválido");
  const params = [estado, id];
  let sql = "UPDATE citas SET estado = $1 WHERE id_cita = $2";
  if (usuario.rol === "Barbero") {
    sql += " AND id_barbero = (SELECT id_barbero FROM barberos WHERE id_usuario = $3)";
    params.push(usuario.id_usuario);
  }
  const { rows } = await pool.query(`${sql} RETURNING *`, params);
  if (!rows[0]) throw crearError(404, "Cita no encontrada");
  return rows[0];
}

module.exports = { listar, crear, cambiarEstado };
