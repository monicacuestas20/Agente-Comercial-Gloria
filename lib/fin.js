// Finanzas ampliada del Agente de Finanzas sobre el sistema comercial: cobranza y mora (FIN-05), notas de crédito (FIN-09), conciliación bancaria
// (FIN-07), caja proyectada (FIN-12), gastos (FIN-15), asientos y cierre (FIN-13) e indicadores (FIN-14).
// Repo inyectado, sin IA ni SQL. Solo LEE facturas, cuentas_por_cobrar y cobros del recorrido post-pedido: la prórroga, la nota de crédito y
// la suspensión por mora se guardan en tablas propias y se aplican en el panel de Finanzas, sin modificar el flujo de Comercial, Almacén o Transporte.
// Lo que excede la facultad del agente se escala a la Jefatura de Finanzas con el caso armado.
import {falla} from './http.js';
import {fechaLimaHoy} from './rules.js';
import {AGENTE_FINANZAS,JEFATURA_FINANZAS,rechazarDecisionIA} from './cxp-reglas.js';
import {evento,abrirCaso,parametros,manejadoresCaso,emitirOrdenCompra} from './cxp.js';
import {antiguedad,recordatoriosPendientes,evaluarMora,validarPromesaPago,evaluarProrroga,indicadoresCobro,cruzarBanco,accionPartida,validarExtracto,proyectarCaja,explicarVariacion,diasEntre} from './fin-cartera.js';
import {armarAsiento,costoDe,periodoDe,saldosMayor,conciliarAuxiliares,estadosDelPeriodo,evaluarCierre,validarFirmaCierre,margenFactura,promedio,tiemposRespuesta} from './fin-contable.js';
import {validarNotaCredito,facultadNotaCredito,efectoNotaCredito,evaluarGasto} from './fin-reglas.js';

const dinero=n=>Math.round((Number(n)+Number.EPSILON)*100)/100;
const soles=n=>`S/ ${dinero(n).toFixed(2)}`;
const f10=f=>String(f).slice(0,10);
const reloj=a=>a?.hoy||fechaLimaHoy();
const regla=f=>{try{return f();}catch(e){if(e.status)throw e;falla(e.message);}};
const suma=(a,k)=>a.reduce((t,x)=>t+Number(x[k]||0),0);
const casoAbierto=async(repo,tipo,id_documento)=>(await repo.listar('casos_finanzas',{tipo})).find(c=>c.id_documento===id_documento&&c.estado!=='RESUELTA');

// Cartera del recorrido con lo que Finanzas agrega encima: vencimiento efectivo (última prórroga) y saldo neto de notas de crédito.
export async function carteraNeta(repo){
  const [base,pro,ncs]=await Promise.all([repo.cartera(),repo.listar('prorrogas',{}),repo.listar('notas_credito',{})]);
  return base.map(c=>{
    const pr=pro.filter(x=>x.id_cxc===c.id).at(-1);
    const red=suma(ncs.filter(n=>n.id_cxc===c.id&&n.estado==='EMITIDA'),'reduce_cxc');
    return {...c,saldo:dinero(Math.max(0,Number(c.saldo)-red)),saldo_recorrido:Number(c.saldo),vencimiento:pr?pr.vencimiento_nuevo:f10(c.vencimiento),vencimiento_original:f10(c.vencimiento)};
  });
}
async function suspendidos(repo){
  const m=new Map();
  for(const s of await repo.listar('suspensiones_credito',{}))m.set(s.id_cliente,s.activa);
  return new Set([...m].filter(([,v])=>v).map(([k])=>k));
}

// ======================= FIN-05 · Cartera y cobranza =======================
export async function revisarCartera(repo,a={}){
  const P=await parametros(repo),hoy=reloj(a);
  const cartera=await carteraNeta(repo),abiertas=cartera.filter(c=>Number(c.saldo)>0);
  const enviados=(await repo.listar('bitacora_compras',{evento:'RECORDATORIO_COBRO'})).map(e=>e.id_documento);
  const recordatorios=recordatoriosPendientes(abiertas,hoy,enviados,P);
  for(const r of recordatorios)await evento(repo,hoy,{evento:'RECORDATORIO_COBRO',id_documento:`${r.cuenta.id}:${r.tipo}`,
    accion:`Recordatorio ${r.tipo==='PREVIO'?'antes del vencimiento':'de factura vencida'} al cliente (vía Comercial): ${r.motivo}`,
    regla:r.tipo==='PREVIO'?`FIN-05: recordatorio ${P.recordatorio_dias_antes} días antes del vencimiento.`:'FIN-05: recordatorio después de vencida.',nivel:'N3'});
  const porCliente=new Map(),susp=await suspendidos(repo),nombre={};
  for(const c of abiertas){nombre[c.id_cliente]=c.razon_social;if(!porCliente.has(c.id_cliente))porCliente.set(c.id_cliente,[]);porCliente.get(c.id_cliente).push(c);}
  for(const id of susp)if(!porCliente.has(id))porCliente.set(id,[]);
  const mora=[];
  for(const [id_cliente,cuentas] of porCliente){
    const m=evaluarMora({cuentas,hoy,suspendido:susp.has(id_cliente)},P);
    if(!m.accion)continue;
    mora.push({id_cliente,cliente:nombre[id_cliente]||id_cliente,...m});
    if(m.accion==='SUSPENDER'){
      await repo.insertar('suspensiones_credito',{id_cliente,activa:true,motivo:m.motivo});
      await evento(repo,hoy,{evento:'MORA_DETECTADA',id_documento:id_cliente,accion:`Crédito SUSPENDIDO por mora (${nombre[id_cliente]||id_cliente}): ${m.motivo} Aviso a Comercial y Jefatura Comercial.`,regla:m.regla,nivel:'N3',detalle:m});
    }else if(m.accion==='REACTIVAR'){
      await repo.insertar('suspensiones_credito',{id_cliente,activa:false,motivo:null});
      await evento(repo,hoy,{evento:'DECISION_FINANZAS',id_documento:id_cliente,accion:'Crédito reactivado: el cliente regularizó lo vencido',regla:m.regla,nivel:'N3'});
    }
    if((m.critica||m.accion==='ESCALAR_CRITICA')&&!(await casoAbierto(repo,'MORA_CRITICA',id_cliente)))
      await abrirCaso(repo,hoy,{tipo:'MORA_CRITICA',id_documento:id_cliente,motivo:`${nombre[id_cliente]||id_cliente}: ${m.motivo}`,regla:`FIN-05: mora mayor a ${P.mora_critica_dias} días escala a la Jefatura de Finanzas.`,
        evidencia:{cuentas:cuentas.map(c=>({numero:c.numero,vencimiento:c.vencimiento,saldo:c.saldo}))},expediente:{...m,cliente:nombre[id_cliente]||id_cliente}});
  }
  return {hoy,antiguedad:antiguedad(abiertas,hoy),indicadores:indicadoresCobro({facturas:cartera.map(c=>({...c,total:c.monto})),hoy}),
    recordatorios:recordatorios.map(r=>({id_cxc:r.cuenta.id,tipo:r.tipo,motivo:r.motivo})),mora};
}
export async function registrarPromesaPago(repo,a){
  rechazarDecisionIA(a.origen==='IA'&&a.monto!=null?'IA':null);
  const hoy=reloj(a),c=(await carteraNeta(repo)).find(x=>x.id===a.id_cxc);
  if(!c)falla('Cuenta por cobrar no encontrada.',404);
  const v=regla(()=>validarPromesaPago({fecha:f10(a.fecha||''),monto:a.monto,saldo:c.saldo,hoy}));
  const p=await repo.insertar('promesas_pago',{id_pedido:c.id_pedido,id_cxc:c.id,fecha_promesa:v.fecha,monto:v.monto,registrada_por:a.actor||AGENTE_FINANZAS});
  await evento(repo,hoy,{evento:'PROMESA_PAGO',id_documento:p.id,actor:a.actor||AGENTE_FINANZAS,
    accion:`Promesa de pago: ${soles(v.monto)} de ${c.numero} el ${v.fecha} (vencimiento sin cambios: ${c.vencimiento})`,regla:v.regla,nivel:'N3'});
  return {promesa:p,vencimiento:c.vencimiento};
}
export async function solicitarProrroga(repo,a){
  const P=await parametros(repo),hoy=reloj(a);
  const c=(await carteraNeta(repo)).find(x=>x.id===a.id_cxc);
  if(!c)falla('Cuenta por cobrar no encontrada.',404);
  if(!(Number(c.saldo)>0))falla('La factura ya está cobrada: no necesita prórroga.');
  const previas=(await repo.listar('prorrogas',{id_cxc:c.id})).length;
  const e=regla(()=>evaluarProrroga({dias:a.dias,previas,vencimiento:c.vencimiento},P));
  if(e.decision==='ESCALAR'){
    if(await casoAbierto(repo,'PRORROGA',c.id))falla('Ya hay una prórroga de esta factura esperando a la Jefatura de Finanzas.');
    const caso=await abrirCaso(repo,hoy,{tipo:'PRORROGA',id_documento:c.id,motivo:`${e.motivo} (${c.numero})`,regla:e.regla,
      evidencia:{factura:c.numero,vencimiento:c.vencimiento,saldo:c.saldo},expediente:{solicitud:{id_cxc:c.id,dias:Number(a.dias),motivo:a.motivo||null},previas}});
    return {decision:'ESCALAR',caso};
  }
  await aplicarProrroga(repo,hoy,c,{dias:Number(a.dias),vencimiento_nuevo:e.vencimiento_nuevo,autorizado_por:AGENTE_FINANZAS,regla:e.regla,nivel:e.nivel});
  return {decision:'CONCEDER',vencimiento_nuevo:e.vencimiento_nuevo};
}
async function aplicarProrroga(repo,hoy,c,{dias,vencimiento_nuevo,autorizado_por,regla:rg,nivel}){
  await repo.insertar('prorrogas',{id_pedido:c.id_pedido,id_cxc:c.id,dias,vencimiento_anterior:c.vencimiento,vencimiento_nuevo,autorizado_por});
  const esAgente=autorizado_por===AGENTE_FINANZAS;
  await evento(repo,hoy,{evento:esAgente?'DECISION_FINANZAS':'DECISION_JEFATURA_FINANZAS',id_documento:c.id,agente:esAgente?AGENTE_FINANZAS:JEFATURA_FINANZAS,rol:esAgente?'Finanzas':'Jefatura de Finanzas',actor:autorizado_por,
    accion:`Prórroga de ${dias} días a ${c.numero}: vence ${vencimiento_nuevo} (antes ${c.vencimiento})`,regla:rg,nivel});
}
manejadoresCaso.PRORROGA=async(repo,caso,a,hoy)=>{
  if(a.decision!=='APROBAR')return null;
  const c=(await carteraNeta(repo)).find(x=>x.id===caso.expediente?.solicitud?.id_cxc);
  if(!c)falla('Cuenta por cobrar no encontrada.',404);
  const dias=caso.expediente.solicitud.dias,e=evaluarProrroga({dias,previas:0,vencimiento:c.vencimiento},{prorroga_max_dias:Infinity});
  await aplicarProrroga(repo,hoy,c,{dias,vencimiento_nuevo:e.vencimiento_nuevo,autorizado_por:a.actor,regla:'FIN-05: prórroga fuera de facultad autorizada por la Jefatura de Finanzas.',nivel:'N4'});
  return {vencimiento_nuevo:e.vencimiento_nuevo};
};

// ======================= FIN-09 · Notas de crédito =======================
export async function emitirNotaCredito(repo,a){
  rechazarDecisionIA(a.origen);
  const P=await parametros(repo),hoy=reloj(a);
  const factura=(await repo.facturasCliente()).find(f=>f.id===a.id_factura);
  const previas=(await repo.listar('notas_credito',{id_factura:a.id_factura})).filter(n=>n.estado==='EMITIDA');
  const v=regla(()=>validarNotaCredito({factura,nc_previas:suma(previas,'monto'),monto:a.monto,motivo:a.motivo}));
  const f=facultadNotaCredito({monto:v.monto},P);
  if(f.decision==='ESCALAR'&&!a.autorizado_por){
    const caso=await abrirCaso(repo,hoy,{id_documento:factura.id,tipo:'NC_SOBRE_TOPE',motivo:`Nota de crédito de ${soles(v.monto)} sobre ${factura.numero} (${a.motivo})`,regla:f.regla,
      evidencia:{factura:factura.numero,monto:v.monto,motivo:a.motivo},
      expediente:{factura:{numero:factura.numero,total:factura.total},nc_previas:previas.map(n=>({numero:n.numero,monto:n.monto})),solicitud:{id_factura:factura.id,monto:v.monto,motivo:a.motivo}}});
    return {estado:'ESCALADA',caso,mensaje:`${f.motivo} Pasó a la Jefatura de Finanzas.`};
  }
  const cxc=(await carteraNeta(repo)).find(c=>c.id_factura===factura.id);
  const ef=efectoNotaCredito({monto:v.monto,saldo_cxc:cxc?.saldo||0});
  const numero=`NC-${String((await repo.listar('notas_credito',{})).length+1).padStart(3,'0')}`;
  const nota=await repo.insertar('notas_credito',{id_pedido:factura.id_pedido,id_factura:factura.id,id_cxc:cxc?.id||null,numero,fecha:hoy,motivo:a.motivo,monto:v.monto,reduce_cxc:ef.reduce_cxc,saldo_a_favor:ef.saldo_a_favor,estado:'EMITIDA',autorizado_por:a.autorizado_por||AGENTE_FINANZAS});
  const esAgente=!a.autorizado_por;
  await evento(repo,hoy,{evento:esAgente?'DECISION_FINANZAS':'DECISION_JEFATURA_FINANZAS',id_documento:nota.id,agente:esAgente?AGENTE_FINANZAS:JEFATURA_FINANZAS,rol:esAgente?'Finanzas':'Jefatura de Finanzas',actor:a.autorizado_por||AGENTE_FINANZAS,
    accion:`Emitió ${numero} por ${soles(v.monto)} sobre ${factura.numero} (${a.motivo}); CxC −${soles(ef.reduce_cxc)}${ef.saldo_a_favor?`, saldo a favor ${soles(ef.saldo_a_favor)}`:''}. Aviso a Comercial (afecta margen)`,
    regla:esAgente?f.regla:'FIN-09: NC sobre el tope autorizada por la Jefatura de Finanzas.',nivel:esAgente?'N3':'N4',detalle:{numero,monto:v.monto,...ef}});
  return {estado:'EMITIDA',nota,efecto:ef};
}
manejadoresCaso.NC_SOBRE_TOPE=async(repo,caso,a)=>{
  if(a.decision!=='APROBAR')return null;
  const s=caso.expediente?.solicitud;
  return emitirNotaCredito(repo,{id_factura:s.id_factura,monto:s.monto,motivo:s.motivo,autorizado_por:a.actor,hoy:a.hoy});
};

// ======================= FIN-07 · Conciliación bancaria =======================
const sinPrefijo=m=>String(m||'').replace(/^SIMULADO:?/,'');
async function movimientosErp(repo){
  const cobros=(await repo.cobrosCliente()).map(c=>({id:`COBRO:${c.id}`,referencia:sinPrefijo(c.medio),monto:dinero(c.monto),fecha:f10(c.fecha)}));
  const pagos=(await repo.listar('pagos_proveedor',{})).map(p=>({id:`PAGO:${p.id}`,referencia:p.referencia_banco||'',monto:-dinero(p.monto),fecha:f10(p.fecha)}));
  return [...cobros,...pagos];
}
const desplazar=(f,d)=>new Date(Date.parse(f)+d*864e5).toISOString().slice(0,10);
export async function conciliarExtracto(repo,a){
  rechazarDecisionIA(a.origen);
  const P=await parametros(repo),hoy=reloj(a);
  const banco=regla(()=>validarExtracto(a.lineas));
  const fechas=banco.map(b=>b.fecha).sort(),desde=fechas[0],hasta=fechas.at(-1);
  const erp=(await movimientosErp(repo)).filter(e=>e.fecha>=desplazar(desde,-P.banco_tolerancia_dias)&&e.fecha<=desplazar(hasta,P.banco_tolerancia_dias));
  const r=cruzarBanco({erp,banco},P);
  const ext=await repo.insertar('extractos_bancarios',{referencia:String(a.referencia||`EXT-${hoy}`).slice(0,60),fecha_desde:desde,fecha_hasta:hasta,
    saldo_inicial:a.saldo_inicial==null||a.saldo_inicial===''?null:dinero(a.saldo_inicial),saldo_final:a.saldo_final==null||a.saldo_final===''?null:dinero(a.saldo_final),lineas:banco,
    resultado:{conteo:r.conteo,puente:r.puente,diferencia:r.diferencia,control:r.control},cargado_por:a.actor||'Extracto bancario'});
  await evento(repo,hoy,{evento:'EXTRACTO_BANCARIO',id_documento:ext.id,agente:'Banco',rol:'Banco',actor:a.actor||'Extracto bancario',
    accion:`Extracto ${ext.referencia}: ${banco.length} movimientos frente a ${erp.length} del ERP; diferencia ${soles(r.diferencia)}, control ${soles(r.control)}`,regla:r.regla,nivel:'N3',detalle:{conteo:r.conteo,puente:r.puente}});
  const acciones=[];
  for(const p of r.partidas){
    const x=accionPartida(p,P);
    if(x.accion==='NINGUNA')continue;
    const doc=p.banco?.id||p.erp?.id,idDoc=`${ext.id}:${doc}`;
    if(x.accion==='AJUSTE'){
      await evento(repo,hoy,{evento:'DECISION_FINANZAS',id_documento:idDoc,accion:`Ajuste bancario de ${soles(p.diferencia)} en ${doc}`,regla:x.regla,nivel:'N3',detalle:{partida:p}});
      acciones.push({clase:p.clase,accion:x.accion,id:doc,diferencia:p.diferencia});
    }else if(x.accion==='ESCALAR'){
      const caso=await abrirCaso(repo,hoy,{tipo:p.clase==='DUPLICADO_BANCO'?'RECLAMO_BANCO':'DIFERENCIA_BANCO',id_documento:idDoc,motivo:x.motivo,regla:x.regla,evidencia:{partida:p},expediente:{extracto:ext.referencia,partida:p}});
      acciones.push({clase:p.clase,accion:x.accion,id:doc,caso:caso.id});
    }else{
      // Abono sin identificar o partida por verificar: el agente lo revisa; si no se identifica, lo decide la Jefatura.
      const tipo=x.accion==='ABONO_POR_IDENTIFICAR'?'ABONO_POR_IDENTIFICAR':'VERIFICAR_BANCO';
      const motivo=x.motivo||`Abono de ${soles(p.banco.monto)} sin factura que lo respalde (${p.banco.referencia||p.banco.descripcion||'sin referencia'}).`;
      const caso=await repo.insertar('casos_finanzas',{id_pedido:null,id_documento:idDoc,tipo,motivo,estado:'EN_REVISION',responsable:AGENTE_FINANZAS,nivel:'N3',evidencia:{partida:p},escalado_por:AGENTE_FINANZAS});
      await evento(repo,hoy,{evento:'DECISION_FINANZAS',id_documento:caso.id,accion:`Verificación: ${motivo}`,regla:x.regla,nivel:'N3'});
      acciones.push({clase:p.clase,accion:x.accion,id:doc,caso:caso.id});
    }
  }
  return {extracto:{id:ext.id,referencia:ext.referencia},...r,acciones};
}

// ======================= FIN-12 · Flujo de caja proyectado =======================
// Entradas: saldo de cada CxC (en la fecha prometida si hay promesa, si no en su vencimiento). Salidas: CxP con saldo. Saldo inicial: último extracto con saldo final.
export async function movimientosCaja(repo){
  const movs=[],promesas=await repo.listar('promesas_pago',{});
  for(const c of (await carteraNeta(repo)).filter(c=>Number(c.saldo)>0)){
    const p=promesas.filter(x=>x.id_cxc===c.id).at(-1);
    let resto=Number(c.saldo);
    if(p){const m=Math.min(resto,Number(p.monto));movs.push({fecha:p.fecha_promesa,monto:dinero(m),origen:`Promesa de pago ${c.numero}`,evento:'PROMESA_PAGO',id_documento:c.id});resto=dinero(resto-m);}
    if(resto>0)movs.push({fecha:c.vencimiento,monto:dinero(resto),origen:`Cobro de ${c.numero} (vencimiento)`,evento:'FACTURA_EMITIDA',id_documento:c.id});
  }
  for(const c of (await repo.listar('cuentas_por_pagar',{})).filter(c=>Number(c.saldo)>0))
    movs.push({fecha:f10(c.vencimiento),monto:-dinero(c.saldo),origen:`Pago de ${c.numero} (CxP)`,evento:'FACTURA_PROVEEDOR',id_documento:c.id});
  return movs;
}
export async function proyectarFlujoCaja(repo,a={}){
  const P=await parametros(repo),hoy=reloj(a);
  const ultimo=(await repo.listar('extractos_bancarios',{})).filter(e=>e.saldo_final!=null).at(-1);
  const saldo_inicial=a.saldo_inicial!=null&&a.saldo_inicial!==''?dinero(a.saldo_inicial):ultimo?Number(ultimo.saldo_final):0;
  const movimientos=await movimientosCaja(repo);
  const r=proyectarCaja({saldo_inicial,movimientos,hoy},P);
  const previa=(await repo.listar('proyecciones_caja',{})).at(-1);
  const variacion=previa?explicarVariacion(previa.movimientos,movimientos):[];
  const fila=await repo.insertar('proyecciones_caja',{fecha:hoy,saldo_inicial,movimientos,resultado:{saldo_final:r.saldo_final,alerta:r.alerta,hasta:r.hasta}});
  if(r.alerta){
    const id=`CAJA:${r.alerta.fecha}`;
    if(!(await repo.listar('bitacora_compras',{evento:'ALERTA_CAJA'})).some(e=>e.id_documento===id))
      await evento(repo,hoy,{evento:'ALERTA_CAJA',id_documento:id,accion:`${r.alerta.motivo} Aviso a la Jefatura de Finanzas y a la Jefatura Comercial; el agente prioriza la cobranza.`,regla:r.regla,nivel:'N4',detalle:r.alerta});
  }
  return {...r,id:fila.id,origen_saldo_inicial:a.saldo_inicial!=null&&a.saldo_inicial!==''?'INDICADO':ultimo?`Extracto ${ultimo.referencia}`:'Sin extracto: 0',variacion,
    nota:'Ingresos: CxC (una promesa de pago mueve la proyección, no la contabilidad). Egresos: CxP aprobadas.'};
}

// ======================= FIN-15 · Gastos =======================
export async function solicitarGasto(repo,a){
  rechazarDecisionIA(a.origen_decision);
  const P=await parametros(repo),hoy=reloj(a);
  const prov=(await repo.listar('proveedores',{id:a.id_proveedor}))[0];
  if(!prov)falla('Proveedor no encontrado.',404);
  const e=regla(()=>evaluarGasto({monto:a.monto,concepto:a.concepto},P));
  const solicitante=String(a.solicitante||'Agente de Mantenimiento').slice(0,80);
  const sol=await repo.insertar('solicitudes_gasto',{solicitante,concepto:String(a.concepto).slice(0,200),monto:e.monto,id_proveedor:prov.id,estado:e.decision==='APROBAR'?'APROBADA':'ESCALADA',regla:e.regla,nivel:e.nivel});
  await evento(repo,hoy,{evento:'SOLICITUD_GASTO',id_documento:sol.id,agente:solicitante,rol:'Mantenimiento',actor:solicitante,accion:`Solicitud de gasto de ${soles(e.monto)}: ${sol.concepto} (${prov.razon_social})`,regla:'FIN-15: solicitud validada.',nivel:'N1'});
  if(e.decision==='APROBAR'){
    const oc=await ordenDeGasto(repo,hoy,sol);
    await evento(repo,hoy,{evento:'DECISION_FINANZAS',id_documento:sol.id,accion:`Aprobó el gasto de ${soles(e.monto)} y emitió ${oc.numero}`,regla:e.regla,nivel:e.nivel});
    return {decision:'APROBAR',solicitud:{...sol,estado:'APROBADA',id_oc:oc.id},oc};
  }
  const caso=await abrirCaso(repo,hoy,{tipo:'GASTO_SOBRE_TOPE',id_documento:sol.id,motivo:`${e.motivo} (${sol.concepto})`,regla:e.regla,evidencia:{solicitud:sol.id},
    expediente:{solicitud:sol.id,concepto:sol.concepto,monto:e.monto,proveedor:prov.razon_social,solicitante}});
  return {decision:'ESCALAR',solicitud:sol,caso};
}
// El gasto aprobado se convierte en una orden de compra de Mantenimiento: entra al flujo normal de recepción, factura y cotejo.
async function ordenDeGasto(repo,hoy,sol){
  const oc=await emitirOrdenCompra(repo,{id_proveedor:sol.id_proveedor,origen:'MANTENIMIENTO',descripcion:sol.concepto,requiere_confirmacion:true,cantidad:1,precio_unitario:Number(sol.monto),actor:sol.solicitante,hoy});
  await repo.actualizar('solicitudes_gasto',sol.id,{estado:'APROBADA',id_oc:oc.id});
  return oc;
}
manejadoresCaso.GASTO_SOBRE_TOPE=async(repo,caso,a,hoy)=>{
  const sol=(await repo.listar('solicitudes_gasto',{id:caso.id_documento}))[0];
  if(!sol)falla('Solicitud de gasto no encontrada.',404);
  if(a.decision!=='APROBAR'){await repo.actualizar('solicitudes_gasto',sol.id,{estado:'RECHAZADA',decidido_por:a.actor});return {gasto:'RECHAZADO'};}
  await repo.actualizar('solicitudes_gasto',sol.id,{decidido_por:a.actor});
  return {oc:await ordenDeGasto(repo,hoy,sol)};
};

// ======================= FIN-13 · Contabilización y cierre =======================
export async function contabilizar(repo,a={}){
  rechazarDecisionIA(a.origen_decision);
  const hoy=reloj(a);
  const existentes=new Set((await repo.listar('asientos',{})).map(x=>`${x.tipo}|${x.id_documento}`));
  const cerrados=new Set((await repo.listar('cierres_periodo',{estado:'CERRADO'})).map(c=>c.periodo));
  const costos=await repo.costos(),docs=[];
  for(const f of await repo.facturasCliente())if(f.estado!=='ANULADA')docs.push({tipo:'VENTA',id:f.id,fecha:f10(f.fecha),d:{numero:f.numero,subtotal:f.subtotal,igv:f.igv,total:f.total,costo:costoDe(f.lineas,costos)}});
  for(const c of await repo.cobrosCliente())docs.push({tipo:'COBRO',id:c.id,fecha:f10(c.fecha),d:{monto:c.monto,referencia:sinPrefijo(c.medio)}});
  for(const n of (await repo.listar('notas_credito',{})).filter(n=>n.estado==='EMITIDA'))docs.push({tipo:'NOTA_CREDITO',id:n.id,fecha:f10(n.fecha),d:{monto:n.monto,numero:n.numero}});
  for(const f of await repo.listar('facturas_proveedor',{estado:'APROBADA'}))docs.push({tipo:'COMPRA',id:f.id,fecha:f10(f.fecha),d:{numero:f.numero,subtotal:f.subtotal,igv:f.igv,total:f.total}});
  for(const p of await repo.listar('pagos_proveedor',{}))docs.push({tipo:'PAGO_PROVEEDOR',id:p.id,fecha:f10(p.fecha),d:{monto:p.monto,numero:p.numero}});
  const por_tipo={},bloqueados=[];let creados=0;
  for(const x of docs){
    if(existentes.has(`${x.tipo}|${x.id}`))continue;
    const periodo=periodoDe(x.fecha);
    if(cerrados.has(periodo)){bloqueados.push({tipo:x.tipo,id_documento:x.id,periodo});continue;}
    const as=regla(()=>armarAsiento(x.tipo,x.d));
    await repo.insertar('asientos',{tipo:x.tipo,id_documento:x.id,fecha:x.fecha,periodo,glosa:as.glosa,lineas:as.lineas});
    por_tipo[x.tipo]=(por_tipo[x.tipo]||0)+1;creados++;
  }
  if(creados)await evento(repo,hoy,{evento:'ASIENTO_REGISTRADO',id_documento:`CONTAB:${hoy}:${creados}`,accion:`Contabilizó ${creados} documento(s): ${Object.entries(por_tipo).map(([k,v])=>`${k} ${v}`).join(', ')}`,regla:'FIN-13: un asiento por documento; debe = haber.',nivel:'N3',detalle:{por_tipo}});
  if(bloqueados.length)await evento(repo,hoy,{evento:'ALERTA_FINANZAS',id_documento:`CONTAB:BLOQUEADOS:${hoy}`,accion:`${bloqueados.length} documento(s) pertenecen a un periodo cerrado: requieren un ajuste manual aprobado por la Jefatura de Finanzas`,regla:'FIN-13: un periodo cerrado no admite asientos nuevos.',nivel:'N4',detalle:{bloqueados}});
  return {creados,por_tipo,bloqueados};
}
async function cierreActual(repo,a,periodo){
  const hoy=reloj(a),c=await contabilizar(repo,a);
  const asientos=await repo.listar('asientos',{}),mayor=saldosMayor(asientos);
  const auxiliares=conciliarAuxiliares({mayor,cxc_saldo:suma(await carteraNeta(repo),'saldo'),cxp_saldo:suma(await repo.listar('cuentas_por_pagar',{}),'saldo')});
  const casos=(await repo.listar('casos_finanzas',{})).filter(x=>x.estado!=='RESUELTA');
  return {periodo,corte:hoy,mayor:Object.values(mayor),auxiliares,estados:estadosDelPeriodo(asientos,periodo),casos_abiertos:casos.length,
    evaluacion:evaluarCierre({auxiliares,pendientes_contabilizar:c.bloqueados.length,casos_abiertos:casos.length})};
}
export async function prepararCierre(repo,a={}){
  rechazarDecisionIA(a.origen_decision);
  const hoy=reloj(a),periodo=a.periodo||periodoDe(hoy);
  if(!/^\d{4}-\d{2}$/.test(periodo))falla('El periodo debe tener el formato AAAA-MM.');
  if((await repo.listar('cierres_periodo',{estado:'CERRADO'})).some(c=>c.periodo===periodo))falla(`El periodo ${periodo} ya está cerrado.`);
  const r=await cierreActual(repo,a,periodo);
  const fila=await repo.insertar('cierres_periodo',{periodo,estado:'PREPARADO',resultado:r,preparado_por:AGENTE_FINANZAS});
  await evento(repo,hoy,{evento:'DECISION_FINANZAS',id_documento:fila.id,accion:`Preparó el cierre ${periodo}: ${r.evaluacion.puede_firmarse?'listo para la firma':`no se puede firmar (${r.evaluacion.motivos.join(' ')})`}`,regla:r.evaluacion.regla,nivel:'N3'});
  return {cierre:fila,...r};
}
// La firma es de una persona responsable (Jefatura de Finanzas); el agente nunca cierra solo.
export async function firmarCierre(repo,a){
  rechazarDecisionIA(a.origen_decision);
  const hoy=reloj(a),firmante=regla(()=>validarFirmaCierre({firmante:a.actor}));
  const c=(await repo.listar('cierres_periodo',{id:a.id_cierre}))[0];
  if(!c)falla('Cierre no encontrado.',404);
  if(c.estado!=='PREPARADO')falla('Este cierre ya fue firmado.');
  const r=await cierreActual(repo,a,c.periodo);
  if(!r.evaluacion.puede_firmarse)falla(`No se puede firmar el cierre ${c.periodo}: ${r.evaluacion.motivos.join(' ')}`);
  await repo.actualizar('cierres_periodo',c.id,{estado:'CERRADO',firmado_por:firmante,firmado_en:new Date().toISOString(),resultado:r});
  await evento(repo,hoy,{evento:'CIERRE_PERIODO',id_documento:c.id,agente:JEFATURA_FINANZAS,rol:'Jefatura de Finanzas',actor:firmante,accion:`Firmó el cierre del periodo ${c.periodo}`,regla:'FIN-13: el cierre lo firma una persona responsable.',nivel:'N4'});
  return {estado:'CERRADO',periodo:c.periodo,firmado_por:firmante};
}

// ======================= FIN-14 · Indicadores =======================
export async function indicadoresGerenciales(repo,a={}){
  const hoy=reloj(a),cartera=await carteraNeta(repo),abiertas=cartera.filter(c=>Number(c.saldo)>0);
  const casos=await repo.listar('casos_finanzas',{}),costos=await repo.costos(),margenes=[];
  for(const f of await repo.facturasCliente())for(const m of margenFactura({lineas:f.lineas,costos}))margenes.push({factura:f.numero,...m});
  const cxp=await repo.listar('cuentas_por_pagar',{}),pend=cxp.filter(c=>Number(c.saldo)>0);
  return {hoy,cobranza:{antiguedad:antiguedad(abiertas,hoy),...indicadoresCobro({facturas:cartera.map(c=>({...c,total:c.monto})),hoy})},
    respuesta:{casos_resueltos:casos.filter(c=>c.estado==='RESUELTA').length,casos_abiertos:casos.filter(c=>c.estado!=='RESUELTA').length,horas_promedio_resolucion:tiemposRespuesta(casos.filter(c=>c.estado==='RESUELTA'),'creado_en','resuelto_en')},
    margen:{lineas:margenes,bajo_minimo:margenes.filter(m=>m.bajo_minimo).length},
    pagar:{cxp_total:dinero(suma(pend,'saldo')),cxp_vencido:dinero(suma(pend.filter(c=>f10(c.vencimiento)<hoy),'saldo')),facturas_en_incidencia:(await repo.listar('facturas_proveedor',{estado:'INCIDENCIA'})).length}};
}

// ======================= Panel =======================
export async function panelFin(repo,a={}){
  const hoy=reloj(a),cartera=await carteraNeta(repo);
  const [promesas,prorrogas,ncs,extractos,proyecciones,gastos,asientos,cierres,facturas,cobros,susp]=await Promise.all([repo.listar('promesas_pago',{}),repo.listar('prorrogas',{}),repo.listar('notas_credito',{}),
    repo.listar('extractos_bancarios',{}),repo.listar('proyecciones_caja',{}),repo.listar('solicitudes_gasto',{}),repo.listar('asientos',{}),repo.listar('cierres_periodo',{}),repo.facturasCliente(),repo.cobrosCliente(),suspendidos(repo)]);
  const filas=cartera.map(c=>{
    const pr=promesas.filter(x=>x.id_cxc===c.id).at(-1),dias=Number(c.saldo)>0?Math.max(0,diasEntre(c.vencimiento,hoy)):0;
    return {id:c.id,id_pedido:c.id_pedido,id_factura:c.id_factura,id_cliente:c.id_cliente,cliente:c.razon_social||c.id_cliente,numero:c.numero,fecha:f10(c.fecha),vencimiento:c.vencimiento,
      monto:c.monto,saldo:c.saldo,estado:Number(c.saldo)===0?'COBRADA':dias>0?'VENCIDA':'VIGENTE',dias_mora:dias,promesa:pr?{fecha:pr.fecha_promesa,monto:pr.monto}:null,
      prorrogas:prorrogas.filter(x=>x.id_cxc===c.id).length,suspendido:susp.has(c.id_cliente)};
  });
  const abiertas=filas.filter(f=>Number(f.saldo)>0),porCxc=new Map(cartera.map(c=>[c.id,c]));
  const cobrosVista=cobros.map(b=>{const c=porCxc.get(b.id_cxc)||{};return {id:b.id,fecha:f10(b.fecha),monto:b.monto,referencia:sinPrefijo(b.medio)||null,factura:c.numero||null,cliente:c.razon_social||null,saldo:c.saldo??null,cobrada:c.saldo!=null&&Number(c.saldo)===0};}).reverse();
  const asientosLista=asientos.slice(-40).reverse(),mayor=Object.values(saldosMayor(asientos));
  return {hoy,filas,cobros:cobrosVista,resumen:{por_cobrar:dinero(suma(abiertas,'saldo')),vencido:dinero(suma(abiertas.filter(f=>f.dias_mora>0),'saldo')),facturas_abiertas:abiertas.length,clientes_suspendidos:susp.size},
    facturas:facturas.map(f=>({id:f.id,numero:f.numero,total:f.total,estado:f.estado,nc_emitidas:dinero(suma(ncs.filter(n=>n.id_factura===f.id&&n.estado==='EMITIDA'),'monto'))})),
    notas_credito:ncs.slice(-20).reverse(),extractos:extractos.slice(-5).reverse(),proyeccion:proyecciones.at(-1)||null,gastos:gastos.slice(-20).reverse(),asientos:asientosLista,mayor,
    cierres:cierres.slice(-6).reverse(),antiguedad:antiguedad(abiertas.map(f=>({...f})),hoy)};
}
