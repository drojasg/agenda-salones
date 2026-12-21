// Revisa y limpia todo lo que llega del navegador.
export class Invalido extends Error {
  constructor(msg, status = 400) { super(msg); this.status = status; }
}
const falla = (msg, status) => { throw new Invalido(msg, status); };

export const texto = (v, max, campo, obligatorio = true) => {
  const t = typeof v === 'string' ? v.trim() : '';
  if (obligatorio && !t) falla(`Falta: ${campo}.`);
  if (t.length > max) falla(`${campo} es demasiado largo.`);
  return t;
};
export const fecha = v => {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v)) falla('La fecha no es válida.');
  const d = new Date(v + 'T00:00:00Z');
  if (isNaN(d) || d.toISOString().slice(0, 10) !== v) falla('La fecha no es válida.');
  return v;
};
export const hora = v => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)) ? v : falla('La hora no es válida.');
export const uuid = v => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v) ? v : falla('No existe esa cita.', 404);
const entero = (v, a, b, campo) => Number.isInteger(v) && v >= a && v <= b ? v : falla(`${campo} debe estar entre ${a} y ${b}.`);

/** Teléfono mexicano de 10 dígitos; acepta espacios, guiones y +52. */
export const telefono = v => {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.length === 13 && d.startsWith('521')) d = d.slice(3);
  if (d.length === 12 && d.startsWith('52')) d = d.slice(2);
  return d.length === 10 ? d : falla('Escribe un teléfono de 10 dígitos.');
};
export const correo = v => {
  const t = texto(v, 200, 'Correo').toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) ? t : falla('El correo no es válido.');
};
export const clave = v => typeof v === 'string' && v.length >= 8 && v.length <= 200 ? v : falla('La contraseña debe tener al menos 8 caracteres.');

const lista = (v, max, campo) => Array.isArray(v) && v.length <= max ? v : falla(`${campo}: lista no válida.`);
const dias = v => [...new Set(lista(v, 7, 'Días').map(d => entero(d, 0, 6, 'Día')))].sort();
const idCorto = v => typeof v === 'string' && /^[a-z0-9]{1,24}$/.test(v) ? v : falla('Identificador no válido.');
const sinRepetir = (l, campo) => new Set(l.map(x => x.id)).size === l.length ? l : falla(`${campo}: hay repetidos.`);

export const ZONAS = ['America/Cancun', 'America/Mexico_City', 'America/Chihuahua', 'America/Ciudad_Juarez',
  'America/Hermosillo', 'America/Mazatlan', 'America/Tijuana', 'America/Matamoros'];

export function config(c) {
  if (!c || typeof c !== 'object') falla('Ajustes no válidos.');
  const servicios = sinRepetir(lista(c.servicios, 100, 'Servicios').map(s => ({
    id: idCorto(s?.id), n: texto(s.n, 80, 'Nombre del servicio'), m: entero(s.m, 5, 720, 'Los minutos de un servicio'),
    precio: s.precio == null ? null : entero(s.precio, 0, 1000000, 'El precio'),
  })), 'Servicios');
  const ids = new Set(servicios.map(s => s.id));
  const estilistas = sinRepetir(lista(c.estilistas, 50, 'Estilistas').map(e => ({
    id: idCorto(e?.id), nombre: texto(e.nombre, 60, 'Nombre del estilista'),
    color: /^#[0-9a-f]{6}$/i.test(e.color) ? e.color : falla('Color no válido.'),
    dias: e.dias == null ? null : dias(e.dias), // null = todos los días que abre el salón
    servicios: e.servicios == null ? null : lista(e.servicios, 100, 'Servicios').filter(x => ids.has(x)), // null = todos
  })), 'Estilistas');
  const r = {
    zona: ZONAS.includes(c.zona) ? c.zona : falla('Zona horaria no válida.'),
    telefono: texto(c.telefono, 30, 'Teléfono', false), direccion: texto(c.direccion, 200, 'Dirección', false),
    abre: hora(c.abre), cierra: hora(c.cierra), dias: dias(c.dias),
    cierres: [...new Set(lista(c.cierres, 200, 'Días cerrados').map(fecha))].sort(),
    enLinea: c.enLinea === true,
    anticipa: entero(c.anticipa, 0, 10080, 'La anticipación'), maxDias: entero(c.maxDias, 1, 365, 'Los días a futuro'),
    estilistas, servicios,
  };
  if (r.cierra <= r.abre) falla('La hora de cierre debe ser después de la de apertura.');
  return r;
}

export const configInicial = () => ({
  zona: 'America/Cancun', telefono: '', direccion: '', abre: '09:00', cierra: '20:00', dias: [1, 2, 3, 4, 5, 6],
  cierres: [], enLinea: false, anticipa: 60, maxDias: 45, estilistas: [],
  servicios: [['Corte de dama', 45], ['Corte de caballero', 30], ['Tinte', 90], ['Mechas / rayos', 120], ['Peinado', 45],
    ['Manicure', 45], ['Pedicure', 60], ['Tratamiento capilar', 60]].map(([n, m], i) => ({ id: 's' + (i + 1), n, m, precio: null })),
});
