// Recorrido posterior al pedido: almacén → despacho → entrega → factura → cuenta por cobrar → conciliación.
// Aquí NO hay IA ni SQL: cada paso valida con las reglas de postpedido.js, escribe en la bitácora y deja la decisión
// humana a quien corresponde (Jefatura Comercial aprueba el cambio de entrega; Finanzas resuelve discrepancias).
// El acceso a datos se inyecta (repo): en producción es PostgreSQL (recorrido-db.js) y en las pruebas, una copia en memoria.
// Todo es genérico: cualquier cliente, producto, cantidad, precio o descuento del pedido; nada está fijo para un caso.
import {falla} from './http.js';
import {fechaLimaHoy,sumarDias,fechaValida} from './rules.js';
import {esFeriadoPE} from './escenario.js';
import {verificarDisponibilidadPorFecha} from './verificacion-wms.js';
import {estadoDocumental,ubicacionDemo,EVENTO_BORRADOR,EVENTO_PLAN,EVENTO_EMISION} from './documentos-wms-tms.js';
import {fuentesDespachoWms,mismasFuentes,validarFuentesSalida} from './fuentes-wms.js';
import {EVENTO_VENTANA,ventanasRecepcion,ventanaParaFecha} from './ventanas-recepcion.js';
import {EVENTO_PICKING,EVENTO_PACKING,estadoEtapasWms,pickingNoDespachadoPorFuente,validarPickingWms,validarPackingWms,totalPorProducto} from './wms-etapas.js';
import {ESTADOS_PEDIDO_APROBADO,validarPreparacion,validarDespacho,validarRecepcion,validarFactura,pendientePorFacturar,montoDocumento,conciliar} from './postpedido.js';
import {otifDoble} from './otif.js';
import {FLOTA,VENTANAS,cargaDe,vehiculoSugerido,validarCarga,rutaPara,proponerHorarioViaje} from './transporte.js';

const dinero=n=>Math.round((Number(n)+Number.EPSILON)*100)/100;
const f10=f=>typeof f==='string'?f.slice(0,10):new Date(f).toISOString().slice(0,10);
const rellenar=n=>String(n).padStart(3,'0');
// Las reglas puras lanzan Error simple; aquí se convierten en una falla de negocio (400) con el mismo mensaje.
const regla=f=>{try{return f();}catch(e){if(e.status)throw e;falla(e.message);}};
export const AGENTES={almacen:'Agente de Almacén',comercial:'Agente Comercial',finanzas:'Agente de Finanzas',reglas:'Reglas ERP',cliente:'Cliente',jefatura:'Jefatura Comercial',calidad:'Calidad (QM)',transporte:'Agente de Transporte'};

// ---------- utilidades de líneas ----------
export function sumarLineas(filas){
  const m=new Map();
  for(const fila of filas||[])for(const l of fila.lineas||[])m.set(l.id_producto,(m.get(l.id_producto)||0)+Number(l.cajas));
  return [...m].map(([id_producto,cajas])=>({id_producto,cajas}));
}
const sumarLineasPlano=lineas=>lineas.map(l=>({id_producto:l.id_producto,cajas:Number(l.cajas)}));
const totalCajas=lineas=>(lineas||[]).reduce((t,l)=>t+Number(l.cajas),0);
const porProducto=lineas=>new Map((lineas||[]).map(l=>[l.id_producto,Number(l.cajas)]));
function restar(a,b){const m=porProducto(b);return (a||[]).map(l=>({id_producto:l.id_producto,cajas:Number(l.cajas)-(m.get(l.id_producto)||0)})).filter(l=>l.cajas>0);}
// Promesa → partes por fecha [{fecha,cajas}] para el OTIF.
export function partesDe(promesa){
  const m=new Map();
  for(const l of promesa?.lineas||[])m.set(f10(l.fecha),(m.get(f10(l.fecha))||0)+Number(l.cajas));
  return [...m].map(([fecha,cajas])=>({fecha,cajas})).sort((a,b)=>a.fecha.localeCompare(b.fecha));
}
function diaHabilDesde(iso){let f=iso;for(;;){const d=new Date(f+'T12:00:00Z').getUTCDay();if(d!==0&&d!==6&&!esFeriadoPE(f))return f;f=sumarDias(f,1);}}

// ---------- carga y bitácora ----------
async function cargar(repo,id){
  const pedido=await repo.pedido(id);
  if(!pedido)falla('Pedido no encontrado.',404);
  const d=await repo.datos(id);
  return {pedido,d};
}
// La promesa original sale de las entregas acordadas al confirmar el pedido. Se registra una sola vez y queda congelada.
function promesaOriginalVirtual(pedido){
  const lineas=(pedido.entregas||[]).map(e=>({id_producto:e.id_producto,cajas:Number(e.cajas),fecha:f10(e.fecha)}));
  if(!lineas.length)falla('El pedido no tiene entregas acordadas; no hay promesa que medir.');
  return {version:1,tipo:'ORIGINAL',lineas,vigente:true,motivo:'Entrega acordada al confirmar el pedido'};
}
export function promesasEfectivas(pedido,d){
  const original=d.promesas.find(p=>p.tipo==='ORIGINAL')||promesaOriginalVirtual(pedido);
  const vigente=d.promesas.filter(p=>p.vigente).sort((a,b)=>b.version-a.version)[0]||original;
  return {original,vigente};
}
async function asegurarPromesa(repo,pedido,d,hoy){
  if(d.promesas.some(p=>p.tipo==='ORIGINAL'))return;
  const v=promesaOriginalVirtual(pedido);
  const fila=await repo.insertar('promesas_entrega',{id_pedido:pedido.id_pedido,...v});
  d.promesas.push(fila);
  await anotar(repo,pedido,d,hoy,{agente:AGENTES.reglas,rol:'Reglas',actor:'Reglas ERP',accion:'Promesa original registrada y congelada (v1)',detalle:{partes:partesDe(fila)}});
  // Ventanas que el cliente confirmó durante la cotización: CRM → ERP → TMS.
  // Se registran al crear la promesa por primera vez, nunca se inventan en Transporte.
  for(const fecha of [...new Set((pedido.entregas||[]).map(e=>f10(e.fecha)))]){
    const tramos=pedido.entregas.filter(e=>f10(e.fecha)===fecha);
    const horarios=[...new Set(tramos.map(e=>e.ventana_recepcion||null))];
    if(horarios.length!==1||!VENTANAS.includes(horarios[0]))continue;
    await anotar(repo,pedido,d,hoy,{agente:AGENTES.comercial,rol:'Comercial',actor:'Cliente (confirmación comercial)',accion:EVENTO_VENTANA,
      detalle:{fecha_entrega:fecha,ventana:horarios[0],version_promesa:1,origen:'CRM',destino:'ERP / TMS',estado:'CONFIRMADA_CLIENTE',version:1}});
  }
}
async function anotar(repo,pedido,d,hoy,{agente,rol,actor,accion,detalle={}}){
  const fila=await repo.insertar('bitacora_eventos',{id_pedido:pedido.id_pedido,agente,rol,actor,accion,detalle,fecha_sim:hoy});
  d.bitacora.push(fila);
  return fila;
}
const reloj=a=>a?.hoy||fechaLimaHoy();
const dmy=iso=>String(iso).slice(0,10).split('-').reverse().join('/');
// Las fechas de la simulación no retroceden: nada se registra en el pasado de la simulación (que en el caso PC4 es el día de la
// parada de la cerradora) y cada paso ocurre el mismo día o después del anterior (despacho ≤ recepción ≤ factura ≤ cobro).
function fechaNoPasada(fecha,hoy,que){
  if(fecha<hoy)falla(`La fecha de ${que} (${dmy(fecha)}) ya pasó: hoy, en la simulación, es ${dmy(hoy)}. Usa ${dmy(hoy)} o una fecha posterior.`);
}
function fechaNoAnterior(fecha,minima,que,deQue){
  if(fecha<minima)falla(`La fecha de ${que} (${dmy(fecha)}) no puede ser anterior a ${deQue} (${dmy(minima)}).`);
}

// ---------- almacén ----------
// Total preparado por producto: manda el último registro de almacén.
const preparadoActual=d=>d.preparaciones.length?d.preparaciones[d.preparaciones.length-1].lineas:[];

export function sugerirReparto(pedido,preparado,vigente,produccion=[],hoy){
  const faltantes=restar(pedido.lineas.map(l=>({id_producto:l.id_producto,cajas:l.cajas})),preparado);
  if(!faltantes.length)return null;
  const partes=partesDe(vigente);
  const fecha1=partes.length?partes[0].fecha:hoy;
  const ids=new Set(faltantes.map(l=>l.id_producto));
  const disponibles=produccion.filter(p=>ids.has(p.id_producto)).map(p=>f10(p.fecha_disponibilidad)).sort();
  const dePlan=disponibles.at(-1);
  const fecha2=dePlan&&dePlan>fecha1?dePlan:diaHabilDesde(sumarDias(fecha1,1));
  const lineas=[
    ...(preparado||[]).filter(l=>l.cajas>0).map(l=>({id_producto:l.id_producto,cajas:Number(l.cajas),fecha:fecha1})),
    ...faltantes.map(l=>({id_producto:l.id_producto,cajas:l.cajas,fecha:fecha2}))
  ];
  return {lineas,faltantes,fecha_primera:fecha1,fecha_faltante:fecha2};
}

// El almacén registra lo realmente preparado (total por producto). Sin cantidades, se toma el stock físico reservado al pedido.
export async function prepararPedido(repo,a){
  const hoy=reloj(a),{pedido,d}=await cargar(repo,a.id_pedido);
  if(!ESTADOS_PEDIDO_APROBADO.includes(pedido.estado))falla('El pedido no está aprobado; no puede entrar al almacén.');
  await asegurarPromesa(repo,pedido,d,hoy);
  // Lo que realmente puede estar preparado: lo ya despachado + el stock reservado que SIGUE liberado por Calidad y vigente
  // + la producción que Calidad ya liberó. La producción pendiente de liberación NO cuenta, ni siquiera si el almacén la dicta.
  const produccion=await repo.produccionAsignada(pedido.id_pedido);
  const capacidad=porProducto(sumarLineas([{lineas:sumarLineasPlano([
    ...sumarLineas(d.guias),...await repo.reservadoStock(pedido.id_pedido,hoy),...produccion.filter(p=>p.estado==='LIBERADA')])}]));
  // Sin cantidades: se prepara toda la capacidad disponible. Con cantidades: manda lo que dicta quien opera el almacén (total por producto).
  let prep;
  if(Array.isArray(a.lineas)&&a.lineas.length){
    prep=a.lineas.map(l=>({id_producto:l.id_producto,cajas:Number(l.cajas)}));
    for(const l of prep){
      const cap=capacidad.get(l.id_producto)||0;
      if(l.cajas>cap){
        const sinLiberar=produccion.filter(p=>p.id_producto===l.id_producto&&p.estado!=='LIBERADA').reduce((t,p)=>t+p.cajas,0);
        falla(`No se pueden preparar ${l.cajas} cajas de ${l.id_producto}: solo hay ${cap} disponibles (stock liberado por Calidad y producción ya liberada).${sinLiberar?` Hay ${sinLiberar} cajas de producción pendientes de liberación de Calidad.`:''}`);
      }
    }
  }else prep=[...capacidad].map(([id_producto,cajas])=>({id_producto,cajas}));
  const resultado=regla(()=>validarPreparacion(pedido.lineas,prep));
  const despachado=porProducto(sumarLineas(d.guias));
  for(const l of prep)if(l.cajas<(despachado.get(l.id_producto)||0))falla(`No se puede preparar menos de lo ya despachado de ${l.id_producto}.`);
  const fila=await repo.insertar('preparaciones',{id_pedido:pedido.id_pedido,lineas:prep,registrada_por:a.actor||'Almacén (demo)'});
  d.preparaciones.push(fila);
  if(['REGISTRADO','PROGRAMADO_CONDICIONAL'].includes(pedido.estado)){await repo.setEstadoPedido(pedido.id_pedido,'EN_PREPARACION');pedido.estado='EN_PREPARACION';}
  const totalPedido=totalCajas(pedido.lineas),totalPrep=totalCajas(prep);
  await anotar(repo,pedido,d,hoy,{agente:AGENTES.almacen,rol:'Almacén',actor:a.actor||'Almacén (demo)',accion:`Preparó ${totalPrep} de ${totalPedido} cajas`,detalle:{preparado:prep}});
  let sugerencia=null;
  if(!resultado.completo){
    const {vigente}=promesasEfectivas(pedido,d);
    sugerencia=sugerirReparto(pedido,prep,vigente,await repo.produccionAsignada(pedido.id_pedido),hoy);
    await anotar(repo,pedido,d,hoy,{agente:AGENTES.reglas,rol:'Reglas',actor:'Reglas ERP',accion:`Detectó un faltante de ${resultado.faltante_total} cajas frente a lo prometido`,detalle:{faltantes:resultado.lineas.filter(l=>l.faltante>0)}});
  }
  // El agente propone solo mientras rija la promesa original; una vez renegociada, el resto pendiente ya está acordado.
  let solicitud=null;
  if(a.auto_proponer&&sugerencia&&promesasEfectivas(pedido,d).vigente.tipo==='ORIGINAL'&&partesDe(promesasEfectivas(pedido,d).vigente).length===1&&!d.solicitudes.some(abierta))
    solicitud=await proponerCambioEntrega(repo,{id_pedido:pedido.id_pedido,hoy});
  return {preparacion:fila,...resultado,propuesta_sugerida:sugerencia,solicitud};
}

// ---------- WMS 03: picking por fuente y packing independiente ----------
// Se utilizan eventos append-only de la bitácora ya existente para evitar migraciones de Supabase.
// El inventario físico se descuenta únicamente cuando Transporte registra la guía.
export async function registrarPickingWms(repo,a){
  const hoy=reloj(a),fecha=a.fecha?f10(a.fecha):hoy;
  if(!fechaValida(fecha))falla('Fecha de picking inválida.');
  fechaNoPasada(fecha,hoy,'picking');
  const {pedido,d}=await cargar(repo,a.id_pedido);
  if(!ESTADOS_PEDIDO_APROBADO.includes(pedido.estado))falla('El pedido no está aprobado: no puede realizarse picking.');
  const anterior=estadoEtapasWms(d.bitacora);
  if(d.preparaciones.length&&!anterior.activo)falla('Este pedido ya utiliza el flujo anterior de preparación. Inicia una nueva simulación para registrar picking y packing separados.');
  const lotes=await repo.lotesReservados(pedido.id_pedido),produccion=await repo.produccionAsignada(pedido.id_pedido);
  const lineas=regla(()=>validarPickingWms({pedido,lotes,produccion,bitacora:d.bitacora,guias:d.guias,fecha_operacion:fecha,lineas:a.lineas})).map(l=>({...l,ubicacion:l.origen==='LOTE'?ubicacionDemo({id_lote:l.referencia,id_producto:l.id_producto,almacen:l.almacen}):'PRODUCCION-SALIDA'}));
  await asegurarPromesa(repo,pedido,d,hoy);
  const actor=a.actor||'Operador de Almacén (demo)';
  const evento=await anotar(repo,pedido,d,hoy,{agente:AGENTES.almacen,rol:'Almacén',actor,accion:EVENTO_PICKING,
    detalle:{fecha_operacion:fecha,lineas,nota:'Recogida simulada; aún no embalado ni despachado'}});
  return {cajas:totalCajas(lineas),lineas,evento};
}

export async function confirmarPackingWms(repo,a){
  const hoy=reloj(a),fecha=a.fecha?f10(a.fecha):hoy;
  if(!fechaValida(fecha))falla('Fecha de packing inválida.');
  fechaNoPasada(fecha,hoy,'packing');
  const {pedido,d}=await cargar(repo,a.id_pedido);
  if(!ESTADOS_PEDIDO_APROBADO.includes(pedido.estado))falla('El pedido no está aprobado: no puede realizarse packing.');
  const wms=estadoEtapasWms(d.bitacora);
  if(!wms.activo)falla('Primero registra el picking de las cajas.');
  const lineas=regla(()=>validarPackingWms({bitacora:d.bitacora,lineas:a.lineas,fecha_operacion:fecha}));
  // Revalidar liberación y vigencia ANTES de embalar (pudo cambiar desde el picking).
  const lotes=await repo.lotesReservados(pedido.id_pedido),produccion=await repo.produccionAsignada(pedido.id_pedido);
  for(const l of lineas){
    if(l.origen==='LOTE'){
      const v=lotes.find(x=>x.id_lote===l.referencia&&x.id_producto===l.id_producto);
      if(!v||v.calidad!=='LIBERADO'||f10(v.fecha_vencimiento)<=fecha)
        falla(`No se puede embalar el lote ${l.referencia}: ya no está reservado, liberado o vigente.`);
    }else{
      const v=produccion.find(x=>x.id_plan===l.referencia&&x.id_producto===l.id_producto);
      if(!v||v.estado!=='LIBERADA'||f10(v.fecha_disponibilidad)>fecha)
        falla(`No se puede embalar ${l.referencia}: producción aún no liberada o disponible.`);
    }
  }
  const incremento=totalPorProducto(lineas),anterior=preparadoActual(d);
  const acumulado=sumarLineas([{lineas:anterior},{lineas:incremento}]);
  // Reutiliza la validación existente: nunca empacar más que lo reservado/liberado ni más que el pedido.
  // Al pasar fecha como reloj interno, también valida existencias para la fecha real de la operación simulada.
  const preparacion=await prepararPedido(repo,{...a,hoy:fecha,lineas:acumulado,auto_proponer:true});
  const actor=a.actor||'Operador de Almacén (demo)';
  const evento=await anotar(repo,pedido,d,hoy,{agente:AGENTES.almacen,rol:'Almacén',actor,accion:EVENTO_PACKING,
    detalle:{fecha_operacion:fecha,lineas,nota:'Packing confirmado; carga físicamente preparada, sin autorizar su despacho'}});
  return {cajas:totalCajas(lineas),lineas,preparacion,evento};
}


// ---------- Calidad (QM): liberación de la producción asignada ----------
// La producción de un pedido nace CONDICIONAL. Solo una persona de Calidad puede liberarla, y nunca antes de la fecha en que
// la orden queda disponible. Sin liberación, esas cajas no cuentan para preparar ni se pueden despachar.
export async function liberarProduccion(repo,a){
  const hoy=reloj(a),{pedido,d}=await cargar(repo,a.id_pedido);
  const pendientes=(await repo.produccionAsignada(pedido.id_pedido)).filter(p=>p.estado!=='LIBERADA'&&p.cajas>0);
  if(!pendientes.length)falla('No hay producción pendiente de liberación para este pedido.');
  const disponible=pendientes.map(p=>f10(p.fecha_disponibilidad)).sort().at(-1);
  const fecha=a.fecha?f10(a.fecha):(disponible<hoy?hoy:disponible); // sin fecha: el día en que queda disponible (o hoy, si ya pasó)
  if(!fechaValida(fecha))falla('Fecha de liberación inválida.');
  fechaNoPasada(fecha,hoy,'liberación');
  for(const p of pendientes)if(fecha<f10(p.fecha_disponibilidad))falla(`La producción de ${p.id_producto} estará disponible el ${f10(p.fecha_disponibilidad)}; Calidad no puede liberarla antes.`);
  const actor=a.actor||'Calidad (demo)';
  await repo.liberarProduccion(pedido.id_pedido,pendientes.map(p=>p.id_asignacion));
  const filas=[];
  for(const p of pendientes)filas.push(await repo.insertar('liberaciones_calidad',{id_pedido:pedido.id_pedido,id_plan:p.id_plan,id_producto:p.id_producto,cajas:p.cajas,fecha,responsable:actor}));
  await anotar(repo,pedido,d,hoy,{agente:AGENTES.calidad,rol:'Calidad',actor,accion:`Liberó ${totalCajas(pendientes)} cajas de producción el ${fecha}`,detalle:{liberaciones:filas.map(f=>({id_producto:f.id_producto,cajas:f.cajas,id_plan:f.id_plan,fecha}))}});
  return {liberadas:filas,fecha};
}

// ---------- cambio de entrega (el agente propone; cliente y una persona deciden) ----------
const abierta=s=>['PENDIENTE_JEFATURA','APROBADA_JEFATURA'].includes(s.estado);

export async function proponerCambioEntrega(repo,a){
  const hoy=reloj(a),{pedido,d}=await cargar(repo,a.id_pedido);
  await asegurarPromesa(repo,pedido,d,hoy);
  if(d.solicitudes.some(abierta))falla('Ya hay una solicitud de cambio de entrega en curso.');
  let lineas=a.lineas;
  if(!Array.isArray(lineas)||!lineas.length){
    if(!d.preparaciones.length)falla('Primero el almacén debe registrar la preparación del pedido.');
    const {vigente}=promesasEfectivas(pedido,d);
    const s=sugerirReparto(pedido,preparadoActual(d),vigente,await repo.produccionAsignada(pedido.id_pedido),hoy);
    if(!s)falla('No hay faltante: no hace falta cambiar la entrega.');
    lineas=s.lineas;
  }
  lineas=lineas.map(l=>({id_producto:l.id_producto,cajas:Number(l.cajas),fecha:f10(l.fecha)}));
  // El nuevo reparto debe cubrir exactamente lo pedido, con fechas válidas y no pasadas.
  const pedidoPorProducto=porProducto(pedido.lineas.map(l=>({id_producto:l.id_producto,cajas:l.cajas})));
  const nuevo=porProducto(sumarLineas([{lineas}]));
  for(const l of lineas){
    if(!Number.isInteger(l.cajas)||l.cajas<=0)falla('Las cajas de cada entrega deben ser un entero positivo.');
    if(!fechaValida(l.fecha)||l.fecha<hoy)falla('Cada entrega necesita una fecha válida que no sea anterior a hoy.');
    if(!pedidoPorProducto.has(l.id_producto))falla(`El producto ${l.id_producto} no está en el pedido.`);
  }
  for(const [id,cajas] of pedidoPorProducto)if((nuevo.get(id)||0)!==cajas)falla(`El nuevo reparto debe cubrir las ${cajas} cajas de ${id}.`);
  const motivo=(a.motivo||'Entrega parcial por faltante en almacén').toString().slice(0,300);
  const fila=await repo.insertar('solicitudes_cambio_entrega',{id_pedido:pedido.id_pedido,propuesta:{lineas},motivo,estado:'PENDIENTE_JEFATURA',aceptada_cliente:false});
  d.solicitudes.push(fila);
  await anotar(repo,pedido,d,hoy,{agente:AGENTES.comercial,rol:'Agente',actor:'Agente comercial (reglas)',accion:'Propuso una entrega parcial y la escaló a Jefatura Comercial',detalle:{propuesta:lineas,motivo}});
  return fila;
}

async function aplicarSiCompleta(repo,pedido,d,solicitud,hoy){
  if(solicitud.estado!=='APROBADA_JEFATURA'||!solicitud.aceptada_cliente)return null;
  const version=Math.max(0,...d.promesas.map(p=>p.version))+1;
  for(const p of d.promesas.filter(p=>p.vigente)){await repo.actualizar('promesas_entrega',p.id,{vigente:false});p.vigente=false;}
  const promesa=await repo.insertar('promesas_entrega',{id_pedido:pedido.id_pedido,version,tipo:'RENEGOCIADA',lineas:solicitud.propuesta.lineas,vigente:true,motivo:solicitud.motivo});
  d.promesas.push(promesa);
  const s=await repo.actualizar('solicitudes_cambio_entrega',solicitud.id,{estado:'APLICADA'});
  Object.assign(solicitud,s);
  await anotar(repo,pedido,d,hoy,{agente:AGENTES.reglas,rol:'Reglas',actor:'Reglas ERP',accion:`Promesa original congelada (v1) y promesa renegociada vigente (v${version})`,detalle:{partes:partesDe(promesa)}});
  return promesa;
}
const buscarSolicitud=(d,id)=>{const s=d.solicitudes.find(x=>x.id===id);if(!s)falla('Solicitud de cambio de entrega no encontrada.',404);return s;};

export async function responderClienteCambio(repo,a){
  const hoy=reloj(a),{pedido,d}=await cargar(repo,a.id_pedido),s=buscarSolicitud(d,a.id_solicitud);
  if(!abierta(s)||s.aceptada_cliente)falla('Esta solicitud ya fue respondida.');
  if(a.aceptar){
    Object.assign(s,await repo.actualizar('solicitudes_cambio_entrega',s.id,{aceptada_cliente:true}));
    await anotar(repo,pedido,d,hoy,{agente:AGENTES.cliente,rol:'Cliente',actor:a.actor||'Cliente',accion:'Aceptó la nueva entrega',detalle:{propuesta:s.propuesta.lineas}});
    await aplicarSiCompleta(repo,pedido,d,s,hoy);
  }else{
    Object.assign(s,await repo.actualizar('solicitudes_cambio_entrega',s.id,{estado:'RECHAZADA_CLIENTE',decidido_en:new Date().toISOString()}));
    await anotar(repo,pedido,d,hoy,{agente:AGENTES.cliente,rol:'Cliente',actor:a.actor||'Cliente',accion:'Rechazó la nueva entrega',detalle:{}});
  }
  return s;
}

// R5: el cambio solo se aplica con aceptación del cliente Y aprobación de una persona.
export async function decidirCambioEntrega(repo,a){
  const hoy=reloj(a),{pedido,d}=await cargar(repo,a.id_pedido),s=buscarSolicitud(d,a.id_solicitud);
  if(!['APROBAR','RECHAZAR'].includes(a.decision))falla('Decisión inválida.');
  if(s.estado!=='PENDIENTE_JEFATURA')falla('Esta solicitud ya fue procesada.');
  const comentario=String(a.comentario||'').trim().slice(0,300);
  if(a.decision==='RECHAZAR'&&!comentario)falla('Indica el motivo del rechazo para informar al cliente.');
  const actor=a.actor||'Jefatura Comercial (demo)';
  const cambios=a.decision==='APROBAR'?{estado:'APROBADA_JEFATURA',comentario,responsable:actor,decidido_en:new Date().toISOString()}
    :{estado:'RECHAZADA_JEFATURA',comentario,responsable:actor,decidido_en:new Date().toISOString()};
  Object.assign(s,await repo.actualizar('solicitudes_cambio_entrega',s.id,cambios));
  await anotar(repo,pedido,d,hoy,{agente:AGENTES.jefatura,rol:'Jefatura Comercial',actor,accion:a.decision==='APROBAR'?'Aprobó el cambio de entrega':'Rechazó el cambio de entrega',detalle:{comentario}});
  await aplicarSiCompleta(repo,pedido,d,s,hoy);
  return s;
}


// ---------- Cliente → ERP → TMS: disponibilidad horaria para recibir ----------
export const EVENTO_HORARIO_PENDIENTE='TMS_SOLICITA_HORARIO_COMERCIAL';
export async function solicitarHorarioAComercial(repo,a){
  const hoy=reloj(a),{pedido,d}=await cargar(repo,a.id_pedido);
  await asegurarPromesa(repo,pedido,d,hoy);
  const {vigente}=promesasEfectivas(pedido,d),fecha=a.fecha_entrega;
  if(typeof fecha!=='string'||!partesDe(vigente).some(x=>x.fecha===fecha))
    falla('Selecciona una fecha pendiente de la promesa vigente.');
  if(ventanaParaFecha(d.bitacora,vigente,fecha)?.ventana)
    return {estado:'YA_CONFIRMADA',fecha_entrega:fecha};
  const existente=d.bitacora.find(x=>x.accion===EVENTO_HORARIO_PENDIENTE &&
    x.detalle?.fecha_entrega===fecha&&Number(x.detalle?.version_promesa)===Number(vigente.version));
  if(existente)return {estado:'YA_SOLICITADA',fecha_entrega:fecha,id_evento:existente.id};
  const ev=await anotar(repo,pedido,d,hoy,{agente:AGENTES.transporte,rol:'Transporte',actor:'Planificación de Transporte',
    accion:EVENTO_HORARIO_PENDIENTE,detalle:{fecha_entrega:fecha,version_promesa:vigente.version,origen:'TMS',
      destino:'CRM / Comercial',estado:'PENDIENTE_CLIENTE',version:vigente.version}});
  return {estado:'SOLICITADA_A_COMERCIAL',fecha_entrega:fecha,id_evento:ev.id};
}

export async function confirmarVentanaRecepcion(repo,a){
  const hoy=reloj(a),{pedido,d}=await cargar(repo,a.id_pedido);
  if(!ESTADOS_PEDIDO_APROBADO.includes(pedido.estado))
    falla('La ventana de recepción se registra para un pedido confirmado.');
  await asegurarPromesa(repo,pedido,d,hoy);
  const {vigente}=promesasEfectivas(pedido,d);
  const fecha=a.fecha_entrega;
  if(typeof fecha!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(fecha)||!fechaValida(fecha))
    falla('Selecciona una fecha de entrega válida.');
  const fechaVigente=partesDe(vigente).some(p=>p.fecha===fecha);
  if(!fechaVigente)falla('La fecha no corresponde a la entrega vigente del pedido. Consulta con Comercial.');
  if(!VENTANAS.includes(a.ventana))falla('Selecciona un horario de recepción disponible.');
  const actual=ventanaParaFecha(d.bitacora,vigente,fecha);
  if(actual?.ventana===a.ventana)
    return {fecha_entrega:fecha,ventana:a.ventana,estado:'CONFIRMADA_CLIENTE',ya_confirmada:true};
  const doc=estadoDocumental(d.bitacora,d.guias);
  if((doc.plan&&!doc.guia&&doc.plan.fecha===fecha)||d.guias.some(g=>f10(g.fecha)===fecha))
    falla('La entrega ya está planificada o despachada. Un cambio de horario requiere coordinación con Transporte y Comercial.');
  const ev=await anotar(repo,pedido,d,hoy,{agente:AGENTES.cliente,rol:'Cliente',actor:a.actor||'Cliente (confirmación en portal)',
    accion:EVENTO_VENTANA,detalle:{fecha_entrega:fecha,ventana:a.ventana,version_promesa:vigente.version,
      origen:'Cliente',destino:'ERP / TMS',estado:'CONFIRMADA_CLIENTE',version:vigente.version}});
  return {id_evento:ev.id,fecha_entrega:fecha,ventana:a.ventana,estado:'CONFIRMADA_CLIENTE'};
}

// ---------- WMS → TMS → WMS: borrador, plan y emisión simulada antes de la salida ----------
const igualesLineas=(a,b)=>JSON.stringify([...(a||[])].map(l=>[l.id_producto,Number(l.cajas)]).sort())===JSON.stringify([...(b||[])].map(l=>[l.id_producto,Number(l.cajas)]).sort());
export async function crearBorradorGuia(repo,a){
  const hoy=reloj(a),{pedido,d}=await cargar(repo,a.id_pedido),w=estadoEtapasWms(d.bitacora);
  if(!w.activo)falla('Primero registra picking y packing con WMS 03.');
  if(!ESTADOS_PEDIDO_APROBADO.includes(pedido.estado))falla('El pedido no está aprobado.');
  const doc=estadoDocumental(d.bitacora,d.guias);
  if(doc.borrador&&!doc.guia)falla('Ya hay un borrador abierto para esta carga. Completa su traslado antes de generar otro.');
  const lineas=restar(preparadoActual(d),sumarLineas(d.guias));
  if(!lineas.length)falla('No hay cajas embaladas pendientes de despacho.');
  const embaladas=porProducto(totalPorProducto(w.packing)),despachadas=porProducto(sumarLineas(d.guias));
  for(const l of lineas)if((embaladas.get(l.id_producto)||0)<(despachadas.get(l.id_producto)||0)+l.cajas)
    falla('No se puede generar borrador sin packing confirmado para la carga.');
  await asegurarPromesa(repo,pedido,d,hoy);
  const ev=await anotar(repo,pedido,d,hoy,{agente:AGENTES.almacen,rol:'Almacén',actor:a.actor||'Responsable de Almacén (demo)',accion:EVENTO_BORRADOR,
    detalle:{lineas,fecha_creacion:hoy,carga:cargaDe(lineas),id_pedido:pedido.id_pedido,origen:'WMS',destino:'TMS',estado:'BORRADOR',version:1}});
  return {id_evento:ev.id,cajas:totalCajas(lineas),estado:'BORRADOR'};
}

export async function planificarTransporte(repo,a){
  const hoy=reloj(a),{pedido,d}=await cargar(repo,a.id_pedido);
  const doc=estadoDocumental(d.bitacora,d.guias);
  if(!doc.borrador)falla('Almacén debe crear primero el borrador de la guía y la solicitud de transporte.');
  if(doc.plan)falla('Esta carga ya tiene un plan de transporte; no se duplicará.');
  const carga=cargaDe(doc.borrador.lineas),v=a.vehiculo?FLOTA.find(x=>x.id===a.vehiculo):vehiculoSugerido(carga);
  if(!v)falla('No existe un vehículo apto para la carga.');
  regla(()=>validarCarga(carga,v));
  const {vigente}=promesasEfectivas(pedido,d);
  const prometida=fechaPendiente(partesDe(vigente),totalCajas(sumarLineas(d.guias)))||hoy;
  const fecha=a.fecha?f10(a.fecha):prometida<hoy?hoy:prometida;
  if(!fechaValida(fecha))falla('Fecha de transporte inválida.');
  fechaNoPasada(fecha,hoy,'transporte');
  if(!partesDe(vigente).some(p=>p.fecha===fecha))
    falla('La fecha de entrega no coincide con la promesa vigente. Comercial debe acordar cualquier cambio.');
  const confirmado=ventanaParaFecha(d.bitacora,vigente,fecha);
  if(!confirmado?.ventana)
    falla('Falta confirmar con el cliente su horario de recepción para '+dmy(fecha)+'. Consulte el portal Cliente.');
  if(a.ventana&&a.ventana!==confirmado.ventana)
    falla('El horario solicitado no coincide con la disponibilidad confirmada por el cliente.');
  const ventana=confirmado.ventana;
  const horario=regla(()=>proponerHorarioViaje(ventana,rutaPara('').tiempo_min));
  const empaques=estadoEtapasWms(d.bitacora).packing;
  if(empaques.some(p=>f10(p.fecha_operacion)>fecha))falla('No se puede planificar salida antes del packing.');
  const destino=[pedido.cliente?.direccion,pedido.cliente?.distrito].filter(Boolean).join(', ');
  const transporte={vehiculo:v.id,vehiculo_tipo:v.tipo,conductor:v.conductor,ventana,ventana_recepcion:ventana,
    fecha_entrega:fecha,version_promesa:vigente.version,id_evento_confirmacion:confirmado.id_evento,...horario,...carga,ruta:rutaPara(destino)};
  const ev=await anotar(repo,pedido,d,hoy,{agente:AGENTES.transporte,rol:'Transporte',actor:a.actor||'Planificador TMS (demo)',accion:EVENTO_PLAN,
    detalle:{id_borrador:doc.borrador.id_evento,fecha,transporte,lineas:doc.borrador.lineas,origen:'TMS',destino:'WMS',estado:'PLANIFICADA',version:1}});
  return {id_evento:ev.id,fecha,transporte,estado:'PLANIFICADA'};
}

export async function emitirGuiaSimulada(repo,a){
  const hoy=reloj(a),{pedido,d}=await cargar(repo,a.id_pedido),doc=estadoDocumental(d.bitacora,d.guias);
  if(!doc.plan)falla('Transporte debe confirmar vehículo, conductor, ruta y fecha antes de emitir la guía.');
  if(doc.emision)falla('La guía de esta carga ya fue emitida; no se puede duplicar.');
  const lineas=doc.borrador.lineas,preparado=preparadoActual(d),despachado=sumarLineas(d.guias);
  regla(()=>validarDespacho({estadoPedido:pedido.estado,preparado,despachado,solicitud:lineas}));
  if(d.solicitudes.some(abierta))falla('La nueva promesa sigue pendiente de aceptación y aprobación.');
  const {vigente}=promesasEfectivas(pedido,d);
  if(vigente.tipo==='ORIGINAL'&&partesDe(vigente).length===1){
    const despues=porProducto(sumarLineas([{lineas:despachado},{lineas}]));
    if(pedido.lineas.some(l=>(despues.get(l.id_producto)||0)<Number(l.cajas)))
      falla('No se puede emitir una guía para despacho parcial no autorizado. Comercial debe renegociar la promesa.');
  }
  const disponibles=restar(preparado,despachado);
  if(!igualesLineas(lineas,disponibles))falla('La carga cambió desde el borrador: requiere nueva planificación.');
  const fecha=doc.plan.fecha;
  fechaNoPasada(fecha,hoy,'emisión de guía');
  const fuentes=regla(()=>fuentesDespachoWms(estadoEtapasWms(d.bitacora).packing,d.guias,lineas));
  const lotes=await repo.lotesReservados(pedido.id_pedido),prod=await repo.produccionAsignada(pedido.id_pedido);
  regla(()=>validarFuentesSalida(fuentes,lotes,prod,fecha));
  const numero='GR-'+rellenar(d.guias.length+1);
  const ev=await anotar(repo,pedido,d,hoy,{agente:AGENTES.almacen,rol:'Almacén',actor:a.actor||'Despacho de Almacén (demo)',accion:EVENTO_EMISION,
    detalle:{id_borrador:doc.borrador.id_evento,id_plan:doc.plan.id_evento,numero,fecha,fecha_emision:hoy,lineas,transporte:{...doc.plan.transporte,fuentes},
      origen:'WMS',destino:'TMS',estado:'EMITIDA_SIMULADA',version:1,nota:'Documento de demostración; no enviado a SUNAT'}});
  return {id_evento:ev.id,numero,fecha,cajas:totalCajas(lineas),estado:'EMITIDA_SIMULADA'};
}

// ---------- despacho y entrega ----------
function fechaPendiente(partes,hecho){
  let acum=0;
  for(const p of partes){acum+=p.cajas;if(hecho<acum)return p.fecha;}
  return partes.at(-1)?.fecha;
}
async function estadoPedidoTras(repo,pedido,estado){await repo.setEstadoPedido(pedido.id_pedido,estado);pedido.estado=estado;}

// R1 y R2: sin pedido aprobado no se despacha, y nunca más de lo preparado que aún no salió.
export async function despachar(repo,a){
  const hoy=reloj(a),{pedido,d}=await cargar(repo,a.id_pedido);
  await asegurarPromesa(repo,pedido,d,hoy);
  const preparado=preparadoActual(d),despachado=sumarLineas(d.guias);
  const lineas=Array.isArray(a.lineas)&&a.lineas.length?a.lineas.map(l=>({id_producto:l.id_producto,cajas:Number(l.cajas)})):restar(preparado,despachado);
  if(!lineas.length)falla('No hay cajas preparadas pendientes de despacho.');
  regla(()=>validarDespacho({estadoPedido:pedido.estado,preparado,despachado,solicitud:lineas}));
  const {vigente}=promesasEfectivas(pedido,d);
  // Sin fecha: la que corresponde a la promesa; si ya pasó, el despacho sale hoy (y el OTIF lo mide como tardío). Con fecha: nunca en el pasado.
  const prometida=fechaPendiente(partesDe(vigente),totalCajas(despachado))||hoy;
  const documentoWms=estadoDocumental(d.bitacora,d.guias);
  const fecha=a.fecha?f10(a.fecha):(estadoEtapasWms(d.bitacora).activo&&documentoWms.emision?documentoWms.emision.fecha:(prometida<hoy?hoy:prometida));
  if(!fechaValida(fecha))falla('Fecha de despacho inválida.');
  fechaNoPasada(fecha,hoy,'despacho');
  // Las órdenes que usan WMS 03 requieren picking Y packing; el antiguo recorrido sigue
  // compatible para pruebas/pedidos creados antes de activar estas etapas.
  const wmsDespacho=estadoEtapasWms(d.bitacora);
  if(wmsDespacho.activo){
    if(!documentoWms.emision||documentoWms.guia)falla('Despacho bloqueado: Almacén debe emitir la guía simulada después del plan TMS.');
    if(!igualesLineas(lineas,documentoWms.emision.lineas))falla('La carga no coincide con la guía emitida; revisa la planificación.');
    const fuentes=regla(()=>fuentesDespachoWms(wmsDespacho.packing,d.guias,lineas));
    if(!mismasFuentes(fuentes,documentoWms.emision.transporte?.fuentes||[]))
      falla('La selección de fuentes cambió desde la emisión de la guía; revisa la carga.');
    if(fecha!==documentoWms.emision.fecha)falla('La salida debe respetar la fecha de la guía emitida.');
    if(a.vehiculo&&a.vehiculo!==documentoWms.emision.transporte.vehiculo)falla('El vehículo no coincide con la guía emitida.');
    if(a.ventana&&a.ventana!==documentoWms.emision.transporte.ventana)falla('La ventana no coincide con la guía emitida.');
    if(d.solicitudes.some(abierta))falla('Despacho bloqueado: la modificación de entrega aún requiere la aprobación de Jefatura y la aceptación del cliente.');
    // No se puede despachar una caja antes de la fecha en que se embaló.
    const embalado=porProducto(totalPorProducto(wmsDespacho.packing.filter(p=>f10(p.fecha_operacion)<=fecha)));
    const ya=porProducto(despachado);
    for(const l of lineas){
      const autorizado=embalado.get(l.id_producto)||0;
      if((ya.get(l.id_producto)||0)+Number(l.cajas)>autorizado)
        falla(`No se puede despachar ${l.id_producto}: la cantidad aún no tiene packing confirmado.`);
    }
    // Con una sola entrega prometida, no permitir convertirla unilateralmente en parcial.
    if(vigente.tipo==='ORIGINAL'&&partesDe(vigente).length===1){
      const despues=porProducto(sumarLineas([{lineas:despachado},{lineas}]));
      if(pedido.lineas.some(l=>(despues.get(l.id_producto)||0)<Number(l.cajas)))
        falla('Despacho parcial no autorizado: la promesa original era una entrega completa. Comercial debe gestionar aceptación y aprobación del cambio.');
    }
  }
  const ultimaGuia=d.guias.map(g=>f10(g.fecha)).sort().at(-1);
  if(ultimaGuia)fechaNoAnterior(fecha,ultimaGuia,'despacho','la guía anterior');
  // Lo que excede el stock reservado sale de producción: debe estar liberada por Calidad y ya disponible en la fecha del despacho.
  const enStock=porProducto(sumarLineas([{lineas:await repo.reservadoStock(pedido.id_pedido,fecha)}])),produccion=await repo.produccionAsignada(pedido.id_pedido);
  for(const l of lineas){
    const deProduccion=l.cajas-Math.min(l.cajas,enStock.get(l.id_producto)||0);
    if(deProduccion<=0)continue;
    const liberadas=produccion.filter(p=>p.id_producto===l.id_producto&&p.estado==='LIBERADA');
    const faltaLiberar=deProduccion-liberadas.reduce((t,p)=>t+p.cajas,0);
    if(faltaLiberar>0)falla(`No se pueden despachar ${deProduccion} cajas de producción de ${l.id_producto}: Calidad aún no libera ${faltaLiberar}.`);
    const desde=liberadas.map(p=>f10(p.fecha_disponibilidad)).sort().at(-1);
    if(desde&&fecha<desde)falla(`No se puede despachar producción de ${l.id_producto} antes del ${desde}, fecha en que queda disponible.`);
  }
  // Transporte acepta la carga que el almacén dejó lista: verifica peso y volumen contra el vehículo y fija ruta y ventana horaria.
  const carga=cargaDe(lineas);
  const vehiculo=wmsDespacho.activo?FLOTA.find(v=>v.id===documentoWms.emision.transporte.vehiculo):(a.vehiculo?FLOTA.find(v=>v.id===a.vehiculo):vehiculoSugerido(carga));
  if(!vehiculo)falla(a.vehiculo?'Vehículo no encontrado en la flota.':'La carga excede la capacidad de toda la flota: despacha en varias salidas.');
  regla(()=>validarCarga(carga,vehiculo));
  const ventana=wmsDespacho.activo?documentoWms.emision.transporte.ventana:(a.ventana||VENTANAS[0]);
  if(!VENTANAS.includes(ventana))falla('Ventana horaria inválida.');
  const destino=[pedido.cliente?.direccion,pedido.cliente?.distrito].filter(Boolean).join(', ');
  const transporte=wmsDespacho.activo?documentoWms.emision.transporte:{vehiculo:vehiculo.id,vehiculo_tipo:vehiculo.tipo,conductor:vehiculo.conductor,ventana,...carga,ruta:rutaPara(destino)};
  const numero=wmsDespacho.activo?documentoWms.emision.numero:'GR-'+rellenar(d.guias.length+1);
  const guia=await repo.insertar('guias_remision',{id_pedido:pedido.id_pedido,numero,fecha,lineas,estado:'DESPACHADA',transporte});
  d.guias.push(guia);
  // Efecto en inventario: el flujo nuevo descuenta exactamente el lote/producción
  // confirmado por el operario; el flujo histórico conserva la imputación anterior.
  if(wmsDespacho.activo&&repo.descontarStockPorFuente)await repo.descontarStockPorFuente(pedido.id_pedido,transporte.fuentes,fecha);
  else await repo.descontarStock?.(pedido.id_pedido,lineas,fecha);
  const completo=totalCajas(despachado)+totalCajas(lineas)>=totalCajas(pedido.lineas);
  await estadoPedidoTras(repo,pedido,completo?'DESPACHADO':'DESPACHO_PARCIAL');
  await anotar(repo,pedido,d,hoy,{agente:AGENTES.transporte,rol:'Transporte',actor:a.actor||'Transporte (demo)',accion:`Aceptó la carga y despachó ${totalCajas(lineas)} cajas con la guía ${numero} (${vehiculo.tipo})`,detalle:{guia:numero,fecha,lineas,transporte,inventario:'descontado del stock físico'}});
  return guia;
}

export async function confirmarRecepcion(repo,a){
  const hoy=reloj(a),{pedido,d}=await cargar(repo,a.id_pedido);
  const guia=d.guias.find(g=>g.id===a.id_guia);
  if(!guia)falla('Guía de remisión no encontrada.',404);
  const recibidoGuia=sumarLineas(d.recepciones.filter(r=>r.id_guia===guia.id));
  const lineas=Array.isArray(a.lineas)&&a.lineas.length?a.lineas.map(l=>({id_producto:l.id_producto,cajas:Number(l.cajas)})):restar(guia.lineas,recibidoGuia);
  if(!lineas.length)falla('Esta guía ya fue recibida por completo.');
  regla(()=>validarRecepcion({despachado:guia.lineas,entregado:recibidoGuia,recepcion:lineas}));
  const fecha=a.fecha?f10(a.fecha):f10(guia.fecha);
  if(!fechaValida(fecha))falla('Fecha de recepción inválida.');
  fechaNoAnterior(fecha,f10(guia.fecha),'recepción','la fecha de despacho de la guía');
  // Constancia de entrega (POD): una hora estimada no acredita la entrega; se registra quién recibe y a qué hora.
  const recibidoPor=String(a.recibido_por||'').trim(),hora=String(a.hora||'').trim();
  if(recibidoPor.length<3||recibidoPor.length>80)falla('Indica quién recibe la entrega: el nombre de la persona del cliente que firma la constancia.');
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora))falla('Indica la hora real de la entrega con el formato HH:MM.');
  const rec=await repo.insertar('recepciones',{id_pedido:pedido.id_pedido,id_guia:guia.id,fecha,lineas,constancia:{recibido_por:recibidoPor,hora}});
  d.recepciones.push(rec);
  if(!restar(guia.lineas,sumarLineas(d.recepciones.filter(r=>r.id_guia===guia.id))).length){await repo.actualizar('guias_remision',guia.id,{estado:'ENTREGADA'});guia.estado='ENTREGADA';}
  const entregadoTotal=totalCajas(sumarLineas(d.recepciones));
  await estadoPedidoTras(repo,pedido,entregadoTotal>=totalCajas(pedido.lineas)?'ENTREGADO':'ENTREGADO_PARCIAL');
  await anotar(repo,pedido,d,hoy,{agente:AGENTES.cliente,rol:'Cliente',actor:a.actor||'Cliente (demo)',accion:`Confirmó la recepción de ${totalCajas(lineas)} cajas (${guia.numero}); recibió ${recibidoPor} a las ${hora}`,detalle:{guia:guia.numero,fecha,lineas,constancia:{recibido_por:recibidoPor,hora}}});
  const o=calcularOtif(pedido,d);
  await anotar(repo,pedido,d,hoy,{agente:AGENTES.reglas,rol:'Reglas',actor:'Reglas ERP',accion:`OTIF actualizado: original ${o.original.estado}, renegociado ${o.renegociada.estado}`,detalle:{original:o.original.estado,renegociada:o.renegociada.estado,fill_rate_primera_pct:o.original.fill_rate_primera_pct}});
  return rec;
}
function calcularOtif(pedido,d){
  const {original,vigente}=promesasEfectivas(pedido,d);
  const entregas=d.recepciones.map(r=>({fecha:f10(r.fecha),cajas:totalCajas(r.lineas)})).filter(e=>e.cajas>0);
  return otifDoble({partes:partesDe(original)},{partes:partesDe(vigente)},entregas);
}

// ---------- finanzas ----------
const precios=pedido=>new Map(pedido.lineas.map(l=>[l.id_producto,{precio_unitario:Number(l.precio_unitario),descuento_pct:Number(l.descuento_pct||0)}]));
const valorizar=(pedido,lineas)=>{const p=precios(pedido);return lineas.map(l=>({id_producto:l.id_producto,cajas:l.cajas,...p.get(l.id_producto)}));};

// R3: solo se factura lo ya entregado y aún no facturado. Cada factura nace de una entrega real.
export async function facturar(repo,a){
  const hoy=reloj(a),{pedido,d}=await cargar(repo,a.id_pedido);
  const entregado=sumarLineas(d.recepciones),facturado=sumarLineas(d.facturas);
  const pendiente=pendientePorFacturar(entregado,facturado);
  if(!pendiente.length)falla('No hay cajas entregadas pendientes de facturar.');
  regla(()=>validarFactura({entregado,facturado,solicitud:pendiente}));
  const monto=regla(()=>montoDocumento(valorizar(pedido,pendiente)));
  const fecha=a.fecha?f10(a.fecha):d.recepciones.map(r=>f10(r.fecha)).sort().at(-1)||hoy;
  if(!fechaValida(fecha))falla('Fecha de factura inválida.');
  const ultimaRecepcion=d.recepciones.map(r=>f10(r.fecha)).sort().at(-1);
  if(ultimaRecepcion)fechaNoAnterior(fecha,ultimaRecepcion,'factura','la última entrega recibida');
  const numero='FAC-'+rellenar(d.facturas.length+1);
  const factura=await repo.insertar('facturas',{id_pedido:pedido.id_pedido,numero,fecha,lineas:monto.lineas,subtotal:monto.subtotal,igv:monto.igv,total:monto.total,estado:'EMITIDA'});
  d.facturas.push(factura);
  const vencimiento=pedido.forma_pago==='CREDITO'?sumarDias(fecha,Number(pedido.plazo_credito_dias||30)):fecha;
  const cxc=await repo.insertar('cuentas_por_cobrar',{id_pedido:pedido.id_pedido,id_factura:factura.id,monto:monto.total,vencimiento,saldo:monto.total,estado:'PENDIENTE'});
  d.cxc.push(cxc);
  if(totalCajas(sumarLineas(d.facturas))>=totalCajas(pedido.lineas))await estadoPedidoTras(repo,pedido,'FACTURADO');
  await anotar(repo,pedido,d,hoy,{agente:AGENTES.finanzas,rol:'Finanzas',actor:a.actor||'Finanzas (demo)',accion:`Emitió la factura ${numero} por S/ ${monto.total.toFixed(2)} (${totalCajas(pendiente)} cajas entregadas)`,detalle:{numero,total:monto.total,subtotal:monto.subtotal,igv:monto.igv,vencimiento}});
  return {factura,cuenta_por_cobrar:cxc};
}

export async function registrarCobro(repo,a){
  const hoy=reloj(a),{pedido,d}=await cargar(repo,a.id_pedido);
  const cxc=d.cxc.find(c=>c.id===a.id_cxc);
  if(!cxc)falla('Cuenta por cobrar no encontrada.',404);
  const monto=dinero(a.monto);
  if(!Number.isFinite(monto)||monto<=0)falla('El monto del cobro debe ser mayor que cero.');
  if(monto>dinero(cxc.saldo)+1e-9)falla(`El cobro (S/ ${monto.toFixed(2)}) supera el saldo pendiente (S/ ${dinero(cxc.saldo).toFixed(2)}).`);
  const fechaFactura=f10(d.facturas.find(x=>x.id===cxc.id_factura)?.fecha||hoy);
  const fecha=a.fecha?f10(a.fecha):(hoy<fechaFactura?fechaFactura:hoy); // sin fecha: hoy, o el día de la factura si ésta es posterior
  if(!fechaValida(fecha))falla('Fecha de cobro inválida.');
  fechaNoAnterior(fecha,fechaFactura,'cobro','la factura');
  const cobro=await repo.insertar('cobros',{id_pedido:pedido.id_pedido,id_cxc:cxc.id,monto,fecha,medio:a.medio||'SIMULADO'});
  d.cobros.push(cobro);
  const saldo=dinero(Number(cxc.saldo)-monto);
  Object.assign(cxc,await repo.actualizar('cuentas_por_cobrar',cxc.id,{saldo,estado:saldo===0?'COBRADA':'PARCIAL'}));
  // Efecto en saldos: lo cobrado a crédito libera la deuda vigente del cliente (se había comprometido al confirmar el pedido).
  if(pedido.forma_pago==='CREDITO')await repo.ajustarDeuda?.(pedido.id_cliente,-monto);
  if(d.cxc.every(c=>dinero(c.saldo)===0)&&totalCajas(sumarLineas(d.facturas))>=totalCajas(pedido.lineas))await estadoPedidoTras(repo,pedido,'COBRADO');
  await anotar(repo,pedido,d,hoy,{agente:AGENTES.finanzas,rol:'Finanzas',actor:a.actor||'Finanzas (demo)',accion:`Registró un cobro de S/ ${monto.toFixed(2)}; saldo S/ ${saldo.toFixed(2)}`,detalle:{monto,saldo}});
  return {cobro,cuenta_por_cobrar:cxc};
}

// R4: conciliación pedido–guía–factura. Lo aún por entregar solo se tolera si una persona aprobó la promesa vigente.
function pendienteAutorizado(pedido,d){
  const {vigente}=promesasEfectivas(pedido,d);
  const ultima=d.recepciones.map(r=>f10(r.fecha)).sort().at(-1)||null;
  const programado=sumarLineas([{lineas:(vigente.lineas||[]).filter(l=>!ultima||f10(l.fecha)>ultima)}]);
  const falta=porProducto(restar(pedido.lineas.map(l=>({id_producto:l.id_producto,cajas:l.cajas})),sumarLineas(d.recepciones)));
  return programado.map(l=>({id_producto:l.id_producto,cajas:Math.min(l.cajas,falta.get(l.id_producto)||0)})).filter(l=>l.cajas>0);
}
function calcularConciliacion(pedido,d){
  const pend=pendienteAutorizado(pedido,d);
  const pedidoLineas=pedido.lineas.map(l=>({id_producto:l.id_producto,cajas:l.cajas}));
  const montoPendiente=pend.length?montoDocumento(valorizar(pedido,pend)).total:0;
  return conciliar({
    pedido:pedidoLineas,guias:sumarLineas(d.guias),entregas:sumarLineas(d.recepciones),facturas:sumarLineas(d.facturas),pendienteAutorizado:pend,
    montos:{pedido:montoDocumento(valorizar(pedido,pedidoLineas)).total,facturado:dinero(d.facturas.reduce((t,f)=>t+Number(f.total),0)),pendiente_autorizado:montoPendiente,n_facturas:d.facturas.length}
  });
}
export async function conciliarPedido(repo,a){
  const hoy=reloj(a),{pedido,d}=await cargar(repo,a.id_pedido);
  if(!d.facturas.length)return {estado:'SIN_FACTURAS',mensaje:'Aún no hay facturas que conciliar.',lineas:[],discrepancias:[],requiere_persona:false};
  const r=regla(()=>calcularConciliacion(pedido,d));
  const fila=await repo.insertar('conciliaciones',{id_pedido:pedido.id_pedido,estado:r.estado,detalle:r});
  d.conciliaciones.push(fila);
  if(r.estado==='CONCILIADO')await estadoPedidoTras(repo,pedido,'CONCILIADO');
  await anotar(repo,pedido,d,hoy,{agente:AGENTES.finanzas,rol:'Finanzas',actor:a.actor||'Finanzas (demo)',
    accion:r.requiere_persona?'Conciliación con discrepancia: requiere decisión de una persona':`Conciliación pedido–guía–factura: ${r.estado}`,detalle:{estado:r.estado,discrepancias:r.discrepancias}});
  return {...r,id:fila.id};
}

// ---------- seguimiento (lo que ve la pantalla) ----------
export async function seguimiento(repo,id_pedido,a={}){
  const {pedido,d}=await cargar(repo,id_pedido);
  const {original,vigente}=promesasEfectivas(pedido,d);
  const pedidoLineas=pedido.lineas.map(l=>({id_producto:l.id_producto,cajas:l.cajas}));
  const tPedido=totalCajas(pedidoLineas),tPrep=totalCajas(preparadoActual(d)),tDesp=totalCajas(sumarLineas(d.guias)),tEnt=totalCajas(sumarLineas(d.recepciones)),tFac=totalCajas(sumarLineas(d.facturas));
  const sol=d.solicitudes.at(-1)||null;
  const estadoCambio=!sol?(d.preparaciones.length&&tPrep<tPedido?{estado:'PENDIENTE',detalle:'Se requiere una entrega parcial: la propone el agente y la aprueba Jefatura Comercial.'}:{estado:'NO_APLICA',detalle:'Sin cambios de entrega.'})
    :sol.estado==='APLICADA'?{estado:'COMPLETADO',detalle:'Aceptado por el cliente y aprobado por Jefatura Comercial.'}
    :sol.estado==='PENDIENTE_JEFATURA'?{estado:'EN_PROCESO',detalle:sol.aceptada_cliente?'El cliente aceptó. Falta la aprobación de Jefatura Comercial.':'Pendiente de Jefatura Comercial y de la aceptación del cliente.'}
    :sol.estado==='APROBADA_JEFATURA'?{estado:'EN_PROCESO',detalle:'Aprobado por Jefatura Comercial. Falta la aceptación del cliente.'}
    :{estado:'BLOQUEADO',detalle:sol.estado==='RECHAZADA_CLIENTE'?'El cliente rechazó la nueva entrega.':'Jefatura Comercial rechazó el cambio.'};
  const conc=d.conciliaciones.at(-1)||null;
  const saldo=dinero(d.cxc.reduce((t,c)=>t+Number(c.saldo),0));
  const avance=(hecho,total)=>hecho<=0?'PENDIENTE':hecho>=total?'COMPLETADO':'EN_PROCESO';
  const pasos=[
    {clave:'pedido',titulo:'Pedido aprobado',responsable:AGENTES.comercial,estado:'COMPLETADO',detalle:`${tPedido} cajas`},
    {clave:'preparacion',titulo:'Preparación en almacén',responsable:AGENTES.almacen,estado:avance(d.preparaciones.length?tPrep:0,tPedido),
      detalle:d.preparaciones.length?`${tPrep} de ${tPedido} cajas preparadas`:'Sin preparar',alerta:d.preparaciones.length&&tPrep<tPedido?`${tPrep} de ${tPedido} cajas preparadas`:null},
    {clave:'cambio_entrega',titulo:'Aprobación del cambio de entrega',responsable:AGENTES.jefatura,...estadoCambio},
    {clave:'despacho',titulo:'Despacho con guía de remisión',responsable:AGENTES.transporte,estado:avance(tDesp,tPedido),detalle:d.guias.map(g=>`${g.numero}: ${totalCajas(g.lineas)} cajas el ${f10(g.fecha)}`).join(' · ')||'Sin despachar'},
    {clave:'entrega',titulo:'Entrega al cliente (transporte)',responsable:'Transporte y cliente',estado:avance(tEnt,tPedido),detalle:`${tEnt} de ${tPedido} cajas recibidas`},
    {clave:'factura',titulo:'Factura',responsable:AGENTES.finanzas,estado:avance(tFac,tPedido),detalle:d.facturas.map(f=>`${f.numero}: S/ ${Number(f.total).toFixed(2)}`).join(' · ')||'Sin facturar'},
    {clave:'cobro',titulo:'Cuenta por cobrar y cobro',responsable:AGENTES.finanzas,estado:!d.cxc.length?'PENDIENTE':saldo===0&&tFac>=tPedido?'COMPLETADO':'EN_PROCESO',detalle:d.cxc.length?`Saldo por cobrar S/ ${saldo.toFixed(2)}`:'Sin cuentas por cobrar'},
    {clave:'conciliacion',titulo:'Conciliación pedido–guía–factura',responsable:AGENTES.finanzas,estado:!conc?'PENDIENTE':conc.estado==='CONCILIADO'?'COMPLETADO':conc.estado==='DISCREPANCIA'?'BLOQUEADO':'EN_PROCESO',detalle:conc?conc.estado:'Sin conciliar'}
  ];
  // Detalle por producto para las pantallas (lo pedido, preparado, despachado, entregado y facturado de cada leche).
  const mp=lineas=>porProducto(sumarLineas([{lineas}])),mPrep=mp(preparadoActual(d)),mDesp=mp(sumarLineas(d.guias)),mEnt=mp(sumarLineas(d.recepciones)),mFac=mp(sumarLineas(d.facturas));
  const lineas=pedido.lineas.map(l=>({id_producto:l.id_producto,pedido:l.cajas,precio_unitario:l.precio_unitario,descuento_pct:l.descuento_pct,
    preparado:mPrep.get(l.id_producto)||0,despachado:mDesp.get(l.id_producto)||0,entregado:mEnt.get(l.id_producto)||0,facturado:mFac.get(l.id_producto)||0}));
  // Carga que el almacén dejó lista y Transporte aún no despacha (peso, volumen y vehículo sugerido), y lotes asignados para el picking.
  const listas=restar(preparadoActual(d),sumarLineas(d.guias));
  const cargaPendiente=listas.length?{lineas:listas,...cargaDe(listas),vehiculo_sugerido:vehiculoSugerido(cargaDe(listas))?.id||null}:null;
  const lotesBase=repo.lotesReservados?await repo.lotesReservados(pedido.id_pedido,reloj(a)):[];
  const lotes=lotesBase.map(l=>({...l,ubicacion:ubicacionDemo(l)}));
  const inventarioBase=repo.inventarioAlmacen?await repo.inventarioAlmacen():lotesBase;
  const inventario=inventarioBase.map(l=>({...l,ubicacion:ubicacionDemo(l)}));
  const documentacion=estadoDocumental(d.bitacora,d.guias);
  const ventanas_recepcion=ventanasRecepcion(d.bitacora,vigente);
  const solicitudes_horario=d.bitacora.filter(x=>x.accion===EVENTO_HORARIO_PENDIENTE &&
    Number(x.detalle?.version_promesa)===Number(vigente.version))
    .map(e=>({fecha_entrega:e.detalle.fecha_entrega,id_evento:e.id,estado:e.detalle.estado,creado_en:e.creado_en}));
  const wms=estadoEtapasWms(d.bitacora);
  wms.ocupadas=Object.fromEntries(pickingNoDespachadoPorFuente(d.bitacora,d.guias));
  const produccion=(await repo.produccionAsignada(pedido.id_pedido)).map(p=>({id_asignacion:p.id_asignacion,id_plan:p.id_plan,id_producto:p.id_producto,cajas:Number(p.cajas),estado:p.estado,fecha_disponibilidad:f10(p.fecha_disponibilidad)}));
  const verificacion_almacen=verificarDisponibilidadPorFecha({entregas:vigente.lineas,lotes,produccion,guias:d.guias,hoy:reloj(a)});
  return {
    hoy:reloj(a),cliente:pedido.cliente||null,flota:FLOTA,ventanas:VENTANAS,carga_pendiente:cargaPendiente,lotes,inventario,documentacion,ventanas_recepcion,solicitudes_horario,wms,verificacion_almacen,pedido:{id_pedido:pedido.id_pedido,estado:pedido.estado,total:Number(pedido.total),forma_pago:pedido.forma_pago,cajas:tPedido},lineas,produccion,
    cifras:{pedido:tPedido,preparado:tPrep,despachado:tDesp,entregado:tEnt,facturado:tFac,saldo_por_cobrar:saldo},
    promesa_original:{version:original.version,partes:partesDe(original)},promesa_vigente:{version:vigente.version,tipo:vigente.tipo,partes:partesDe(vigente)},
    otif:calcularOtif(pedido,d),pasos,solicitud:sol,guias:d.guias,recepciones:d.recepciones,facturas:d.facturas,cuentas_por_cobrar:d.cxc,cobros:d.cobros,
    conciliacion:conc?{...conc.detalle,id:conc.id}:null,bitacora:d.bitacora
  };
}
