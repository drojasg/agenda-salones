import { $, api } from './comun.js';
try {
  const s = await api('GET', '/publico/' + location.pathname.split('/')[2]);
  $('nombre').textContent = s.nombre;
  $('resp').textContent = `${s.nombre}${s.direccion ? ', con domicilio en ' + s.direccion : ''}, es responsable de los datos que nos das al reservar.`;
  $('arco').textContent = `Puedes pedir ver, corregir o borrar tus datos, u oponerte a su uso, comunicándote con el salón${s.telefono ? ' al ' + s.telefono : ''}.`;
} catch (e) { $('nombre').textContent = e.message; }
