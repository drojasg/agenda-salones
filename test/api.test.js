// Necesita una base PostgreSQL vacía en TEST_DATABASE_URL. Borra su contenido.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { crearApp } from '../src/app.js';
import { crearPool, migrar } from '../src/db.js';

let pool, srv, base;
const reloj = () => new Date('2027-01-04T13:00:00Z'); // lunes 8:00 en Cancún
const MARTES = '2027-01-05';

async function pide(metodo, ruta, cuerpo, cookie) {
  const r = await fetch(base + '/api' + ruta, { method: metodo, headers: { ...(cuerpo && { 'Content-Type': 'application/json' }), ...(cookie && { cookie }) }, body: cuerpo && JSON.stringify(cuerpo) });
  return { status: r.status, d: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0] };
}
async function nuevoSalon(n, estilistas = ['Ana']) {
  const { cookie } = await pide('POST', '/registro', { codigo: 'X', salon: 'Salón ' + n, correo: n + '@ejemplo.com', clave: 'secreta123' });
  const { d } = await pide('GET', '/salon', null, cookie);
  const config = { ...d.config, enLinea: true, estilistas: estilistas.map((e, i) => ({ id: 'e' + (i + 1), nombre: e, color: '#d2486a', dias: null, servicios: null })) };
  const r = await pide('PUT', '/salon', { nombre: d.nombre, config }, cookie);
  assert.equal(r.status, 200, r.d.error);
  return { cookie, slug: d.slug, config, nombre: d.nombre };
}
const reserva = (s, extra) => pide('POST', `/publico/${s.slug}/reservar`, { cliente: 'Clara', tel: '998 123 4567', servicio: 's1', estilista: '', fecha: MARTES, hora: '10:00', ...extra });
const cita = extra => ({ cliente: 'Eva', tel: '', servicio: 'Tinte', estilista: 'e1', fecha: MARTES, hora: '12:00', dur: 60, notas: '', ...extra });
const listado = async s => (await pide('GET', `/citas?desde=2027-01-01&hasta=2027-01-31`, null, s.cookie)).d.citas;

before(async () => {
  assert.ok(process.env.TEST_DATABASE_URL, 'Falta TEST_DATABASE_URL');
  pool = crearPool(process.env.TEST_DATABASE_URL);
  await pool.query('DROP TABLE IF EXISTS citas, sesiones, usuarios, salones');
  await migrar(pool); await migrar(pool); // repetible
  srv = crearApp({ pool, codigoRegistro: 'X', reloj, limites: false }).listen(0);
  await new Promise(r => srv.on('listening', r));
  base = 'http://localhost:' + srv.address().port;
});
after(async () => { srv.close(); srv.closeAllConnections(); await pool.end(); });

test('registro, entrada y salida', async () => {
  assert.equal((await pide('POST', '/registro', { codigo: 'mal', salon: 'a', correo: 'a@a.mx', clave: 'secreta123' })).status, 403);
  const s = await nuevoSalon('cuenta');
  assert.equal((await pide('POST', '/registro', { codigo: 'X', salon: 'b', correo: 'CUENTA@ejemplo.com', clave: 'secreta123' })).status, 409);
  assert.equal((await pide('POST', '/entrar', { correo: 'cuenta@ejemplo.com', clave: 'otra-clave' })).status, 401);
  assert.equal((await pide('POST', '/entrar', { correo: 'nadie@ejemplo.com', clave: 'otra-clave' })).status, 401);
  assert.equal((await pide('POST', '/entrar', { correo: 'Cuenta@ejemplo.com', clave: 'secreta123' })).status, 200);
  await pide('POST', '/salir', {}, s.cookie);
  assert.equal((await pide('GET', '/salon', null, s.cookie)).status, 401);
});

test('un salón no puede ver ni tocar los datos de otro', async () => {
  const a = await nuevoSalon('uno'), b = await nuevoSalon('dos');
  const { d: c } = await pide('POST', '/citas', cita({ cliente: 'Privada' }), a.cookie);
  assert.deepEqual(await listado(b), []);
  assert.deepEqual((await pide('GET', '/citas/buscar?q=Privada', null, b.cookie)).d.citas, []);
  assert.equal((await pide('PUT', '/citas/' + c.id, cita({ cliente: 'Robada' }), b.cookie)).status, 404);
  assert.equal((await pide('PUT', `/citas/${c.id}/estado`, { estado: 'eliminada' }, b.cookie)).status, 404);
  assert.equal((await pide('POST', '/citas', cita({ salon_id: 1, cliente: 'Intrusa' }), b.cookie)).status, 201);
  const deA = await listado(a);
  assert.deepEqual(deA.map(x => [x.cliente, x.estado]), [['Privada', 'activa']]);
  for (const [m, r] of [['GET', '/salon'], ['GET', '/citas?desde=2027-01-01&hasta=2027-01-31'], ['GET', '/citas/buscar?q=Pri']]) assert.equal((await pide(m, r)).status, 401);
});

test('la página pública no revela datos de clientes', async () => {
  const s = await nuevoSalon('publico');
  await reserva(s);
  const t = JSON.stringify([(await pide('GET', '/publico/' + s.slug)).d, (await pide('GET', `/publico/${s.slug}/horarios?servicio=s1&desde=${MARTES}`)).d]);
  assert.ok(!t.includes('Clara') && !t.includes('998') && !t.includes('@'));
});

test('reservas simultáneas: solo una gana cada lugar', async () => {
  const s = await nuevoSalon('carrera', ['Ana', 'Luis']);
  const r = await Promise.all([...Array(8)].map((_, i) => reserva(s, { tel: '99812345' + (10 + i) })));
  assert.deepEqual(r.map(x => x.status).sort(), [201, 201, 409, 409, 409, 409, 409, 409]);
  assert.deepEqual((await listado(s)).map(c => c.estilista).sort(), ['e1', 'e2']);
  const { d } = await pide('GET', `/publico/${s.slug}/horarios?servicio=s1&desde=${MARTES}`);
  assert.ok(!d.dias[MARTES].includes('10:00') && d.dias[MARTES].includes('10:45'));
});

test('reservas no válidas se rechazan', async () => {
  const s = await nuevoSalon('reglas');
  for (const x of [{ hora: '08:00' }, { hora: '19:45' }, { hora: '10:07' }, { fecha: '2027-01-10' }, { fecha: '2027-01-01' }, { servicio: 'zz' }, { estilista: 'e9' }, { tel: '123' }, { cliente: ' ' }, { fecha: '2027-02-30' }])
    assert.ok([400, 409].includes((await reserva(s, x)).status), JSON.stringify(x));
  for (const hora of ['09:00', '11:00', '13:00']) assert.equal((await reserva(s, { hora })).status, 201);
  assert.equal((await reserva(s, { hora: '15:00', tel: '+52 1 998 123 4567' })).status, 409); // tope por teléfono
  await pide('PUT', '/salon', { nombre: s.nombre, config: { ...s.config, enLinea: false } }, s.cookie);
  assert.equal((await reserva(s, { hora: '17:00', tel: '9980000000' })).status, 409);
});

test('la clienta cancela con su enlace y el lugar se libera', async () => {
  const s = await nuevoSalon('cancela'), { d } = await reserva(s);
  assert.equal((await pide('GET', '/cita/' + d.token)).d.hora, '10:00');
  assert.equal((await reserva(s, { tel: '9980000001' })).status, 409);
  assert.equal((await pide('POST', `/cita/${d.token}/cancelar`, {})).status, 200);
  assert.equal((await pide('POST', `/cita/${d.token}/cancelar`, {})).status, 409);
  assert.equal((await reserva(s, { tel: '9980000001' })).status, 201);
  // Editar desde el panel no debe reactivar una cita que la clienta canceló.
  const c = (await listado(s)).find(x => x.estado === 'cancelada');
  assert.equal((await pide('PUT', '/citas/' + c.id, cita({ estado: 'activa' }), s.cookie)).d.estado, 'cancelada');
});

test('eliminar se puede deshacer; no se quita a un estilista con citas', async () => {
  const s = await nuevoSalon('panel'), { d: c } = await pide('POST', '/citas', cita(), s.cookie);
  const sin = { nombre: s.nombre, config: { ...s.config, estilistas: [] } };
  assert.equal((await pide('PUT', '/salon', sin, s.cookie)).status, 409);
  await pide('PUT', `/citas/${c.id}/estado`, { estado: 'eliminada' }, s.cookie);
  assert.equal((await listado(s)).length, 0);
  await pide('PUT', `/citas/${c.id}/estado`, { estado: 'activa' }, s.cookie);
  assert.equal((await listado(s)).length, 1);
});

test('cambiar la contraseña cierra las otras sesiones', async () => {
  const s = await nuevoSalon('clave');
  const otra = await pide('POST', '/entrar', { correo: 'clave@ejemplo.com', clave: 'secreta123' });
  assert.equal((await pide('POST', '/clave', { actual: 'no', nueva: 'nueva-clave' }, s.cookie)).status, 403);
  const r = await pide('POST', '/clave', { actual: 'secreta123', nueva: 'nueva-clave' }, s.cookie);
  assert.equal((await pide('GET', '/salon', null, otra.cookie)).status, 401);
  assert.equal((await pide('GET', '/salon', null, r.cookie)).status, 200);
});

test('las escrituras que no son JSON se rechazan', async () => {
  const r = await fetch(base + '/api/salir', { method: 'POST', body: 'a=1', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  assert.equal(r.status, 415);
});
