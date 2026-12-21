import { crearApp } from './src/app.js';
import { crearPool, limpiar, migrar } from './src/db.js';

const pool = crearPool();
await migrar(pool);
const limpieza = () => limpiar(pool).catch(e => console.error('Limpieza:', e.message));
limpieza();
setInterval(limpieza, 24 * 3600 * 1000);

const codigoRegistro = process.env.CODIGO_REGISTRO;
if (!codigoRegistro) console.warn('Sin CODIGO_REGISTRO: nadie puede crear cuentas nuevas.');
const puerto = process.env.PORT || 3000;
crearApp({ pool, codigoRegistro }).listen(puerto, () => console.log(`Agenda lista en el puerto ${puerto}`));
