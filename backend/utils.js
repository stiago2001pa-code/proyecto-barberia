function crearError(status, mensaje) {
  const error = new Error(mensaje);
  error.status = status;
  return error;
}

// Traduce los errores de PostgreSQL a respuestas entendibles
const erroresPg = {
  23505: [409, "Ya existe un registro con esos datos"],
  23503: [409, "La operación no es posible porque hay registros relacionados"],
  23502: [400, "Faltan campos obligatorios"],
  22001: [400, "Uno de los textos es demasiado largo"],
  "22P02": [400, "Uno de los datos tiene un formato inválido"],
  22007: [400, "Fecha u hora inválida"],
};

function responderError(res, error) {
  if (error.status) return res.status(error.status).json({ error: error.message });
  const conocido = erroresPg[error.code];
  if (conocido) return res.status(conocido[0]).json({ error: conocido[1] });
  console.error(error);
  return res.status(500).json({ error: "Error interno del servidor" });
}

// Ejecuta varias consultas como una sola transacción
async function transaccion(pool, trabajo) {
  const cliente = await pool.connect();
  try {
    await cliente.query("BEGIN");
    const resultado = await trabajo(cliente);
    await cliente.query("COMMIT");
    return resultado;
  } catch (error) {
    await cliente.query("ROLLBACK");
    throw error;
  } finally {
    cliente.release();
  }
}

module.exports = { crearError, responderError, transaccion };
