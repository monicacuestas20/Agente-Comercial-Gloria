import test from 'node:test';
import assert from 'node:assert/strict';
import {repoMemoria} from './repo_memoria.mjs';
import {seguimiento,registrarPickingWms,confirmarPackingWms,crearBorradorGuia,confirmarVentanaRecepcion,planificarTransporte} from '../lib/recorrido.js';
import {panelVentanaCliente,vistaTransporte,vistaAlmacen} from '../public/recorrido-ui.js';

const ID='ped-prueba-horarios',HOY='2026-12-11',FECHA='2026-12-14';
const h={id_pedido:ID,hoy:HOY};
const helpers={
  esc:x=>String(x??''),day:x=>String(x??''),
  fechaLarga:x=>String(x??''),money:x=>'S/ '+Number(x||0).toFixed(2),
  badge:(t)=>'<span class="badge">'+t+'</span>',
  button:(t,a='')=>'<button '+a+'>'+t+'</button>',
  head:(icon,t,desc)=>'<h1>'+t+'</h1><p>'+desc+'</p>'
};
const nombres={'PRD-001':'Leche UHT Gloria Entera 1 L'};
const repo=()=>repoMemoria({pedido:{
  id_pedido:ID,id_cliente:'CLI-LA-001',estado:'REGISTRADO',total:1000,forma_pago:'CONTADO',
  lineas:[{id_producto:'PRD-001',cajas:60,precio_unitario:10,descuento_pct:0}],
  entregas:[{id_producto:'PRD-001',cajas:60,fecha:FECHA}]},
  reservado:[{id_producto:'PRD-001',cajas:60}]
});

test('Cliente: puede ver la fecha sin horario por defecto y confirmarlo de forma explícita',async()=>{
  const mem=repo(),seg=await seguimiento(mem,ID,h);
  const html=panelVentanaCliente(seg,helpers);
  assert.match(html,/Falta tu confirmación/);
  assert.match(html,/data-rec="confirmar_ventana"/);
  assert.match(html,/Selecciona un horario/);
  assert.doesNotMatch(html,/Horario confirmado/);
  assert.match(html,/2026-12-14/);
  await confirmarVentanaRecepcion(mem,{...h,fecha_entrega:FECHA,ventana:'12:00–16:00'});
  const confirmado=panelVentanaCliente(await seguimiento(mem,ID,h),helpers);
  assert.match(confirmado,/Horario confirmado/);
  assert.match(confirmado,/Disponible para recibir: 12:00–16:00/);
});

test('TMS: no ofrece una ventana automática; la interfaz desbloquea planificación tras confirmación',async()=>{
  const mem=repo();
  await registrarPickingWms(mem,{...h,lineas:[{origen:'LOTE',referencia:'LOT-PRD-001',id_producto:'PRD-001',cajas:60}]});
  await confirmarPackingWms(mem,h);
  await crearBorradorGuia(mem,h);
  let seg=await seguimiento(mem,ID,h);
  let t=vistaTransporte(seg,helpers,nombres);
  assert.match(t,/Pendiente de confirmación/);
  assert.match(t,/data-rec="tms_planificar" disabled/);
  assert.doesNotMatch(t,/<select data-ventana>/);
  let a=vistaAlmacen(seg,helpers,nombres);
  assert.doesNotMatch(a,/Horarios de recepción del cliente|Ventana de recepción|Por confirmar/);
  assert.match(t,/Horarios de recepción del cliente/);
  await confirmarVentanaRecepcion(mem,{...h,fecha_entrega:FECHA,ventana:'08:00–12:00'});
  seg=await seguimiento(mem,ID,h);
  t=vistaTransporte(seg,helpers,nombres);
  assert.match(t,/data-rec="tms_planificar"/);
  assert.doesNotMatch(t,/data-rec="tms_planificar" disabled/);
  assert.match(t,/08:00–12:00/);
  a=vistaAlmacen(seg,helpers,nombres);
  assert.doesNotMatch(a,/Horarios de recepción del cliente|Ventana de recepción|08:00–12:00/);
  await planificarTransporte(mem,{...h,fecha:FECHA});
  t=vistaTransporte(await seguimiento(mem,ID,h),helpers,nombres);
  assert.match(t,/Horario de recepción confirmado/);
  assert.match(t,/Salida estimada:<\/b> 08:05/);
  assert.match(t,/Llegada estimada:<\/b> 09:00/);
});
