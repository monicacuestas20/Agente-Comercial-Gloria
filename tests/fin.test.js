// Finanzas ampliada: cobranza y mora, notas de crédito, banco, caja, gastos, asientos y cierre sobre las tablas del recorrido (solo lectura).
import test from 'node:test';
import assert from 'node:assert/strict';
import {repoMemoria} from './cxp_memoria.mjs';
import {revisarCartera,registrarPromesaPago,solicitarProrroga,emitirNotaCredito,conciliarExtracto,proyectarFlujoCaja,solicitarGasto,contabilizar,prepararCierre,firmarCierre,carteraNeta,panelFin} from '../lib/fin.js';
import {registrarProveedor,decidirCaso,fijarParametro,proponerLotePago,panelCompras} from '../lib/cxp.js';

const JEFA='Jefatura de Finanzas (demo)';
function sembrar(repo,{saldo=1180,vence='2026-12-01'}={}){
  repo.tablas._facturas.push({id:'f1',id_pedido:'p1',numero:'F001-1',fecha:'2026-11-20',lineas:[{id_producto:'UHT',cajas:10,precio_unitario:100,descuento_pct:0,subtotal:1000}],subtotal:1000,igv:180,total:1180,estado:'EMITIDA'});
  repo.tablas._cxc.push({id:'c1',id_pedido:'p1',id_factura:'f1',monto:1180,vencimiento:vence,saldo,estado:'PENDIENTE',numero:'F001-1',fecha:'2026-11-20',id_cliente:'CLI-1',razon_social:'Bodega Norte'});
  if(saldo<1180)repo.tablas._cobros.push({id:'b1',id_pedido:'p1',id_cxc:'c1',monto:1180-saldo,fecha:'2026-12-02',medio:'SIMULADO:REF-1'});
}
const originalCxc=repo=>JSON.stringify(repo.tablas._cxc);

test('Mora: recordatorio, suspensión y mora crítica escalan; no se toca la cuenta por cobrar del recorrido',async()=>{
  const repo=repoMemoria();sembrar(repo,{vence:'2026-09-01'});
  const antes=originalCxc(repo);
  const r=await revisarCartera(repo,{hoy:'2026-12-14'});
  assert.equal(r.mora[0].accion,'SUSPENDER');
  assert.equal((await repo.listar('suspensiones_credito',{})).at(-1).activa,true);
  assert.equal((await repo.listar('casos_finanzas',{tipo:'MORA_CRITICA'})).length,1);
  await revisarCartera(repo,{hoy:'2026-12-14'});
  assert.equal((await repo.listar('casos_finanzas',{tipo:'MORA_CRITICA'})).length,1,'no duplica el caso');
  assert.equal(originalCxc(repo),antes);
});
test('Prórroga: dentro del tope se concede (vencimiento efectivo); fuera escala y la Jefatura la aprueba',async()=>{
  const repo=repoMemoria();sembrar(repo);
  const a=await solicitarProrroga(repo,{id_cxc:'c1',dias:10,hoy:'2026-12-05'});
  assert.equal(a.decision,'CONCEDER');
  assert.equal((await carteraNeta(repo))[0].vencimiento,'2026-12-11');
  assert.equal(repo.tablas._cxc[0].vencimiento,'2026-12-01','el recorrido no cambia');
  const b=await solicitarProrroga(repo,{id_cxc:'c1',dias:5,hoy:'2026-12-05'});
  assert.equal(b.decision,'ESCALAR');
  await assert.rejects(()=>decidirCaso(repo,{id_caso:b.caso.id,decision:'APROBAR',comentario:'ok',actor:'Agente de Finanzas'}));
  await decidirCaso(repo,{id_caso:b.caso.id,decision:'APROBAR',comentario:'Cliente histórico',actor:JEFA,hoy:'2026-12-05'});
  assert.equal((await carteraNeta(repo))[0].vencimiento,'2026-12-16');
});
test('Promesa de pago: valida y no cambia el vencimiento',async()=>{
  const repo=repoMemoria();sembrar(repo);
  await assert.rejects(()=>registrarPromesaPago(repo,{id_cxc:'c1',fecha:'2026-12-01',hoy:'2026-12-05'}),/pasado/);
  const r=await registrarPromesaPago(repo,{id_cxc:'c1',fecha:'2026-12-20',monto:500,hoy:'2026-12-05'});
  assert.equal(r.vencimiento,'2026-12-01');
});
test('Nota de crédito: dentro del tope la emite el agente; sobre el tope va a la Jefatura; reduce el saldo neto sin tocar el recorrido',async()=>{
  const repo=repoMemoria();sembrar(repo);
  const a=await emitirNotaCredito(repo,{id_factura:'f1',monto:180,motivo:'MERMA',hoy:'2026-12-05'});
  assert.equal(a.estado,'EMITIDA');
  assert.equal((await carteraNeta(repo))[0].saldo,1000);
  assert.equal(repo.tablas._cxc[0].saldo,1180);
  await assert.rejects(()=>emitirNotaCredito(repo,{id_factura:'f1',monto:5000,motivo:'MERMA'}),/supera lo facturado/);
  await fijarParametro(repo,{clave:'nc_max_monto',valor:100,actor:JEFA,hoy:'2026-12-05'});
  const b=await emitirNotaCredito(repo,{id_factura:'f1',monto:200,motivo:'DEVOLUCION',hoy:'2026-12-05'});
  assert.equal(b.estado,'ESCALADA');
  await decidirCaso(repo,{id_caso:b.caso.id,decision:'APROBAR',comentario:'Devolución verificada',actor:JEFA,hoy:'2026-12-05'});
  assert.equal((await repo.listar('notas_credito',{})).length,2);
  assert.equal((await carteraNeta(repo))[0].saldo,800);
});
test('Banco: concilia contra cobros y pagos del ERP; un abono sin factura queda por identificar; un duplicado escala',async()=>{
  const repo=repoMemoria();sembrar(repo,{saldo:680});
  const r=await conciliarExtracto(repo,{hoy:'2026-12-05',referencia:'EXT-1',saldo_final:9000,lineas:[
    {fecha:'2026-12-02',monto:500,referencia:'REF-1'},{fecha:'2026-12-03',monto:300,referencia:'ABONO-X'},
    {fecha:'2026-12-04',monto:50,referencia:'DUP'},{fecha:'2026-12-04',monto:50,referencia:'DUP'}]});
  assert.equal(r.conteo.CONCILIADO,1);
  assert.ok(r.acciones.some(x=>x.accion==='ABONO_POR_IDENTIFICAR'));
  assert.equal((await repo.listar('casos_finanzas',{tipo:'RECLAMO_BANCO'})).length,1);
  assert.equal(r.control,0);
});
test('Caja: parte del saldo del extracto, proyecta cobros y pagos, y alerta bajo la caja mínima; el lote usa ese saldo',async()=>{
  const repo=repoMemoria();sembrar(repo);
  await conciliarExtracto(repo,{hoy:'2026-12-05',saldo_final:100,lineas:[{fecha:'2026-12-04',monto:100,referencia:'Z'}]});
  await registrarPromesaPago(repo,{id_cxc:'c1',fecha:'2026-12-10',monto:1000,hoy:'2026-12-05'});
  const p=await proyectarFlujoCaja(repo,{hoy:'2026-12-05'});
  assert.equal(p.saldo_inicial,100);
  assert.equal(p.saldo_final,1280);
  const prov=await registrarProveedor(repo,{ruc:'20100000011',razon_social:'Envases',cuenta_bancaria:'0021940000000000011',hoy:'2026-12-05'});
  await repo.insertar('cuentas_por_pagar',{id_factura_prov:'x',id_proveedor:prov.id,numero:'FP-1',monto:5000,saldo:5000,vencimiento:'2026-12-06',estado:'PENDIENTE'});
  const lote=await proponerLotePago(repo,{hoy:'2026-12-05'});
  assert.equal(lote.caja_disponible,100,'usa el saldo del último extracto');
  assert.equal(lote.lote,null);
});
test('Gasto: bajo el tope se aprueba y genera una OC de Mantenimiento; sobre el tope escala y la Jefatura decide',async()=>{
  const repo=repoMemoria();
  const prov=await registrarProveedor(repo,{ruc:'20100000022',razon_social:'Repuestos SAC',cuenta_bancaria:'0021940000000000022',hoy:'2026-12-05'});
  const a=await solicitarGasto(repo,{id_proveedor:prov.id,concepto:'Rodamientos',monto:800,hoy:'2026-12-05'});
  assert.equal(a.decision,'APROBAR');assert.equal(a.oc.origen,'MANTENIMIENTO');
  const b=await solicitarGasto(repo,{id_proveedor:prov.id,concepto:'Motor',monto:5000,hoy:'2026-12-05'});
  assert.equal(b.decision,'ESCALAR');
  await decidirCaso(repo,{id_caso:b.caso.id,decision:'RECHAZAR',comentario:'Fuera de presupuesto',actor:JEFA,hoy:'2026-12-05'});
  assert.equal((await repo.listar('solicitudes_gasto',{id:b.solicitud.id}))[0].estado,'RECHAZADA');
});
test('Contabilidad: un asiento por documento (idempotente), cuadra con los auxiliares y el cierre lo firma una persona',async()=>{
  const repo=repoMemoria();sembrar(repo,{saldo:680});
  const c1=await contabilizar(repo,{hoy:'2026-12-14'});
  assert.equal(c1.por_tipo.VENTA,1);assert.equal(c1.por_tipo.COBRO,1);
  assert.equal((await contabilizar(repo,{hoy:'2026-12-14'})).creados,0);
  const prep=await prepararCierre(repo,{hoy:'2026-12-14',periodo:'2026-12'});
  assert.equal(prep.auxiliares.cuadra,true);
  await assert.rejects(()=>firmarCierre(repo,{id_cierre:prep.cierre.id,actor:'Agente de Finanzas'}),/persona responsable/);
  assert.equal((await firmarCierre(repo,{id_cierre:prep.cierre.id,actor:JEFA,hoy:'2026-12-14'})).estado,'CERRADO');
  await assert.rejects(()=>prepararCierre(repo,{hoy:'2026-12-14',periodo:'2026-12'}),/ya está cerrado/);
});
test('El cierre se bloquea si hay casos abiertos de Finanzas',async()=>{
  const repo=repoMemoria();sembrar(repo,{vence:'2026-09-01'});
  await revisarCartera(repo,{hoy:'2026-12-14'});
  const prep=await prepararCierre(repo,{hoy:'2026-12-14',periodo:'2026-12'});
  assert.equal(prep.evaluacion.puede_firmarse,false);
  await assert.rejects(()=>firmarCierre(repo,{id_cierre:prep.cierre.id,actor:JEFA}),/No se puede firmar/);
});
test('Panel y parámetros: la Jefatura ve todos los FIN y puede editarlos (incluido un booleano)',async()=>{
  const repo=repoMemoria();sembrar(repo);
  const pc=await panelCompras(repo);
  const claves=pc.parametros.map(x=>x.clave);
  for(const k of ['nc_max_monto','prorroga_max_dias','dias_mora_suspension','ajuste_bancario_max','caja_minima','gasto_max','lote_pago_max'])assert.ok(claves.includes(k),k);
  assert.ok(pc.parametros.every(x=>/^FIN-/.test(x.flujo)));
  await fijarParametro(repo,{clave:'mora_suspende_credito',valor:'false',actor:JEFA,hoy:'2026-12-05'});
  assert.equal((await panelCompras(repo)).parametros.find(x=>x.clave==='mora_suspende_credito').valor,false);
  await assert.rejects(()=>fijarParametro(repo,{clave:'nc_max_monto',valor:5,actor:'Agente de Finanzas'}));
  const f=await panelFin(repo,{hoy:'2026-12-14'});
  assert.equal(f.filas.length,1);assert.equal(f.resumen.por_cobrar,1180);
});
