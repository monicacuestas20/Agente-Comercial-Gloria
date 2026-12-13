// Reglas puras del Agente de Finanzas sobre cuentas por cobrar: notas de crédito (FIN-09) y gastos (FIN-15).
// Sin base de datos ni IA: reciben datos y topes (parámetros) y devuelven la decisión con la regla aplicada.
const dinero=n=>Math.round((Number(n)+Number.EPSILON)*100)/100;
const soles=n=>`S/ ${dinero(n).toFixed(2)}`;

export const MOTIVOS_NC=['DEVOLUCION','MERMA','DISCREPANCIA','CANCELACION','LOTE_RECHAZADO','AJUSTE_PRECIO'];
// Regla de oro: no se emite una NC mayor que lo facturado (menos las NC previas).
export function validarNotaCredito({factura,nc_previas=0,monto,motivo}){
  if(!factura)throw new Error('La nota de crédito necesita una factura original válida.');
  if(factura.estado==='ANULADA')throw new Error(`La factura ${factura.numero} está anulada: no admite notas de crédito.`);
  if(!MOTIVOS_NC.includes(motivo))throw new Error(`Registra el motivo de la nota de crédito (${MOTIVOS_NC.join(', ')}).`);
  const m=dinero(monto),max=dinero(Number(factura.total)-Number(nc_previas));
  if(!Number.isFinite(m)||m<=0)throw new Error('El monto de la nota de crédito debe ser mayor que cero.');
  if(m>max+1e-9)throw new Error(`La nota de crédito (${soles(m)}) supera lo facturado menos las NC previas (${soles(max)}).`);
  return {monto:m,disponible:max};
}
export function facultadNotaCredito({monto},P){
  return dinero(monto)<=P.nc_max_monto
    ?{decision:'EMITIR',nivel:'N3',regla:`FIN-09: NC ≤ ${soles(P.nc_max_monto)} la emite el agente.`}
    :{decision:'ESCALAR',nivel:'N4',motivo:`La NC (${soles(monto)}) supera el tope del agente (${soles(P.nc_max_monto)}).`,regla:`FIN-09: NC > ${soles(P.nc_max_monto)} escala a la Jefatura de Finanzas.`};
}
// Efecto de la NC: primero reduce la CxC; lo que ya estaba cobrado queda como saldo a favor (o reembolso).
export function efectoNotaCredito({monto,saldo_cxc}){
  const reduce=dinero(Math.min(monto,Number(saldo_cxc)||0));
  return {reduce_cxc:reduce,saldo_cxc:dinero(Number(saldo_cxc||0)-reduce),saldo_a_favor:dinero(monto-reduce)};
}

export function evaluarGasto({monto,concepto},P){
  const m=Number(monto);
  if(String(concepto||'').trim().length<3)throw new Error('Describe el gasto.');
  if(!Number.isFinite(m)||m<=0)throw new Error('El monto del gasto debe ser mayor que cero.');
  return dinero(m)<=P.gasto_max
    ?{decision:'APROBAR',nivel:'N2',monto:dinero(m),regla:`FIN-15: gasto ≤ ${soles(P.gasto_max)} lo aprueba el agente.`}
    :{decision:'ESCALAR',nivel:'N4',monto:dinero(m),motivo:`El gasto (${soles(m)}) supera la facultad del agente (${soles(P.gasto_max)}).`,regla:`FIN-15: gasto > ${soles(P.gasto_max)} escala a la Jefatura de Finanzas.`};
}
