// Finanzas ampliada: cobranza y mora, notas de crédito, banco, caja, gastos, asientos y cierre. GET: panel. POST: una acción con su actor fijado por el servidor.
// Las decisiones de la Jefatura sobre casos escalados y los topes se hacen en /api/compras (misma tabla de casos y de parámetros).
import {enSimulacion} from '../lib/db.js';
import {respuesta,errorJson,metodo,falla} from '../lib/http.js';
import {conRepoCxp,configurarFinanzas} from '../lib/cxp-db.js';
import {revisarCartera,registrarPromesaPago,solicitarProrroga,emitirNotaCredito,conciliarExtracto,proyectarFlujoCaja,solicitarGasto,contabilizar,prepararCierre,firmarCierre,indicadoresGerenciales,panelFin} from '../lib/fin.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const id=(v,nombre)=>{if(typeof v!=='string'||!UUID.test(v))falla(`${nombre} inválido.`);return v;};
const texto=(v,max=500)=>String(v??'').slice(0,max);
const opcional=v=>v==null||v===''?undefined:Number(v);
const acciones={revisar_cartera:revisarCartera,promesa_pago:registrarPromesaPago,prorroga:solicitarProrroga,nota_credito:emitirNotaCredito,conciliar_extracto:conciliarExtracto,
  proyectar_caja:proyectarFlujoCaja,solicitar_gasto:solicitarGasto,contabilizar,preparar_cierre:prepararCierre,firmar_cierre:firmarCierre,indicadores:indicadoresGerenciales};
// Solo datos de negocio; el actor y el reloj los fija el servidor.
const lineasExtracto=v=>{
  if(Array.isArray(v))return v.slice(0,2000);
  return String(v||'').split('\n').map(l=>l.trim()).filter(Boolean).slice(0,2000).map(l=>{const [fecha,monto,referencia,...d]=l.split(/[;,]/).map(x=>x.trim());return {fecha,monto:Number(monto),referencia,descripcion:d.join(' ')};});
};
const argumentos={
  revisar_cartera:()=>({}),indicadores:()=>({}),contabilizar:()=>({}),
  promesa_pago:x=>({id_cxc:id(x.id_cxc,'Cuenta por cobrar'),fecha:texto(x.fecha,10),monto:opcional(x.monto)}),
  prorroga:x=>({id_cxc:id(x.id_cxc,'Cuenta por cobrar'),dias:Number(x.dias),motivo:texto(x.motivo,200)}),
  nota_credito:x=>({id_factura:id(x.id_factura,'Factura'),monto:Number(x.monto),motivo:texto(x.motivo,30)}),
  conciliar_extracto:x=>({referencia:texto(x.referencia,60),saldo_inicial:opcional(x.saldo_inicial),saldo_final:opcional(x.saldo_final),lineas:lineasExtracto(x.lineas)}),
  proyectar_caja:x=>({saldo_inicial:opcional(x.saldo_inicial)}),
  solicitar_gasto:x=>({id_proveedor:id(x.id_proveedor,'Proveedor'),concepto:texto(x.concepto,200),monto:Number(x.monto)}),
  preparar_cierre:x=>({periodo:x.periodo?texto(x.periodo,7):undefined}),
  firmar_cierre:x=>({id_cierre:id(x.id_cierre,'Cierre')})
};
const JEFA='Jefatura de Finanzas (demo)';
const actorDe=accion=>accion==='firmar_cierre'?JEFA:accion==='solicitar_gasto'?'Agente de Mantenimiento':'Agente de Finanzas';

async function atender(req,res){
  try{
    metodo(req,['GET','POST']);
    if(!(await configurarFinanzas(req.headers['x-demo-session'])))falla('Instala sql/12_finanzas_ampliada.sql en la base de prueba.',503);
    if(req.method==='GET')return respuesta(res,200,{ok:true,panel:await conRepoCxp(panelFin)});
    const accion=req.body?.accion;
    if(!Object.hasOwn(acciones,accion))falla('Acción no reconocida.');
    const args={...argumentos[accion](req.body||{}),actor:actorDe(accion)};
    if(accion==='solicitar_gasto')args.solicitante=args.actor;
    const salida=await conRepoCxp(async repo=>({r:await acciones[accion](repo,args),panel:await panelFin(repo)}));
    respuesta(res,200,{ok:true,resultado:salida.r,panel:salida.panel});
  }catch(err){errorJson(res,err);}
}
export default async function handler(req,res){
  try{await enSimulacion(req,()=>atender(req,res));}catch(err){errorJson(res,err);}
}
