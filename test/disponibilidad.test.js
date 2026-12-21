import test from 'node:test';
import assert from 'node:assert/strict';
import { aHora, ahoraEn, libres, quienesHacen } from '../src/disponibilidad.js';

const cfg = { abre: '09:00', cierra: '12:00', dias: [1, 2, 3, 4, 5, 6], cierres: ['2027-01-06'], anticipa: 60, maxDias: 30 };
const ana = { id: 'a', dias: null }, corte = { id: 's1', m: 45 };
const ahora = { fecha: '2027-01-04', min: 8 * 60 }; // lunes 8:00
const h = (...a) => libres(...a).map(aHora);

test('ofrece horarios que caben antes del cierre', () => {
  assert.deepEqual(h(cfg, ana, corte, '2027-01-05', [], ahora), ['09:00', '09:30', '10:00', '10:30', '11:00']);
});
test('quita lo ocupado y ofrece el final de cada cita', () => {
  const citas = [{ estilista: 'a', inicio: 570, dur: 45 }, { estilista: 'b', inicio: 540, dur: 180 }];
  assert.deepEqual(h(cfg, ana, corte, '2027-01-05', citas, ahora), ['10:15', '10:30', '11:00']);
});
test('respeta la anticipación, incluso cruzando la medianoche', () => {
  assert.deepEqual(h(cfg, ana, corte, '2027-01-04', [], { fecha: '2027-01-04', min: 540 }), ['10:00', '10:30', '11:00']);
  assert.deepEqual(h({ ...cfg, anticipa: 720 }, ana, corte, '2027-01-05', [], { fecha: '2027-01-04', min: 22 * 60 + 30 }), ['10:30', '11:00']);
});
test('no ofrece domingos, días cerrados, pasados ni demasiado lejanos', () => {
  for (const f of ['2027-01-10', '2027-01-06', '2027-01-02', '2027-02-10']) assert.deepEqual(h(cfg, ana, corte, f, [], ahora), [], f);
  assert.deepEqual(h(cfg, { ...ana, dias: [1] }, corte, '2027-01-05', [], ahora), []);
});
test('filtra estilistas por servicio y usa la zona del salón', () => {
  assert.deepEqual(quienesHacen({ estilistas: [{ id: 'a', servicios: null }, { id: 'b', servicios: ['s2'] }] }, 's1').map(e => e.id), ['a']);
  assert.deepEqual(ahoraEn('America/Cancun', new Date('2027-01-05T03:30:00Z')), { fecha: '2027-01-04', min: 22 * 60 + 30 });
});
