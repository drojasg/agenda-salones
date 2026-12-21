import { $, api } from './comun.js';
const registro = location.pathname === '/registro', f = $('f');
if (registro) {
  $('tit').textContent = $('ok').textContent = 'Crear cuenta del salón';
  document.querySelectorAll('[data-reg]').forEach(l => { l.hidden = false; l.querySelector('input').required = true; });
  f.clave.minLength = 8; f.clave.autocomplete = 'new-password';
  $('otro').innerHTML = '¿Ya tienes cuenta? <a href="/">Entra aquí</a>.';
} else $('otro').innerHTML = '¿Tienes un código de invitación? <a href="/registro">Crea la cuenta de tu salón</a>.';

f.addEventListener('submit', async ev => {
  ev.preventDefault();
  $('ok').disabled = true; $('err').hidden = true;
  try {
    await api('POST', registro ? '/registro' : '/entrar', Object.fromEntries(new FormData(f)));
    location.href = '/panel';
  } catch (e) { $('err').textContent = e.message; $('err').hidden = false; $('ok').disabled = false; }
});
