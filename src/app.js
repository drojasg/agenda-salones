import express from 'express';
import { fileURLToPath } from 'node:url';
import { conSalon } from './db.js';
import { abrirSesion, cerrarSesion, claveCorrecta, exigeSesion, hashClave, limite, tokenNuevo } from './auth.js';
import * as v from './validar.js';
import { aHora, aMin, ahoraEn, libres, quienesHacen, sumaDias } from './disponibilidad.js';

const PUB = fileURLToPath(new URL('../public/', import.meta.url));
const COLS = `id, cliente, tel, servicio, estilista, to_char(fecha,'YYYY-MM-DD') AS fecha, inicio, dur, notas, estado, origen, creada`;
const citaJson = ({ inicio, ...c }) => ({ ...c, hora: aHora(inicio) });
const MAX_POR_TEL = 3;

async function slugLibre(db, nombre) {
  const base = nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'salon';
  for (let i = 1; ; i++) {
    const s = i === 1 ? base : `${base}-${i}`;
    if (!(await db.query('SELECT 1 FROM salones WHERE slug = $1', [s])).rowCount) return s;
  }
}

/** codigoRegistro: código que se le da a cada salón para crear su cuenta. Sin código, el registro queda cerrado. */
export function crearApp({ pool, codigoRegistro, reloj = () => new Date(), limites = true }) {
  const app = express();
  const tope = (n, m) => limites ? limite(n, m) : (_q, _s, next) => next();
  app.disable('x-powered-by');
  if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
    });
    if (process.env.NODE_ENV === 'production') res.set('Strict-Transport-Security', 'max-age=31536000');
    next();
  });
  app.get('/salud', async (_q, res) => { await pool.query('SELECT 1'); res.send('ok'); });

  /* ---------- páginas ---------- */
  const pagina = (ruta, archivo) => app.get(ruta, (_q, res) => res.sendFile(archivo, { root: PUB }));
  pagina('/', 'entrar.html');
  pagina('/registro', 'entrar.html');
  pagina('/panel', 'panel.html');
  pagina('/s/:slug', 'reservar.html');
  pagina('/s/:slug/privacidad', 'privacidad.html');
  pagina('/cita/:token', 'cita.html');
  app.use('/est', express.static(PUB, { index: false }));

  /* ---------- API ---------- */
  const api = express.Router();
  app.use('/api', api);
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // Solo JSON en las escrituras: otro sitio no puede enviarlo con la sesión de la persona.
    if (!['GET', 'HEAD'].includes(req.method) && !req.is('application/json')) return res.status(415).json({ error: 'Formato no válido.' });
    next();
  }, express.json({ limit: '100kb' }));

  api.post('/registro', tope(10, 60), async (req, res) => {
    const b = req.body;
    if (!codigoRegistro) throw new v.Invalido('El registro está cerrado por ahora.', 403);
    if (b.codigo !== codigoRegistro) throw new v.Invalido('El código de invitación no es correcto.', 403);
    const nombre = v.texto(b.salon, 80, 'Nombre del salón'), correo = v.correo(b.correo), hash = await hashClave(v.clave(b.clave));
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const s = await c.query('INSERT INTO salones (slug, nombre, config) VALUES ($1,$2,$3) RETURNING id', [await slugLibre(c, nombre), nombre, v.configInicial()]);
      const u = await c.query('INSERT INTO usuarios (salon_id, correo, clave) VALUES ($1,$2,$3) RETURNING id', [s.rows[0].id, correo, hash]);
      await abrirSesion(c, res, u.rows[0].id);
      await c.query('COMMIT');
    } catch (e) {
      await c.query('ROLLBACK');
      res.removeHeader('Set-Cookie');
      if (e.constraint === 'usuarios_correo_key') throw new v.Invalido('Ese correo ya tiene cuenta. Entra con tu contraseña.', 409);
      if (e.constraint === 'salones_slug_key') throw new v.Invalido('Intenta de nuevo.', 409);
      throw e;
    } finally { c.release(); }
    res.status(201).json({ ok: true });
  });

  api.post('/entrar', tope(20, 15), async (req, res) => {
    const { rows } = await pool.query('SELECT id, clave FROM usuarios WHERE correo = $1', [String(req.body.correo ?? '').trim().toLowerCase()]);
    if (!await claveCorrecta(String(req.body.clave ?? '').slice(0, 200), rows[0]?.clave)) throw new v.Invalido('Correo o contraseña incorrectos.', 401);
    await abrirSesion(pool, res, rows[0].id);
    res.json({ ok: true });
  });
  api.post('/salir', async (req, res) => { await cerrarSesion(pool, req, res); res.json({ ok: true }); });

  /* ---------- API pública (clientes del salón) ---------- */
  const salonPublico = async slug => {
    const { rows } = await pool.query('SELECT * FROM salones WHERE slug = $1', [slug]);
    if (!rows[0]) throw new v.Invalido('No encontramos ese salón.', 404);
    return rows[0];
  };
  const recibe = cfg => cfg.enLinea && cfg.estilistas.length > 0 && cfg.servicios.length > 0;

  /** Valida servicio y estilista contra la configuración; devuelve los estilistas posibles. */
  const eleccion = (cfg, servicioId, estilistaId) => {
    const servicio = cfg.servicios.find(s => s.id === servicioId);
    if (!servicio) throw new v.Invalido('Ese servicio ya no está disponible.');
    const quien = quienesHacen(cfg, servicio.id).filter(e => !estilistaId || e.id === estilistaId);
    return { servicio, quien };
  };

  api.get('/publico/:slug', async (req, res) => {
    const { nombre, config: c } = await salonPublico(req.params.slug);
    const abierto = recibe(c);
    res.json({
      nombre, telefono: c.telefono, direccion: c.direccion, recibe: abierto, hoy: ahoraEn(c.zona, reloj()).fecha, maxDias: c.maxDias,
      servicios: abierto ? c.servicios.filter(s => quienesHacen(c, s.id).length) : [],
      estilistas: abierto ? c.estilistas.map(({ id, nombre, servicios }) => ({ id, nombre, servicios })) : [],
    });
  });

  api.get('/publico/:slug/horarios', tope(600, 15), async (req, res) => {
    const s = await salonPublico(req.params.slug), cfg = s.config;
    if (!recibe(cfg)) throw new v.Invalido('Este salón no recibe reservas en línea por ahora.', 409);
    const { servicio, quien } = eleccion(cfg, req.query.servicio, req.query.estilista);
    const desde = v.fecha(req.query.desde), hasta = sumaDias(desde, 13), ahora = ahoraEn(cfg.zona, reloj());
    const { rows } = await pool.query(
      `SELECT to_char(fecha,'YYYY-MM-DD') AS fecha, estilista, inicio, dur FROM citas
       WHERE salon_id = $1 AND estado = 'activa' AND fecha BETWEEN $2 AND $3`, [s.id, desde, hasta]);
    const dias = {};
    for (let f = desde; f <= hasta; f = sumaDias(f, 1)) {
      const deHoy = rows.filter(c => c.fecha === f);
      dias[f] = [...new Set(quien.flatMap(e => libres(cfg, e, servicio, f, deHoy, ahora)))].sort((a, b) => a - b).map(aHora);
    }
    res.json({ dias });
  });

  api.post('/publico/:slug/reservar', tope(20, 60), async (req, res) => {
    const b = req.body;
    const cliente = v.texto(b.cliente, 80, 'Tu nombre'), tel = v.telefono(b.tel), notas = v.texto(b.notas, 300, 'Notas', false);
    const fecha = v.fecha(b.fecha), inicio = aMin(v.hora(b.hora));
    const s = await salonPublico(req.params.slug);
    const token = await conSalon(pool, s.id, async (db, { config: cfg }) => {
      if (!recibe(cfg)) throw new v.Invalido('Este salón no recibe reservas en línea por ahora.', 409);
      const { servicio, quien } = eleccion(cfg, b.servicio, b.estilista);
      const ahora = ahoraEn(cfg.zona, reloj());
      const activas = await db.query(`SELECT count(*)::int AS n FROM citas WHERE salon_id=$1 AND tel=$2 AND origen='linea' AND estado='activa' AND fecha >= $3`, [s.id, tel, ahora.fecha]);
      if (activas.rows[0].n >= MAX_POR_TEL) throw new v.Invalido('Ya tienes varias citas pendientes con este teléfono. Llama al salón para agendar otra.', 409);
      const { rows: citas } = await db.query(`SELECT estilista, inicio, dur FROM citas WHERE salon_id=$1 AND fecha=$2 AND estado='activa'`, [s.id, fecha]);
      const carga = e => citas.filter(c => c.estilista === e.id).length;
      const libre = quien.filter(e => libres(cfg, e, servicio, fecha, citas, ahora).includes(inicio)).sort((x, y) => carga(x) - carga(y))[0];
      if (!libre) throw new v.Invalido('Ese horario se acaba de ocupar. Elige otro.', 409);
      const t = tokenNuevo();
      await db.query(`INSERT INTO citas (salon_id, token, cliente, tel, servicio, estilista, fecha, inicio, dur, notas, origen)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'linea')`, [s.id, t, cliente, tel, servicio.n, libre.id, fecha, inicio, servicio.m, notas]);
      return t;
    });
    res.status(201).json({ token });
  });

  const citaPorToken = async token => {
    const { rows } = await pool.query(`SELECT s.id AS salon_id, s.nombre AS salon, s.slug, s.config, c.servicio, c.estilista,
        to_char(c.fecha,'YYYY-MM-DD') AS fecha, c.inicio, c.dur, c.estado
      FROM citas c JOIN salones s ON s.id = c.salon_id WHERE c.token = $1`, [token]);
    if (!rows[0]) throw new v.Invalido('No encontramos esa cita.', 404);
    const c = rows[0], ahora = ahoraEn(c.config.zona, reloj());
    const futura = c.fecha > ahora.fecha || (c.fecha === ahora.fecha && c.inicio > ahora.min);
    return { ...c, activa: c.estado === 'activa', cancelable: c.estado === 'activa' && futura };
  };
  api.get('/cita/:token', tope(200, 15), async (req, res) => {
    const c = await citaPorToken(req.params.token);
    res.json({
      salon: c.salon, slug: c.slug, telefono: c.config.telefono, direccion: c.config.direccion, servicio: c.servicio,
      estilista: c.config.estilistas.find(e => e.id === c.estilista)?.nombre ?? '', fecha: c.fecha, hora: aHora(c.inicio), dur: c.dur,
      activa: c.activa, cancelable: c.cancelable,
    });
  });
  api.post('/cita/:token/cancelar', tope(30, 15), async (req, res) => {
    const c = await citaPorToken(req.params.token);
    if (!c.cancelable) throw new v.Invalido('Esta cita ya no se puede cancelar en línea.', 409);
    await pool.query(`UPDATE citas SET estado='cancelada', editada=now() WHERE token=$1 AND estado='activa'`, [req.params.token]);
    res.json({ ok: true });
  });

  /* ---------- API del panel: de aquí en adelante se exige sesión ---------- */
  api.use(exigeSesion(pool));

  api.get('/salon', async (req, res) => {
    const { rows } = await pool.query('SELECT slug, nombre, config FROM salones WHERE id=$1', [req.usuario.salon_id]);
    res.json({ ...rows[0], correo: req.usuario.correo, zonas: v.ZONAS });
  });
  api.put('/salon', async (req, res) => {
    const nombre = v.texto(req.body.nombre, 80, 'Nombre del salón'), cfg = v.config(req.body.config), sid = req.usuario.salon_id;
    await conSalon(pool, sid, async (db, antes) => {
      const quitados = antes.config.estilistas.filter(e => !cfg.estilistas.some(x => x.id === e.id));
      const { rows } = await db.query(`SELECT DISTINCT estilista FROM citas WHERE salon_id=$1 AND estado='activa' AND fecha >= $2 AND estilista = ANY($3)`,
        [sid, ahoraEn(cfg.zona, reloj()).fecha, quitados.map(e => e.id)]);
      if (rows[0]) throw new v.Invalido(`${quitados.find(e => e.id === rows[0].estilista).nombre} tiene citas próximas. Muévelas antes de quitarle.`, 409);
      await db.query('UPDATE salones SET nombre=$2, config=$3 WHERE id=$1', [sid, nombre, cfg]);
    });
    res.json({ nombre, config: cfg });
  });
  api.post('/clave', tope(10, 15), async (req, res) => {
    const { rows } = await pool.query('SELECT clave FROM usuarios WHERE id=$1', [req.usuario.id]);
    if (!await claveCorrecta(String(req.body.actual ?? '').slice(0, 200), rows[0].clave)) throw new v.Invalido('La contraseña actual no es correcta.', 403);
    const hash = await hashClave(v.clave(req.body.nueva));
    await pool.query('UPDATE usuarios SET clave=$2 WHERE id=$1', [req.usuario.id, hash]);
    await pool.query('DELETE FROM sesiones WHERE usuario_id=$1', [req.usuario.id]); // cierra los demás dispositivos
    await abrirSesion(pool, res, req.usuario.id);
    res.json({ ok: true });
  });

  api.get('/citas', async (req, res) => {
    const { rows } = await pool.query(`SELECT ${COLS} FROM citas WHERE salon_id=$1 AND estado<>'eliminada' AND fecha BETWEEN $2 AND $3`,
      [req.usuario.salon_id, v.fecha(req.query.desde), v.fecha(req.query.hasta)]);
    res.json({ citas: rows.map(citaJson) });
  });
  api.get('/citas/buscar', async (req, res) => {
    const q = v.texto(req.query.q, 80, 'Búsqueda'), patron = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
    const { rows } = await pool.query(`SELECT ${COLS} FROM citas WHERE salon_id=$1 AND estado<>'eliminada' AND (cliente ILIKE $2 OR tel LIKE $2)
      ORDER BY fecha DESC, inicio DESC LIMIT 8`, [req.usuario.salon_id, patron]);
    res.json({ citas: rows.map(citaJson) });
  });

  const leeCita = (b, cfg) => {
    if (!cfg.estilistas.some(e => e.id === b.estilista)) throw new v.Invalido('Elige un estilista.');
    if (!Number.isInteger(b.dur) || b.dur < 5 || b.dur > 720) throw new v.Invalido('La duración no es válida.');
    // El teléfono es opcional en el panel; si está completo se guarda normalizado.
    let tel = v.texto(b.tel, 30, 'Teléfono', false);
    try { tel = v.telefono(tel); } catch { /* se deja como lo escribieron */ }
    return [v.texto(b.cliente, 80, 'Cliente'), tel, v.texto(b.servicio, 80, 'Servicio'), b.estilista, v.fecha(b.fecha), aMin(v.hora(b.hora)), b.dur, v.texto(b.notas, 1000, 'Notas', false)];
  };
  api.post('/citas', async (req, res) => {
    const c = await conSalon(pool, req.usuario.salon_id, async (db, s) => (await db.query(
      `INSERT INTO citas (salon_id, token, cliente, tel, servicio, estilista, fecha, inicio, dur, notas) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING ${COLS}`,
      [s.id, tokenNuevo(), ...leeCita(req.body, s.config)])).rows[0]);
    res.status(201).json(citaJson(c));
  });
  const unaCita = rows => { if (!rows[0]) throw new v.Invalido('No existe esa cita.', 404); return citaJson(rows[0]); };
  api.put('/citas/:id', async (req, res) => {
    const id = v.uuid(req.params.id);
    res.json(await conSalon(pool, req.usuario.salon_id, async (db, s) => unaCita((await db.query(
      `UPDATE citas SET cliente=$3, tel=$4, servicio=$5, estilista=$6, fecha=$7, inicio=$8, dur=$9, notas=$10, editada=now()
       WHERE salon_id=$1 AND id=$2 AND estado<>'eliminada' RETURNING ${COLS}`, [s.id, id, ...leeCita(req.body, s.config)])).rows)));
  });
  api.put('/citas/:id/estado', async (req, res) => {
    const id = v.uuid(req.params.id), { estado } = req.body;
    if (!['activa', 'cancelada', 'eliminada'].includes(estado)) throw new v.Invalido('Estado no válido.');
    res.json(await conSalon(pool, req.usuario.salon_id, async (db, s) => unaCita((await db.query(
      `UPDATE citas SET estado=$3, editada=now() WHERE salon_id=$1 AND id=$2 RETURNING ${COLS}`, [s.id, id, estado])).rows)));
  });

  api.use((_q, res) => res.status(404).json({ error: 'No existe.' }));
  app.use((_q, res) => res.status(404).type('text').send('No encontramos esa página.'));
  app.use((e, _q, res, _n) => {
    if (e instanceof v.Invalido) return res.status(e.status).json({ error: e.message });
    if (e.status >= 400 && e.status < 500) return res.status(e.status).json({ error: 'Solicitud no válida.' });
    console.error(e);
    res.status(500).json({ error: 'Algo falló de nuestro lado. Intenta de nuevo.' });
  });
  return app;
}
