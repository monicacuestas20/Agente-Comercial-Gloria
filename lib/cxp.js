// Cuentas por pagar y proveedores. Flujo: proveedor → catálogo → orden de compra (Planeamiento o Mantenimiento) → recepción de Almacén →
// factura que ENVÍA el proveedor → cotejo a tres vías → cuenta por pagar → lote de pago → pago aplicado.
// El agente decide dentro de sus topes y lo demás sube a la Jefatura de Finanzas (una persona). Repo inyectado: sin SQL ni IA.
import {falla} from './http.js';
import {fechaLimaHoy,fechaValida,sumarDias} from './rules.js';
import {AGENTE_FINANZAS,JEFATURA_FINANZAS,rechazarDecisionIA,validarQuienDecide,parametrosEfectivos,validarParametro,listarParametros,
  validarProveedor,validarOrdenCompra,validarRecepcion,validarFacturaProveedor,esDuplicada,cotejarTresVias,armarLotePago,validarPagoProveedor} from './cxp-reglas.js';

const dinero=n=>Math.round((Number(n)+Number.EPSILON)*100)/100;
const soles=n=>`S/ ${dinero(n).toFixed(2)}`;
const f10=f=>String(f).slice(0,10);
const reloj=a=>a?.hoy||fechaLimaHoy();
const regla=f=>{try{return f();}catch(e){if(e.status)throw e;falla(e.message);}};
const num=(prefijo,n)=>`${prefijo}-${String(n+1).padStart(3,'0')}`;
const suma=(a,k)=>a.reduce((t,x)=>t+Number(x[k]||0),0);
export const parametros=async repo=>parametrosEfectivos(await repo.parametros());

// Bitácora de compras y pagos: solo altas. Todo evento lleva agente, rol, actor, hora, documento, nivel y la regla aplicada.
const EVENTOS=new Set(['ORDEN_COMPRA','OC_CONFIRMADA','PRECIO_CATALOGO','CUENTA_VERIFICADA','RECEPCION_ACEPTADA','FACTURA_PROVEEDOR','PAGO_AUTORIZADO','DECISION_FINANZAS','ALERTA_FINANZAS','DECISION_JEFATURA_FINANZAS','ESCALAMIENTO_FINANZAS','PARAMETRO_AJUSTADO','RECORDATORIO_COBRO','MORA_DETECTADA','PROMESA_PAGO','EXTRACTO_BANCARIO','ALERTA_CAJA','SOLICITUD_GASTO','ASIENTO_REGISTRADO','CIERRE_PERIODO','NOTA_CREDITO']);
// Otras áreas de Finanzas (lib/fin.js) registran aquí cómo se ejecuta lo que decide la Jefatura sobre sus casos.
export const manejadoresCaso={};
export async function evento(repo,hoy,{evento:ev,id_documento,agente=AGENTE_FINANZAS,rol='Finanzas',actor=AGENTE_FINANZAS,accion,regla:rg=null,nivel=null,detalle={}}){
  if(!EVENTOS.has(ev))throw new Error(`Evento no reconocido: ${ev}.`);
  return repo.insertar('bitacora_compras',{evento:ev,id_documento:id_documento==null?null:String(id_documento),agente,rol,actor,accion,regla:rg,nivel,detalle,fecha_sim:hoy});
}
const nombreOrigen={PLANEAMIENTO:'Agente de Planeamiento',MANTENIMIENTO:'Agente de Mantenimiento'};
// Escala un caso a la Jefatura de Finanzas con el expediente armado.
export async function abrirCaso(repo,hoy,x){
  const caso=await repo.insertar('casos_finanzas',{id_pedido:null,id_documento:x.id_documento||null,tipo:x.tipo,motivo:x.motivo,estado:'ABIERTA',
    responsable:x.responsable||JEFATURA_FINANZAS,nivel:x.nivel||'N4',evidencia:x.evidencia||{},expediente:x.expediente||null,escalado_por:AGENTE_FINANZAS});
  await evento(repo,hoy,{evento:'ESCALAMIENTO_FINANZAS',id_documento:caso.id,accion:`Escaló a la Jefatura de Finanzas: ${x.motivo}`,regla:x.regla,nivel:'N4',detalle:{tipo:x.tipo}});
  return caso;
}

// ======================= Proveedores =======================
export async function registrarProveedor(repo,a){
  rechazarDecisionIA(a.origen);
  const hoy=reloj(a),v=regla(()=>validarProveedor(a));
  if((await repo.listar('proveedores',{})).some(p=>p.ruc===v.ruc))falla('Ya existe un proveedor con ese RUC.');
  const p=await repo.insertar('proveedores',{...v,cuenta_verificada:false,estado:'ACTIVO'});
  await evento(repo,hoy,{evento:'DECISION_FINANZAS',id_documento:p.id,actor:a.actor||AGENTE_FINANZAS,accion:`Registró al proveedor ${p.razon_social} (RUC ${p.ruc}); cuenta sin verificar: su primer pago exige a la Jefatura de Finanzas`,
    regla:'FIN-11: proveedor nuevo o con cuenta sin verificar escala en su primer pago.',nivel:'N3'});
  return p;
}
// Control antifraude: un cambio de cuenta bancaria deja la cuenta sin verificar y el siguiente pago escala.
export async function cambiarCuentaProveedor(repo,a){
  rechazarDecisionIA(a.origen);
  const hoy=reloj(a),p=(await repo.listar('proveedores',{id:a.id_proveedor}))[0];
  if(!p)falla('Proveedor no encontrado.',404);
  const v=regla(()=>validarProveedor({ruc:p.ruc,razon_social:p.razon_social,cuenta_bancaria:a.cuenta_bancaria}));
  await repo.actualizar('proveedores',p.id,{cuenta_bancaria:v.cuenta_bancaria,cuenta_verificada:false});
  await evento(repo,hoy,{evento:'ALERTA_FINANZAS',id_documento:p.id,accion:`Cambio de cuenta bancaria de ${p.razon_social}: el siguiente pago exige a la Jefatura de Finanzas`,regla:'FIN-11: cambio de cuenta bancaria escala.',nivel:'N3',detalle:{tipo:'CAMBIO_CUENTA'}});
  for(const l of (await repo.listar('lotes_pago',{})).filter(l=>l.estado==='AUTORIZADO'&&l.items.some(i=>i.id_proveedor===p.id))){
    await repo.actualizar('lotes_pago',l.id,{estado:'ANULADO'});
    await evento(repo,hoy,{evento:'ALERTA_FINANZAS',id_documento:l.id,accion:'Lote pendiente anulado por cambio de cuenta. Volver a proponer; no se registró pago.',detalle:{tipo:'LOTE_ANULADO_CAMBIO_CUENTA',id_proveedor:p.id}});
  }
  return {estado:'CUENTA_SIN_VERIFICAR'};
}

// ======================= Órdenes de compra y recepciones =======================
export async function emitirOrdenCompra(repo,a){
  rechazarDecisionIA(a.origen_decision);
  const hoy=reloj(a),p=(await repo.listar('proveedores',{id:a.id_proveedor}))[0];
  if(!p)falla('Proveedor no encontrado.',404);
  if(p.estado==='BLOQUEADO')falla('El proveedor está bloqueado.');
  const v=regla(()=>validarOrdenCompra(a));
  const numero=num('OC',(await repo.listar('ordenes_compra',{})).length);
  const oc=await repo.insertar('ordenes_compra',{numero,id_proveedor:p.id,origen:a.origen,descripcion:String(a.descripcion).slice(0,200),cantidad:v.cantidad,precio_unitario:v.precio_unitario,subtotal:v.subtotal,estado:'EMITIDA',solicitado_por:a.actor||nombreOrigen[a.origen],fecha:hoy});
  await evento(repo,hoy,{evento:'ORDEN_COMPRA',id_documento:oc.id,agente:nombreOrigen[a.origen],rol:a.origen==='PLANEAMIENTO'?'Planeamiento':'Mantenimiento',actor:a.actor||nombreOrigen[a.origen],
    accion:`${numero}: ${v.cantidad} × ${soles(v.precio_unitario)} a ${p.razon_social} (${soles(v.subtotal)} sin IGV)`,regla:'FIN-10: la orden de compra es la primera vía del cotejo.',nivel:'N3',detalle:{requiere_confirmacion:a.requiere_confirmacion===true}});
  return oc;
}
// Confirmaciones persistentes en la bitácora inmutable, sin migración.
async function datosConfirmacion(repo,oc){
  const es=await repo.listar('bitacora_compras',{id_documento:oc.id});
  const alta=es.find(e=>e.evento==='ORDEN_COMPRA'),conf=es.find(e=>e.evento==='OC_CONFIRMADA');
  return {requiere:alta?.detalle?.requiere_confirmacion===true,confirmada:!!conf,fecha_entrega:conf?.detalle?.fecha_entrega||null};
}
export async function confirmarOrdenProveedor(repo,a){
  const hoy=reloj(a),[oc]=await repo.listar('ordenes_compra',{id:a.id_oc});
  if(!oc||oc.id_proveedor!==a.id_proveedor)falla('La orden no pertenece a este proveedor.');
  if(oc.estado!=='EMITIDA')falla('La orden no está abierta.');
  const c=await datosConfirmacion(repo,oc);
  if(c.confirmada)falla('La orden ya fue confirmada.');
  if((await repo.listar('recepciones_compra',{id_oc:oc.id})).length)falla('La orden ya tiene recepción; no se confirma retroactivamente.');
  const fecha=a.fecha_entrega;
  if(!fechaValida(fecha)||fecha<hoy||fecha<f10(oc.fecha))falla('Indica una fecha válida, no anterior a hoy ni a la orden.');
  const [pv]=await repo.listar('proveedores',{id:a.id_proveedor});
  return evento(repo,hoy,{evento:'OC_CONFIRMADA',id_documento:oc.id,agente:'Proveedor',rol:'Proveedor',actor:pv.razon_social,accion:oc.numero+' confirmada; entrega comprometida '+fecha,detalle:{fecha_entrega:fecha,id_proveedor:pv.id}});
}
// RECEPCION_ACEPTADA: Almacén confirma lo recibido contra la orden (la segunda vía del cotejo).
export async function registrarRecepcionCompra(repo,a){
  rechazarDecisionIA(a.origen_decision);
  const hoy=reloj(a),oc=(await repo.listar('ordenes_compra',{id:a.id_oc}))[0];
  if(!oc)falla('Orden de compra no encontrada.',404);
  const confirmacion=await datosConfirmacion(repo,oc);
  if(confirmacion.requiere&&!confirmacion.confirmada)falla('El proveedor debe confirmar primero la orden y la fecha de entrega.');
  const previas=await repo.listar('recepciones_compra',{id_oc:oc.id});
  const fecha=a.fecha?f10(a.fecha):hoy;
  if(confirmacion.confirmada&&fecha>hoy)falla('No se puede registrar una recepción física futura.');
  const v=regla(()=>validarRecepcion({oc,recibido_previo:suma(previas,'cantidad'),cantidad:a.cantidad,fecha}));
  const rc=await repo.insertar('recepciones_compra',{numero:num('RC',(await repo.listar('recepciones_compra',{})).length),id_oc:oc.id,cantidad:v.cantidad,fecha,recibido_por:String(a.recibido_por||'Almacén').slice(0,80)});
  await evento(repo,hoy,{evento:'RECEPCION_ACEPTADA',id_documento:rc.id,agente:'Agente de Almacén',rol:'Almacén',actor:a.actor||'Agente de Almacén',
    accion:`${rc.numero}: ${v.cantidad} recibidas de ${oc.numero} (acumulado ${suma(previas,'cantidad')+v.cantidad} de ${oc.cantidad})`,regla:'FIN-10: la recepción aceptada es la segunda vía del cotejo.',nivel:'N3'});
  return rc;
}

// ======================= FIN-10 · Factura de proveedor y cotejo a tres vías =======================
export async function registrarFacturaProveedor(repo,a){
  rechazarDecisionIA(a.origen_decision);
  const P=await parametros(repo),hoy=reloj(a);
  const prov=(await repo.listar('proveedores',{id:a.id_proveedor}))[0],oc=(await repo.listar('ordenes_compra',{id:a.id_oc}))[0];
  if(!prov)falla('Proveedor no encontrado.',404);
  if(!oc||oc.id_proveedor!==prov.id)falla('La orden de compra no existe o no es de ese proveedor.',404);
  const v=regla(()=>validarFacturaProveedor(a));
  const todas=await repo.listar('facturas_proveedor',{});
  if(esDuplicada({existentes:todas,id_proveedor:prov.id,numero:v.numero}))falla(`La factura ${v.numero} de ${prov.razon_social} ya está registrada (duplicada).`);
  let previa=null;
  if(a.reemplaza){
    previa=todas.find(f=>f.id===a.reemplaza);
    if(!previa||previa.estado!=='INCIDENCIA'||previa.id_oc!==oc.id)falla('Solo se reemplaza una factura en incidencia de la misma orden de compra.');
  }
  const recibido=suma(await repo.listar('recepciones_compra',{id_oc:oc.id}),'cantidad');
  const facturado_previo=suma(todas.filter(f=>f.id_oc===oc.id&&f.estado==='APROBADA'),'cantidad');
  const cot=cotejarTresVias({oc,recibido,facturado_previo,factura:v},P);
  const fp=await repo.insertar('facturas_proveedor',{numero:v.numero,id_proveedor:prov.id,id_oc:oc.id,reemplaza:previa?.id||null,cantidad:v.cantidad,precio_unitario:v.precio_unitario,subtotal:v.subtotal,igv:v.igv,total:v.total,
    fecha:f10(a.fecha),vencimiento:f10(a.vencimiento),estado:cot.resultado==='APROBADA'?'APROBADA':'INCIDENCIA',cotejo:cot});
  await evento(repo,hoy,{evento:'FACTURA_PROVEEDOR',id_documento:fp.id,agente:'Proveedor',rol:'Proveedor',actor:prov.razon_social,
    accion:`Factura ${fp.numero} de ${prov.razon_social}: ${v.cantidad} × ${soles(v.precio_unitario)} = ${soles(v.subtotal)} sin IGV (${oc.numero})`,regla:'FIN-10: se registra y se coteja a tres vías.',nivel:'N3',detalle:{cotejo:cot}});
  let cxp=null,caso=null;
  if(previa){
    await repo.actualizar('facturas_proveedor',previa.id,{estado:'REEMPLAZADA'});
    for(const c of (await repo.listar('casos_finanzas',{tipo:'INCIDENCIA_FACTURA_PROVEEDOR'})).filter(c=>c.id_documento===previa.id&&c.estado!=='RESUELTA'))
      await repo.actualizar('casos_finanzas',c.id,{estado:'RESUELTA',decision:{resolucion:`Reemplazada por ${fp.numero}.`},decidido_por:AGENTE_FINANZAS,resuelto_en:new Date().toISOString()});
  }
  if(cot.resultado==='APROBADA'){
    cxp=await repo.insertar('cuentas_por_pagar',{id_factura_prov:fp.id,id_proveedor:prov.id,numero:fp.numero,monto:v.total,saldo:v.total,vencimiento:f10(a.vencimiento),estado:'PENDIENTE'});
    await evento(repo,hoy,{evento:'DECISION_FINANZAS',id_documento:fp.id,accion:`Aprobó ${fp.numero}${previa?` (corrige a ${previa.numero})`:''}: cotejo conforme; CxP de ${soles(v.total)} con IGV, vence ${f10(a.vencimiento)}`,regla:cot.regla,nivel:'N3',detalle:{cxp:cxp.id}});
  }else{
    caso=await repo.insertar('casos_finanzas',{id_pedido:null,id_documento:fp.id,tipo:'INCIDENCIA_FACTURA_PROVEEDOR',motivo:`${fp.numero}: ${cot.diferencias.map(d=>d.detalle).join('; ')} (diferencia ${soles(cot.importe_diferencia)} sin IGV)`,
      estado:'EN_REVISION',responsable:AGENTE_FINANZAS,nivel:'N3',evidencia:{cotejo:cot,oc:oc.numero,factura:fp.numero},escalado_por:null});
    await evento(repo,hoy,{evento:'ALERTA_FINANZAS',id_documento:fp.id,accion:`Incidencia en ${fp.numero}: ${cot.diferencias.map(d=>d.detalle).join('; ')}. Bloqueada fuera de la propuesta de pago`,regla:cot.regla,nivel:'N3',detalle:{tipo:'COTEJO_INCIDENCIA',cotejo:cot}});
    await evento(repo,hoy,{evento:'DECISION_FINANZAS',id_documento:caso.id,accion:`Solicitó al proveedor ${prov.razon_social} la corrección de ${fp.numero}: con ${cot.cantidad_valida} válidas quedan ${soles(cot.subtotal_valido)} sin IGV por pagar tras la factura corregida`,regla:'FIN-10: la corrección la pide y la valida el agente; Compras y Almacén confirman la recepción.',nivel:'N3'});
  }
  return {factura:fp,cotejo:cot,cxp,caso};
}
// Excepción: aprobar una diferencia fuera de tolerancia tal cual vino la factura. Solo puede decidirla la Jefatura de Finanzas.
export async function solicitarAprobacionDiferencia(repo,a){
  const hoy=reloj(a),fp=(await repo.listar('facturas_proveedor',{id:a.id_factura}))[0];
  if(!fp)falla('Factura de proveedor no encontrada.',404);
  if(fp.estado!=='INCIDENCIA')falla('Solo una factura en incidencia necesita esta aprobación.');
  if(!String(a.motivo||'').trim())falla('Registra el motivo de la excepción.');
  const ya=(await repo.listar('casos_finanzas',{tipo:'COTEJO_FUERA_TOLERANCIA'})).find(c=>c.id_documento===fp.id&&c.estado!=='RESUELTA');
  if(ya)return {caso:ya};
  const caso=await abrirCaso(repo,hoy,{tipo:'COTEJO_FUERA_TOLERANCIA',id_documento:fp.id,motivo:`Aprobar ${fp.numero} con diferencia de ${soles(fp.cotejo?.importe_diferencia||0)} sin IGV: ${a.motivo}`,
    regla:'FIN-10: aprobar una diferencia fuera de tolerancia escala a la Jefatura de Finanzas.',evidencia:{cotejo:fp.cotejo},expediente:{factura:fp.numero,cotejo:fp.cotejo,motivo:a.motivo}});
  return {caso};
}

// ======================= FIN-11 · Propuesta, autorización y ejecución de pagos =======================
// Sin caja proyectada en este sistema, el saldo lo informa una persona al proponer el lote; si no se informa, todo escala a la Jefatura.
// La caja la informa una persona al proponer el lote; si no, se usa el saldo final del último extracto bancario cargado. Sin ninguno, todo escala.
const cajaConocida=async(repo,a)=>{
  if(a.caja_disponible!=null&&a.caja_disponible!=='')return dinero(a.caja_disponible);
  const ult=(await repo.listar('extractos_bancarios',{}).catch(()=>[])).filter(e=>e.saldo_final!=null).at(-1);
  return ult?dinero(ult.saldo_final):null;
};
async function crearLote(repo,hoy,items,{autorizado_por,regla:rg,nivel}){
  const lote=await repo.insertar('lotes_pago',{numero:num('LP',(await repo.listar('lotes_pago',{})).length),fecha:hoy,total:dinero(suma(items,'monto')),estado:'AUTORIZADO',items,autorizado_por,regla:rg});
  const esAgente=autorizado_por===AGENTE_FINANZAS;
  await evento(repo,hoy,{evento:esAgente?'DECISION_FINANZAS':'DECISION_JEFATURA_FINANZAS',id_documento:lote.id,agente:esAgente?AGENTE_FINANZAS:JEFATURA_FINANZAS,actor:autorizado_por,
    accion:`Autorizó el lote ${lote.numero} de ${soles(lote.total)} (${items.length} factura(s): ${items.map(i=>i.numero).join(', ')})`,regla:rg,nivel});
  await evento(repo,hoy,{evento:'PAGO_AUTORIZADO',id_documento:lote.id,agente:esAgente?AGENTE_FINANZAS:JEFATURA_FINANZAS,actor:autorizado_por,accion:`Orden de pago ${lote.numero} al banco por ${soles(lote.total)}; el banco ejecuta y el agente aplica el pago`,regla:rg,nivel});
  return lote;
}
export async function proponerLotePago(repo,a={}){
  const P=await parametros(repo),hoy=reloj(a);
  const cuentas=await repo.listar('cuentas_por_pagar',{}),proveedores=await repo.listar('proveedores',{}),pagos=await repo.listar('pagos_proveedor',{});
  const lotes=(await repo.listar('lotes_pago',{})).filter(l=>l.estado==='AUTORIZADO');
  const enLote=new Set(lotes.flatMap(l=>l.items.map(i=>i.id_cxp)));
  const enCaso=new Set((await repo.listar('casos_finanzas',{tipo:'PAGO_ESCALADO'})).filter(c=>c.estado!=='RESUELTA').flatMap(c=>(c.expediente?.items||[]).map(i=>i.id_cxp)));
  const pagos_previos={};for(const p of pagos)pagos_previos[p.id_proveedor]=(pagos_previos[p.id_proveedor]||0)+1;
  const caja=await cajaConocida(repo,a);
  const comprometido=suma(lotes,'total');
  const r=armarLotePago({cuentas:cuentas.filter(c=>!enLote.has(c.id)&&!enCaso.has(c.id)),proveedores,pagos_previos,hoy,caja_disponible:caja===null?null:dinero(caja-comprometido)},P);
  let lote=null,caso=null;
  if(r.autorizar.length)lote=await crearLote(repo,hoy,r.autorizar.map(x=>({id_cxp:x.cxp.id,numero:x.cxp.numero,id_proveedor:x.cxp.id_proveedor,monto:x.monto,cuenta_bancaria:proveedores.find(p=>p.id===x.cxp.id_proveedor)?.cuenta_bancaria})),{autorizado_por:AGENTE_FINANZAS,regla:r.regla,nivel:'N2'});
  const nuevas=r.escalar.filter(e=>!enCaso.has(e.cxp.id));
  if(nuevas.length)caso=await abrirCaso(repo,hoy,{tipo:'PAGO_ESCALADO',id_documento:`LOTE:${hoy}`,motivo:`${nuevas.length} pago(s) por ${soles(suma(nuevas,'monto'))} fuera de la facultad del agente: ${[...new Set(nuevas.flatMap(e=>e.motivos))].join(' ')}`,
    regla:'FIN-11: sobre el tope, proveedor nuevo, cambio de cuenta bancaria o caja bajo el mínimo escalan a la Jefatura de Finanzas.',
    evidencia:{caja_disponible:caja},expediente:{items:nuevas.map(e=>({id_cxp:e.cxp.id,numero:e.cxp.numero,id_proveedor:e.cxp.id_proveedor,monto:e.monto,vencimiento:f10(e.cxp.vencimiento),motivos:e.motivos,cuenta_bancaria:proveedores.find(p=>p.id===e.cxp.id_proveedor)?.cuenta_bancaria})),caja_disponible:caja}});
  return {...r,caja_disponible:caja,lote,caso};
}
// Aplica los pagos de un lote autorizado una vez que el banco los ejecutó (una línea del extracto por pago).
export async function aplicarPagoLote(repo,a){
  rechazarDecisionIA(a.origen_decision);
  const hoy=reloj(a),lote=(await repo.listar('lotes_pago',{id:a.id_lote}))[0];
  if(!lote)falla('Lote de pago no encontrado.',404);
  if(lote.estado!=='AUTORIZADO')falla(`El lote ${lote.numero} está ${lote.estado}: no se puede aplicar.`);
  const fecha=a.fecha?f10(a.fecha):hoy,aplicados=[];
  for(const it of lote.items){const [pv]=await repo.listar('proveedores',{id:it.id_proveedor});if(!pv||pv.estado!=='ACTIVO'||!pv.cuenta_verificada||(it.cuenta_bancaria&&pv.cuenta_bancaria!==it.cuenta_bancaria))falla('La cuenta bancaria del lote cambió o no está verificada; no se puede aplicar.');}
  let n=(await repo.listar('pagos_proveedor',{})).length;
  for(const it of lote.items){
    const c=(await repo.listar('cuentas_por_pagar',{id:it.id_cxp}))[0];
    if(!c)falla(`La cuenta por pagar de ${it.numero} no existe.`,404);
    const v=regla(()=>validarPagoProveedor({monto:it.monto,saldo:c.saldo,fecha,fecha_factura:null}));
    const pago=await repo.insertar('pagos_proveedor',{numero:num('PAG',n++),id_lote:lote.id,id_cxp:c.id,id_proveedor:c.id_proveedor,monto:v.monto,fecha,referencia_banco:String(a.referencia_banco||'').slice(0,60)||null});
    await repo.actualizar('cuentas_por_pagar',c.id,{saldo:v.saldo,estado:v.estado});
    await evento(repo,hoy,{evento:'DECISION_FINANZAS',id_documento:pago.id,accion:`Aplicó ${pago.numero} de ${soles(v.monto)} a ${c.numero}: saldo ${soles(v.saldo)}${pago.referencia_banco?` (banco ${pago.referencia_banco})`:''}`,regla:'FIN-11: el pago se aplica tras la ejecución del banco; no supera el saldo.',nivel:'N3'});
    aplicados.push(pago);
  }
  await repo.actualizar('lotes_pago',lote.id,{estado:'EJECUTADO'});
  return {lote:lote.numero,pagos:aplicados};
}


// ======================= La Jefatura de Finanzas decide lo escalado =======================
// Lo que decide aquí lo ejecuta el sistema con su nombre; el agente nunca decide un caso escalado.
export async function decidirCaso(repo,a){
  rechazarDecisionIA(a.origen);
  const hoy=reloj(a);
  const caso=(await repo.listar('casos_finanzas',{id:a.id_caso}))[0];
  if(!caso)falla('Caso no encontrado.',404);
  if(caso.responsable!==JEFATURA_FINANZAS)falla('Este caso no está escalado a la Jefatura de Finanzas.');
  if(caso.estado==='RESUELTA')falla('El caso ya fue resuelto.');
  regla(()=>validarQuienDecide({escalado_por:caso.escalado_por,decide:a.actor}));
  if(!['APROBAR','RECHAZAR'].includes(a.decision))falla('Decisión inválida: usa APROBAR o RECHAZAR.');
  if(!String(a.comentario||'').trim())falla('Registra el motivo de la decisión.');
  let resultado=null;
  if(caso.tipo==='COTEJO_FUERA_TOLERANCIA'&&a.decision==='APROBAR'){
    const fp=(await repo.listar('facturas_proveedor',{id:caso.id_documento}))[0];
    if(!fp||fp.estado!=='INCIDENCIA')falla('La factura ya no está en incidencia.');
    await repo.actualizar('facturas_proveedor',fp.id,{estado:'APROBADA',cotejo:{...fp.cotejo,autorizado_por:a.actor,excepcion:true}});
    resultado={cxp:await repo.insertar('cuentas_por_pagar',{id_factura_prov:fp.id,id_proveedor:fp.id_proveedor,numero:fp.numero,monto:fp.total,saldo:fp.total,vencimiento:f10(fp.vencimiento),estado:'PENDIENTE'})};
  }
  if(caso.tipo==='PAGO_ESCALADO'&&a.decision==='APROBAR'){
    const items=(caso.expediente?.items||[]).map(({id_cxp,numero,id_proveedor,monto,cuenta_bancaria})=>({id_cxp,numero,id_proveedor,monto,cuenta_bancaria}));
    const verificaciones=[];
    for(const idp of new Set(items.map(i=>i.id_proveedor))){
      const [pv]=await repo.listar('proveedores',{id:idp});
      if(!pv||pv.estado!=='ACTIVO')falla('El proveedor no está activo.');
      if(items.some(i=>i.id_proveedor===idp&&i.cuenta_bancaria&&i.cuenta_bancaria!==pv.cuenta_bancaria))falla('La cuenta cambió desde la propuesta. Rechaza el caso y vuelve a proponer.');
      if(!pv.cuenta_verificada){
        if(a.verificacion_bancaria!==true||!String(a.evidencia_bancaria||'').trim())falla('Confirma la verificación bancaria e indica la evidencia simulada antes de aprobar.');
        verificaciones.push(pv);
      }
      for(const it of items.filter(i=>i.id_proveedor===idp))it.cuenta_bancaria=pv.cuenta_bancaria;
    }
    for(const pv of verificaciones){
      await repo.actualizar('proveedores',pv.id,{cuenta_verificada:true});
      await evento(repo,hoy,{evento:'CUENTA_VERIFICADA',id_documento:pv.id,agente:JEFATURA_FINANZAS,rol:'Jefatura de Finanzas',actor:a.actor,accion:'Verificación bancaria simulada de '+pv.razon_social,regla:'FIN-11',nivel:'N4',detalle:{id_caso:caso.id,ruc:pv.ruc,cuenta_ultimos4:pv.cuenta_bancaria.slice(-4),evidencia:String(a.evidencia_bancaria).trim().slice(0,500)}});
    }
    const lote=await crearLote(repo,hoy,items,{autorizado_por:a.actor,regla:'FIN-11: lote fuera de la facultad del agente autorizado por la Jefatura de Finanzas.',nivel:'N4'});
    resultado={lote};
  }
  if(manejadoresCaso[caso.tipo])resultado=await manejadoresCaso[caso.tipo](repo,caso,a,hoy)??resultado;
  const r=await repo.actualizar('casos_finanzas',caso.id,{estado:'RESUELTA',decision:{decision:a.decision,resolucion:`${a.decision==='APROBAR'?'Aprobado':'Rechazado'} por la Jefatura de Finanzas: ${String(a.comentario).slice(0,400)}`},decidido_por:a.actor,resuelto_en:new Date().toISOString()});
  await evento(repo,hoy,{evento:'DECISION_JEFATURA_FINANZAS',id_documento:caso.id,agente:JEFATURA_FINANZAS,rol:'Jefatura de Finanzas',actor:a.actor,accion:`Caso ${caso.tipo} RESUELTO: ${r.decision.resolucion}`,regla:`FIN-10/11: ${caso.motivo}`,nivel:'N4'});
  return {caso:r,resultado};
}
// Los topes los fija una persona de la Jefatura de Finanzas.
export async function fijarParametro(repo,a){
  const hoy=reloj(a);
  if(!String(a.actor||'').trim()||/agente/i.test(a.actor))falla('Los topes los fija una persona de la Jefatura de Finanzas.');
  const valor=regla(()=>validarParametro(a.clave,a.valor));
  const antes=(await parametros(repo))[a.clave];
  await repo.guardarParametro(a.clave,valor,a.actor);
  await evento(repo,hoy,{evento:'PARAMETRO_AJUSTADO',id_documento:`PARAM:${a.clave}`,agente:JEFATURA_FINANZAS,rol:'Jefatura de Finanzas',actor:a.actor,accion:`Ajustó ${a.clave}: ${JSON.stringify(antes)} → ${JSON.stringify(valor)}`,nivel:'N4'});
  return {clave:a.clave,valor};
}

// ======================= Catálogo del proveedor: el precio sale de aquí =======================
export async function registrarProductoProveedor(repo,a){
  if(!String(a.producto||'').trim()||!(Number(a.precio_unitario)>0))falla('Indica el producto y un precio mayor que cero.');
  const p=(await repo.listar('proveedores',{id:a.id_proveedor}))[0];
  if(!p)falla('Proveedor no encontrado.',404);
  return repo.insertar('catalogo_proveedor',{id_proveedor:p.id,producto:String(a.producto).trim().slice(0,200),precio_unitario:Number(a.precio_unitario)});
}
export async function cambiarPrecioCatalogo(repo,a){
  const [item]=await repo.listar('catalogo_proveedor',{id:a.id_item});
  const precio=Number(a.precio_unitario);
  if(!item||item.id_proveedor!==a.id_proveedor)falla('Producto no encontrado en tu catálogo.');
  if(!Number.isFinite(precio)||precio<=0||precio>9999999999||Math.abs(precio*100-Math.round(precio*100))>1e-6)falla('Indica un precio positivo de hasta dos decimales.');
  const r=await repo.actualizar('catalogo_proveedor',item.id,{precio_unitario:precio});
  await evento(repo,reloj(a),{evento:'PRECIO_CATALOGO',id_documento:item.id,agente:'Proveedor',rol:'Proveedor',actor:'Proveedor (demo)',accion:'Actualizó precio de '+item.producto+'; solo afecta nuevas órdenes.',detalle:{id_proveedor:item.id_proveedor,anterior:item.precio_unitario,nuevo:precio}});
  return r;
}
export async function ordenDesdeCatalogo(repo,a){
  const [item]=await repo.listar('catalogo_proveedor',{id:a.id_item});
  if(!item)falla('Producto no encontrado en el catálogo.',404);
  return emitirOrdenCompra(repo,{...a,requiere_confirmacion:true,id_proveedor:item.id_proveedor,descripcion:item.producto,precio_unitario:Number(item.precio_unitario)});
}
export async function facturaDesdeOrden(repo,a){
  const [oc]=await repo.listar('ordenes_compra',{id:a.id_oc});
  if(!oc)falla('Orden de compra no encontrada.',404);
  return registrarFacturaProveedor(repo,{...a,precio_unitario:a.precio_unitario||Number(oc.precio_unitario)});
}

// ======================= Demostración =======================
// Los tres proveedores y productos de envase del módulo anterior, para que la demostración de insumos siga disponible.
export async function cargarProveedoresDemo(repo,a={}){
  const hoy=reloj(a),creados=[];
  const lista=[
    {ruc:'20100000011',razon_social:'Envases Andinos (demo)',cuenta_bancaria:'00219400000000000011',catalogo:[['Latas para leche evaporada',0.40]]},
    {ruc:'20100000022',razon_social:'Cartones del Pacífico (demo)',cuenta_bancaria:'00219400000000000022',catalogo:[['Envases de cartón',0.65]]},
    {ruc:'20100000033',razon_social:'Tapas Industriales (demo)',cuenta_bancaria:'00219400000000000033',catalogo:[['Tapas metálicas',0.12]]}];
  for(const x of lista){
    let p=(await repo.listar('proveedores',{})).find(q=>q.ruc===x.ruc);
    if(!p){p=await registrarProveedor(repo,{ruc:x.ruc,razon_social:x.razon_social,cuenta_bancaria:x.cuenta_bancaria,hoy});creados.push(p.razon_social);}
    const ya=(await repo.listar('catalogo_proveedor',{id_proveedor:p.id})).map(c=>c.producto);
    for(const [producto,precio] of x.catalogo)if(!ya.includes(producto))await registrarProductoProveedor(repo,{id_proveedor:p.id,producto,precio_unitario:precio});
  }
  return {creados};
}
// Caso de la clase S13: se facturan 100 cajas y se recibieron 90 (incidencia de 10 = S/ 280 sin IGV); el proveedor corrige y se aprueba.
export async function casoDemoEgresos(repo,a={}){
  const hoy=reloj(a);
  let prov=(await repo.listar('proveedores',{})).find(p=>p.ruc==='20512345678');
  if(!prov)prov=await registrarProveedor(repo,{ruc:'20512345678',razon_social:'Distribuidora PR-01 S.A.C.',cuenta_bancaria:'00219400000000000123',hoy});
  const oc=await emitirOrdenCompra(repo,{id_proveedor:prov.id,origen:'PLANEAMIENTO',descripcion:'Reposición de BEB-01 (cajas)',cantidad:100,precio_unitario:28,hoy});
  await registrarRecepcionCompra(repo,{id_oc:oc.id,cantidad:90,fecha:hoy,recibido_por:'Almacén Central',hoy});
  const sfx=oc.numero.slice(3);
  const f1=await registrarFacturaProveedor(repo,{id_proveedor:prov.id,id_oc:oc.id,numero:`FP-${sfx}`,cantidad:100,precio_unitario:28,fecha:hoy,vencimiento:hoy,hoy});
  const f2=await registrarFacturaProveedor(repo,{id_proveedor:prov.id,id_oc:oc.id,numero:`FP-${sfx}-R`,cantidad:90,precio_unitario:28,fecha:hoy,vencimiento:hoy,reemplaza:f1.factura.id,hoy});
  const lote=await proponerLotePago(repo,{hoy,caja_disponible:a.caja_disponible??50000});
  return {oc:oc.numero,incidencia:f1.cotejo,corregida:f2.cotejo,cxp:f2.cxp,lote,
    siguiente:lote.caso?'El proveedor es nuevo: la Jefatura de Finanzas debe autorizar el primer pago desde su pantalla; luego el agente aplica el pago del lote.':'Aplica el pago del lote.'};
}

// ======================= Panel =======================
export async function panelCompras(repo){
  const l=(t,f={})=>repo.listar(t,f);
  const [proveedores,catalogo,ordenes,recepciones,facturas,cxp,lotes,pagos,casos,bitacora]=await Promise.all([l('proveedores'),l('catalogo_proveedor'),l('ordenes_compra'),l('recepciones_compra'),
    l('facturas_proveedor'),l('cuentas_por_pagar'),l('lotes_pago'),l('pagos_proveedor'),l('casos_finanzas'),l('bitacora_compras')]);
  const recibido=id=>suma(recepciones.filter(r=>r.id_oc===id),'cantidad');
  const ordenesPanel=await Promise.all(ordenes.map(async o=>({...o,recibido:recibido(o.id),confirmacion:await datosConfirmacion(repo,o)})));
  const hoy=reloj(),P=await parametros(repo);
  return {hoy,ventana_hasta:sumarDias(hoy,P.pago_ventana_dias),proveedores,catalogo,ordenes:ordenesPanel,recepciones,facturas,cxp,lotes,pagos,
    casos_jefatura:casos.filter(c=>c.responsable===JEFATURA_FINANZAS),casos_agente:casos.filter(c=>c.responsable===AGENTE_FINANZAS),
    parametros:listarParametros(await repo.parametros()),bitacora:bitacora.slice(-60).reverse()};
}
