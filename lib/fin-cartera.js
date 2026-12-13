// Reglas puras del Agente de Finanzas · Fase 2: FIN-05 (cartera y cobranza), FIN-07 (conciliación bancaria) y
// FIN-12 (flujo de caja proyectado). Sin base de datos ni IA: reciben datos y parámetros y devuelven la decisión con su regla.
import {sumarDias} from './rules.js';

const dinero=n=>Math.round((Number(n)+Number.EPSILON)*100)/100;
const soles=n=>`S/ ${dinero(n).toFixed(2)}`;
const f10=f=>String(f).slice(0,10);
export const diasEntre=(a,b)=>Math.round((Date.parse(f10(b))-Date.parse(f10(a)))/864e5);

// ======================= FIN-05 · Cartera y cobranza =======================
export const TRAMOS=['VIGENTE','1-30','31-60','61-90','MAS_90'];
export function tramo(vencimiento,hoy){
  const d=diasEntre(vencimiento,hoy);
  return d<=0?'VIGENTE':d<=30?'1-30':d<=60?'31-60':d<=90?'61-90':'MAS_90';
}
// Antigüedad de saldos: solo cuentas con saldo.
export function antiguedad(cuentas,hoy){
  const r=Object.fromEntries(TRAMOS.map(t=>[t,{cuentas:0,saldo:0}]));
  for(const c of cuentas.filter(c=>Number(c.saldo)>0)){const t=tramo(c.vencimiento,hoy);r[t].cuentas++;r[t].saldo=dinero(r[t].saldo+Number(c.saldo));}
  const total=dinero(TRAMOS.reduce((s,t)=>s+r[t].saldo,0));
  const vencido=dinero(total-r.VIGENTE.saldo);
  return {tramos:r,total,vencido,regla:'FIN-05: antigüedad vigente, 1–30, 31–60, 61–90 y más de 90 días.'};
}
// Recordatorios: uno N días antes del vencimiento y otro al estar vencida (una sola vez cada uno).
export function recordatoriosPendientes(cuentas,hoy,enviados,P){
  const ya=new Set(enviados);
  const r=[];
  for(const c of cuentas.filter(c=>Number(c.saldo)>0)){
    const faltan=diasEntre(hoy,c.vencimiento);
    if(faltan>0&&faltan<=P.recordatorio_dias_antes&&!ya.has(`${c.id}:PREVIO`))r.push({cuenta:c,tipo:'PREVIO',motivo:`${c.numero||'La factura'} vence en ${faltan} día(s) (${f10(c.vencimiento)}); saldo ${soles(c.saldo)}.`});
    if(faltan<0&&!ya.has(`${c.id}:VENCIDA`))r.push({cuenta:c,tipo:'VENCIDA',motivo:`${c.numero||'La factura'} venció hace ${-faltan} día(s); saldo ${soles(c.saldo)}.`});
  }
  return r;
}
// Mora por cliente: suspende por regla, reactiva al regularizarse, escala la mora crítica.
export function evaluarMora({cuentas,hoy,suspendido=false},P){
  const vencidas=cuentas.filter(c=>Number(c.saldo)>0&&diasEntre(c.vencimiento,hoy)>0);
  const max=vencidas.reduce((m,c)=>Math.max(m,diasEntre(c.vencimiento,hoy)),0);
  const monto=dinero(vencidas.reduce((t,c)=>t+Number(c.saldo),0));
  const base={dias_mora:max,monto_vencido:monto,facturas_vencidas:vencidas.length};
  if(suspendido&&!vencidas.length)return {...base,accion:'REACTIVAR',nivel:'N3',regla:'FIN-05: lo vencido se regularizó; el agente reactiva el crédito.'};
  const critica=max>P.mora_critica_dias;
  if(!suspendido&&P.mora_suspende_credito&&max>P.dias_mora_suspension)return {...base,accion:'SUSPENDER',critica,nivel:critica?'N4':'N3',
    motivo:`Mora de ${max} días (${soles(monto)} vencido).`,regla:`FIN-05: mora mayor a ${P.dias_mora_suspension} días suspende el crédito.`};
  if(critica)return {...base,accion:'ESCALAR_CRITICA',nivel:'N4',motivo:`Mora crítica de ${max} días (${soles(monto)} vencido).`,regla:`FIN-05: mora mayor a ${P.mora_critica_dias} días escala a la Jefatura de Finanzas.`};
  return {...base,accion:null};
}
// Promesa de pago: no cambia el vencimiento ni la contabilidad; solo la proyección de caja (regla de oro 8).
export function validarPromesaPago({fecha,monto,saldo,hoy}){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha||'')))throw new Error('Indica la fecha prometida de pago (AAAA-MM-DD).');
  if(fecha<hoy)throw new Error('La fecha prometida no puede estar en el pasado.');
  const m=monto==null?dinero(saldo):dinero(monto);
  if(!(m>0)||m>dinero(saldo)+1e-9)throw new Error(`El monto prometido debe ser mayor que cero y no superar el saldo (${soles(saldo)}).`);
  return {fecha,monto:m,regla:'FIN-05 / Regla de oro 8: la promesa actualiza la proyección de caja, no el vencimiento ni los asientos.'};
}
// Prórroga: el agente concede hasta N días, una vez por factura; lo demás escala.
export function evaluarProrroga({dias,previas=0,vencimiento},P){
  const d=Number(dias);
  if(!Number.isInteger(d)||d<=0)throw new Error('Los días de prórroga deben ser un entero positivo.');
  const nuevo=sumarDias(f10(vencimiento),d);
  if(previas>0)return {decision:'ESCALAR',nivel:'N4',vencimiento_nuevo:nuevo,motivo:'Segunda prórroga de la misma factura.',regla:'FIN-05: una segunda prórroga escala a la Jefatura de Finanzas.'};
  if(d>P.prorroga_max_dias)return {decision:'ESCALAR',nivel:'N4',vencimiento_nuevo:nuevo,motivo:`Prórroga de ${d} días supera la facultad (${P.prorroga_max_dias} días).`,regla:`FIN-05: prórroga mayor a ${P.prorroga_max_dias} días escala.`};
  return {decision:'CONCEDER',nivel:'N2',vencimiento_nuevo:nuevo,regla:`FIN-05: prórroga ≤ ${P.prorroga_max_dias} días, una vez por factura.`};
}
// DSO = saldo por cobrar / ventas facturadas × días del periodo; y días de cobro reales frente al plazo.
export function indicadoresCobro({facturas,hoy}){
  if(!facturas.length)return {dso:null,dias_cobro_promedio:null,plazo_promedio:null};
  const ventas=facturas.reduce((t,f)=>t+Number(f.total),0);
  const saldo=facturas.reduce((t,f)=>t+Number(f.saldo),0);
  const desde=facturas.map(f=>f10(f.fecha)).sort()[0];
  const periodo=Math.max(1,diasEntre(desde,hoy));
  const pagadas=facturas.filter(f=>Number(f.saldo)===0&&f.fecha_pago);
  const prom=a=>a.length?Math.round(a.reduce((x,y)=>x+y,0)/a.length):null;
  return {dso:ventas?Math.round(saldo/ventas*periodo):null,periodo_dias:periodo,dias_cobro_promedio:prom(pagadas.map(f=>diasEntre(f.fecha,f.fecha_pago))),
    plazo_promedio:prom(pagadas.map(f=>diasEntre(f.fecha,f.vencimiento))),regla:'FIN-05: DSO = saldo por cobrar ÷ ventas × días del periodo.'};
}

// ======================= FIN-07 · Conciliación bancaria =======================
export const CLASES_BANCO=['CONCILIADO','SOLO_ERP','SOLO_BANCO','DUPLICADO_BANCO','IMPORTE_DISTINTO','FECHA_FUERA'];
// Cruza por referencia, importe y fecha. erp y banco: [{id,referencia,monto,fecha}] (monto con signo: + abono, − cargo).
export function cruzarBanco({erp,banco},P){
  const libres=erp.map(e=>({...e,usado:false}));
  const vistos=new Map(),partidas=[];
  const ref=x=>String(x.referencia||'').trim().toUpperCase();
  for(const b of banco){
    const clave=`${ref(b)}|${dinero(b.monto)}|${f10(b.fecha)}`;
    if(ref(b)&&vistos.has(clave)){partidas.push({clase:'DUPLICADO_BANCO',banco:b,erp:null,diferencia:dinero(b.monto)});continue;}
    vistos.set(clave,b);
    let e=ref(b)?libres.find(x=>!x.usado&&ref(x)&&ref(x)===ref(b)):null;
    if(!e)e=libres.find(x=>!x.usado&&dinero(x.monto)===dinero(b.monto)&&Math.abs(diasEntre(x.fecha,b.fecha))<=P.banco_tolerancia_dias);
    if(!e){partidas.push({clase:'SOLO_BANCO',banco:b,erp:null,diferencia:dinero(b.monto)});continue;}
    e.usado=true;
    const dif=dinero(Number(b.monto)-Number(e.monto));
    const clase=dif!==0?'IMPORTE_DISTINTO':Math.abs(diasEntre(e.fecha,b.fecha))>P.banco_tolerancia_dias?'FECHA_FUERA':'CONCILIADO';
    partidas.push({clase,banco:b,erp:stripUso(e),diferencia:dif});
  }
  for(const e of libres.filter(x=>!x.usado))partidas.push({clase:'SOLO_ERP',banco:null,erp:stripUso(e),diferencia:dinero(-Number(e.monto))});
  // Puente de diferencias: lo que explica cada clase debe sumar la diferencia total banco − ERP (control = 0).
  const totalBanco=dinero(banco.reduce((t,b)=>t+Number(b.monto),0)),totalErp=dinero(erp.reduce((t,e)=>t+Number(e.monto),0));
  const puente=Object.fromEntries(CLASES_BANCO.map(c=>[c,dinero(partidas.filter(p=>p.clase===c).reduce((t,p)=>t+p.diferencia,0))]));
  const explicado=dinero(Object.values(puente).reduce((a,b)=>a+b,0));
  const conteo=Object.fromEntries(CLASES_BANCO.map(c=>[c,partidas.filter(p=>p.clase===c).length]));
  return {partidas,conteo,puente,total_banco:totalBanco,total_erp:totalErp,diferencia:dinero(totalBanco-totalErp),control:dinero(totalBanco-totalErp-explicado),
    regla:'FIN-07: cruce por referencia, importe y fecha; el puente de diferencias debe dejar el control en cero.'};
}
const stripUso=({usado,...x})=>x;
// Acción por clase (paso 5 del documento) y facultad del agente (ajuste ≤ tope por partida).
export function accionPartida(p,P){
  switch(p.clase){
    case 'CONCILIADO':return {accion:'NINGUNA',nivel:'N3'};
    case 'SOLO_BANCO':return p.diferencia>0?{accion:'ABONO_POR_IDENTIFICAR',nivel:'N3',regla:'FIN-07: solo banco = posible abono sin identificar; pasa a FIN-06.'}
      :{accion:'ESCALAR',nivel:'N4',motivo:`Cargo bancario sin registro en el ERP (${soles(p.diferencia)}).`,regla:'FIN-07: cargo sin respaldo escala.'};
    case 'DUPLICADO_BANCO':return {accion:'ESCALAR',nivel:'N4',motivo:`Movimiento duplicado por el banco (${soles(p.banco.monto)}): reclamo.`,regla:'FIN-07: duplicado del banco = reclamo; escala a la Jefatura de Finanzas.'};
    case 'SOLO_ERP':return {accion:'VERIFICAR',nivel:'N3',motivo:`Registrado en el ERP y no en el banco (${soles(p.erp.monto)}): verificar si el depósito está pendiente.`,regla:'FIN-07: solo ERP = verificar depósito pendiente.'};
    case 'FECHA_FUERA':return {accion:'VERIFICAR',nivel:'N3',motivo:`Misma partida con fechas distintas (${f10(p.erp.fecha)} vs ${f10(p.banco.fecha)}).`,regla:'FIN-07: fecha fuera de la tolerancia se verifica.'};
    case 'IMPORTE_DISTINTO':return Math.abs(p.diferencia)<=P.ajuste_bancario_max
      ?{accion:'AJUSTE',nivel:'N3',regla:`FIN-07: ajuste ≤ ${soles(P.ajuste_bancario_max)} por partida lo registra el agente.`}
      :{accion:'ESCALAR',nivel:'N4',motivo:`Diferencia de ${soles(p.diferencia)} supera la tolerancia (${soles(P.ajuste_bancario_max)}).`,regla:'FIN-07: diferencia sobre la tolerancia escala.'};
    default:throw new Error(`Clase de partida desconocida: ${p.clase}.`);
  }
}
export function validarExtracto(lineas){
  if(!Array.isArray(lineas)||!lineas.length)throw new Error('El extracto no tiene movimientos.');
  if(lineas.length>2000)throw new Error('El extracto tiene demasiados movimientos (máximo 2000).');
  return lineas.map((l,i)=>{
    const monto=dinero(l.monto),fecha=f10(l.fecha||'');
    if(!Number.isFinite(monto)||monto===0)throw new Error(`Movimiento ${i+1}: el importe debe ser distinto de cero.`);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(fecha))throw new Error(`Movimiento ${i+1}: fecha inválida.`);
    return {id:String(l.id||`BAN-${String(i+1).padStart(3,'0')}`).slice(0,40),referencia:String(l.referencia||'').slice(0,120),monto,fecha,descripcion:String(l.descripcion||'').slice(0,200)};
  });
}

// ======================= FIN-12 · Flujo de caja proyectado =======================
// movimientos: [{fecha,monto,origen,evento,id_documento}] (+ cobro esperado, − pago). Lo vencido se proyecta hoy.
export function proyectarCaja({saldo_inicial=0,movimientos,hoy},P){
  const hasta=sumarDias(hoy,P.caja_horizonte_dias);
  const dentro=movimientos.map(m=>({...m,monto:dinero(m.monto),fecha:f10(m.fecha)<hoy?hoy:f10(m.fecha),vencido:f10(m.fecha)<hoy})).filter(m=>m.fecha<=hasta);
  const dias=[];let saldo=dinero(saldo_inicial);
  for(let f=hoy;f<=hasta;f=sumarDias(f,1)){
    const del=dentro.filter(m=>m.fecha===f);
    const entradas=dinero(del.filter(m=>m.monto>0).reduce((t,m)=>t+m.monto,0)),salidas=dinero(del.filter(m=>m.monto<0).reduce((t,m)=>t+m.monto,0));
    saldo=dinero(saldo+entradas+salidas);
    if(del.length||f===hoy||f===hasta)dias.push({fecha:f,entradas,salidas,saldo,movimientos:del});
  }
  const bajo=dias.filter(d=>d.saldo<P.caja_minima);
  return {desde:hoy,hasta,saldo_inicial:dinero(saldo_inicial),saldo_final:saldo,dias,caja_minima:P.caja_minima,
    alerta:bajo.length?{fecha:bajo[0].fecha,saldo:bajo[0].saldo,motivo:`La caja proyectada baja a ${soles(bajo[0].saldo)} el ${bajo[0].fecha}, bajo el mínimo de ${soles(P.caja_minima)}.`}:null,
    regla:'FIN-12: cobros y pagos esperados proyectados por día; bajo la caja mínima se alerta.'};
}
// Compara dos proyecciones y explica qué evento movió qué importe.
export function explicarVariacion(antes,despues){
  const k=m=>`${m.evento}|${m.id_documento}`;
  const a=new Map((antes||[]).map(m=>[k(m),m])),d=new Map((despues||[]).map(m=>[k(m),m]));
  const cambios=[];
  for(const [c,m] of d){const x=a.get(c);if(!x)cambios.push({tipo:'NUEVO',...m});else if(x.fecha!==m.fecha||dinero(x.monto)!==dinero(m.monto))cambios.push({tipo:'CAMBIO',...m,antes:{fecha:x.fecha,monto:x.monto}});}
  for(const [c,m] of a)if(!d.has(c))cambios.push({tipo:'SALE',...m});
  return cambios;
}
