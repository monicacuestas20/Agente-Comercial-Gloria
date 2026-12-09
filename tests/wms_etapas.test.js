import test from 'node:test';
import assert from 'node:assert/strict';
import {estadoEtapasWms,validarPickingWms,validarPackingWms,EVENTO_PICKING,EVENTO_PACKING} from '../lib/wms-etapas.js';
import {registrarPickingWms,confirmarPackingWms,despachar,liberarProduccion,seguimiento,decidirCambioEntrega,responderClienteCambio,prepararPedido} from '../lib/recorrido.js';
import {repoMemoria} from './repo_memoria.mjs';
const VIE='2026-12-11',LUN='2026-12-14',MAR='2026-12-15',ID='pedido-wms';
const pedido=(lineas,entregas=lineas.map(l=>({id_producto:l.id_producto,cajas:l.cajas,fecha:LUN})))=>({id_pedido:ID,id_cliente:'CLI-LA-001',estado:'REGISTRADO',total:1000,forma_pago:'CONTADO',lineas:lineas.map(l=>({...l,precio_unitario:10,descuento_pct:0})),entregas});
const h={id_pedido:ID,hoy:VIE};
const elegir=(id_producto,cajas,origen='LOTE',referencia='LOT-'+id_producto)=>({id_producto,cajas,origen,referencia});
const casoNormal=()=>repoMemoria({pedido:pedido([{id_producto:'PRD-001',cajas:60}]),reservado:[{id_producto:'PRD-001',cajas:60}]});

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
  await assert.rejects(()=>despachar(repo,h),/bloqueado|parcial no autorizado/i);
  const sol=r.preparacion.solicitud;
  await decidirCambioEntrega(repo,{...h,id_solicitud:sol.id,decision:'APROBAR'});
  await responderClienteCambio(repo,{...h,id_solicitud:sol.id,aceptar:true});
  const g=await despachar(repo,h);assert.equal(g.lineas.reduce((t,l)=>t+l.cajas,0),340);
  await liberarProduccion(repo,h);
  await assert.rejects(()=>registrarPickingWms(repo,{...h,lineas:[elegir('PRD-002',20,'PRODUCCION','PLAN-PRD-002')]}),/no está disponible hasta/i);
  await registrarPickingWms(repo,{...h,fecha:MAR,lineas:[elegir('PRD-002',20,'PRODUCCION','PLAN-PRD-002')]});
  await confirmarPackingWms(repo,{...h,fecha:MAR});
  const g2=await despachar(repo,h);
  assert.deepEqual(g2.lineas,[{id_producto:'PRD-002',cajas:20}]);
});

test('WMS03: entregas parciales acordadas desde el inicio no requieren renegociación',async()=>{
  const repo=repoMemoria({pedido:pedido([{id_producto:'PRD-001',cajas:60}],[{id_producto:'PRD-001',cajas:40,fecha:LUN},{id_producto:'PRD-001',cajas:20,fecha:MAR}]),reservado:[{id_producto:'PRD-001',cajas:60}]});
  await registrarPickingWms(repo,{...h,lineas:[elegir('PRD-001',40)]});
  const p=await confirmarPackingWms(repo,h);
  assert.equal(p.cajas,40);
  assert.equal(p.preparacion.solicitud,null,'No debería proponerse cambiar una promesa ya parcial');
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
