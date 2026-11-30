"""Genera un histórico de un año para la plataforma Navaja.

Crea 10.000 clientes (cada uno con una o más citas) repartidos entre 5 barberos,
con fechas, horas, estados, hora de reserva y hora de llegada coherentes con los
horarios de cada sede y la duración de cada servicio.

Uso (desde la carpeta del proyecto):
    pip install -r scripts/requirements.txt
    python scripts/generar_historico.py --simular   # prueba, no guarda nada
    python scripts/generar_historico.py             # guarda los datos
    python scripts/generar_historico.py --borrar    # elimina los datos generados

La conexión se toma de la variable de entorno DATABASE_URL; si no existe, se pide
por teclado. En Render es la "External Database URL" de la base de datos.
"""

import argparse
import getpass
import heapq
import os
import random
import sys
import unicodedata
from collections import Counter
from datetime import date, datetime, time, timedelta, timezone

try:
    import psycopg2
    from psycopg2.extras import execute_values
except ImportError:
    sys.exit("Falta la librería: pip install -r scripts/requirements.txt")

# Identifica a los clientes generados (example.com está reservado: no son correos reales)
DOMINIO = "historico.example.com"
COLOMBIA = timezone(timedelta(hours=-5))
HASH_CLIENTE = "$2b$10$ncmuKX.cmWXDv7aMD8RBAOpAL3FQMmwK6elSw/NBo4my0vNSL38Ya"  # cliente123
HASH_BARBERO = "$2b$10$B2ZDLbcVgjcNTVDZ4mWNSO6hKVGQcUvvRIvFAd9pcgLKaXfLyIQUi"  # barbero123
DIAS = ["Lunes", "Martes", "Miercoles", "Jueves", "Viernes", "Sabado", "Domingo"]
TURNO = 30  # minutos entre horas de reserva, igual que en la web

NOMBRES = """Juan Carlos Andrés Santiago Sebastián Mateo Samuel Daniel David Alejandro
Felipe Camilo Julián Nicolás Miguel Jorge Luis Diego Esteban Cristian Kevin Brayan
Jhon Óscar Mauricio Ricardo Fernando Eduardo Javier Sergio Manuel Tomás Emmanuel
Jerónimo Simón Maximiliano Joaquín Yeison Duván Fabián Hernán Iván Rafael Gabriel
Valentina Mariana Camila Daniela Sofía Isabella Laura Natalia Paula Andrea""".split()
APELLIDOS = """García Rodríguez Martínez López González Hernández Pérez Sánchez Ramírez
Torres Díaz Vargas Moreno Rojas Jiménez Muñoz Ortiz Gutiérrez Castro Álvarez Romero
Suárez Herrera Medina Aguilar Restrepo Giraldo Ospina Zapata Cardona Arango Mejía
Londoño Osorio Henao Quintero Valencia Córdoba Mosquera Palacios Cuesta Murillo
Borja Salazar Montoya Betancur Usuga David Higuita Graciano""".split()
BARBEROS_NUEVOS = [
    ("Gael Ortega", "gael", "Barba clásica y perfilado"),
    ("Santiago Luna", "santiago", "Corte clásico y diseño"),
    ("Diego Salas", "diego", "Afeitado tradicional"),
    ("Andrés Mosquera", "andres", "Diseños y color"),
    ("Julián Restrepo", "julian", "Cortes modernos"),
]
OBSERVACIONES = [
    "Degradado bajo.", "Degradado alto.", "Conservar el largo arriba.", "Solo puntas.",
    "Perfilar la barba.", "Corte con tijera.", "Laterales muy cortos.", "Lo mismo de la vez pasada.",
]


def correo_de(nombre, apellido, numero):
    base = unicodedata.normalize("NFKD", f"{nombre}.{apellido}").encode("ascii", "ignore").decode()
    return f"{base.lower()}.{numero:05d}@{DOMINIO}"


def minutos(hora):
    return hora.hour * 60 + hora.minute


def preparar_esquema(cur):
    cur.execute("ALTER TABLE citas ADD COLUMN IF NOT EXISTS creada_en TIMESTAMP")
    cur.execute("ALTER TABLE citas ALTER COLUMN creada_en SET DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Bogota')")
    cur.execute("ALTER TABLE citas ADD COLUMN IF NOT EXISTS hora_llegada TIME")


def borrar(cur):
    patron = f"%@{DOMINIO}"
    clientes = """SELECT c.id_cliente FROM clientes c
                  JOIN usuarios u ON u.id_usuario = c.id_usuario WHERE u.correo LIKE %s"""
    cur.execute(f"DELETE FROM citas WHERE id_cliente IN ({clientes})", (patron,))
    citas = cur.rowcount
    cur.execute(f"DELETE FROM clientes WHERE id_cliente IN ({clientes})", (patron,))
    cur.execute("DELETE FROM usuarios WHERE correo LIKE %s", (patron,))
    print(f"Eliminados {cur.rowcount} clientes generados y {citas} citas. Los barberos se conservan.")


def asegurar_barberos(cur, cantidad, inicio):
    """Devuelve (id_barbero, id_barberia) de los primeros `cantidad` barberos, creando los que falten."""
    cur.execute("SELECT id_barbero, id_barberia FROM barberos ORDER BY id_barbero")
    barberos = cur.fetchall()
    cur.execute("SELECT id_barberia FROM barberias WHERE estado = 'Activa' ORDER BY id_barberia")
    sedes = [fila[0] for fila in cur.fetchall()]
    if not sedes:
        sys.exit("No hay barberías activas. Crea al menos una desde el panel de administrador.")
    cur.execute("SELECT id_rol FROM roles WHERE nombre = 'Barbero'")
    rol = cur.fetchone()[0]

    candidatos = iter(BARBEROS_NUEVOS)
    while len(barberos) < cantidad:
        try:
            nombre, usuario, especialidad = next(candidatos)
        except StopIteration:
            sys.exit("No quedan nombres para crear más barberos; créalos desde el panel.")
        correo = f"{usuario}@barberia.com"
        cur.execute("SELECT 1 FROM usuarios WHERE LOWER(correo) = %s", (correo,))
        if cur.fetchone():
            continue
        carga = Counter(sede for _, sede in barberos)
        sede = min(sedes, key=lambda s: carga[s])
        cur.execute(
            """INSERT INTO usuarios (id_rol, nombre, correo, telefono, password, estado, created_at)
               VALUES (%s, %s, %s, %s, %s, 'Activo', %s) RETURNING id_usuario""",
            (rol, nombre, correo, f"31{random.randint(10000000, 99999999)}", HASH_BARBERO, inicio),
        )
        cur.execute(
            """INSERT INTO barberos (id_usuario, id_barberia, especialidad)
               VALUES (%s, %s, %s) RETURNING id_barbero, id_barberia""",
            (cur.fetchone()[0], sede, especialidad),
        )
        barberos.append(cur.fetchone())
        print(f"Barbero creado: {nombre} ({correo})")
    return barberos[:cantidad]


def generar_agenda(cur, barberos, total, inicio, fin, ahora):
    """Reserva `total` turnos sin cruces, dentro del horario de cada sede."""
    cur.execute("SELECT id_barberia, dia_semana, hora_apertura, hora_cierre FROM horarios")
    horarios = {(sede, dia): (minutos(a), minutos(c)) for sede, dia, a, c in cur.fetchall()}
    cur.execute("SELECT id_barberia, id_servicio, duracion_minutos FROM servicios WHERE estado = 'Activo' ORDER BY id_servicio")
    servicios = {}
    for sede, id_servicio, duracion in cur.fetchall():
        servicios.setdefault(sede, []).append((id_servicio, duracion))

    # Turnos ya usados por citas existentes
    ocupados = {}
    cur.execute("""SELECT c.id_barbero, c.fecha, c.hora, s.duracion_minutos
                   FROM citas c JOIN servicios s ON s.id_servicio = c.id_servicio""")
    for barbero, fecha, hora, duracion in cur.fetchall():
        desde = minutos(hora)
        ocupados.setdefault((barbero, fecha), []).append((desde, desde + duracion))

    # Peso de cada jornada: fines de semana y diciembre se llenan más; la plataforma va creciendo
    por_dia = [0.8, 0.85, 0.95, 1.05, 1.35, 1.55, 1.0]
    jornadas, pesos = [], []
    dias_totales = (fin - inicio).days
    for n in range(dias_totales + 1):
        fecha = inicio + timedelta(days=n)
        if (fecha.month, fecha.day) in [(12, 25), (1, 1)]:
            continue
        peso = por_dia[fecha.weekday()] * (0.75 + 0.45 * n / dias_totales)
        if fecha.month == 12:
            peso *= 1.3
        adelanto = (fecha - ahora.date()).days
        if adelanto > 0:  # las fechas futuras aún no están llenas
            peso *= max(0.12, 0.75 - adelanto * 0.035)
        for barbero, sede in barberos:
            horario = horarios.get((sede, DIAS[fecha.weekday()]))
            if horario and sede in servicios:
                jornadas.append((barbero, sede, fecha, horario))
                pesos.append(peso)
    if not jornadas:
        sys.exit("No hay horarios o servicios para las sedes de los barberos.")

    citas, intentos = [], 0
    while len(citas) < total:
        faltan = total - len(citas)
        for barbero, sede, fecha, (abre, cierra) in random.choices(jornadas, weights=pesos, k=faltan):
            lista = servicios[sede]
            # Los primeros servicios de la carta (cortes) son los más pedidos
            id_servicio, duracion = random.choices(lista, weights=[1 / (i + 1) ** 0.6 for i in range(len(lista))])[0]
            usados = ocupados.setdefault((barbero, fecha), [])
            libres = [m for m in range(abre, cierra - duracion + 1, TURNO)
                      if all(m + duracion <= a or m >= b for a, b in usados)]
            if not libres:
                continue
            # Más gente a mediodía y al salir del trabajo
            gusto = [1.5 if 17 * 60 <= m < 20 * 60 else 1.2 if 11 * 60 <= m < 14 * 60 else 0.8 for m in libres]
            comienzo = random.choices(libres, weights=gusto)[0]
            usados.append((comienzo, comienzo + duracion))
            momento = datetime.combine(fecha, time(comienzo // 60, comienzo % 60))
            citas.append({"barbero": barbero, "sede": sede, "servicio": id_servicio,
                          "momento": momento, "duracion": duracion})
        intentos += 1
        if intentos > 60:
            sys.exit(f"Solo caben {len(citas)} citas en los horarios actuales. Usa un --citas menor.")
    citas.sort(key=lambda c: c["momento"])
    return citas


def asignar_clientes(citas, total_clientes):
    """Cada cliente recibe al menos una cita; las demás son visitas repetidas (15+ días después)."""
    esperando = []  # (fecha desde la que puede volver, cliente, sede)
    disponibles = {}
    nuevos = 0
    for indice, cita in enumerate(citas):
        while esperando and esperando[0][0] <= cita["momento"]:
            _, cliente, sede = heapq.heappop(esperando)
            disponibles.setdefault(sede, []).append(cliente)
        conocidos = disponibles.get(cita["sede"], [])
        por_crear = total_clientes - nuevos
        if por_crear and (not conocidos or random.random() < por_crear / (len(citas) - indice)):
            cliente = nuevos
            nuevos += 1
        elif conocidos:
            posicion = random.randrange(len(conocidos))
            conocidos[posicion], conocidos[-1] = conocidos[-1], conocidos[posicion]
            cliente = conocidos.pop()
        else:
            # Caso raro: nadie puede volver todavía; repite un cliente anterior
            cliente = random.randrange(nuevos)
        cita["cliente"] = cliente
        vuelve = cita["momento"] + timedelta(days=random.randint(15, 60))
        heapq.heappush(esperando, (vuelve, cliente, cita["sede"]))
    if nuevos < total_clientes:
        sys.exit("No alcanzan las citas para todos los clientes. Sube --citas.")


def completar_detalles(citas, inicio, ahora):
    """Agrega cuándo se reservó, el estado y la hora de llegada."""
    apertura = datetime.combine(inicio - timedelta(days=15), time(7, 0))
    registro = {}
    for cita in citas:
        momento = cita["momento"]
        limite = min(momento - timedelta(minutes=30), ahora - timedelta(minutes=1))
        if random.random() < 0.25:
            creada = limite - timedelta(minutes=random.randint(0, 360))  # el mismo día
        else:
            creada = momento - timedelta(days=random.randint(1, 14))
            creada = creada.replace(hour=random.randint(7, 21), minute=random.randint(0, 59))
        if creada > limite:
            creada = limite - timedelta(minutes=random.randint(0, 2880))
        creada = creada.replace(second=random.randint(0, 59), microsecond=0)
        creada = min(max(creada, apertura), limite)
        primera = registro.get(cita["cliente"])
        if primera is None:
            registro[cita["cliente"]] = creada - timedelta(minutes=random.randint(2, 10))
        elif creada <= primera:
            creada = min(primera + timedelta(minutes=random.randint(5, 600)), limite)
        cita["creada"] = creada

        llegada = None
        if momento + timedelta(minutes=cita["duracion"]) <= ahora:
            estado = random.choices(["Atendida", "Cancelada", "No asistio"], weights=[85, 9, 6])[0]
            if estado == "Atendida":
                llegada = (momento + timedelta(minutes=random.randint(-12, 8))).time()
        elif momento <= ahora:
            estado, llegada = "Confirmada", momento.time()  # en atención en este momento
        else:
            pronto = momento - ahora < timedelta(days=3)
            estado = random.choices(["Confirmada", "Pendiente", "Cancelada"],
                                    weights=[68, 27, 5] if pronto else [30, 64, 6])[0]
        cita["estado"] = estado
        cita["llegada"] = llegada
        cita["nota"] = random.choice(OBSERVACIONES) if random.random() < 0.12 else None
    return registro


def guardar(cur, citas, registro, total_clientes):
    cur.execute("SELECT id_rol FROM roles WHERE nombre = 'Cliente'")
    rol = cur.fetchone()[0]
    ultima = {}
    for cita in citas:
        ultima[cita["cliente"]] = max(cita["creada"], ultima.get(cita["cliente"], cita["creada"]))

    usuarios = []
    for n in range(total_clientes):
        nombre, apellido, segundo = random.choice(NOMBRES), random.choice(APELLIDOS), random.choice(APELLIDOS)
        telefono = f"3{random.choice(['00', '01', '10', '11', '12', '13', '14', '15', '20', '50'])}{random.randint(0, 9999999):07d}"
        usuarios.append((rol, f"{nombre} {apellido} {segundo}", correo_de(nombre, apellido, n + 1),
                         telefono, HASH_CLIENTE, "Activo", registro[n], ultima[n]))
    print("Guardando clientes...")
    filas = execute_values(
        cur,
        """INSERT INTO usuarios (id_rol, nombre, correo, telefono, password, estado, created_at, ultimo_login)
           VALUES %s RETURNING id_usuario, correo""",
        usuarios, page_size=1000, fetch=True,
    )
    usuario_por_correo = {correo: id_usuario for id_usuario, correo in filas}
    ids_usuario = [usuario_por_correo[u[2]] for u in usuarios]
    filas = execute_values(
        cur,
        "INSERT INTO clientes (id_usuario, fecha_registro) VALUES %s RETURNING id_cliente, id_usuario",
        [(ids_usuario[n], registro[n].date()) for n in range(total_clientes)],
        page_size=1000, fetch=True,
    )
    cliente_por_usuario = {id_usuario: id_cliente for id_cliente, id_usuario in filas}

    print("Guardando citas...")
    execute_values(
        cur,
        """INSERT INTO citas (id_barberia, id_cliente, id_barbero, id_servicio, fecha, hora,
                              estado, observaciones, creada_en, hora_llegada) VALUES %s""",
        [(c["sede"], cliente_por_usuario[ids_usuario[c["cliente"]]], c["barbero"], c["servicio"],
          c["momento"].date(), c["momento"].time(), c["estado"], c["nota"], c["creada"], c["llegada"])
         for c in citas],
        page_size=1000,
    )


def main():
    parser = argparse.ArgumentParser(description="Genera el histórico de la barbería")
    parser.add_argument("--clientes", type=int, default=10000)
    parser.add_argument("--citas", type=int, default=13000)
    parser.add_argument("--barberos", type=int, default=5)
    parser.add_argument("--dias-futuros", type=int, default=21, help="días con citas por atender")
    parser.add_argument("--semilla", type=int, default=2026)
    parser.add_argument("--simular", action="store_true", help="hace todo y al final no guarda")
    parser.add_argument("--borrar", action="store_true", help="elimina los datos generados")
    args = parser.parse_args()
    if args.citas < args.clientes:
        sys.exit("--citas debe ser mayor o igual que --clientes")

    random.seed(args.semilla)
    url = os.environ.get("DATABASE_URL") or getpass.getpass("DATABASE_URL (no se muestra al pegarla): ").strip()
    if not url:
        sys.exit("Falta la dirección de la base de datos.")
    opciones = {}
    if "render.com" in url and "sslmode=" not in url:
        opciones["sslmode"] = "require"

    ahora = datetime.now(COLOMBIA).replace(tzinfo=None, microsecond=0)
    inicio = ahora.date() - timedelta(days=365)
    fin = ahora.date() + timedelta(days=args.dias_futuros)

    conexion = psycopg2.connect(url, **opciones)
    try:
        with conexion.cursor() as cur:
            preparar_esquema(cur)
            if args.borrar:
                borrar(cur)
            else:
                cur.execute("SELECT COUNT(*) FROM usuarios WHERE correo LIKE %s", (f"%@{DOMINIO}",))
                if cur.fetchone()[0]:
                    sys.exit("El histórico ya existe. Usa --borrar antes de generarlo otra vez.")
                barberos = asegurar_barberos(cur, args.barberos, datetime.combine(inicio - timedelta(days=20), time(9, 0)))
                print(f"Generando {args.citas} citas entre {inicio} y {fin}...")
                citas = generar_agenda(cur, barberos, args.citas, inicio, fin, ahora)
                asignar_clientes(citas, args.clientes)
                registro = completar_detalles(citas, inicio, ahora)
                guardar(cur, citas, registro, args.clientes)

                print(f"\nClientes: {args.clientes}   Citas: {len(citas)}")
                for estado, cantidad in Counter(c["estado"] for c in citas).most_common():
                    print(f"  {estado}: {cantidad}")
                print("Citas por barbero:", dict(sorted(Counter(c["barbero"] for c in citas).items())))
        if args.simular:
            conexion.rollback()
            print("\nSimulación terminada: no se guardó nada.")
        else:
            conexion.commit()
            print("\nListo: cambios guardados.")
    finally:
        conexion.close()  # sin commit, PostgreSQL descarta todo


if __name__ == "__main__":
    main()
