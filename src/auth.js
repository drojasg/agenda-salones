import { randomBytes, scrypt as _scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(_scrypt);

const COOKIE = 'sesion';
const DIAS_SESION = 30;
const sha = t => createHash('sha256').update(t).digest('hex');
export const tokenNuevo = () => randomBytes(24).toString('base64url');

export async function hashClave(clave) {
  const sal = randomBytes(16);
  return sal.toString('hex') + ':' + (await scrypt(clave, sal, 64)).toString('hex');
}
const SENUELO = hashClave(tokenNuevo());

/** Si no hay hash (correo inexistente) tarda lo mismo, para no revelar qué correos existen. */
export async function claveCorrecta(clave, hash) {
  const [sal, h] = (hash ?? await SENUELO).split(':');
  const igual = timingSafeEqual(await scrypt(clave, Buffer.from(sal, 'hex'), 64), Buffer.from(h, 'hex'));
  return igual && !!hash;
}

const leeCookie = req => req.headers.cookie?.split(/;\s*/).find(c => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
const opciones = () => ({ httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/' });

export async function abrirSesion(db, res, usuarioId) {
  const t = tokenNuevo();
  await db.query(`INSERT INTO sesiones VALUES ($1, $2, now() + $3 * interval '1 day')`, [sha(t), usuarioId, DIAS_SESION]);
  res.cookie(COOKIE, t, { ...opciones(), maxAge: DIAS_SESION * 86400000 });
}

export async function cerrarSesion(db, req, res) {
  const t = leeCookie(req);
  if (t) await db.query('DELETE FROM sesiones WHERE token_hash = $1', [sha(t)]);
  res.clearCookie(COOKIE, opciones());
}

/** Pone req.usuario = {id, salon_id, correo}. El salón SIEMPRE sale de aquí, nunca de lo que mande el navegador. */
export const exigeSesion = pool => async (req, res, next) => {
  const t = leeCookie(req);
  const { rows } = t ? await pool.query(
    `SELECT u.id, u.salon_id, u.correo FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
     WHERE s.token_hash = $1 AND s.vence > now()`, [sha(t)]) : { rows: [] };
  if (!rows[0]) return res.status(401).json({ error: 'Tu sesión terminó. Vuelve a entrar.' });
  req.usuario = rows[0];
  next();
};

/** Límite simple por IP, en memoria. Suficiente mientras haya un solo servidor. */
export function limite(max, minutos) {
  const cuenta = new Map();
  setInterval(() => cuenta.clear(), minutos * 60000).unref();
  return (req, res, next) => {
    const n = (cuenta.get(req.ip) || 0) + 1;
    cuenta.set(req.ip, n);
    if (n > max) return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' });
    next();
  };
}
