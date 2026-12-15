import test from 'node:test';
import assert from 'node:assert/strict';
import {responderCEO,areasCEO,responderCEOGlobal} from '../public/ceo-consultas.js';
const r={pedido:{id_pedido:'ped-1',estado:'REGISTRADO',total:7080,forma_pago:'CREDITO'},cliente:{razon_social:'La Alameda'},cifras:{pedido:100,preparado:50,despachado:0,entregado:0,saldo_por_cobrar:0},lineas:[{id_producto:'PRD-001',pedido:100,preparado:50}],finanzas:{facturado:0,cobrado:0,por_facturar:7080},orquestacion:{accion:'Preparar pedido',agente:'Almacén',requiere_persona:true}};
test('CEO consulta preparación sin alterar registros',()=>{const antes=JSON.stringify(r);assert.match(responderCEO('¿Cómo va el picking?',r),/50 de 100/);assert.equal(JSON.stringify(r),antes);});
test('CEO no afirma ubicación GPS sin datos',()=>assert.match(responderCEO('¿Dónde está el conductor?',r),/No hay GPS en vivo/));
test('CEO consulta pago y no inventa facturas',()=>assert.match(responderCEO('¿Cuánto falta cobrar?',r),/Sin facturas registradas/));
test('CEO distingue pedidos y responsable',()=>assert.match(responderCEO('¿Qué sigue?',{...r,pedido:{...r.pedido,id_pedido:'ped-2'}}),/ped-2/));

test('CEO general consulta compras aunque no exista pedido de venta',()=>{const areas=areasCEO('¿Cuánto debemos a proveedores?','');assert.deepEqual(areas,['compras']);const compras={hoy:'2026-12-19',ventana_hasta:'2026-12-26',proveedores:[],ordenes:[],facturas:[],cxp:[{saldo:4720}],lotes:[],casos_jefatura:[]};const antes=JSON.stringify(compras);const r=responderCEOGlobal('¿Cuánto debemos a proveedores?',{areas,compras});assert.match(r.texto,/4,720|4.720|4 720/);assert.match(r.texto,/Autorización no equivale/);assert.equal(JSON.stringify(compras),antes);});
test('CEO distingue falta de datos y cero',()=>{assert.match(responderCEOGlobal('caja',{areas:['finanzas']}).texto,/No hay datos disponibles/);assert.deepEqual(areasCEO('¿Cómo va el picking?','p1'),[]);assert.ok(areasCEO('resumen general').includes('mantenimiento'));});

test('CEO general informa nombres y verificación bancaria sin necesitar ventas',()=>{const areas=areasCEO('proveedores');const r=responderCEOGlobal('proveedores',{areas,compras:{proveedores:[{id:'p',razon_social:'Envases demo',cuenta_verificada:false}],ordenes:[],facturas:[],cxp:[],lotes:[],casos_jefatura:[]}});assert.match(r.texto,/Envases demo.*cuenta por verificar/);});
