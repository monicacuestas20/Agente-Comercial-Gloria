// Vistas del recorrido posterior al pedido (PC4). Son funciones puras: reciben el seguimiento que devuelve /api/recorrido
// y los ayudantes de app.js (esc, money, day...) y devuelven HTML. No llaman al servidor: los botones llevan data-rec="..."
// y app.js ejecuta la acción. Las reglas y los montos NUNCA se calculan aquí: todo viene ya validado por el backend.
const ESTADO_PASO={COMPLETADO:['Completado','success'],EN_PROCESO:['En proceso','warn'],PENDIENTE:['Pendiente','neutral'],NO_APLICA:['No aplica','neutral'],BLOQUEADO:['Bloqueado','error']};
const ESTADO_CONC={CONCILIADO:['Cuadra','success'],PARCIAL_AUTORIZADO:['Parcial autorizada','warn'],DISCREPANCIA:['Discrepancia','error'],SIN_FACTURAS:['Sin facturas','neutral']};
const MOTIVO={FALTANTE_SIN_AUTORIZACION:'Faltante sin autorización',FACTURADO_MAS_QUE_ENTREGADO:'Facturado más de lo entregado',FACTURA_NO_COINCIDE_CON_GUIA:'La factura no coincide con la guía',GUIA_MAYOR_AL_PEDIDO:'La guía supera el pedido',PRODUCTO_FUERA_DEL_PEDIDO:'Producto fuera del pedido',MONTO_NO_COINCIDE:'El monto no coincide'};
const RESULTADO={COINCIDE:['Coincide','success'],VARIACION_AUTORIZADA:['Variación autorizada','warn'],DISCREPANCIA:['Discrepancia','error']};

export const nombresProducto=productos=>Object.fromEntries((productos||[]).map(p=>[p.id_producto,p.nombre]));
const nom=(n,id)=>n[id]||id;
const total=l=>l.reduce((t,x)=>t+Number(x.cajas),0);

function otifCaja(titulo,o,h){
  const clase=o.estado==='CUMPLIDO'?'ok':o.estado==='INCUMPLIDO'?'mal':'pend';
  const motivo=o.partes?.find(p=>p.motivo)?.motivo;
  return `<div class="rc-otif ${clase}"><small>${h.esc(titulo)}</small><strong>${h.esc(o.estado)}</strong>${motivo?`<em>${motivo==='TARDE'?'entregado tarde':'entrega incompleta'}</em>`:''}</div>`;
}
const chip=(estado,h)=>{const [t,c]=ESTADO_PASO[estado]||[estado,'neutral'];return h.badge(t,c);};

export function sinPedido(h,mensaje){
  return `<div class="card empty rc-vacio">${h.esc(mensaje||'Todavía no hay un pedido confirmado para este cliente.')}<br/><small>Confirma un pedido en el chat o, en el modo «Prueba», pulsa «Iniciar prueba».</small></div>`;
}

// Panel del chat: indicadores OTIF y línea de tiempo con responsable de cada paso.
export function panelSeguimiento(rec,h){
  return `<section class="card rc-panel" aria-label="Seguimiento del pedido"><h2>🚚 Seguimiento del pedido</h2>
  <div class="rc-otifs">${otifCaja('OTIF original',rec.otif.original,h)}${otifCaja('OTIF renegociado',rec.otif.renegociada,h)}</div>
  <ol class="rc-timeline">${rec.pasos.map(p=>`<li class="rc-paso ${p.estado.toLowerCase()}"><div class="rc-paso-top"><strong>${h.esc(p.titulo)}</strong>${chip(p.estado,h)}</div>
    <small>Responsable: ${h.esc(p.responsable)}</small>${p.alerta?`<span class="rc-alerta">⚠ ${h.esc(p.alerta)}</span>`:''}${p.detalle&&!p.alerta?`<small class="rc-detalle">${h.esc(p.detalle)}</small>`:''}</li>`).join('')}</ol>
  <div class="rc-reglas"><strong>Reglas de control</strong><ul><li>No despachar sin pedido aprobado.</li><li>No facturar más de lo entregado.</li><li>Pedido, guía y factura deben coincidir.</li><li>Todo cambio de entrega requiere aceptación del cliente y aprobación humana.</li><li>Todo queda en bitácora.</li></ul></div></section>`;
}

// Mensaje del agente en el chat cuando propone un cambio de entrega. El texto lo arman las reglas, no la IA.
export function mensajeCambioEntrega(rec,h,n){
  const s=rec.solicitud;
  if(!s||!['PENDIENTE_JEFATURA','APROBADA_JEFATURA'].includes(s.estado))return '';
  const lineas=s.propuesta.lineas;
  const falta=rec.lineas.filter(l=>l.pedido>l.preparado);
  const fechas=[...new Set(lineas.map(l=>l.fecha))].sort();
  const porFecha=fechas.map(f=>`${total(lineas.filter(l=>l.fecha===f))} cajas el ${h.fechaLarga(f)}`).join(' y ');
  const detalleFalta=falta.map(l=>`${l.pedido-l.preparado} cajas de ${nom(n,l.id_producto)}`).join(' y ');
  const faltaTxt=falta.length?`En el almacén solo hay ${rec.cifras.preparado} de las ${rec.cifras.pedido} cajas liberadas. Las ${detalleFalta} llegarán después, por la producción programada. `:'';
  let estado='';
  if(s.aceptada_cliente&&s.estado==='PENDIENTE_JEFATURA')estado='Usted ya aceptó. Falta la aprobación de Jefatura Comercial.';
  else if(s.estado==='APROBADA_JEFATURA')estado='Jefatura Comercial ya aprobó el cambio. Falta su aceptación.';
  else estado='Este cambio requiere su aceptación y la aprobación de Jefatura Comercial.';
  const botones=!s.aceptada_cliente?`<div class="chat-actions rc-acc">${h.button('✓ Aceptar',`data-rec="cliente_acepta" data-sol="${h.esc(s.id)}"`,'primary')}${h.button('✕ Rechazar',`data-rec="cliente_rechaza" data-sol="${h.esc(s.id)}"`,'outline')}</div>`:'';
  return `<div class="chat-row agente rc-msg"><div class="avatar">🤖</div><div class="bubble"><strong>Agente Comercial</strong><br/>${h.esc(faltaTxt)}Le propongo una <b>entrega parcial</b>: ${h.esc(porFecha)}. ${h.esc(estado)}${s.estado==='PENDIENTE_JEFATURA'&&!s.aceptada_cliente?' ¿Acepta?':''}<div class="msg-meta">Mensaje generado por reglas ERP/CRM · decisión humana pendiente</div></div></div>${botones}`;
}

function panelVerificacionWms(rec,h,n){
  const filas=rec.verificacion_almacen||[];
  if(!filas.length)return '';
  const etiquetas={RIESGO:['Riesgo de faltante','error'],ATRASADA:['Entrega atrasada','error'],CONDICIONAL_QM:['Pendiente de Calidad','warn'],RESPALDADA:['Respaldada','success'],DESPACHADA:['Despachada','success']};
  const enRiesgo=filas.filter(x=>['RIESGO','ATRASADA'].includes(x.estado));
  const alerta=enRiesgo.length?`<div class="notice warn">⚠ <strong>Riesgo de entrega detectado antes del picking.</strong> La disponibilidad registrada muestra ${enRiesgo.reduce((t,x)=>t+x.faltantes,0)} cajas sin respaldo suficiente para su fecha. Comercial y Planeamiento deben revisar una alternativa; Jefatura y el cliente autorizan cambios cuando corresponda. Esta consulta no modifica la promesa vigente.</div>`:'';
  return `<section class="card rc-bloque" aria-label="Verificación previa WMS por fecha"><h2>Verificación previa de disponibilidad por fecha (WMS)</h2>
  <p class="rc-nota">Se evalúa cada producto y fecha de la promesa vigente con las reservas del pedido, vencimientos, Calidad, producción asignada y despachos ya registrados. La producción condicional NO es stock físico.</p>
  ${alerta}<div class="table-wrap"><table class="data-table"><thead><tr><th>Entrega</th><th>Producto</th><th>Requiere</th><th>Stock utilizable</th><th>Despachado</th><th>Producción liberada</th><th>Producción pendiente QM</th><th>Faltante</th><th>Resultado</th></tr></thead><tbody>
  ${filas.map(x=>`<tr class="${['RIESGO','ATRASADA'].includes(x.estado)?'rc-fila-alerta':''}"><td>${h.day(x.fecha)}</td><td>${h.esc(nom(n,x.id_producto))}</td><td>${x.requeridas}</td><td>${x.fisico_vigente}</td><td>${x.despachadas}</td><td>${x.produccion_liberada}</td><td>${x.pendiente_calidad}</td><td>${x.faltantes}</td><td>${h.badge(...(etiquetas[x.estado]||[x.estado,'neutral']))}</td></tr>`).join('')}
  </tbody></table></div><small class="rc-nota">Diagnóstico informativo: no reserva, no prepara ni despacha. Los controles operativos existentes siguen vigentes. La liberación de Calidad y la aprobación de una nueva promesa son decisiones separadas.</small></section>`;
}

// Ventanas de recepción: el cliente confirma la disponibilidad; el TMS solo la consulta.
export function panelVentanaCliente(rec,h){
  const fechas=rec.ventanas_recepcion||[];
  if(!fechas.length)return '';
  const entregas=rec.promesa_vigente?.partes||[];
  return `<section class="card rc-bloque rc-horarios-cliente"><h2>🕘 Confirma tu horario de recepción</h2>
  <p>La fecha de entrega está acordada. Para programar el vehículo necesitamos saber en qué horario puedes recibirlo en tu dirección registrada.</p>
  <div class="rc-ventanas-grid">
  ${fechas.map(v=>{
    const parte=entregas.find(p=>p.fecha===v.fecha_entrega),cerrada=(rec.documentacion?.plan?.fecha===v.fecha_entrega&&!rec.documentacion?.guia)||
      (rec.guias||[]).some(g=>g.fecha===v.fecha_entrega);
    return `<div class="rc-ventana-item"><div><strong>${h.day(v.fecha_entrega)}</strong> · ${parte?.cajas||0} cajas<br/>
    ${v.ventana?h.badge('Horario confirmado','success'):h.badge('Falta tu confirmación','warn')}
    ${!v.ventana&&(rec.solicitudes_horario||[]).some(x=>x.fecha_entrega===v.fecha_entrega)?'<p class="notice warn">Transporte solicitó tu horario de recepción para planificar la entrega.</p>':''}
    ${v.ventana?`<p class="rc-ventana-valor">Disponible para recibir: ${h.esc(v.ventana)}</p>`:''}</div>
    ${cerrada?'<small>El traslado ya está planificado o realizado. Para cambios, comunícate con Comercial.</small>':
       `<div class="rc-ventana-acciones"><label class="field">${v.ventana?'Cambiar horario':'Horario en que puedes recibir'}
       <select data-confirmar-ventana="${h.esc(v.fecha_entrega)}" aria-label="Horario de recepción del ${h.day(v.fecha_entrega)}">
       <option value="">Selecciona un horario</option>
       ${(rec.ventanas||[]).map(w=>`<option value="${h.esc(w)}" ${w===v.ventana?'selected':''}>${h.esc(w)}</option>`).join('')}
       </select></label>${h.button(v.ventana?'Guardar cambio':'Confirmar horario',`data-rec="confirmar_ventana" data-fecha-entrega="${h.esc(v.fecha_entrega)}"`,'primary')}</div>`}
    </div>`;}).join('')}</div>
  <small class="rc-nota">Este horario corresponde a la recepción en tu local, no a la salida del camión. La confirmación queda registrada en el pedido.</small></section>`;
}
function resumenVentanasInternas(rec,h){
  const fechas=rec.ventanas_recepcion||[];
  if(!fechas.length)return '';
  return `<section class="card rc-bloque rc-ventanas-resumen"><h2>🕘 Horarios de recepción del cliente</h2>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Fecha acordada</th><th>Ventana de recepción</th><th>Estado</th><th>Origen</th></tr></thead><tbody>
    ${fechas.map(v=>`<tr><td>${h.day(v.fecha_entrega)}</td><td><strong>${h.esc(v.ventana||'Por confirmar')}</strong></td><td>${h.badge(v.ventana?'Confirmada por el cliente':'Pendiente de confirmar',v.ventana?'success':'warn')}</td><td>Portal del cliente</td></tr>`).join('')}
    </tbody></table></div>
    ${fechas.some(v=>!v.ventana)?'<p class="notice warn">Hay entregas sin horario de recepción confirmado. Transporte no podrá finalizar la planificación de esas fechas hasta recibir la respuesta.</p>':''}
  </section>`;
}
// Estado de mensajes entre áreas. La hora de registro es diferente de la fecha operativa simulada.
const ETIQUETA_EVENTO={
  CLIENTE_CONFIRMA_VENTANA:'Cliente confirmó horario de recepción',
  TMS_SOLICITA_HORARIO_COMERCIAL:'Transporte solicitó horario a Comercial',
  WMS_BORRADOR_GUIA:'Almacén preparó documentación',
  TMS_PLAN_CONFIRMADO:'Transporte confirmó plan de viaje',
  WMS_GUIA_SIMULADA_EMITIDA:'Almacén emitió la guía',
  WMS_PICKING_CONFIRMADO:'Picking confirmado',
  WMS_PACKING_CONFIRMADO:'Packing confirmado'
};
const ETAPAS_INTEGRACION={
  CLIENTE_CONFIRMA_VENTANA:['Cliente','ERP / TMS','CONFIRMADA_CLIENTE'],
  TMS_SOLICITA_HORARIO_COMERCIAL:['TMS','CRM / Comercial','PENDIENTE_CLIENTE'],
  WMS_PICKING_CONFIRMADO:['WMS','ERP','PICKING_OK'],
  WMS_PACKING_CONFIRMADO:['WMS','ERP','PACKING_OK'],
  WMS_BORRADOR_GUIA:['WMS','TMS','BORRADOR'],
  TMS_PLAN_CONFIRMADO:['TMS','WMS','PLANIFICADA'],
  WMS_GUIA_SIMULADA_EMITIDA:['WMS','TMS','EMITIDA'],
};
function bitacoraArea(rec,h,area){
  const items=(rec.bitacora||[]).filter(e=>Object.hasOwn(ETAPAS_INTEGRACION,e.accion)||
    /Aceptó la carga y despachó|Confirmó la recepción/i.test(e.accion||'')).slice(-14).reverse();
  return `<section class="card rc-bloque rc-auditoria"><details open><summary><strong>🔁 Historial de movimientos entre áreas</strong> <small>· ${items.length} registros recientes</small></summary>
  <p class="rc-nota">Historial de operaciones del pedido: responsable, área de origen, área de destino y estado de cada comunicación.</p>
  ${items.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Evento</th><th>Origen → Destino</th><th>Estado</th><th>Fecha simulada</th><th>Registrado</th><th>ID / correlación</th></tr></thead><tbody>
  ${items.map(e=>{const x=ETAPAS_INTEGRACION[e.accion]||[e.rol==='Cliente'?'Cliente':'TMS','ERP','REGISTRADO'],d=e.detalle||{};
    return `<tr><td><b>${h.esc(ETIQUETA_EVENTO[e.accion]||e.accion)}</b><br/><small>${h.esc(e.accion)}</small></td><td>${h.esc(d.origen||x[0])} → ${h.esc(d.destino||x[1])}</td><td>${h.badge(d.estado||x[2],'neutral')}</td><td>${h.day(e.fecha_sim)}</td><td>${h.esc(String(e.creado_en||'—').replace('T',' ').slice(0,19))}</td><td><small>${h.esc(e.id||'—')}</small></td></tr>`;}).join('')}
  </tbody></table></div>`:'<p>Sin eventos todavía.</p>'}</details></section>`;
}
function inventarioWms(rec,h,n){
  const lotes=rec.inventario||[];
  return `<section class="card rc-bloque rc-inventario"><details open><summary><strong>📍 Inventario y ubicaciones</strong> <small>· ${lotes.length} lotes</small></summary>
  <p class="rc-nota">Existencias por lote. La cantidad física puede estar reservada para pedidos; las posiciones mostradas son referenciales para esta demostración.</p>
  ${lotes.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Producto</th><th>Lote</th><th>Almacén</th><th>Posición</th><th>Cajas físicas</th><th>Calidad</th><th>Vencimiento</th></tr></thead><tbody>
  ${lotes.map(l=>`<tr><td>${h.esc(nom(n,l.id_producto))}</td><td>${h.esc(l.id_lote)}</td><td>${h.esc(l.almacen||'—')}</td><td><code>${h.esc(l.ubicacion)}</code></td><td>${Number(l.cajas)}</td><td>${h.badge(l.calidad||'—',l.calidad==='LIBERADO'?'success':'warn')}</td><td>${h.day(l.fecha_vencimiento)}</td></tr>`).join('')}
  </tbody></table></div>`:'<div class="card empty">No hay existencias registradas en esta sesión.</div>'}
  </details></section>`;
}
function documentoWms(rec,h){
  const d=rec.documentacion||{},c=rec.carga_pendiente,w=rec.wms||{};
  const docPendiente=d.emision&&!d.guia;
  const puedeBorrador=c&&w.activo&&(!d.borrador||!!d.guia);
  return `<section class="card rc-bloque rc-documentacion"><h2>📄 Documentación para despacho</h2>
    <div class="rc-flujo"><span class="${d.borrador?'hecho':''}">1 · Borrador WMS</span><span class="${d.plan?'hecho':''}">2 · Plan TMS</span><span class="${d.emision?'hecho':''}">3 · Guía emitida</span><span class="${d.guia?'hecho':''}">4 · Salida</span></div>
    ${puedeBorrador?h.button('Crear borrador para Transporte','data-rec="wms_borrador"','primary'):''}
    ${d.borrador&&!d.plan?'<p class="notice warn">Borrador recibido por TMS. Falta que Transporte confirme vehículo, conductor, ruta y fecha.</p>':''}
    ${d.plan&&!d.emision?`<div class="notice"><b>Plan de Transporte confirmado</b>: ${h.esc(d.plan.transporte.vehiculo_tipo)} · ${h.esc(d.plan.transporte.conductor)} · salida ${h.day(d.plan.fecha)}.</div>${h.button('Emitir guía de remisión','data-rec="wms_emitir_guia"','primary')}`:''}
    ${d.emision?`<div class="notice"><b>Guía ${h.esc(d.emision.numero)}</b> · Documento ${docPendiente?'emitido, pendiente de salida':'vinculado a la salida registrada'}. ${h.button('Ver guía',`data-doc="guia" data-id="${h.esc(d.guia?.id||d.emision.id_evento)}"`,'outline')}</div>`:''}
    <small class="rc-nota">Almacén prepara el borrador, Transporte confirma el vehículo y el horario, y Almacén emite la guía antes de salir. Documento académico sin validez tributaria.</small></section>`;
}
// ---------- Agente de Almacén ----------
export function vistaAlmacen(rec,h,n){
  const s=rec.solicitud,lista=rec.carga_pendiente,w=rec.wms||{activo:false,picking:[],packing:[],pendiente_packing:[],cajas_recogidas:0,cajas_embaladas:0};
  const legacy=rec.cifras.preparado>0&&!w.activo;
  const aviso=!s?'':(['PENDIENTE_JEFATURA','APROBADA_JEFATURA'].includes(s.estado)
    ?`<div class="notice warn">⚠ Cambio de promesa en revisión. Hasta que el cliente y Jefatura autoricen, no se permite el despacho parcial.</div>`
    :s.estado==='APLICADA'?'<div class="notice">✓ Nueva promesa aceptada por el cliente y aprobada por Jefatura.</div>'
    :`<div class="notice warn">La solicitud fue rechazada; sigue vigente la promesa anterior.</div>`);
  const recogidoPorProducto={};
  for(const x of w.picking||[])recogidoPorProducto[x.id_producto]=(recogidoPorProducto[x.id_producto]||0)+Number(x.cajas);
  const capacidadRestante=Object.fromEntries(rec.lineas.map(l=>[l.id_producto,Math.max(0,l.pedido-(recogidoPorProducto[l.id_producto]||0))]));
  const ocupadas=w.ocupadas||{};
  const sugerir=(id,origen,ref,cajas)=>{
    const key=`${origen}|${ref}|${id}`;
    const cap=Math.min(Math.max(0,Number(cajas)-(ocupadas[key]||0)),capacidadRestante[id]||0);
    capacidadRestante[id]-=cap;
    return cap;
  };
  const filaLote=l=>{
    const valido=l.calidad==='LIBERADO'&&l.fecha_vencimiento>rec.hoy;
    const sugeridas=valido?sugerir(l.id_producto,'LOTE',l.id_lote,l.cajas):0;
    return `<tr><td>${h.esc(nom(n,l.id_producto))}</td><td>${h.esc(l.id_lote)}<small> · Lote</small></td><td>${h.esc(l.ubicacion||'SIN_POSICION')}<br/><small>${h.esc(l.almacen||'Almacén sin dato')}</small></td><td>${l.cajas}</td><td>${h.badge(valido?'Liberado y vigente':'Bloqueado/no vigente',valido?'success':'warn')}</td><td>${h.day(l.fecha_vencimiento)}</td><td><input class="rc-num" type="number" min="0" max="${l.cajas}" step="1" value="${sugeridas}" data-wms-linea data-wms-origen="LOTE" data-wms-ref="${h.esc(l.id_lote)}" data-wms-producto="${h.esc(l.id_producto)}" aria-label="Cajas a recoger de ${h.esc(l.id_lote)}" ${valido?'':'disabled'}/></td></tr>`;
  };
  const filaProduccion=p=>{
    const liberada=p.estado==='LIBERADA';
    const sugeridas=liberada?sugerir(p.id_producto,'PRODUCCION',p.id_plan,p.cajas):0;
    return `<tr><td>${h.esc(nom(n,p.id_producto))}</td><td>${h.esc(p.id_plan)} <small>· Producción</small></td><td>Salida de producción (simulada)</td><td>${p.cajas}</td><td>${h.badge(liberada?'Liberada QM':'Condicional QM',liberada?'success':'warn')}</td><td>Desde ${h.day(p.fecha_disponibilidad)}</td><td><input class="rc-num" type="number" min="0" max="${p.cajas}" step="1" value="${sugeridas}" data-wms-linea data-wms-origen="PRODUCCION" data-wms-ref="${h.esc(p.id_plan)}" data-wms-producto="${h.esc(p.id_producto)}" aria-label="Cajas a recoger de producción ${h.esc(p.id_plan)}" ${liberada?'':'disabled'}/></td></tr>`;
  };
  const origenes=[...(rec.lotes||[]).map(filaLote),...(rec.produccion||[]).map(filaProduccion)];
  const picking=legacy?'<div class="notice warn">Este pedido conserva una preparación registrada con el procedimiento anterior. Para preparar por lote, inicia un nuevo pedido.</div>'
    :`<div class="table-wrap"><table class="data-table"><thead><tr><th>Producto</th><th>Fuente</th><th>Ubicación registrada</th><th>Reservado</th><th>Calidad</th><th>Vigencia/disponibilidad</th><th>Recoger</th></tr></thead><tbody>${origenes.join('')||'<tr><td colspan="7">Sin existencias ni producción asignadas.</td></tr>'}</tbody></table></div>
    <div class="rc-acciones"><label class="field">Fecha del picking <input class="rc-num" style="width:165px" type="date" data-wms-fecha value="${h.esc(rec.hoy)}" min="${h.esc(rec.hoy)}" aria-label="Fecha del picking"/></label>
    ${h.button('✓ Confirmar picking por lote','data-rec="wms_picking"','primary')}</div>
    <small class="rc-nota">El picking selecciona fuentes del pedido, en su fecha válida, y deja evidencia del lote/orden de producción, cantidad y almacén. No descuenta stock ni autoriza despacho. El picking conserva la referencia del lote, la cantidad y la ubicación, y no autoriza por sí solo el despacho.</small>`;
  const pendientes=w.pendiente_packing||[];
  const packing=legacy?'':`<div class="rc-strip"><span><b>Recogidas:</b> ${w.cajas_recogidas}</span><span><b>Embaladas:</b> ${w.cajas_embaladas}</span><span><b>Pendientes de embalaje:</b> ${pendientes.reduce((t,x)=>t+x.cajas,0)}</span></div>
    ${pendientes.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Producto</th><th>Fuente recogida</th><th>Cajas pendientes</th><th>Fecha de picking</th></tr></thead><tbody>
    ${pendientes.map(l=>`<tr><td>${h.esc(nom(n,l.id_producto))}</td><td>${h.esc(l.referencia)} (${h.esc(l.origen)})</td><td>${l.cajas}</td><td>${h.day(l.fecha_operacion)}</td></tr>`).join('')}</tbody></table></div>
    <div class="rc-acciones"><label class="field">Fecha del packing <input class="rc-num" style="width:165px" type="date" data-wms-packing-fecha value="${h.esc(w.primera_fecha_pendiente&&w.primera_fecha_pendiente>rec.hoy?w.primera_fecha_pendiente:rec.hoy)}" min="${h.esc(rec.hoy)}" aria-label="Fecha del embalaje"/></label>
    ${h.button('✓ Confirmar packing de lo recogido','data-rec="wms_packing"','primary')}</div>`:'<div class="card empty">No hay cajas recogidas pendientes de embalaje.</div>'}
    <small class="rc-nota">Solo al confirmar packing las cantidades pasan a «carga lista para Transporte». Si hay faltante, el ERP registra una propuesta de cambio de promesa que requiere decisiones humanas.</small>`;
  const listo=lista?`<div class="notice">✓ <b>${lista.cajas} cajas embaladas y listas físicamente</b> (${Number(lista.peso_kg).toLocaleString('es-PE')} kg · ${lista.volumen_m3} m³ estimados). <strong>Listo NO equivale a despacho autorizado.</strong> ${h.button('Ir a Transporte','data-view="ag_transporte"','secondary')}</div>`:'';
  return `${h.head('📦','Agente de Almacén','Verificación WMS → picking por fuente → packing → carga lista para Transporte.')}
  ${panelVerificacionWms(rec,h,n)}
  ${resumenVentanasInternas(rec,h)}
  ${inventarioWms(rec,h,n)}
  <div class="card rc-strip"><span><b>Pedido:</b> ${rec.cifras.pedido} cajas</span><span><b>Picking:</b> ${w.cajas_recogidas||0}</span><span><b>Packing:</b> ${w.cajas_embaladas||0}</span><span><b>Listo para Transporte:</b> ${lista?lista.cajas:0}</span><span>${h.button('Ver pedido',`data-doc="pedido" data-id="${h.esc(rec.pedido.id_pedido)}"`,'outline')}</span></div>
  <section class="card rc-bloque"><h2>1. Picking — recoger por lote o producción liberada</h2>${picking}</section>
  <section class="card rc-bloque"><h2>2. Packing — confirmar cantidades embaladas</h2>${packing}</section>
  ${listo}${aviso}${documentoWms(rec,h)}${produccionCalidad(rec,h,n)}${bitacoraArea(rec,h,'WMS')}`;
}

// Producción asignada al pedido: solo cuenta para preparar y despachar cuando Calidad (QM) la libera, y nunca antes de su fecha.
function produccionCalidad(rec,h,n){
  if(!rec.produccion?.length)return '';
  const pendientes=rec.produccion.filter(p=>p.estado!=='LIBERADA');
  const fechas=pendientes.map(p=>p.fecha_disponibilidad).sort(),desde=fechas[0],hasta=fechas.at(-1);
  return `<section class="card rc-bloque"><h2>Producción asignada · liberación de Calidad</h2><div class="table-wrap"><table class="data-table"><thead><tr><th>Producto</th><th>Cajas</th><th>Disponible desde</th><th>Estado</th></tr></thead><tbody>
  ${rec.produccion.map(p=>`<tr><td>${h.esc(nom(n,p.id_producto))}</td><td>${p.cajas}</td><td>${h.day(p.fecha_disponibilidad)}</td><td>${p.estado==='LIBERADA'?h.badge('Liberada por Calidad','success'):h.badge('Pendiente de Calidad','warn')}</td></tr>`).join('')}</tbody></table></div>
  ${pendientes.length?`<div class="rc-acciones"><label class="field">Fecha de liberación <input class="rc-num" style="width:150px" type="date" data-calidad-fecha value="${h.esc(hasta<rec.hoy?rec.hoy:hasta)}" min="${h.esc(desde<rec.hoy?rec.hoy:desde)}" aria-label="Fecha de liberación de Calidad"/></label>${h.button('Registrar liberación de Calidad','data-rec="liberar_calidad"','secondary')}</div>`:''}
  <small class="rc-nota">Calidad (QM) es quien libera la producción. Sin liberación esas cajas no cuentan para preparar ni se pueden despachar, y no salen antes de su fecha de disponibilidad.</small></section>`;
}

// ---------- Agente de Transporte ----------
export function vistaTransporte(rec,h,n){
  const c=rec.carga_pendiente,hoy=rec.hoy,d=rec.documentacion||{},w=rec.wms||{};
  let cDesp=0;const fechaPendiente=(rec.promesa_vigente?.partes||[]).find(p=>{cDesp+=p.cajas;return rec.cifras.despachado<cDesp;})?.fecha;
  const vCliente=(rec.ventanas_recepcion||[]).find(v=>v.fecha_entrega===fechaPendiente)||null;
  const ventanaConfirmada=vCliente?.ventana||null;
  const horarioSolicitado=(rec.solicitudes_horario||[]).some(s=>s.fecha_entrega===fechaPendiente);
  const recepcionDe=gid=>(rec.recepciones||[]).filter(r=>r.id_guia===gid);
  const encabezado=`<div class="card rc-strip"><span><b>Despachado:</b> ${rec.cifras.despachado} cajas</span><span><b>Recibido:</b> ${rec.cifras.entregado}</span><span><b>Promesa vigente:</b> v${rec.promesa_vigente.version} (${rec.promesa_vigente.partes.map(p=>`${p.cajas} el ${h.day(p.fecha)}`).join(' · ')})</span></div>`;
  const tablaC=c?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Producto</th><th>Cajas listas</th></tr></thead><tbody>${c.lineas.map(l=>`<tr><td>${h.esc(nom(n,l.id_producto))}</td><td>${l.cajas}</td></tr>`).join('')}</tbody></table></div>`:'';
  const formVehiculo=`<div class="rc-form"><label class="field">Vehículo <select data-veh>${rec.flota.map(v=>`<option value="${h.esc(v.id)}" ${v.id===c?.vehiculo_sugerido?'selected':''}>${h.esc(v.tipo)} · ${v.capacidad_kg.toLocaleString('es-PE')} kg / ${v.capacidad_m3} m³ · ${v.refrigerado?'Refrigerado':'Seco'}${v.id===c?.vehiculo_sugerido?' (sugerido)':''}</option>`).join('')}</select></label>`;
  const planForm=w.activo?
    `${formVehiculo}<div class="rc-ventana-dato"><b>Fecha de entrega:</b> ${h.day(fechaPendiente)}<br/><b>Recepción del cliente:</b>
    ${ventanaConfirmada?h.badge(ventanaConfirmada,'success'):h.badge('Pendiente de confirmación','warn')}</div></div>
    ${!ventanaConfirmada?`<div class="notice warn">No hay horario confirmado para esta entrega. ${horarioSolicitado?
      'La solicitud ya fue enviada a Comercial.': 'Comercial debe consultar la disponibilidad del cliente antes de planificar.'}</div>
      <div class="rc-acciones">${horarioSolicitado?'':h.button('Solicitar horario a Comercial',`data-rec="solicitar_horario" data-fecha-entrega="${h.esc(fechaPendiente)}"`,'secondary')}
      ${h.button('Abrir atención comercial','data-modo="cliente"','outline')}</div>`:''}`:
    `${formVehiculo}<label class="field">Horario operativo tentativo <select data-ventana><option value="">Sin seleccionar</option>${rec.ventanas.map(v=>`<option>${h.esc(v)}</option>`).join('')}</select></label>
    <label class="field">Fecha prevista del despacho <input class="rc-num" style="width:155px" type="date" data-despacho-fecha min="${h.esc(hoy)}" aria-label="Fecha de traslado"/></label></div>
    <p class="rc-nota">Horario operativo referencial: no representa una ventana de recepción confirmada por el cliente. Para operaciones nuevas, utiliza el recorrido con picking y packing.</p>`;
  let acciones='';
  if(c){
    if(w.activo){
      if(!d.borrador||d.guia)acciones='<div class="notice warn">Almacén debe crear primero un borrador para esta carga.</div>';
      else if(!d.plan)acciones=planForm+`<div class="rc-acciones">${h.button('Confirmar planificación',`data-rec="tms_planificar" ${ventanaConfirmada?'':'disabled'}`,'primary')}</div>`;
      else if(!d.emision)acciones=`<div class="notice">✓ Plan confirmado: ${h.esc(d.plan.transporte.vehiculo_tipo)} · ${h.esc(d.plan.transporte.conductor)} · ${h.day(d.plan.fecha)}. <b>Esperando emisión de la guía desde Almacén.</b></div>`;
      else if(!d.guia)acciones=`<div class="notice">✓ Guía ${h.esc(d.emision.numero)} emitida en Almacén. ${h.button('Ver guía',`data-doc="guia" data-id="${h.esc(d.emision.id_evento)}"`,'outline')}</div><div class="rc-acciones">${h.button('Confirmar salida con guía emitida','data-rec="despachar"','primary')}</div>`;
      else acciones='<div class="notice">Salida registrada. Consulte las guías y la entrega.</div>';
    }else acciones=planForm+`<div class="rc-acciones">${h.button('Aceptar carga y despachar','data-rec="despachar"','primary')}</div><small class="rc-nota">Pedido registrado con el procedimiento anterior. Para futuras operaciones, utiliza picking y packing por lote.</small>`;
  }else acciones='<div class="card empty">No hay carga pendiente. Almacén debe completar picking y packing para el siguiente despacho.</div>';
  const viajes=rec.guias.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Guía</th><th>Cajas</th><th>Fecha de salida</th><th>Vehículo / conductor</th><th>Seguimiento</th><th>Documento</th><th>Recepción POD</th></tr></thead><tbody>${rec.guias.map(g=>{
    const t=g.transporte||{},r=recepcionDe(g.id).at(-1),k=r?.constancia;
    const pod=g.estado==='ENTREGADA'?h.esc(k?`Recibió ${k.recibido_por} · ${k.hora}`:'Recepción registrada')
      :`<div class="rc-pod"><input class="rc-num" style="width:145px" data-pod-nombre="${h.esc(g.id)}" placeholder="Quién recibió" maxlength="80"/><input class="rc-num" style="width:90px" type="time" data-pod-hora="${h.esc(g.id)}" value="10:00"/>${h.button('Confirmar entrega',`data-rec="recepcion" data-guia="${h.esc(g.id)}"`,'primary')}</div>`;
    return `<tr><td><b>${h.esc(g.numero)}</b></td><td>${(g.lineas||[]).reduce((a,l)=>a+Number(l.cajas),0)}</td><td>${h.day(g.fecha)}</td><td>${h.esc(t.vehiculo_tipo||'—')}<br/><small>${h.esc(t.conductor||'—')}</small></td><td>${h.badge(g.estado==='ENTREGADA'?'ENTREGADA (POD)':'EN RUTA',g.estado==='ENTREGADA'?'success':'warn')}</td><td>${h.button('Ver guía',`data-doc="guia" data-id="${h.esc(g.id)}"`,'outline')}</td><td>${pod}</td></tr>`;
  }).join('')}</tbody></table></div>`:'<div class="card empty">No hay despachos registrados todavía.</div>';
  return `${h.head('🚚','Agente de Transporte','Planificación de reparto, vehículos, documentación y constancias de entrega.')}
    ${encabezado}
    <section class="card rc-bloque"><h2>Planificación de carga y traslado</h2>
    ${c?`<p>${c.cajas} cajas · ${Number(c.peso_kg).toLocaleString('es-PE')} kg · ${c.volumen_m3} m³ (estimados)${c.requiere_frio?' · Cadena de frío requerida':''}</p>${tablaC}`:''}
    ${acciones}
    ${resumenVentanasInternas(rec,h)}
    <p class="rc-nota">Antes de confirmar, se verifica capacidad, tipo de vehículo, horario acordado y documentación de despacho.</p></section>
    <section class="card rc-bloque"><h2>Asignación de vehículo y ruta</h2>
      ${d.plan?`<div class="rc-grid2">
      <div class="card rc-bloque"><b>Ruta y horario</b><p>${h.esc(d.plan.transporte.ruta?.origen||'Almacén')} → ${h.esc(d.plan.transporte.ruta?.destino||'Destino del pedido')}</p><p><b>Fecha de entrega:</b> ${h.day(d.plan.fecha)}<br/><b>Horario de recepción confirmado:</b> ${h.esc(d.plan.transporte.ventana_recepcion||d.plan.transporte.ventana)}
      <br/><b>Salida estimada:</b> ${h.esc(d.plan.transporte.hora_salida_estimada||'Por definir')}
      <br/><b>Llegada estimada:</b> ${h.esc(d.plan.transporte.hora_llegada_estimada||'Por definir')}
      <br/><small>Ruta: ${Number(d.plan.transporte.ruta?.distancia_km||0)} km, ${Number(d.plan.transporte.ruta?.tiempo_min||0)} min estimados</small></p></div>
      <div class="card rc-bloque"><b>Vehículo y conductor asignados</b><p>${h.esc(d.plan.transporte.vehiculo)} · ${h.esc(d.plan.transporte.vehiculo_tipo)}<br/>${h.esc(d.plan.transporte.conductor)}<br/>${Number(d.plan.transporte.peso_kg).toLocaleString('es-PE')} kg · ${d.plan.transporte.volumen_m3} m³</p></div></div>`:'<p class="rc-nota">Cuando el TMS confirma la planificación, aquí aparece la ruta y asignación de vehículo.</p>'}
      <details><summary>Consultar capacidades de la flota</summary>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>Vehículo</th><th>Tipo</th><th>Capacidad (kg)</th><th>Capacidad (m³)</th><th>Conservación</th><th>Conductor</th></tr></thead><tbody>
      ${(rec.flota||[]).map(v=>`<tr><td>${h.esc(v.id)}</td><td>${h.esc(v.tipo)}</td><td>${Number(v.capacidad_kg).toLocaleString('es-PE')}</td><td>${v.capacidad_m3}</td><td>${v.refrigerado?'Refrigerado':'Seco'}</td><td>${h.esc(v.conductor)}</td></tr>`).join('')}
      </tbody></table></div></details>
    </section>
    <section class="card rc-bloque"><h2>📑 Guía y seguimiento del traslado</h2>
      ${d.borrador?`<p>Borrador de carga: ${d.borrador.carga.cajas} cajas · ${d.plan?'Plan TMS confirmado':'Pendiente de planificación'}.</p>`:''}
      ${d.emision?`<p>Guía ${h.esc(d.emision.numero)} emitida por Almacén; seguimiento logístico: <b>${h.esc(d.estado)}</b>. Se conserva el documento emitido; el POD registra la recepción por separado.</p>`:''}
      ${viajes}
    </section>
    ${bitacoraArea(rec,h,'TMS')}
    <small class="rc-nota">Simulación académica. La guía presentada no tiene validez tributaria y el seguimiento utiliza tiempos estimados.</small>`;
}

// ---------- Agente de Mantenimiento ----------
export function vistaMantenimiento(datos,rec,h,n){
  const e=datos?.escenario_pc3,m=e?.mantenimiento?.[0];
  if(!e)return `${h.head('🛠','Agente de Mantenimiento','Impacto de paradas en la producción.')}<div class="notice">El seguimiento de esta parada se muestra en el modo «Prueba».</div>`;
  const max=Math.max(e.capacidad_nominal,e.capacidad_ajustada,e.demanda_linea);
  const barra=(t,v,c)=>`<div class="rc-barra"><span>${h.esc(t)}</span><div><i class="${c}" style="width:${Math.round(v/max*100)}%"></i></div><b>${Number(v).toLocaleString('es-PE')} cajas</b></div>`;
  const prod=rec?.produccion?.[0];
  return `${h.head('🛠','Agente de Mantenimiento','Impacto de paradas en la producción.')}
  <div class="card rc-strip"><span><b>Equipo:</b> Cerradora de línea (${h.esc(m?.id_evento||'VEN-CIE-001')})</span><span><b>Parada:</b> ${h.esc(m?.duracion_horas||2)} horas el ${h.day(e.fecha_corte)}</span><span><b>Estado:</b> ${h.badge('Programada','warn')}</span></div>
  <div class="rc-grid2"><section class="card rc-bloque"><h2>Impacto en la capacidad</h2>${barra('Capacidad normal',e.capacidad_nominal,'azul')}${barra('Capacidad con parada',e.capacidad_ajustada,'celeste')}${barra('Carga prevista',e.demanda_linea,'ambar')}
  <div class="notice warn">Brecha de toda la línea: <strong>${e.brecha_linea} cajas</strong> (escala distinta de las 20 cajas faltantes del pedido).</div></section>
  <section class="card rc-bloque"><h2>Efecto en el pedido</h2><p>${prod?`Las <strong>${prod.cajas} cajas</strong> de ${h.esc(nom(n,prod.id_producto))} quedan disponibles el <strong>${h.day(prod.fecha_disponibilidad)}</strong> por la orden <strong>${h.esc(e.referencia_produccion)}</strong>.`:`La orden <strong>${h.esc(e.referencia_produccion)}</strong> ya no tiene cajas pendientes para este pedido.`}</p>
  <div class="rc-regla"><b>Decide solo:</b> informar el impacto de una parada. <b>Escala a:</b> Jefatura de Planta para reprogramar o priorizar.</div>
  <small class="rc-nota">El agente informa, no reprograma. Todo cambio queda en bitácora.</small></section></div>`;
}

// ---------- Agente de Finanzas ----------
export function vistaFinanzas(rec,h,n){
  const pendiente=rec.lineas.map(l=>({...l,por_facturar:l.entregado-l.facturado})).filter(l=>l.por_facturar>0);
  const monto=pendiente.reduce((t,l)=>t+l.por_facturar*l.precio_unitario*(1-l.descuento_pct/100),0);
  const c=rec.conciliacion;
  const [ct,cc]=ESTADO_CONC[c?.estado]||['Sin conciliar','neutral'];
  return `${h.head('🏦','Agente de Finanzas','Facturación, cuentas por cobrar y conciliación.')}
  <div class="card rc-strip"><span><b>Total del pedido:</b> ${h.money(rec.pedido.total)} (con IGV)</span><span><b>Pago:</b> ${h.esc(rec.pedido.forma_pago)}</span><span><b>Saldo por cobrar:</b> ${h.money(rec.cifras.saldo_por_cobrar)}</span><span><b>Conciliación:</b> ${h.badge(ct,cc)}</span></div>
  <div class="rc-grid2"><section class="card rc-bloque"><h2>Facturas</h2>${rec.facturas.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Factura</th><th>Fecha</th><th>Cajas</th><th>Total con IGV</th><th>Documento</th></tr></thead><tbody>${rec.facturas.map(f=>`<tr><td>${h.esc(f.numero)}</td><td>${h.day(f.fecha)}</td><td>${total(f.lineas)}</td><td>${h.money(f.total)}</td><td>${h.button('Ver documento',`data-doc="factura" data-id="${h.esc(f.id)}"`,'outline')}</td></tr>`).join('')}</tbody><tfoot><tr><td colspan="3"><b>Total facturado</b></td><td><b>${h.money(rec.facturas.reduce((t,f)=>t+f.total,0))}</b></td><td></td></tr></tfoot></table></div>`:'<div class="card empty">Aún no hay facturas.</div>'}
  <p class="rc-nota">${pendiente.length?`Entregado sin facturar: ${total(pendiente.map(l=>({cajas:l.por_facturar})))} cajas (≈ ${h.money(monto*1.18)} con IGV).`:'No hay cajas entregadas pendientes de facturar.'}</p>
  <div class="rc-acciones">${h.button('Facturar lo entregado',`data-rec="facturar" ${pendiente.length?'':'disabled'}`,'primary')}${h.button('Conciliar','data-rec="conciliar"','secondary')}</div></section>
  <section class="card rc-bloque"><h2>Cuentas por cobrar</h2>${rec.cuentas_por_cobrar.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Monto</th><th>Vence</th><th>Saldo</th><th>Estado</th><th>Cobro</th></tr></thead><tbody>${rec.cuentas_por_cobrar.map(x=>`<tr><td>${h.money(x.monto)}</td><td>${h.day(x.vencimiento)}</td><td>${h.money(x.saldo)}</td><td>${h.badge(x.estado==='COBRADA'?'Cobrada':x.estado==='PARCIAL'?'Parcial':'Pendiente',x.estado==='COBRADA'?'success':'warn')}</td><td>${x.saldo>0?`<input class="rc-num" type="number" min="0.01" max="${x.saldo}" step="0.01" data-cobro="${h.esc(x.id)}" value="${x.saldo}" aria-label="Monto a cobrar"/> ${h.button('Cobrar',`data-rec="cobrar" data-cxc="${h.esc(x.id)}"`,'primary')}`:'—'}</td></tr>`).join('')}</tbody></table></div>`:'<div class="card empty">Las cuentas por cobrar nacen al emitir cada factura.</div>'}
  <small class="rc-nota">Cobros simulados: no se mueve dinero real. En un pedido a crédito, lo cobrado libera la deuda vigente del cliente.</small></section></div>
  ${c?conciliacionTabla(c,h,n):''}
  <div class="rc-regla"><b>Decide solo:</b> facturar lo entregado si todo concilia. <b>Escala a:</b> Finanzas ante discrepancias entre pedido, guía y factura.</div>`;
}

function conciliacionTabla(c,h,n){
  const [t,cl]=ESTADO_CONC[c.estado]||[c.estado,'neutral'];
  return `<section class="card rc-bloque"><h2>Conciliación pedido – guía – factura ${h.badge(t,cl)}</h2>${c.lineas?.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Producto</th><th>Pedido</th><th>Guía</th><th>Factura</th><th>Resultado</th></tr></thead><tbody>${c.lineas.map(l=>{const [rt,rc]=RESULTADO[l.resultado]||[l.resultado,'neutral'];return `<tr><td>${h.esc(nom(n,l.id_producto))}</td><td>${l.pedido}</td><td>${l.guia}</td><td>${l.facturado}</td><td>${h.badge(rt,rc)}${l.motivo?` <small>${h.esc(MOTIVO[l.motivo]||l.motivo)}</small>`:''}${l.resultado==='VARIACION_AUTORIZADA'?` <small>${l.pendiente_autorizado} cajas pendientes autorizadas</small>`:''}</td></tr>`;}).join('')}</tbody></table></div>`:''}
  ${(c.discrepancias||[]).filter(d=>!d.id_producto).map(d=>`<div class="notice error">${h.esc(MOTIVO[d.motivo]||d.motivo)}${d.diferencia!==undefined?`: diferencia ${h.money(d.diferencia)}`:''}</div>`).join('')}
  ${c.requiere_persona?'<div class="notice error">Requiere la decisión de una persona de Finanzas. El agente no corrige ni oculta la diferencia.</div>':''}</section>`;
}

// ---------- Evidencia ----------
export function vistaEvidencia(rec,h,n){
  const c=rec.conciliacion,[ct,cc]=ESTADO_CONC[c?.estado]||['Sin conciliar','neutral'];
  const fill=rec.otif.original.fill_rate_primera_pct;
  const hora=x=>x?new Date(x).toLocaleTimeString('es-PE',{hour:'2-digit',minute:'2-digit',second:'2-digit',timeZone:'America/Lima'}):'';
  return `${h.head('🗂','Evidencia y control del pedido','Qué pasó, quién lo aprobó y cómo cuadran los documentos.')}
  <div class="rc-kpis"><div class="card rc-kpi"><small>Cumplimiento de la primera entrega</small><strong>${fill}%</strong></div>${[['OTIF original',rec.otif.original],['OTIF renegociado',rec.otif.renegociada]].map(([t,o])=>`<div class="card rc-kpi">${otifCaja(t,o,h)}</div>`).join('')}<div class="card rc-kpi"><small>Conciliación</small>${h.badge(ct,cc)}</div></div>
  <div class="rc-grid2"><section class="card rc-bloque"><h2>Promesas de entrega</h2><div class="table-wrap"><table class="data-table"><thead><tr><th>Versión</th><th>Tipo</th><th>Entregas prometidas</th><th>Estado</th></tr></thead><tbody>
  <tr><td>v${rec.promesa_original.version}</td><td>Original</td><td>${rec.promesa_original.partes.map(p=>`${p.cajas} el ${h.day(p.fecha)}`).join(' · ')}</td><td>${h.badge(rec.promesa_vigente.version===1?'Vigente':'Congelada',rec.promesa_vigente.version===1?'success':'neutral')}</td></tr>
  ${rec.promesa_vigente.version>1?`<tr><td>v${rec.promesa_vigente.version}</td><td>Renegociada</td><td>${rec.promesa_vigente.partes.map(p=>`${p.cajas} el ${h.day(p.fecha)}`).join(' · ')}</td><td>${h.badge('Vigente','success')}</td></tr>`:''}</tbody></table></div><small class="rc-nota">La promesa original no se edita: un cambio crea una versión nueva y el OTIF se mide contra las dos.</small>
  <h2 style="margin-top:16px">Facturación</h2>${rec.facturas.length?`<div class="table-wrap"><table class="data-table"><tbody>${rec.facturas.map(f=>`<tr><td>${h.esc(f.numero)} (${total(f.lineas)} cajas)</td><td>${h.money(f.total)}</td></tr>`).join('')}<tr><td><b>Total (con IGV)</b></td><td><b>${h.money(rec.facturas.reduce((t,f)=>t+f.total,0))}</b></td></tr></tbody></table></div>`:'<div class="card empty">Sin facturas todavía.</div>'}</section>
  <section class="card rc-bloque"><h2>Bitácora de decisiones</h2>${rec.bitacora.length?`<ol class="rc-bitacora">${rec.bitacora.map(b=>`<li><time>${h.esc(hora(b.creado_en))}</time><div><strong>${h.esc(b.agente)}</strong>${b.actor&&b.actor!==b.agente?` · <small>${h.esc(b.actor)}</small>`:''}<br/>${h.esc(b.accion)}</div></li>`).join('')}</ol>`:'<div class="card empty">Todavía no hay eventos. Cada paso del recorrido queda registrado aquí y no se puede editar.</div>'}</section></div>
  ${c?conciliacionTabla(c,h,n):''}`;
}

// ---------- Jefatura Comercial: aprobación del cambio de entrega ----------
export function cambioEntregaJefatura(rec,h,n){
  const s=rec?.solicitud;
  if(!s)return '';
  const lineas=s.propuesta.lineas.map(l=>`${l.cajas} ${nom(n,l.id_producto)} el ${h.day(l.fecha)}`).join(' · ');
  const pendiente=s.estado==='PENDIENTE_JEFATURA';
  return `<h2 class="section-title">Cambios de entrega</h2><article class="card staff-card" data-cambio-entrega="${h.esc(s.id)}"><div class="staff-meta"><strong>Entrega parcial del pedido</strong>${h.badge(s.estado.replaceAll('_',' '),pendiente?'warn':s.estado==='APLICADA'?'success':'neutral')}</div>
  <p>${h.esc(s.motivo)}. Nuevo reparto propuesto por el agente: <strong>${h.esc(lineas)}</strong>.<br/><small>Cliente: ${s.aceptada_cliente?'ya aceptó':'aún no responde'}. El cambio solo se aplica con la aceptación del cliente y tu aprobación.</small></p>
  ${pendiente?`<div class="staff-actions"><label class="field comment">Observación<input data-cambio-comentario maxlength="300" placeholder="Motivo / evidencia"/></label>${h.button('Aprobar',`data-rec="jefatura_aprueba" data-sol="${h.esc(s.id)}"`,'primary')}${h.button('Rechazar',`data-rec="jefatura_rechaza" data-sol="${h.esc(s.id)}"`,'danger')}</div>`:`<p><strong>Decisión:</strong> ${h.esc(s.estado.replaceAll('_',' '))}${s.comentario?' · '+h.esc(s.comentario):''}</p>`}</article>`;
}

// ---------- Documentos: guía de remisión, factura y nota de pedido (vista imprimible) ----------
// Son documentos SINTÉTICOS de demostración con el formato de los reales; no tienen validez tributaria (no son comprobantes electrónicos).
const dmy=x=>String(x).slice(0,10).split('-').reverse().join('/');
function cabeceraDoc(titulo,numero,fecha,h){
  return `<header class="rc-doc-cab"><div><strong class="rc-doc-emisor">LECHE GLORIA S.A.</strong><br/><small>Documento sintético de demostración · Lima, Perú</small></div>
  <div class="rc-doc-num"><b>${h.esc(titulo)}</b><span>${h.esc(numero)}</span>${fecha?`<small>Fecha de emisión: ${h.esc(dmy(fecha))}</small>`:''}</div></header>`;
}
function bloqueCliente(rec,h,rotulo){
  const c=rec.cliente;
  return `<section class="rc-doc-bloque"><h3>${h.esc(rotulo)}</h3><p><b>${h.esc(c?.razon_social||'Cliente del pedido')}</b><br/>RUC: ${h.esc(c?.ruc||'—')}<br/>${h.esc([c?.direccion,c?.distrito].filter(Boolean).join(', ')||'Dirección registrada en el pedido')}</p></section>`;
}
const pie=(h,texto)=>`<footer class="rc-doc-pie">${h.esc(texto)}</footer>`;
// tipo: 'guia' | 'factura' | 'pedido'. Devuelve {titulo,html} o null si no existe.
export function documento(tipo,id,rec,productos,h){
  const prod=Object.fromEntries((productos||[]).map(p=>[p.id_producto,p]));
  const nombre=i=>prod[i]?.nombre||i;
  const ref='PED-'+String(rec.pedido.id_pedido).slice(0,8).toUpperCase();
  if(tipo==='guia'){
    const emitida=rec.documentacion?.emision;
    const g=rec.guias.find(x=>x.id===id)||(emitida?.id_evento===id?{id,numero:emitida.numero,fecha:emitida.fecha,lineas:emitida.lineas,transporte:emitida.transporte,estado:'EMITIDA_SIMULADA'}:null);if(!g)return null;
    const recep=(rec.recepciones||[]).filter(r=>r.id_guia===g.id).at(-1),conformidad=recep?.constancia;
    const filas=g.lineas.map(l=>`<tr><td>${h.esc(nombre(l.id_producto))}</td><td>${h.esc(prod[l.id_producto]?.sku||'—')}</td><td class="n">${l.cajas}</td><td class="n">${prod[l.id_producto]?.unidades_caja?l.cajas*prod[l.id_producto].unidades_caja:'—'}</td></tr>`).join('');
    return {titulo:`Guía de remisión ${g.numero}`,html:`<article class="rc-doc">${cabeceraDoc('GUÍA DE REMISIÓN',g.numero,emitida?.numero===g.numero?emitida.fecha_emision:g.fecha,h)}
    <div class="rc-doc-grid">${bloqueCliente(rec,h,'Destinatario')}<section class="rc-doc-bloque"><h3>Traslado</h3><p>Motivo: Venta<br/>Pedido: ${h.esc(ref)}<br/>Fecha prevista de traslado: ${h.esc(dmy(g.fecha))}<br/>Punto de partida: Almacén Gloria (simulado)<br/>${g.transporte?`Vehículo: ${h.esc(g.transporte.vehiculo_tipo)} · ${h.esc(g.transporte.conductor)}<br/>Ruta: ${h.esc(g.transporte.ruta.origen)} → ${h.esc(g.transporte.ruta.destino)} (≈ ${g.transporte.ruta.distancia_km} km)<br/>Ventana: ${h.esc(g.transporte.ventana)}<br/>Peso y volumen estimados: ${Number(g.transporte.peso_kg).toLocaleString('es-PE')} kg · ${g.transporte.volumen_m3} m³<br/>`:'Transporte: simulado<br/>'}Estado: <b>${g.estado==='ENTREGADA'?'Entregada y recibida por el cliente':g.estado==='EMITIDA_SIMULADA'?'Emitida (simulada), aún sin despacho':'Despachada, pendiente de recepción'}</b></p></section></div>
    <table class="rc-doc-tabla"><thead><tr><th>Producto</th><th>SKU</th><th>Cajas</th><th>Unidades</th></tr></thead><tbody>${filas}</tbody><tfoot><tr><td colspan="2"><b>Total</b></td><td class="n"><b>${total(g.lineas)}</b></td><td></td></tr></tfoot></table>
    ${g.transporte?.fuentes?.length?`<section class="rc-doc-bloque"><h3>Trazabilidad de picking y packing</h3><table class="rc-doc-tabla"><thead><tr><th>Producto</th><th>Fuente</th><th>Posición demo</th><th>Cajas</th></tr></thead><tbody>
    ${g.transporte.fuentes.map(f=>`<tr><td>${h.esc(nombre(f.id_producto))}</td><td>${h.esc(f.referencia)}</td><td>${h.esc(f.ubicacion||'—')}</td><td class="n">${f.cajas}</td></tr>`).join('')}</tbody></table></section>`:''}
    ${conformidad?`<section class="rc-doc-bloque"><h3>Conformidad del cliente (constancia de entrega)</h3><p>Recibió: <b>${h.esc(conformidad.recibido_por)}</b> · Hora: <b>${h.esc(conformidad.hora)}</b> · Fecha: <b>${h.esc(dmy(recep.fecha))}</b></p></section>`:'<section class="rc-doc-bloque"><h3>Conformidad del cliente</h3><p>Pendiente de constancia de entrega.</p></section>'}
    ${pie(h,'Documento sintético académico, sin validez tributaria ni emisión ante SUNAT. La constancia POD actualiza el seguimiento logístico asociado a la guía; no modifica su contenido emitido.')}</article>`};
  }
  if(tipo==='factura'){
    const f=rec.facturas.find(x=>x.id===id);if(!f)return null;
    const cxc=rec.cuentas_por_cobrar.find(c=>c.id_factura===f.id);
    const filas=f.lineas.map(l=>`<tr><td>${h.esc(nombre(l.id_producto))}</td><td class="n">${l.cajas}</td><td class="n">${h.money(l.precio_unitario)}</td><td class="n">${l.descuento_pct?l.descuento_pct+' %':'—'}</td><td class="n">${h.money(l.subtotal)}</td></tr>`).join('');
    return {titulo:`Factura ${f.numero}`,html:`<article class="rc-doc">${cabeceraDoc('FACTURA',f.numero,f.fecha,h)}
    <div class="rc-doc-grid">${bloqueCliente(rec,h,'Cliente')}<section class="rc-doc-bloque"><h3>Condiciones</h3><p>Pedido: ${h.esc(ref)}<br/>Pago: ${h.esc(rec.pedido.forma_pago)}${cxc?`<br/>Vence: ${h.esc(dmy(cxc.vencimiento))}`:''}<br/>Guías que respaldan la entrega: ${h.esc(rec.guias.map(g=>g.numero).join(', ')||'—')}</p></section></div>
    <table class="rc-doc-tabla"><thead><tr><th>Producto</th><th>Cajas</th><th>Precio por caja</th><th>Desc.</th><th>Importe</th></tr></thead><tbody>${filas}</tbody></table>
    <table class="rc-doc-totales"><tbody><tr><td>Subtotal (sin IGV)</td><td class="n">${h.money(f.subtotal)}</td></tr><tr><td>IGV (18 %)</td><td class="n">${h.money(f.igv)}</td></tr><tr class="t"><td>Total a pagar</td><td class="n">${h.money(f.total)}</td></tr></tbody></table>
    ${pie(h,'Se factura únicamente lo entregado y recibido. Documento sintético: no es un comprobante electrónico con validez tributaria.')}</article>`};
  }
  if(tipo==='pedido'){
    const filas=rec.lineas.map(l=>`<tr><td>${h.esc(nombre(l.id_producto))}</td><td class="n">${l.pedido}</td><td class="n">${h.money(l.precio_unitario)}</td><td class="n">${l.descuento_pct?l.descuento_pct+' %':'—'}</td></tr>`).join('');
    return {titulo:`Pedido ${ref}`,html:`<article class="rc-doc">${cabeceraDoc('NOTA DE PEDIDO',ref,null,h)}
    <div class="rc-doc-grid">${bloqueCliente(rec,h,'Cliente')}<section class="rc-doc-bloque"><h3>Condiciones</h3><p>Pago: ${h.esc(rec.pedido.forma_pago)}<br/>Total con IGV: <b>${h.money(rec.pedido.total)}</b><br/>Promesa original: ${h.esc(rec.promesa_original.partes.map(p=>`${p.cajas} cajas el ${dmy(p.fecha)}`).join(' · '))}${rec.promesa_vigente.version>1?`<br/>Promesa vigente (v${rec.promesa_vigente.version}): ${h.esc(rec.promesa_vigente.partes.map(p=>`${p.cajas} el ${dmy(p.fecha)}`).join(' · '))}`:''}</p></section></div>
    <table class="rc-doc-tabla"><thead><tr><th>Producto</th><th>Cajas</th><th>Precio por caja</th><th>Desc.</th></tr></thead><tbody>${filas}</tbody><tfoot><tr><td><b>Total</b></td><td class="n"><b>${rec.cifras.pedido}</b></td><td colspan="2"></td></tr></tfoot></table>
    ${pie(h,'Pedido aprobado y confirmado. La promesa original no se edita: un cambio de entrega crea una versión nueva.')}</article>`};
  }
  return null;
}

// ---------- Vista del CLIENTE: estado simple de su pedido (sin indicadores internos, reglas ni bitácora) ----------
export function trackerCliente(rec,h){
  const c=rec.cifras,t=c.pedido;
  const fase=(hecho,total)=>hecho<=0?'pendiente':hecho>=total?'listo':'curso';
  const pasos=[
    {t:'Pedido confirmado',e:'listo',d:`${t} cajas`},
    {t:'Preparando tu pedido',e:fase(c.preparado,t),d:c.preparado>0?`${c.preparado} de ${t} cajas preparadas`:'Aún no empieza'},
    {t:'En camino',e:fase(c.despachado,t),d:c.despachado>0?`${c.despachado} de ${t} cajas en camino`:'Aún no sale'},
    {t:'Entregado',e:fase(c.entregado,t),d:c.entregado>0?`${c.entregado} de ${t} cajas recibidas`:'Pendiente de entrega'},
    {t:'Facturado',e:fase(c.facturado,t),d:c.facturado>0?`${c.facturado} de ${t} cajas facturadas`:'Se factura lo entregado'}
  ];
  const prev=rec.promesa_vigente.partes.map(p=>`${p.cajas} cajas el ${h.day(p.fecha)}`).join(' · ');
  return `<section class="card rc-estado" aria-label="Estado de tu pedido"><h2>Estado de tu pedido</h2>
  <p class="rc-prev"><b>Entregas previstas:</b> ${h.esc(prev)}</p>
  <ol class="rc-pasos-cli">${pasos.map(p=>`<li class="${p.e}"><span class="rc-punto"></span><div><strong>${h.esc(p.t)}</strong><small>${h.esc(p.d)}</small></div></li>`).join('')}</ol></section>`;
}

// ---------- Vista del PERSONAL: seguimiento interno (indicadores, responsables y reglas) ----------
export function vistaSeguimientoPersonal(rec,h,n){
  const c=rec.cliente;
  const pendientes=(rec.ventanas_recepcion||[]).filter(v=>!v.ventana);
  const solicitudes=(rec.solicitudes_horario||[]).filter(s=>pendientes.some(v=>v.fecha_entrega===s.fecha_entrega));
  const avisoHorario=solicitudes.length?`<section class="card rc-bloque">
    <h2>Solicitudes de horario desde Transporte</h2>
    <div class="notice warn">Transporte necesita conocer cuándo puede recibir el cliente las entregas del ${solicitudes.map(s=>h.day(s.fecha_entrega)).join(' y ')}.</div>
    ${h.button('Contactar al cliente por Atención Comercial','data-modo="cliente"','primary')}
    <small class="rc-nota">La respuesta del cliente se registra por fecha y regresa automáticamente a Transporte.</small>
  </section>`:'';
  return `${h.head('📋','Agente Comercial · seguimiento','Vista interna: estado del pedido, indicadores y reglas de control.')}
  ${avisoHorario}
  <div class="card rc-strip"><span><b>Cliente:</b> ${h.esc(c?.razon_social||'—')}</span><span><b>Pedido:</b> ${rec.cifras.pedido} cajas · ${h.money(rec.pedido.total)}</span><span><b>Pago:</b> ${h.esc(rec.pedido.forma_pago)}</span><span><b>Estado:</b> ${h.badge(rec.pedido.estado.replaceAll('_',' '),'neutral')}</span><span>${h.button('Ver pedido','data-doc="pedido" data-id="'+h.esc(rec.pedido.id_pedido)+'"','outline')}</span></div>
  <div class="rc-grid2">${panelSeguimiento(rec,h)}
  <section class="card rc-bloque"><h2>Promesas de entrega</h2><div class="table-wrap"><table class="data-table"><thead><tr><th>Versión</th><th>Entregas prometidas</th><th>Estado</th></tr></thead><tbody>
  <tr><td>v${rec.promesa_original.version} · original</td><td>${rec.promesa_original.partes.map(p=>`${p.cajas} el ${h.day(p.fecha)}`).join(' · ')}</td><td>${h.badge(rec.promesa_vigente.version===1?'Vigente':'Congelada',rec.promesa_vigente.version===1?'success':'neutral')}</td></tr>
  ${rec.promesa_vigente.version>1?`<tr><td>v${rec.promesa_vigente.version} · renegociada</td><td>${rec.promesa_vigente.partes.map(p=>`${p.cajas} el ${h.day(p.fecha)}`).join(' · ')}</td><td>${h.badge('Vigente','success')}</td></tr>`:''}</tbody></table></div>
  <small class="rc-nota">La promesa original no se edita. El cambio de entrega lo propone el agente y lo aprueban el cliente y Jefatura Comercial.</small>
  ${rec.solicitud?`<div class="notice ${rec.solicitud.estado==='APLICADA'?'':'warn'}" style="margin-top:12px">Cambio de entrega: <strong>${h.esc(rec.solicitud.estado.replaceAll('_',' '))}</strong>. Cliente: ${rec.solicitud.aceptada_cliente?'aceptó':'pendiente'}.</div>`:''}</section></div>`;
}
