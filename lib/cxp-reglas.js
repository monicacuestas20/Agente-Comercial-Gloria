// Reglas puras de cuentas por pagar y proveedores: validación de documentos, cotejo a tres vías (orden · recepción · factura),
// propuesta de lote de pago y topes del agente. Sin base de datos ni IA: reciben datos y parámetros y devuelven la decisión con su regla.
// El agente decide solo dentro de sus topes; lo que los excede lo decide la Jefatura de Finanzas (una persona).
import {sumarDias,IGV} from './rules.js';

export const AGENTE_FINANZAS='Agente de Finanzas';
export const JEFATURA_FINANZAS='Jefatura de Finanzas';

// La IA solo interpreta: ningún importe, saldo ni aprobación puede venir de ella.
export function rechazarDecisionIA(origen){
  if(String(origen||'').toUpperCase()==='IA')throw new Error('La IA solo interpreta: importes, saldos y aprobaciones los deciden las reglas o una persona.');
}
// Nadie aprueba su propia excepción: lo escalado lo decide una persona distinta de quien lo escaló, y nunca un agente.
export function validarQuienDecide({escalado_por,decide}){
  const d=String(decide||'').trim();
  if(!d)throw new Error('Indica quién decide.');
  if(/agente/i.test(d))throw new Error('Un caso escalado no lo puede decidir un agente: lo decide la Jefatura de Finanzas.');
  if(escalado_por&&d.toLowerCase()===String(escalado_por).trim().toLowerCase())throw new Error('Nadie aprueba su propia excepción: decide una persona distinta de quien escaló.');
  return true;
}

// Topes y tolerancias (por confirmar): la Jefatura de Finanzas los ajusta; se guardan por simulación y se superponen a estos valores.
export const PARAMETROS_CXP=Object.freeze({
  // ---- Cuentas por pagar (FIN-10, FIN-11) ----
  lote_pago_max:{valor:20000,tipo:'monto',flujo:'FIN-11',descripcion:'Lote de pago a proveedores que el agente autoriza solo (S/).'},
  pago_ventana_dias:{valor:7,tipo:'dias',flujo:'FIN-11',descripcion:'El lote de pago incluye las facturas vencidas o que vencen dentro de estos días.'},
  cotejo_tolerancia_cantidad:{valor:0,tipo:'monto',flujo:'FIN-10',descripcion:'Tolerancia del cotejo a tres vías en cantidad (unidades). Cero: no se admite diferencia.'},
  cotejo_tolerancia_precio_pct:{valor:0,tipo:'pct',flujo:'FIN-10',descripcion:'Tolerancia del cotejo a tres vías en precio unitario (%). Cero: no se admite diferencia.'},
  gasto_max:{valor:1000,tipo:'monto',flujo:'FIN-15',descripcion:'Solicitud de gasto que el agente aprueba solo (S/).'},
  // ---- Cuentas por cobrar, mora y notas de crédito (FIN-05, FIN-09) ----
  recordatorio_dias_antes:{valor:3,tipo:'dias',flujo:'FIN-05',descripcion:'Días antes del vencimiento en que se envía el recordatorio de pago.'},
  prorroga_max_dias:{valor:15,tipo:'dias',flujo:'FIN-05',descripcion:'Prórroga de vencimiento: el agente concede hasta estos días, una vez por factura.'},
  mora_suspende_credito:{valor:true,tipo:'booleano',flujo:'FIN-05',descripcion:'La mora suspende el uso del crédito (queda registrado y avisado; no bloquea la evaluación comercial).'},
  dias_mora_suspension:{valor:30,tipo:'dias',flujo:'FIN-05',descripcion:'Días de mora a partir de los cuales el crédito queda SUSPENDIDO.'},
  mora_critica_dias:{valor:60,tipo:'dias',flujo:'FIN-05',descripcion:'Días de mora a partir de los cuales la mora es crítica y escala a la Jefatura de Finanzas.'},
  nc_max_monto:{valor:2000,tipo:'monto',flujo:'FIN-09',descripcion:'Nota de crédito: el agente la emite hasta este monto por documento (S/).'},
  // ---- Banco y caja (FIN-07, FIN-12) ----
  ajuste_bancario_max:{valor:10,tipo:'monto',flujo:'FIN-07',descripcion:'Ajuste bancario por partida que el agente registra solo (S/).'},
  banco_tolerancia_dias:{valor:3,tipo:'dias',flujo:'FIN-07',descripcion:'Diferencia de días entre banco y ERP aceptada al conciliar; más días = «Fecha fuera».'},
  caja_minima:{valor:0,tipo:'monto',flujo:'FIN-12',descripcion:'Caja mínima: por debajo se emite ALERTA_CAJA y un lote de pago que la deje debajo escala (S/).'},
  caja_horizonte_dias:{valor:30,tipo:'dias',flujo:'FIN-12',descripcion:'Días que cubre la proyección de caja.'}
});
export const parametrosEfectivos=(ajustes={})=>Object.fromEntries(Object.entries(PARAMETROS_CXP).map(([k,p])=>[k,Object.hasOwn(ajustes,k)?ajustes[k]:p.valor]));
export function validarParametro(clave,valor){
  const p=PARAMETROS_CXP[clave];
  if(!p)throw new Error(`El parámetro «${clave}» no existe.`);
  if(p.tipo==='booleano'){if(typeof valor==='boolean')return valor;if(valor==='true'||valor==='false')return valor==='true';throw new Error(`«${clave}» debe ser verdadero o falso.`);}
  const n=Number(valor);
  if(!Number.isFinite(n)||n<0)throw new Error(`«${clave}» debe ser un número no negativo.`);
  if((p.tipo==='dias'||p.tipo==='horas')&&!Number.isInteger(n))throw new Error(`«${clave}» debe ser un número entero.`);
  if(p.tipo==='pct'&&n>100)throw new Error(`«${clave}» es un porcentaje: no puede superar 100.`);
  return n;
}
export const listarParametros=(ajustes={})=>Object.entries(PARAMETROS_CXP).map(([clave,p])=>({clave,valor:Object.hasOwn(ajustes,clave)?ajustes[clave]:p.valor,defecto:p.valor,tipo:p.tipo,flujo:p.flujo,descripcion:p.descripcion,ajustado:Object.hasOwn(ajustes,clave)}));

const dinero=n=>Math.round((Number(n)+Number.EPSILON)*100)/100;
const soles=n=>`S/ ${dinero(n).toFixed(2)}`;
const f10=f=>String(f).slice(0,10);

// ======================= Proveedores y documentos =======================
export function validarProveedor({ruc,razon_social,cuenta_bancaria}){
  if(!/^\d{11}$/.test(String(ruc||'')))throw new Error('El RUC del proveedor debe tener 11 dígitos.');
  if(String(razon_social||'').trim().length<3)throw new Error('Indica la razón social del proveedor.');
  if(!/^\d{10,20}$/.test(String(cuenta_bancaria||'').replace(/[\s-]/g,'')))throw new Error('La cuenta bancaria (CCI) debe tener entre 10 y 20 dígitos.');
  return {ruc:String(ruc),razon_social:String(razon_social).trim().slice(0,160),cuenta_bancaria:String(cuenta_bancaria).replace(/[\s-]/g,'')};
}
export function validarOrdenCompra({cantidad,precio_unitario,descripcion,origen}){
  const c=Number(cantidad),p=Number(precio_unitario);
  if(!['PLANEAMIENTO','MANTENIMIENTO'].includes(origen))throw new Error('El origen de la orden de compra debe ser PLANEAMIENTO o MANTENIMIENTO.');
  if(!Number.isFinite(c)||c<=0)throw new Error('La cantidad de la orden de compra debe ser mayor que cero.');
  if(!Number.isFinite(p)||p<=0)throw new Error('El precio unitario debe ser mayor que cero.');
  if(String(descripcion||'').trim().length<3)throw new Error('Describe lo que se compra.');
  return {cantidad:c,precio_unitario:p,subtotal:dinero(c*p)};
}
// Regla de oro 3: lo recibido no puede superar lo ordenado.
export function validarRecepcion({oc,recibido_previo=0,cantidad,fecha}){
  const c=Number(cantidad);
  if(!oc)throw new Error('La recepción necesita una orden de compra válida.');
  if(oc.estado!=='EMITIDA')throw new Error(`La orden ${oc.numero} está ${oc.estado}: no admite recepciones.`);
  if(!Number.isFinite(c)||c<=0)throw new Error('La cantidad recibida debe ser mayor que cero.');
  if(c>Number(oc.cantidad)-Number(recibido_previo)+1e-9)throw new Error(`Se recibirían ${c} y la orden ${oc.numero} solo admite ${dinero(Number(oc.cantidad)-Number(recibido_previo))} más.`);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha||'')))throw new Error('Fecha de recepción inválida.');
  return {cantidad:c};
}
export function validarFacturaProveedor({numero,cantidad,precio_unitario,fecha,vencimiento}){
  const c=Number(cantidad),p=Number(precio_unitario);
  if(String(numero||'').trim().length<3)throw new Error('Indica el número de la factura del proveedor.');
  if(!Number.isFinite(c)||c<=0)throw new Error('La cantidad facturada debe ser mayor que cero.');
  if(!Number.isFinite(p)||p<=0)throw new Error('El precio unitario facturado debe ser mayor que cero.');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha||''))||!/^\d{4}-\d{2}-\d{2}$/.test(String(vencimiento||'')))throw new Error('Indica fecha y vencimiento de la factura (AAAA-MM-DD).');
  if(f10(vencimiento)<f10(fecha))throw new Error('El vencimiento no puede ser anterior a la fecha de la factura.');
  const subtotal=dinero(c*p),igv=dinero(subtotal*IGV);
  return {numero:String(numero).trim().toUpperCase().slice(0,40),cantidad:c,precio_unitario:p,subtotal,igv,total:dinero(subtotal+igv)};
}
// Duplicados: el mismo proveedor no puede registrar dos veces el mismo número (una anulada o reemplazada no cuenta).
export function esDuplicada({existentes,id_proveedor,numero}){
  const n=String(numero).trim().toUpperCase();
  return existentes.some(f=>f.id_proveedor===id_proveedor&&String(f.numero).toUpperCase()===n&&!['ANULADA','REEMPLAZADA'].includes(f.estado));
}

// ======================= FIN-10 · Cotejo a tres vías =======================
// OC (precio y cantidad ordenados) · recepciones (cantidad recibida) · factura (precio y cantidad facturados).
// facturado_previo: cantidad ya facturada y aprobada contra la misma OC (para no pagar dos veces lo mismo).
// Tolerancia: cantidad (unidades) y precio (%), ambas parámetros; en S13 es cero.
export function cotejarTresVias({oc,recibido,facturado_previo=0,factura},P){
  const disponible=Math.max(0,dinero(Number(recibido)-Number(facturado_previo)));
  const diferencias=[];
  const exceso=dinero(factura.cantidad-disponible);
  if(exceso>P.cotejo_tolerancia_cantidad+1e-9)diferencias.push({tipo:'CANTIDAD_MAYOR_A_LA_RECEPCION',cantidad:exceso,importe:dinero(exceso*Number(oc.precio_unitario)),
    detalle:`${factura.cantidad} facturadas − ${disponible} recibidas = ${exceso}`});
  const dp=Number(factura.precio_unitario)-Number(oc.precio_unitario);
  if(Math.abs(dp)>Number(oc.precio_unitario)*P.cotejo_tolerancia_precio_pct/100+1e-9)diferencias.push({tipo:'PRECIO_DISTINTO',precio_oc:Number(oc.precio_unitario),precio_factura:Number(factura.precio_unitario),
    importe:dinero(dp*factura.cantidad),detalle:`Precio facturado ${Number(factura.precio_unitario)} frente a ${Number(oc.precio_unitario)} de la orden`});
  const valida=Math.min(factura.cantidad,disponible);
  const base={recibido:Number(recibido),facturado_previo:Number(facturado_previo),cantidad_facturada:factura.cantidad,cantidad_valida:valida,subtotal_valido:dinero(valida*Number(oc.precio_unitario)),diferencias};
  if(!diferencias.length)return {...base,resultado:'APROBADA',regla:`FIN-10: precio y cantidad conformes (tolerancia ${P.cotejo_tolerancia_cantidad} unid. y ${P.cotejo_tolerancia_precio_pct} %).`};
  return {...base,resultado:'INCIDENCIA',importe_diferencia:dinero(diferencias.reduce((t,d)=>t+Math.abs(d.importe),0)),
    regla:'FIN-10: cotejo fuera de tolerancia; la factura queda bloqueada fuera de la propuesta de pago y se pide la corrección al proveedor.'};
}

// ======================= FIN-11 · Programación y ejecución de pagos =======================
// Un proveedor nuevo (sin pagos previos) o con cuenta bancaria sin verificar exige a la Jefatura de Finanzas.
export function proveedorRequiereJefatura({proveedor,pagos_previos=0}){
  if(!proveedor)return {requiere:true,motivo:'Proveedor no encontrado.'};
  if(proveedor.estado==='BLOQUEADO')return {requiere:true,motivo:'Proveedor bloqueado.'};
  if(Number(pagos_previos)===0)return {requiere:true,motivo:'Proveedor nuevo: primer pago.'};
  if(!proveedor.cuenta_verificada)return {requiere:true,motivo:Number(pagos_previos)===0?'Proveedor nuevo: primer pago.':'Cuenta bancaria sin verificar (cambio de cuenta).'};
  return {requiere:false};
}
// Arma el lote del día con las CxP vencidas o por vencer; separa lo que el agente puede autorizar de lo que escala.
// caja_disponible=null → se desconoce el saldo y nada se autoriza (no se paga a ciegas).
export function armarLotePago({cuentas,proveedores,pagos_previos={},hoy,caja_disponible=null},P){
  const hasta=sumarDias(f10(hoy),P.pago_ventana_dias);
  const elegibles=cuentas.filter(c=>Number(c.saldo)>0&&f10(c.vencimiento)<=hasta)
    .sort((a,b)=>f10(a.vencimiento).localeCompare(f10(b.vencimiento))||String(a.numero).localeCompare(String(b.numero)));
  const autorizar=[],escalar=[];let total=0;
  for(const c of elegibles){
    const pv=proveedores.find(p=>p.id===c.id_proveedor);
    const prov=proveedorRequiereJefatura({proveedor:pv,pagos_previos:pagos_previos[c.id_proveedor]||0});
    const monto=dinero(c.saldo),motivos=[];
    if(prov.requiere)motivos.push(prov.motivo);
    if(caja_disponible===null)motivos.push('Saldo de caja desconocido: no se autoriza sin verificar la caja.');
    else if(dinero(caja_disponible-total-monto)<P.caja_minima)motivos.push(`La caja disponible (${soles(caja_disponible-total)}) no cubre ${soles(monto)} sin bajar de la mínima (${soles(P.caja_minima)}).`);
    if(dinero(total+monto)>P.lote_pago_max)motivos.push(`El lote pasaría de ${soles(P.lote_pago_max)} (tope del agente).`);
    if(motivos.length)escalar.push({cxp:c,monto,motivos});
    else{autorizar.push({cxp:c,monto});total=dinero(total+monto);}
  }
  return {hasta,autorizar,escalar,total_autorizar:total,total_escalar:dinero(escalar.reduce((t,e)=>t+e.monto,0)),
    regla:`FIN-11: el agente autoriza hasta ${soles(P.lote_pago_max)} por lote, solo facturas aprobadas, con caja suficiente y proveedor verificado.`};
}
// Regla de oro 2: no se paga más que el saldo; la fecha no puede ser anterior a la factura.
export function validarPagoProveedor({monto,saldo,fecha,fecha_factura}){
  const m=dinero(monto);
  if(!Number.isFinite(m)||m<=0)throw new Error('El monto del pago debe ser mayor que cero.');
  if(m>dinero(saldo)+1e-9)throw new Error(`El pago (${soles(m)}) supera el saldo por pagar (${soles(saldo)}).`);
  if(fecha_factura&&f10(fecha)<f10(fecha_factura))throw new Error(`La fecha del pago no puede ser anterior a la factura (${f10(fecha_factura)}).`);
  const nuevo=dinero(Number(saldo)-m);
  return {monto:m,saldo:nuevo,estado:nuevo===0?'PAGADA':'PARCIAL'};
}

