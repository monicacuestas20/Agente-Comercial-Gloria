import test from 'node:test';
import assert from 'node:assert/strict';
import {estadoEtapasWms,validarPickingWms,validarPackingWms,EVENTO_PICKING,EVENTO_PACKING} from '../lib/wms-etapas.js';
import {registrarPickingWms,confirmarPackingWms,despachar,liberarProduccion,seguimiento,decidirCambioEntrega,responderClienteCambio,prepararPedido,crearBorradorGuia,planificarTransporte,emitirGuiaSimulada,confirmarRecepcion,confirmarVentanaRecepcion} from '../lib/recorrido.js';
import {ubicacionDemo,estadoDocumental,EVENTO_BORRADOR,EVENTO_PLAN,EVENTO_EMISION} from '../lib/documentos-wms-tms.js';
import {repoMemoria} from './repo_memoria.mjs';
const VIE='2026-12-11',LUN='2026-12-14',MAR='2026-12-15',ID='pedido-wms';
const pedido=(lineas,entregas=lineas.map(l=>({id_producto:l.id_producto,cajas:l.cajas,fecha:LUN})))=>({id_pedido:ID,id_cliente:'CLI-LA-001',estado:'REGISTRADO',total:1000,forma_pago:'CONTADO',lineas:lineas.map(l=>({...l,precio_unitario:10,descuento_pct:0})),entregas});
const h={id_pedido:ID,hoy:VIE};
const elegir=(id_producto,cajas,origen='LOTE',referencia='LOT-'+id_producto)=>({id_producto,cajas,origen,referencia});
const casoNormal=()=>repoMemoria({pedido:pedido([{id_producto:'PRD-001',cajas:60}]),reservado:[{id_producto:'PRD-001',cajas:60}]});
const prepararGuia=async(repo,fecha=LUN)=>{
  const borrador=await crearBorradorGuia(repo,h);
  await confirmarVentanaRecepcion(repo,{...h,fecha_entrega:fecha,ventana:'08:00–12:00'});
  await planificarTransporte(repo,{...h,fecha,vehiculo:'VEH-01',ventana:'08:00–12:00'});
  const emision=await emitirGuiaSimulada(repo,h);
  return {borrador,emision};
};

test('WMS03: caso normal — picking por lote, packing y despacho',async()=>{
  const repo=casoNormal();
  const p=await registrarPickingWms(repo,{...h,lineas:[elegir('PRD-001',60)]});
  assert.equal(p.cajas,60);
  assert.equal(repo.tablas.preparaciones.length,0,'picking no equivale a packing');
  await assert.rejects(()=>despachar(repo,h),/No hay cajas preparadas/i);
  const b=await confirmarPackingWms(repo,h);
  assert.equal(b.cajas,60);assert.equal(repo.tablas.preparaciones.length,1);
  const s=await seguimiento(repo,ID,h);
  assert.deepEqual([s.wms.cajas_recogidas,s.wms.cajas_embaladas],[60,60]);
  assert.equal(s.wms.pendiente_packing.length,0);
  await assert.rejects(()=>despachar(repo,h),/guía simulada/i);
  await prepararGuia(repo);
  const g=await despachar(repo,h);
  assert.equal(g.lineas.reduce((t,l)=>t+l.cajas,0),60);
  assert.ok(s.wms.picking.some(x=>x.referencia==='LOT-PRD-001'));
  assert.ok(repo.tablas.bitacora_eventos.some(x=>x.accion===EVENTO_PICKING));
  assert.ok(repo.tablas.bitacora_eventos.some(x=>x.accion===EVENTO_PACKING));
});

test('WMS03: impide embalar sin picking',async()=>{
  const repo=casoNormal();
  await assert.rejects(()=>confirmarPackingWms(repo,h),/Primero registra el picking/i);
});

test('WMS03: protege contra picking duplicado por lote',async()=>{
  const repo=casoNormal();
  await registrarPickingWms(repo,{...h,lineas:[elegir('PRD-001',40)]});
  await assert.rejects(()=>registrarPickingWms(repo,{...h,lineas:[elegir('PRD-001',30)]}),/solo 20|tiene 20/);
  await registrarPickingWms(repo,{...h,lineas:[elegir('PRD-001',20)]});
  const s=await seguimiento(repo,ID,h);assert.equal(s.wms.cajas_recogidas,60);
});

test('WMS03: no permite escoger un lote bloqueado por Calidad',async()=>{
  const repo=repoMemoria({pedido:pedido([{id_producto:'PRD-001',cajas:20}]),reservado:[{id_producto:'PRD-001',cajas:20,calidad:'BLOQUEADO'}]});
  await assert.rejects(()=>registrarPickingWms(repo,{...h,lineas:[elegir('PRD-001',20)]}),/bloqueado|Calidad/i);
});

test('WMS03: no usa un lote vencido en la fecha del picking',async()=>{
  const repo=repoMemoria({pedido:pedido([{id_producto:'PRD-001',cajas:20}]),reservado:[{id_producto:'PRD-001',cajas:20,vence:'2026-12-12'}]});
  await assert.rejects(()=>registrarPickingWms(repo,{...h,fecha:LUN,lineas:[elegir('PRD-001',20)]}),/vence/i);
});

test('WMS03: packing parcial solo contabiliza unidades recogidas y no permite repetirlo',async()=>{
  const repo=casoNormal();
  await registrarPickingWms(repo,{...h,lineas:[elegir('PRD-001',60)]});
  await confirmarPackingWms(repo,{...h,lineas:[elegir('PRD-001',40)]});
  let s=await seguimiento(repo,ID,h);
  assert.equal(s.cifras.preparado,40);assert.equal(s.wms.pendiente_packing[0].cajas,20);
  await assert.rejects(()=>confirmarPackingWms(repo,{...h,lineas:[elegir('PRD-001',30)]}),/solo hay 20/i);
  await confirmarPackingWms(repo,h);
  s=await seguimiento(repo,ID,h);
  assert.equal(s.cifras.preparado,60);assert.equal(s.wms.cajas_embaladas,60);
  assert.equal(s.wms.pendiente_packing.length,0);
});

test('WMS03: riesgo 360/340/20: sin aceptación y aprobación no hay despacho parcial',async()=>{
  const lineas=[{id_producto:'PRD-001',cajas:180},{id_producto:'PRD-002',cajas:60},{id_producto:'PRD-003',cajas:120}];
  const repo=repoMemoria({pedido:pedido(lineas),reservado:lineas.map(l=>({id_producto:l.id_producto,cajas:l.id_producto==='PRD-002'?40:l.cajas})),produccion:[{id_producto:'PRD-002',cajas:20,fecha_disponibilidad:MAR}]});
  await registrarPickingWms(repo,{...h,lineas:[elegir('PRD-001',180),elegir('PRD-002',40),elegir('PRD-003',120)]});
  const r=await confirmarPackingWms(repo,h);
  assert.equal(r.cajas,340);assert.ok(r.preparacion.solicitud,'La excepción abre solicitud de cambio');
  await crearBorradorGuia(repo,h);
  await confirmarVentanaRecepcion(repo,{...h,fecha_entrega:LUN,ventana:'08:00–12:00'});
  await planificarTransporte(repo,{...h,fecha:LUN});
  await assert.rejects(()=>emitirGuiaSimulada(repo,h),/parcial no autorizado|pendiente/i);
  const sol=r.preparacion.solicitud;
  await decidirCambioEntrega(repo,{...h,id_solicitud:sol.id,decision:'APROBAR'});
  await responderClienteCambio(repo,{...h,id_solicitud:sol.id,aceptar:true});
  await emitirGuiaSimulada(repo,h);
  const g=await despachar(repo,h);assert.equal(g.lineas.reduce((t,l)=>t+l.cajas,0),340);
  await liberarProduccion(repo,h);
  await assert.rejects(()=>registrarPickingWms(repo,{...h,lineas:[elegir('PRD-002',20,'PRODUCCION','PLAN-PRD-002')]}),/no está disponible hasta/i);
  await registrarPickingWms(repo,{...h,fecha:MAR,lineas:[elegir('PRD-002',20,'PRODUCCION','PLAN-PRD-002')]});
  await confirmarPackingWms(repo,{...h,fecha:MAR});
  await prepararGuia(repo,MAR);
  const g2=await despachar(repo,h);
  assert.deepEqual(g2.lineas,[{id_producto:'PRD-002',cajas:20}]);
});

test('WMS03: entregas parciales acordadas desde el inicio no requieren renegociación',async()=>{
  const repo=repoMemoria({pedido:pedido([{id_producto:'PRD-001',cajas:60}],[{id_producto:'PRD-001',cajas:40,fecha:LUN},{id_producto:'PRD-001',cajas:20,fecha:MAR}]),reservado:[{id_producto:'PRD-001',cajas:60}]});
  await registrarPickingWms(repo,{...h,lineas:[elegir('PRD-001',40)]});
  const p=await confirmarPackingWms(repo,h);
  assert.equal(p.cajas,40);
  assert.equal(p.preparacion.solicitud,null,'No debería proponerse cambiar una promesa ya parcial');
  await prepararGuia(repo);
  const g=await despachar(repo,h);
  assert.equal(g.lineas.reduce((t,l)=>t+l.cajas,0),40);
});

test('WMS03: el flujo legacy permanece compatible con los pedidos anteriores',async()=>{
  const repo=casoNormal();
  await prepararPedido(repo,h);
  await assert.rejects(()=>registrarPickingWms(repo,{...h,lineas:[elegir('PRD-001',60)]}),/flujo anterior/i);
  const g=await despachar(repo,h);
  assert.equal(g.lineas[0].cajas,60);
});

test('WMS03: validador puro distingue origen de lote y producción y prohíbe duplicados',()=>{
  const bit=[];
  assert.throws(()=>validarPickingWms({pedido:pedido([{id_producto:'PRD-002',cajas:60}]),lotes:[{id_lote:'LOT-A',id_producto:'PRD-002',calidad:'LIBERADO',fecha_vencimiento:'2027-08-01',cajas:60}],produccion:[],bitacora:bit,guias:[],fecha_operacion:VIE,lineas:[elegir('PRD-002',30,'LOTE','LOT-A'),elegir('PRD-002',30,'LOTE','LOT-A')]}),/misma fuente dos veces/i);
});


test('WMS04: un plan requiere borrador; Almacén no emite sin plan TMS',async()=>{
  const repo=casoNormal();
  await registrarPickingWms(repo,{...h,lineas:[elegir('PRD-001',60)]});
  await confirmarPackingWms(repo,h);
  await assert.rejects(()=>planificarTransporte(repo,{...h,fecha:LUN}),/borrador/i);
  await assert.rejects(()=>emitirGuiaSimulada(repo,h),/Transporte debe confirmar/i);
  const b=await crearBorradorGuia(repo,h);
  assert.equal(b.cajas,60);
  await assert.rejects(()=>crearBorradorGuia(repo,h),/borrador abierto/i);
  await confirmarVentanaRecepcion(repo,{...h,fecha_entrega:LUN,ventana:'08:00–12:00'});
  await assert.rejects(()=>planificarTransporte(repo,{...h,fecha:LUN,vehiculo:'VEH-INVALIDO'}),/vehículo/i);
  await planificarTransporte(repo,{...h,fecha:LUN});
  await assert.rejects(()=>planificarTransporte(repo,{...h,fecha:LUN}),/ya tiene un plan/i);
});

test('WMS04: guía simulada emitida en Almacén precede a salida y no cambia con POD',async()=>{
  const repo=casoNormal();
  await registrarPickingWms(repo,{...h,lineas:[elegir('PRD-001',60)]});
  await confirmarPackingWms(repo,h);
  const {emision}=await prepararGuia(repo);
  const previa=await seguimiento(repo,ID,h);
  assert.equal(previa.documentacion.estado,'EMITIDA_SIMULADA');
  assert.equal(previa.cifras.despachado,0);
  assert.equal(previa.documentacion.emision.numero,'GR-001');
  assert.equal(previa.documentacion.emision.fecha_emision,VIE,'La fecha de emisión no puede convertirse en la futura fecha de viaje');
  assert.equal(previa.documentacion.emision.id_evento,emision.id_evento);
  assert.equal(repo.tablas.guias_remision.length,0);
  await assert.rejects(()=>emitirGuiaSimulada(repo,h),/ya fue emitida/i);
  const g=await despachar(repo,h);
  assert.equal(g.numero,emision.numero);
  assert.equal(g.fecha,emision.fecha);
  const despues=await seguimiento(repo,ID,h);
  assert.equal(despues.documentacion.estado,'DESPACHADA');
  assert.equal(despues.documentacion.emision.numero,emision.numero);
  assert.equal(despues.documentacion.plan.transporte.vehiculo,'VEH-01');
  await confirmarRecepcion(repo,{...h,id_guia:g.id,recibido_por:'Ana Pérez',hora:'10:00'});
  const recibida=await seguimiento(repo,ID,h);
  assert.equal(recibida.documentacion.estado,'ENTREGADA');
  assert.equal(recibida.documentacion.emision.fecha_emision,VIE);
  assert.equal(recibida.documentacion.emision.numero,emision.numero);
  assert.equal(repo.tablas.guias_remision.length,1,'La entrega no crea una segunda guía');
  const acciones=repo.tablas.bitacora_eventos.map(b=>b.accion);
  assert.ok(acciones.indexOf(EVENTO_BORRADOR)<acciones.indexOf(EVENTO_PLAN));
  assert.ok(acciones.indexOf(EVENTO_PLAN)<acciones.indexOf(EVENTO_EMISION));
});

test('WMS04: ubicación sintética es estable por lote y no modifica inventario',async()=>{
  const lote={id_lote:'LOT-PRD-001',id_producto:'PRD-001',almacen:'Almacén Central'};
  assert.match(ubicacionDemo(lote),/^ATE-Z\d{2}-R\d{2}-P\d{2}$/);
  assert.equal(ubicacionDemo(lote),ubicacionDemo({...lote}));
  assert.match(ubicacionDemo({...lote,id_producto:'PRD-003'}),/^FRI-/);
  const repo=casoNormal();
  await registrarPickingWms(repo,{...h,lineas:[elegir('PRD-001',60)]});
  const s=await seguimiento(repo,ID,h);
  assert.equal(s.wms.picking[0].ubicacion,ubicacionDemo(lote));
  assert.equal(s.inventario[0].ubicacion,ubicacionDemo(lote));
  assert.equal(s.cifras.despachado,0);
});


// Transporte académico: compatibilidad de conservación y trazabilidad por fuente.
test('TMS: leche fresca no viaja en vehículo seco, y planifica refrigerado',async()=>{
  const repo=repoMemoria({pedido:pedido([{id_producto:'PRD-003',cajas:60}]),reservado:[{id_producto:'PRD-003',cajas:60}]});
  await registrarPickingWms(repo,{...h,lineas:[elegir('PRD-003',60)]});
  await confirmarPackingWms(repo,h);
  await crearBorradorGuia(repo,h);
  await confirmarVentanaRecepcion(repo,{...h,fecha_entrega:LUN,ventana:'12:00–16:00'});
  await assert.rejects(()=>planificarTransporte(repo,{...h,vehiculo:'VEH-01',fecha:LUN}),/refrigerado|cadena de frío/i);
  const plan=await planificarTransporte(repo,{...h,fecha:LUN});
  assert.equal(plan.transporte.vehiculo,'VEH-02');
  assert.equal(plan.transporte.requiere_frio,true);
  const guia=await emitirGuiaSimulada(repo,h);
  assert.equal(guia.estado,'EMITIDA_SIMULADA');
  const salida=await despachar(repo,h);
  assert.equal(salida.transporte.vehiculo,'VEH-02');
});

test('WMS: dos lotes concretos se mantienen en la guía y se descuentan de esas mismas fuentes',async()=>{
  const repo=repoMemoria({pedido:pedido([{id_producto:'PRD-001',cajas:60}]),
    reservado:[{id_producto:'PRD-001',id_lote:'LOT-AAA',cajas:35},{id_producto:'PRD-001',id_lote:'LOT-BBB',cajas:25}]});
  await registrarPickingWms(repo,{...h,lineas:[elegir('PRD-001',35,'LOTE','LOT-AAA'),elegir('PRD-001',25,'LOTE','LOT-BBB')]});
  await confirmarPackingWms(repo,h);
  await prepararGuia(repo);
  const guia=await despachar(repo,h);
  assert.deepEqual(guia.transporte.fuentes.map(x=>[x.referencia,x.cajas]),[['LOT-AAA',35],['LOT-BBB',25]]);
  assert.deepEqual(repo.inventario.salidas.map(x=>[x.referencia,x.cajas]),[['LOT-AAA',35],['LOT-BBB',25]]);
  assert.equal(repo.lotes.length,0);
  const seg=await seguimiento(repo,ID,h);
  assert.equal(seg.cifras.despachado,60);
});

test('TMS: no inventa la ventana del cliente y debe recibirla por ERP',async()=>{
  const repo=casoNormal();
  await registrarPickingWms(repo,{...h,lineas:[elegir('PRD-001',60)]});
  await confirmarPackingWms(repo,h);await crearBorradorGuia(repo,h);
  const antes=await seguimiento(repo,ID,h);
  assert.equal(antes.ventanas_recepcion[0].estado,'PENDIENTE_CLIENTE');
  await assert.rejects(()=>planificarTransporte(repo,{...h,fecha:LUN}),/Falta confirmar con el cliente/);
  await assert.rejects(()=>confirmarVentanaRecepcion(repo,{...h,fecha_entrega:LUN,ventana:'07:00–09:00'}),/horario de recepción disponible/);
  const x=await confirmarVentanaRecepcion(repo,{...h,fecha_entrega:LUN,ventana:'12:00–16:00'});
  assert.equal(x.estado,'CONFIRMADA_CLIENTE');
  const otra=await confirmarVentanaRecepcion(repo,{...h,fecha_entrega:LUN,ventana:'12:00–16:00'});
  assert.equal(otra.ya_confirmada,true);
  await assert.rejects(()=>planificarTransporte(repo,{...h,fecha:LUN,ventana:'08:00–12:00'}),/no coincide/i);
  const plan=await planificarTransporte(repo,{...h,fecha:LUN});
  assert.equal(plan.transporte.ventana_recepcion,'12:00–16:00');
  assert.equal(plan.transporte.hora_salida_estimada,'12:05');
  assert.equal(plan.transporte.hora_llegada_estimada,'13:00');
  const despues=await seguimiento(repo,ID,h);
  assert.equal(despues.ventanas_recepcion[0].estado,'CONFIRMADA_CLIENTE');
  await assert.rejects(()=>confirmarVentanaRecepcion(repo,{...h,fecha_entrega:LUN,ventana:'08:00–12:00'}),/ya está planificada/i);
  assert.equal(repo.tablas.bitacora_eventos.filter(e=>e.accion==='CLIENTE_CONFIRMA_VENTANA').length,1);
});

test('TMS: una nueva fecha de promesa exige confirmar su ventana independientemente',async()=>{
  const repo=repoMemoria({pedido:pedido([{id_producto:'PRD-001',cajas:60}],[
    {id_producto:'PRD-001',cajas:40,fecha:LUN},{id_producto:'PRD-001',cajas:20,fecha:MAR}
  ]),reservado:[{id_producto:'PRD-001',cajas:60}]});
  await confirmarVentanaRecepcion(repo,{...h,fecha_entrega:LUN,ventana:'08:00–12:00'});
  const s=await seguimiento(repo,ID,h);
  assert.equal(s.ventanas_recepcion.length,2);
  assert.equal(s.ventanas_recepcion[1].estado,'PENDIENTE_CLIENTE');
  await assert.rejects(()=>confirmarVentanaRecepcion(repo,{...h,fecha_entrega:'2026-12-30',ventana:'08:00–12:00'}),/no corresponde/);
  await confirmarVentanaRecepcion(repo,{...h,fecha_entrega:MAR,ventana:'12:00–16:00'});
  const fin=await seguimiento(repo,ID,h);
  assert.deepEqual(fin.ventanas_recepcion.map(x=>x.ventana),['08:00–12:00','12:00–16:00']);
});
