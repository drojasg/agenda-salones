import pg from 'pg';

export function crearPool(url = process.env.DATABASE_URL) {
  if (!url) throw new Error('Falta la variable DATABASE_URL');
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  pool.on('error', e => console.error('Conexión de base de datos perdida:', e.message));
  return pool;
}

const ESQUEMA = `
CREATE TABLE IF NOT EXISTS salones (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug       text NOT NULL UNIQUE,
  nombre     text NOT NULL,
  config     jsonb NOT NULL,
  creado     timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS usuarios (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  salon_id   bigint NOT NULL REFERENCES salones(id) ON DELETE CASCADE,
  correo     text NOT NULL UNIQUE,
  clave      text NOT NULL,
  creado     timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sesiones (
  token_hash text PRIMARY KEY,
  usuario_id bigint NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  vence      timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS citas (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id   bigint NOT NULL REFERENCES salones(id) ON DELETE CASCADE,
  token      text NOT NULL UNIQUE,
  cliente    text NOT NULL,
  tel        text NOT NULL DEFAULT '',
  servicio   text NOT NULL,
  estilista  text NOT NULL,
  fecha      date NOT NULL,
  inicio     integer NOT NULL CHECK (inicio >= 0 AND inicio < 1440),
  dur        integer NOT NULL CHECK (dur > 0 AND dur <= 720),
  notas      text NOT NULL DEFAULT '',
  estado     text NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa','cancelada','eliminada')),
  origen     text NOT NULL DEFAULT 'panel' CHECK (origen IN ('panel','linea')),
  creada     timestamptz NOT NULL DEFAULT now(),
  editada    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS citas_salon_fecha ON citas (salon_id, fecha);
`;

export async function migrar(pool) {
  await pool.query(ESQUEMA);
}

/** Borra sesiones vencidas y las citas eliminadas hace más de 30 días. */
export async function limpiar(pool) {
  await pool.query('DELETE FROM sesiones WHERE vence < now()');
  await pool.query(`DELETE FROM citas WHERE estado = 'eliminada' AND editada < now() - interval '30 days'`);
}

/**
 * Ejecuta fn en una transacción con el salón bloqueado, para que dos personas
 * no puedan ocupar el mismo horario al mismo tiempo.
 */
export async function conSalon(pool, salonId, fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const { rows } = await c.query('SELECT * FROM salones WHERE id = $1 FOR UPDATE', [salonId]);
    const r = await fn(c, rows[0]);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
