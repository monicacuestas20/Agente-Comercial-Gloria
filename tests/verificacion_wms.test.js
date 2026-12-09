import test from 'node:test';
import assert from 'node:assert/strict';
import {verificarDisponibilidadPorFecha as evaluar} from '../lib/verificacion-wms.js';
const hoy='2027-01-15',lun='2027-01-18',mar='2027-01-19';
const e=(fecha,cajas,id_producto='PRD-002')=>({fecha,cajas,id_producto});
const l=(cajas,fecha_vencimiento='2027-08-10',calidad='LIBERADO',id_producto='PRD-002')=>({cajas,fecha_vencimiento,calidad,id_producto});
const p=(cajas,fecha_disponibilidad=mar,estado='CONDICIONAL',id_producto='PRD-002')=>({cajas,fecha_disponibilidad,estado,id_producto});

test('Antes del picking: 60 para lunes, 40 en stock y 20 el martes => faltan 20 el lunes',()=>{
  assert.deepEqual(evaluar({hoy,entregas:[e(lun,60)],lotes:[l(40)],produccion:[p(20)]}),[{id_producto:'PRD-002',fecha:lun,requeridas:60,despachadas:0,fisico_vigente:40,produccion_liberada:0,pendiente_calidad:0,respaldadas:40,faltantes:20,estado:'RIESGO'}]);
});

test('PC4: 360 para lunes, 340 físicas y 20 martes => solo evaporada en riesgo',()=>{
  const r=evaluar({hoy,entregas:[e(lun,180,'PRD-001'),e(lun,60),e(lun,120,'PRD-003')],lotes:[l(180,'2027-05-12','LIBERADO','PRD-001'),l(40),l(120,'2027-02-02','LIBERADO','PRD-003')],produccion:[p(20)]});
  assert.equal(r.length,3);assert.deepEqual(r.filter(x=>x.estado==='RIESGO').map(x=>({producto:x.id_producto,faltan:x.faltantes})),[{producto:'PRD-002',faltan:20}]);
});

test('Promesa renegociada: 40 lunes respaldadas; 20 martes siguen condicionadas a QM',()=>{
  const r=evaluar({hoy,entregas:[e(lun,40),e(mar,20)],lotes:[l(40)],produccion:[p(20)]});
  assert.deepEqual(r.map(x=>x.estado),['RESPALDADA','CONDICIONAL_QM']);
  assert.deepEqual(r.map(x=>x.pendiente_calidad),[0,20]);
});

test('FEFO respeta dos fechas: usa primero el lote que vence antes, sin contar dos veces',()=>{
  const r=evaluar({hoy,entregas:[e(lun,40),e(mar,20)],lotes:[l(40,'2027-01-19'),l(20,'2027-02-10')]});
  assert.deepEqual(r.map(x=>x.faltantes),[0,0]);
  assert.deepEqual(r.map(x=>x.fisico_vigente),[40,20]);
});

test('Stock vencido en la fecha comprometida no respalda una entrega futura',()=>{
  const r=evaluar({hoy,entregas:[e(mar,60)],lotes:[l(60,'2027-01-18')]});
  assert.equal(r[0].faltantes,60);assert.equal(r[0].estado,'RIESGO');
});

test('Un lote bloqueado por Calidad no respalda el pedido',()=>{
  const r=evaluar({hoy,entregas:[e(lun,60)],lotes:[l(60,'2027-08-10','BLOQUEADO')]});
  assert.equal(r[0].faltantes,60);
});

test('Despachos anteriores cuentan una vez; las reservas restantes no duplican los envíos',()=>{
  const r=evaluar({hoy,entregas:[e(lun,40),e(mar,20)],lotes:[l(20)],guias:[{fecha:lun,lineas:[e(lun,40)]}]});
  assert.deepEqual(r.map(x=>x.estado),['DESPACHADA','RESPALDADA']);
  assert.deepEqual(r.map(x=>x.despachadas),[40,0]);
});

test('Promesa vencida sin despacho se indica atrasada, nunca cubierta con el stock de hoy',()=>{
  const r=evaluar({hoy:'2027-01-20',entregas:[e(lun,60)],lotes:[l(60)]});
  assert.equal(r[0].estado,'ATRASADA');assert.equal(r[0].faltantes,60);
});

test('Producción liberada solo respalda la promesa desde su disponibilidad',()=>{
  const r=evaluar({hoy,entregas:[e(lun,20),e(mar,20)],produccion:[p(40,mar,'LIBERADA')]});
  assert.deepEqual(r.map(x=>x.estado),['RIESGO','RESPALDADA']);
  assert.deepEqual(r.map(x=>x.produccion_liberada),[0,20]);
});
