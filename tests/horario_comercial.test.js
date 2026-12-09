import test from 'node:test';
import assert from 'node:assert/strict';
import {interpretarHorario,aplicarHorario,horariosPendientes,horarioEnFecha} from '../lib/horario-comercial.js';
const entregas=[
{id_producto:'PRD-001',fecha:'2026-12-14',cajas:180},
{id_producto:'PRD-002',fecha:'2026-12-14',cajas:40},
{id_producto:'PRD-003',fecha:'2026-12-14',cajas:120},
{id_producto:'PRD-002',fecha:'2026-12-15',cajas:20}];
test('CRM pregunta y registra un horario por fecha, sin mezclar cantidades',()=>{
  assert.deepEqual(horariosPendientes(entregas),['2026-12-14','2026-12-15']);
  const primero=aplicarHorario(entregas,'2026-12-14','08:00–12:00');
  assert.equal(primero.filter(e=>e.ventana_recepcion).length,3);
  assert.equal(horarioEnFecha(primero,'2026-12-15'),null);
  const ambos=aplicarHorario(primero,'2026-12-15','12:00–16:00');
  assert.deepEqual(horariosPendientes(ambos),[]);
  assert.equal(ambos.reduce((n,x)=>n+x.cajas,0),360);
  assert.equal(horarioEnFecha(ambos,'2026-12-15'),'12:00–16:00');
  assert.throws(()=>aplicarHorario(entregas,'2026-12-19','08:00–12:00'),/no corresponde/);
  assert.throws(()=>aplicarHorario(entregas,'2026-12-14','07:00–10:00'),/válido/);
});
test('Respuestas naturales son explícitas, pero mañana como día no se convierte en horario',()=>{
  assert.equal(interpretarHorario('de 8 a 12'), '08:00–12:00');
  assert.equal(interpretarHorario('08:00–12:00'), '08:00–12:00');
  assert.equal(interpretarHorario('12 a 16'), '12:00–16:00');
  assert.equal(interpretarHorario('por la tarde'), '12:00–16:00');
  assert.equal(interpretarHorario('mañana'),null);
  assert.equal(interpretarHorario('en otro horario'),null);
});
