import { $, api, esc, fechaTexto, horaTexto } from './comun.js';

const slug = location.pathname.split('/')[2], base = '/publico/' + slug, app = $('app');
let salon, dias = {}, error = '', paso = 'servicio';
const el = { servicio: null, estilista: null, fecha: '', hora: '' }; // lo elegido; estilista '' = cualquiera
const datos = { cliente: '', tel: '', notas: '' };
const suma = (f, n) => { const d = new Date(f + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const precio = p => p == null ? '' : ' · $' + p.toLocaleString('es-MX');
const quienes = () => salon.estilistas.filter(e => !e.servicios || e.servicios.includes(el.servicio.id));

const resumen = (paso, txt) => `<div class="elegido"><span>${txt}</span><button type="button" data-ir="${paso}">Cambiar</button></div>`;
const hechos = {
  servicio: () => resumen('servicio', `<b>${esc(el.servicio.n)}</b><br><span class="ayuda">${el.servicio.m} min${precio(el.servicio.precio)}</span>`),
  estilista: () => quienes().length > 1 ? resumen('estilista', `Con <b>${esc(quienes().find(e => e.id === el.estilista)?.nombre ?? 'quien esté disponible')}</b>`) : '',
  hora: () => resumen('hora', `<b>${esc(fechaTexto(el.fecha))}, ${horaTexto(el.hora)}</b>`),
};
const vistas = {
  servicio: () => `<h2>¿Qué te vas a hacer?</h2><div class="opciones">${salon.servicios.map(s =>
    `<button type="button" class="op" data-servicio="${esc(s.id)}"><span>${esc(s.n)}</span><small>${s.m} min${precio(s.precio)}</small></button>`).join('')}</div>`,
  estilista: () => `${hechos.servicio()}<h2>¿Con quién?</h2><div class="opciones"><button type="button" class="op" data-estilista="">Quien esté disponible</button>${quienes().map(e =>
    `<button type="button" class="op" data-estilista="${esc(e.id)}">${esc(e.nombre)}</button>`).join('')}</div>`,
  hora: () => {
    const fechas = Object.keys(dias).sort(), horas = dias[el.fecha] || [], fin = suma(salon.hoy, salon.maxDias);
    const grupo = (t, l) => l.length ? `<h3>${t}</h3>${l.map(h => `<button type="button" data-hora="${h}">${horaTexto(h).replace(/ .*/, '')}</button>`).join('')}` : '';
    return `${hechos.servicio()}${hechos.estilista()}<h2>¿Qué día y a qué hora?</h2>
      ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
      <div class="dias">${fechas.map(f => `<button type="button" data-fecha="${f}" ${dias[f].length ? '' : 'disabled'} class="${f === el.fecha ? 'on' : ''}" aria-label="${esc(fechaTexto(f))}${dias[f].length ? '' : ', sin horarios'}"><small>${fechaTexto(f, { weekday: 'short' })}</small>${Number(f.slice(8))}<small>${fechaTexto(f, { month: 'short' })}</small></button>`).join('')}
        ${fechas.length && fechas.at(-1) < fin ? '<button type="button" data-mas>Más días</button>' : ''}</div>
      ${el.fecha ? `<div class="horario">${grupo('Mañana', horas.filter(h => h < '12'))}${grupo('Tarde', horas.filter(h => h >= '12'))}</div>`
        : '<p class="ayuda">No hay horarios libres en estos días. Prueba con más días o con otra persona.</p>'}`;
  },
  datos: () => `${hechos.servicio()}${hechos.estilista()}${hechos.hora()}<h2>Tus datos</h2>
    <form id="fd" style="display:grid;gap:12px">
      <label>Nombre<input name="cliente" required maxlength="80" autocomplete="name" value="${esc(datos.cliente)}"></label>
      <label>Teléfono (10 dígitos)<input name="tel" type="tel" required autocomplete="tel" value="${esc(datos.tel)}"></label>
      <label>Notas (opcional)<textarea name="notas" maxlength="300">${esc(datos.notas)}</textarea></label>
      <p class="error" id="err" role="alert" hidden></p>
      <button class="prim" id="ok">Confirmar cita</button>
      <p class="ayuda">Al confirmar aceptas el <a href="/s/${esc(slug)}/privacidad" target="_blank">aviso de privacidad</a>.</p>
    </form>`,
};
const pinta = p => {
  const izq = paso === p ? app.querySelector('.dias')?.scrollLeft : 0;
  paso = p; app.innerHTML = `<div class="tarjeta">${vistas[p]()}</div>`;
  if (izq) app.querySelector('.dias').scrollLeft = izq;
};

async function traeHorarios(desde) {
  const q = new URLSearchParams({ servicio: el.servicio.id, desde, ...(el.estilista && { estilista: el.estilista }) });
  const r = await api('GET', `${base}/horarios?${q}`), fin = suma(salon.hoy, salon.maxDias);
  for (const [f, h] of Object.entries(r.dias)) if (f <= fin) dias[f] = h;
  if (!dias[el.fecha]?.length) el.fecha = Object.keys(dias).sort().find(f => dias[f].length) || '';
}
async function irAHoras() {
  dias = {};
  app.innerHTML = '<div class="tarjeta"><p>Buscando horarios…</p></div>';
  await traeHorarios(salon.hoy);
  pinta('hora');
}
const irAEstilista = () => { el.estilista = ''; return quienes().length > 1 ? pinta('estilista') : irAHoras(); };
const fallo = e => { app.innerHTML = `<div class="tarjeta"><p class="error" role="alert">${esc(e.message)}</p><button type="button" data-ir="servicio">Volver a empezar</button></div>`; };

app.addEventListener('click', async ev => {
  const b = ev.target.closest('button'), d = b?.dataset;
  if (!d) return;
  try {
    if (d.servicio) { el.servicio = salon.servicios.find(s => s.id === d.servicio); error = ''; await irAEstilista(); }
    else if (d.estilista != null) { el.estilista = d.estilista; error = ''; await irAHoras(); }
    else if (d.fecha) { el.fecha = d.fecha; pinta('hora'); }
    else if ('mas' in d) { b.disabled = true; await traeHorarios(suma(Object.keys(dias).sort().at(-1), 1)); pinta('hora'); }
    else if (d.hora) { el.hora = d.hora; error = ''; pinta('datos'); app.querySelector('[name=cliente]').focus(); }
    else if (d.ir === 'hora') await irAHoras();
    else if (d.ir) pinta(d.ir);
  } catch (e) { fallo(e); }
});
app.addEventListener('input', ev => { if (ev.target.name in datos) datos[ev.target.name] = ev.target.value; });
app.addEventListener('submit', async ev => {
  ev.preventDefault();
  $('ok').disabled = true; $('err').hidden = true;
  try {
    const r = await api('POST', base + '/reservar', { servicio: el.servicio.id, estilista: el.estilista, fecha: el.fecha, hora: el.hora, ...datos });
    location.href = '/cita/' + r.token + '?nueva';
  } catch (e) {
    if (e.status === 409 && /horario/.test(e.message)) { error = e.message; await irAHoras().catch(fallo); return; }
    $('err').textContent = e.message; $('err').hidden = false; $('ok').disabled = false;
  }
});

try {
  salon = await api('GET', base);
  document.title = 'Reservar en ' + salon.nombre;
  $('nombre').textContent = salon.nombre;
  $('datos').textContent = [salon.direccion, salon.telefono].filter(Boolean).join(' · ');
  $('priv').href = `/s/${slug}/privacidad`;
  if (salon.recibe) pinta('servicio');
  else app.innerHTML = `<div class="tarjeta"><h2>Por ahora no recibimos reservas en línea</h2><p>${salon.telefono ? 'Llámanos al ' + esc(salon.telefono) + '.' : 'Comunícate directamente con el salón.'}</p></div>`;
} catch (e) { app.innerHTML = `<div class="tarjeta"><p>${esc(e.message)}</p></div>`; }
