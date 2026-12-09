// WMS 03 — Registro de picking por lote/orden y packing verificado.
// Los eventos se guardan en la bitácora INMUTABLE de la sesión académica; no se crea SQL adicional.
// No modifica reservas ni inventario: la salida física continúa bajo el control de Transporte.
export const EVENTO_PICKING='WMS_PICKING_CONFIRMADO';
export const EVENTO_PACKING='WMS_PACKING_CONFIRMADO';
const entero=n=>Number.isInteger(Number(n))&&Number(n)>0&&Number(n)<=10000;
const fecha=x=>String(x||'').slice(0,10);
const clave=l=>`${l.origen}|${l.referencia}|${l.id_producto}`;
function sumas(lista){
  const m=new Map();
  for(const l of lista||[])m.set(l.id_producto,(m.get(l.id_producto)||0)+Number(l.cajas));
  return m;
}
function eventos(bitacora,accion){
  return (bitacora||[]).filter(b=>b.accion===accion&&Array.isArray(b.detalle?.lineas));
}
export function estadoEtapasWms(bitacora=[]){
  const picks=eventos(bitacora,EVENTO_PICKING),packs=eventos(bitacora,EVENTO_PACKING);
  const pendientes=new Map();
  for(const ev of picks)for(const l of ev.detalle.lineas){
    const k=clave(l),f=pendientes.get(k)||{...l,cajas:0,fecha_operacion:''};
    f.cajas+=Number(l.cajas);f.fecha_operacion=[f.fecha_operacion,fecha(ev.detalle.fecha_operacion)].sort().at(-1);
    pendientes.set(k,f);
  }
  for(const ev of packs)for(const l of ev.detalle.lineas){
    const k=clave(l),f=pendientes.get(k);
    if(f)f.cajas-=Number(l.cajas);
  }
  const pendiente_packing=[...pendientes.values()].filter(l=>l.cajas>0);
  const recoger=lista=>lista.flatMap(ev=>ev.detalle.lineas.map(l=>({...l,fecha_operacion:ev.detalle.fecha_operacion,actor:ev.actor})));
  return {
    activo:picks.length>0,
    picking:recoger(picks),packing:recoger(packs),pendiente_packing,
    cajas_recogidas:recoger(picks).reduce((t,l)=>t+Number(l.cajas),0),
    cajas_embaladas:recoger(packs).reduce((t,l)=>t+Number(l.cajas),0),
    primera_fecha_pendiente:pendiente_packing.map(l=>l.fecha_operacion).sort().at(-1)||null
  };
}

// Para evitar recoger dos veces las mismas cajas se descuenta el picking no despachado.
// Los despachos WMS nuevos registran en la guía las fuentes exactas de packing.
// Las guías previas al cambio pueden seguir usando la antigua imputación simulada.
export function pickingNoDespachadoPorFuente(bitacora=[],guias=[]){
  const porProducto=new Map();
  for(const g of guias||[]){
    if(g.transporte?.fuentes?.length)continue; // Los despachos con fuente explícita se imputan por clave abajo.
    for(const l of g.lineas||[])porProducto.set(l.id_producto,(porProducto.get(l.id_producto)||0)+Number(l.cajas));
  }
  const exactos=new Map();
  for(const g of guias||[])for(const f of g.transporte?.fuentes||[]){
    const k=clave(f);exactos.set(k,(exactos.get(k)||0)+Number(f.cajas));
  }
  const saldo=new Map();
  for(const b of eventos(bitacora,EVENTO_PICKING))for(const l of b.detalle.lineas){
    const k=clave(l),total=Number(l.cajas),desp=porProducto.get(l.id_producto)||0;
    const imputado=Math.min(total,desp);
    porProducto.set(l.id_producto,desp-imputado);
    const saldoExacto=Math.max(0,total-(exactos.get(k)||0));
    exactos.set(k,Math.max(0,(exactos.get(k)||0)-total));
    saldo.set(k,(saldo.get(k)||0)+Math.min(total-imputado,saldoExacto));
  }
  return saldo;
}

export function validarPickingWms({pedido,lotes=[],produccion=[],bitacora=[],guias=[],fecha_operacion,lineas=[]}){
  if(!Array.isArray(lineas)||!lineas.length)throw new Error('Selecciona al menos un lote o producción liberada para el picking.');
  const solicitado=sumas(pedido.lineas),estado=estadoEtapasWms(bitacora);
  const recogido=sumas(estado.picking),pendientes=pickingNoDespachadoPorFuente(bitacora,guias);
  const nuevas=new Map(),claves=new Set(),normalizadas=[];
  for(const l of lineas){
    const {origen,referencia,id_producto}=l,cajas=Number(l.cajas);
    if(!['LOTE','PRODUCCION'].includes(origen)||!referencia||!id_producto||!entero(cajas))throw new Error('Línea de picking inválida: indica origen, referencia, producto y cajas enteras positivas.');
    const k=clave(l);
    if(claves.has(k))throw new Error('No se puede seleccionar la misma fuente dos veces en un picking.');
    claves.add(k);
    let cap,almacen,vence=null;
    if(origen==='LOTE'){
      const fuente=lotes.find(x=>x.id_lote===referencia&&x.id_producto===id_producto);
      if(!fuente)throw new Error(`El lote ${referencia} no está reservado a este pedido.`);
      if(fuente.calidad!=='LIBERADO')throw new Error(`El lote ${referencia} está bloqueado o pendiente de Calidad.`);
      if(fecha(fuente.fecha_vencimiento)<=fecha_operacion)throw new Error(`El lote ${referencia} vence antes del picking o en esa fecha.`);
      cap=Number(fuente.cajas);almacen=fuente.almacen||'Ubicación no registrada';vence=fecha(fuente.fecha_vencimiento);
    }else{
      const fuente=produccion.find(x=>x.id_plan===referencia&&x.id_producto===id_producto);
      if(!fuente)throw new Error(`La producción ${referencia} no está asignada al pedido.`);
      if(fuente.estado!=='LIBERADA')throw new Error(`La producción ${referencia} sigue pendiente de Calidad.`);
      if(fecha(fuente.fecha_disponibilidad)>fecha_operacion)throw new Error(`La producción ${referencia} no está disponible hasta ${fecha(fuente.fecha_disponibilidad)}.`);
      cap=Number(fuente.cajas);almacen='Salida de producción (simulada)';
    }
    const libres=Math.max(0,cap-(pendientes.get(k)||0));
    if(cajas>libres)throw new Error(`La fuente ${referencia} tiene ${libres} cajas disponibles para un nuevo picking; se solicitaron ${cajas}.`);
    if(!solicitado.has(id_producto))throw new Error(`El producto ${id_producto} no pertenece al pedido.`);
    const total=(nuevas.get(id_producto)||0)+cajas;
    nuevas.set(id_producto,total);
    if(total+(recogido.get(id_producto)||0)>(solicitado.get(id_producto)||0))throw new Error(`El picking de ${id_producto} superaría la cantidad solicitada en el pedido.`);
    normalizadas.push({origen,referencia,id_producto,almacen,fecha_vencimiento:vence,cajas});
  }
  return normalizadas;
}

export function validarPackingWms({bitacora=[],lineas=[],fecha_operacion}){
  const estado=estadoEtapasWms(bitacora),disponibles=new Map(estado.pendiente_packing.map(l=>[clave(l),l]));
  const seleccion=Array.isArray(lineas)&&lineas.length?lineas:estado.pendiente_packing;
  if(!seleccion.length)throw new Error('No hay picking pendiente de packing. Primero confirma las cajas recogidas.');
  const normalizadas=[],vistas=new Set();
  for(const l of seleccion){
    const k=clave(l),cajas=Number(l.cajas),s=disponibles.get(k);
    if(!s||!entero(cajas)||vistas.has(k))throw new Error('El packing incluye una fuente sin picking pendiente o una cantidad inválida.');
    if(cajas>Number(s.cajas))throw new Error(`No puedes embalar ${cajas} cajas: solo hay ${s.cajas} recogidas de ${l.referencia}.`);
    if(fecha_operacion<fecha(s.fecha_operacion))throw new Error('No se puede embalar antes de la fecha del picking.');
    vistas.add(k);normalizadas.push({...s,cajas});
  }
  return normalizadas;
}

export function totalPorProducto(lineas=[]){
  return [...sumas(lineas)].map(([id_producto,cajas])=>({id_producto,cajas}));
}
