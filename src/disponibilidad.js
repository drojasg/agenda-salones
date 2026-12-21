// Cálculo de horarios libres. Sin base de datos, para poder probarlo aparte.
export const PASO = 30; // minutos entre horarios ofrecidos

export const aMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const aHora = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

export function sumaDias(fecha, n) {
  const d = new Date(fecha + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const diaSemana = fecha => new Date(fecha + 'T00:00:00Z').getUTCDay();

/** Fecha y minuto actuales en la zona horaria del salón. */
export function ahoraEn(zona, instante = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(instante).map(x => [x.type, x.value]));
  return { fecha: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
}

/** Estilistas que hacen el servicio. */
export const quienesHacen = (cfg, servicioId) =>
  cfg.estilistas.filter(e => !e.servicios || e.servicios.includes(servicioId));

/**
 * Horarios libres de un estilista en una fecha, en minutos desde medianoche.
 * citas: las citas activas del salón ese día [{estilista, inicio, dur}]
 */
export function libres(cfg, estilista, servicio, fecha, citas, ahora) {
  const ds = diaSemana(fecha);
  if (!cfg.dias.includes(ds) || cfg.cierres.includes(fecha)) return [];
  if (estilista.dias && !estilista.dias.includes(ds)) return [];
  if (fecha < ahora.fecha || fecha > sumaDias(ahora.fecha, cfg.maxDias)) return [];

  const abre = aMin(cfg.abre), cierra = aMin(cfg.cierra);
  // Minuto mínimo reservable, contado desde la medianoche de `fecha`.
  const diasFaltan = Math.round((Date.parse(fecha) - Date.parse(ahora.fecha)) / 86400000);
  const desde = Math.max(abre, ahora.min + cfg.anticipa - diasFaltan * 1440);

  const ocupadas = citas.filter(c => c.estilista === estilista.id);
  const inicios = new Set();
  for (let m = abre; m < cierra; m += PASO) inicios.add(m);
  // También se ofrece el final de cada cita, para no dejar huecos muertos.
  for (const c of ocupadas) inicios.add(c.inicio + c.dur);

  return [...inicios]
    .filter(m => m >= desde && m + servicio.m <= cierra)
    .filter(m => !ocupadas.some(c => c.inicio < m + servicio.m && c.inicio + c.dur > m))
    .sort((a, b) => a - b);
}
