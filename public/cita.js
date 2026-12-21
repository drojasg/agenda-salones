import { $, api, esc, fechaTexto, horaTexto } from './comun.js';
const token = location.pathname.split('/')[2], app = $('app');
let seguro = false;

async function carga() {
  const c = await api('GET', '/cita/' + token);
  const nueva = new URLSearchParams(location.search).has('nueva');
  $('nombre').textContent = c.salon;
  $('datos').textContent = [c.direccion, c.telefono].filter(Boolean).join(' · ');
  app.innerHTML = `<div class="tarjeta"><h2>${c.activa ? (nueva ? '¡Listo! Tu cita quedó agendada' : 'Tu cita') : 'Esta cita está cancelada'}</h2>
    <dl><dt>Servicio</dt><dd>${esc(c.servicio)}</dd>${c.estilista ? `<dt>Con</dt><dd>${esc(c.estilista)}</dd>` : ''}
    <dt>Día</dt><dd>${esc(fechaTexto(c.fecha))}</dd><dt>Hora</dt><dd>${horaTexto(c.hora)} (${c.dur} min)</dd></dl>
    ${c.cancelable ? `<p class="ayuda">Guarda el enlace de esta página: aquí puedes consultar o cancelar tu cita.</p>
      <p class="error" id="err" role="alert" hidden></p>
      <div class="acciones"><button type="button" class="peligro izq" id="cancelar">Cancelar cita</button><button type="button" class="prim" id="guardar">Guardar enlace</button></div>`
      : c.activa ? '' : `<a href="/s/${esc(c.slug)}">Agendar otra cita</a>`}</div>`;
}
app.addEventListener('click', async ev => {
  const b = ev.target;
  if (b.id === 'guardar') {
    const url = location.origin + location.pathname;
    try { if (navigator.share) await navigator.share({ title: 'Mi cita', url }); else { await navigator.clipboard.writeText(url); b.textContent = 'Enlace copiado'; } } catch { /* la persona cerró el menú */ }
  }
  if (b.id === 'cancelar') {
    if (!seguro) { seguro = true; b.textContent = '¿Seguro? Toca otra vez'; setTimeout(() => { seguro = false; if (b.isConnected) b.textContent = 'Cancelar cita'; }, 4000); return; }
    try { await api('POST', `/cita/${token}/cancelar`, {}); await carga(); }
    catch (e) { $('err').textContent = e.message; $('err').hidden = false; }
  }
});
carga().catch(e => { app.innerHTML = `<div class="tarjeta"><p>${esc(e.message)}</p></div>`; });
