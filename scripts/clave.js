// Restablece la contraseña de un salón que la olvidó:  npm run clave -- correo@salon.com
import { randomBytes } from 'node:crypto';
import { hashClave } from '../src/auth.js';
import { crearPool } from '../src/db.js';

const correo = process.argv[2]?.trim().toLowerCase();
if (!correo) { console.error('Uso: npm run clave -- correo@salon.com'); process.exit(1); }
const pool = crearPool(), nueva = randomBytes(9).toString('base64url');
const { rows } = await pool.query('UPDATE usuarios SET clave=$2 WHERE correo=$1 RETURNING id', [correo, await hashClave(nueva)]);
if (rows[0]) {
  await pool.query('DELETE FROM sesiones WHERE usuario_id=$1', [rows[0].id]);
  console.log(`Contraseña temporal de ${correo}: ${nueva}\nPídele que la cambie en Ajustes.`);
} else console.log('No hay ninguna cuenta con ese correo.');
await pool.end();
