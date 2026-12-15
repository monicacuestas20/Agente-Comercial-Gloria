// Cuentas por pagar y proveedores. GET: panel completo. POST: una acción con su actor fijado por el servidor.
import {enSimulacion} from '../lib/db.js';
import {respuesta,errorJson,metodo,falla} from '../lib/http.js';
import {conRepoCxp,configurarFinanzas} from '../lib/cxp-db.js';
import '../lib/fin.js'; // registra cómo se ejecutan las decisiones de la Jefatura sobre prórrogas, notas de crédito y gastos
import {registrarProveedor,cambiarCuentaProveedor,emitirOrdenCompra,registrarRecepcionCompra,registrarFacturaProveedor,solicitarAprobacionDiferencia,proponerLotePago,aplicarPagoLote,
  decidirCaso,fijarParametro,registrarProductoProveedor,cambiarPrecioCatalogo,confirmarOrdenProveedor,ordenDesdeCatalogo,facturaDesdeOrden,cargarProveedoresDemo,casoDemoEgresos,panelCompras} from '../lib/cxp.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const id=(v,nombre)=>{if(typeof v!=='string'||!UUID.test(v))falla(`${nombre} inválido.`);return v;};
const texto=(v,max=500)=>String(v??'').slice(0,max);
const opcional=v=>v==null||v===''?undefined:Number(v);
const acciones={
  proveedor:()=>registrarProveedor,cuenta_proveedor:()=>cambiarCuentaProveedor,orden_compra:()=>ordenDesdeCatalogo,recepcion_compra:()=>registrarRecepcionCompra,
  catalogo:()=>registrarProductoProveedor,precio_catalogo:()=>cambiarPrecioCatalogo,confirmar_oc:()=>confirmarOrdenProveedor,factura_proveedor:()=>facturaDesdeOrden,aprobar_diferencia:()=>solicitarAprobacionDiferencia,proponer_lote:()=>proponerLotePago,
  aplicar_pago:()=>aplicarPagoLote,decidir_caso:()=>decidirCaso,fijar_parametro:()=>fijarParametro,cargar_demo:()=>cargarProveedoresDemo,caso_demo:()=>casoDemoEgresos
};
// Solo se aceptan datos de negocio. El actor y el reloj los fija el servidor, no el navegador.
const argumentos={
  proveedor:x=>({ruc:texto(x.ruc,11),razon_social:texto(x.razon_social,160),cuenta_bancaria:texto(x.cuenta_bancaria,30)}),
  cuenta_proveedor:x=>({id_proveedor:id(x.id_proveedor,'Proveedor'),cuenta_bancaria:texto(x.cuenta_bancaria,30)}),
  catalogo:x=>({id_proveedor:id(x.id_proveedor,'Proveedor'),producto:texto(x.producto,200),precio_unitario:Number(x.precio_unitario)}),
  precio_catalogo:x=>({id_item:id(x.id_item,'Producto'),id_proveedor:id(x.id_proveedor,'Proveedor'),precio_unitario:Number(x.precio_unitario)}),
  confirmar_oc:x=>({id_oc:id(x.id_oc,'Orden'),id_proveedor:id(x.id_proveedor,'Proveedor'),fecha_entrega:texto(x.fecha_entrega,10)}),
  orden_compra:x=>({id_item:id(x.id_item,'Producto'),origen:texto(x.origen,20),cantidad:Number(x.cantidad)}),
  recepcion_compra:x=>({id_oc:id(x.id_oc,'Orden de compra'),cantidad:Number(x.cantidad),fecha:x.fecha?texto(x.fecha,10):undefined,recibido_por:texto(x.recibido_por,80)}),
  factura_proveedor:x=>({id_proveedor:id(x.id_proveedor,'Proveedor'),id_oc:id(x.id_oc,'Orden de compra'),numero:texto(x.numero,40),cantidad:Number(x.cantidad),
    fecha:texto(x.fecha,10),vencimiento:texto(x.vencimiento,10),reemplaza:x.reemplaza?id(x.reemplaza,'Factura a reemplazar'):undefined}),
  aprobar_diferencia:x=>({id_factura:id(x.id_factura,'Factura de proveedor'),motivo:texto(x.motivo)}),
  proponer_lote:x=>({caja_disponible:opcional(x.caja_disponible)}),
  aplicar_pago:x=>({id_lote:id(x.id_lote,'Lote de pago'),referencia_banco:texto(x.referencia_banco,60),fecha:x.fecha?texto(x.fecha,10):undefined}),
  decidir_caso:x=>({id_caso:id(x.id_caso,'Caso'),decision:x.decision,comentario:texto(x.comentario),verificacion_bancaria:x.verificacion_bancaria===true,evidencia_bancaria:texto(x.evidencia_bancaria)}),
  fijar_parametro:x=>({clave:texto(x.clave,60),valor:x.valor}),
  cargar_demo:()=>({}),
  caso_demo:x=>({caja_disponible:opcional(x.caja_disponible)})
};
// Quién actúa en cada acción. La Jefatura de Finanzas (persona) solo decide casos escalados y fija topes; lo operativo es del agente u otra área.
const JEFA='Jefatura de Finanzas (demo)';
const JEFATURA_DECIDE=new Set(['decidir_caso','fijar_parametro']);
const ACTOR={catalogo:'Proveedor',precio_catalogo:'Proveedor',confirmar_oc:'Proveedor',factura_proveedor:'Proveedor',recepcion_compra:'Agente de Almacén'};
const actorDe=(accion,body)=>JEFATURA_DECIDE.has(accion)?JEFA
  :accion==='orden_compra'?(body.origen==='MANTENIMIENTO'?'Agente de Mantenimiento':'Agente de Planeamiento')
  :ACTOR[accion]||'Agente de Finanzas';

async function atender(req,res){
  try{
    metodo(req,['GET','POST']);
    await configurarFinanzas(req.headers['x-demo-session']);
    if(req.method==='GET')return respuesta(res,200,{ok:true,panel:await conRepoCxp(panelCompras)});
    const accion=req.body?.accion;
    if(!Object.hasOwn(acciones,accion))falla('Acción no reconocida.');
    const args={...argumentos[accion](req.body||{}),actor:actorDe(accion,req.body||{})};
    const resultado=await conRepoCxp(async repo=>{
      const r=await acciones[accion]()(repo,args);
      return {r,panel:await panelCompras(repo)};
    });
    respuesta(res,200,{ok:true,resultado:resultado.r,panel:resultado.panel});
  }catch(err){errorJson(res,err);}
}
export default async function handler(req,res){
  try{await enSimulacion(req,()=>atender(req,res));}catch(err){errorJson(res,err);}
}
