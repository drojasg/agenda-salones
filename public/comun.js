export const $ = i => document.getElementById(i);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function api(metodo, ruta, cuerpo) {
  let r;
  try {
    r = await fetch('/api' + ruta, { method: metodo, headers: cuerpo ? { 'Content-Type': 'application/json' } : {}, body: cuerpo && JSON.stringify(cuerpo) });
  } catch { throw new Error('Sin conexión. Revisa tu internet.'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || 'Algo falló. Intenta de nuevo.'), { status: r.status });
  return d;
}

// Las fechas del salón son "AAAA-MM-DD"; se leen en UTC para que no se muevan con la zona del teléfono.
export const fechaTexto = (f, op = { weekday: 'long', day: 'numeric', month: 'long' }) =>
  new Intl.DateTimeFormat('es-MX', { ...op, timeZone: 'UTC' }).format(new Date(f + 'T00:00:00Z'));
export const horaTexto = h => {
  const [H, M] = h.split(':').map(Number);
  return `${H % 12 || 12}:${String(M).padStart(2, '0')} ${H < 12 ? 'a.m.' : 'p.m.'}`;
};
