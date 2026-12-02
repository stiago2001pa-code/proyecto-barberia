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

// Lee ?pagina= y ?limite= de la URL. Sin "pagina" la ruta responde la lista completa.
function leerPaginacion(query) {
  if (query.pagina === undefined) return null;
  const pagina = Math.max(1, parseInt(query.pagina, 10) || 1);
  const limite = Math.min(100, Math.max(1, parseInt(query.limite, 10) || 20));
  return { pagina, limite, offset: (pagina - 1) * limite };
}

// Arma el WHERE con parámetros numerados ($1, $2...) para no concatenar valores
function crearFiltros() {
  const condiciones = [];
  const valores = [];
  return {
    valores,
    agregar(sql, valor) {
      if (valor === undefined) {
        condiciones.push(sql);
        return;
      }
      valores.push(valor);
      condiciones.push(sql.replaceAll("?", `$${valores.length}`));
    },
    where() {
      return condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : "";
    },
  };
}

// Búsqueda sin distinguir mayúsculas ni tildes, igual que la web:
// la columna pasa por sinTildes() en SQL y el texto buscado por patronBusqueda()
const sinTildes = (columna) => `translate(lower(${columna}), 'áàäâéèëêíìïîóòöôúùüûñ', 'aaaaeeeeiiiioooouuuun')`;
const patronBusqueda = (texto) => {
  const limpio = String(texto).trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  // Escapa los comodines de LIKE que escriba la persona
  return `%${limpio.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
};

function respuestaPaginada(datos, total, { pagina, limite }) {
  return { datos, total, pagina, limite, totalPaginas: Math.max(1, Math.ceil(total / limite)) };
}

module.exports = { crearError, responderError, transaccion, leerPaginacion, crearFiltros, sinTildes, patronBusqueda, respuestaPaginada };
