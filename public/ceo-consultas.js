import {posicionDemo} from './seguimiento-demo.js?v=2';
// Lectura exclusiva de datos obtenidos de /api/recorrido; no ejecuta operaciones ni inventa información.
const norm=x=>String(x||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
export function areaCEO(pregunta,r){const m=norm(pregunta);if(/factur|cobro|cobrar|pago|saldo|credito|finanza|concili/.test(m))return 'ag_finanzas';if(/transport|despach|camion|conductor|ubicacion|ruta|eta|guia|entreg/.test(m))return 'ag_transporte';if(/picking|almacen|prepara|embala|lote|stock|calidad|produccion/.test(m))return 'ag_almacen';return ({Finanzas:'ag_finanzas',Transporte:'ag_transporte',Almacén:'ag_almacen',Calidad:'ag_almacen',Comercial:'ag_comercial'})[r?.orquestacion?.agente]||'ag_comercial';}
const money=x=>new Intl.NumberFormat('es-PE',{style:'currency',currency:'PEN'}).format(Number(x||0));
const qty=x=>Number(x||0);
const fmt=x=>x?String(x).slice(0,10).split('-').reverse().join('/'):'sin fecha registrada';
export function responderCEO(pregunta,r,productos=[]){
 if(!r?.pedido||!r.cifras)return 'No hay un pedido válido para consultar.';
 const m=norm(pregunta),c=r.cifras,fin=r.finanzas||{},o=r.orquestacion||{};
 const nombre=id=>productos.find(p=>p.id_producto===id)?.nombre||id;
 const fuente={produccion:'ERP / plan de producción',ag_mantenimiento:'ERP / mantenimiento',ag_finanzas:'ERP / Finanzas',ag_transporte:'TMS / guías y constancias',ag_almacen:'WMS / reservas y preparación',ag_comercial:'ERP / pedidos y promesa'}[areaCEO(pregunta,r)];
 const head='Pedido '+r.pedido.id_pedido+' · '+(r.cliente?.razon_social||'Cliente')+'\nFuente: '+fuente+' · Fecha de negocio: '+fmt(r.hoy)+(r.consultado_en?' · Consulta: '+new Date(r.consultado_en).toLocaleString('es-PE',{timeZone:'America/Lima'}):'')+'\n';
 const picking=()=>{const b=r.picking_borrador||[];const lineas=(r.lineas||[]).map(l=>nombre(l.id_producto)+': '+qty(l.preparado)+' de '+qty(l.pedido)+' cajas preparadas').join('\n');return 'Preparación confirmada: '+qty(c.preparado)+' de '+qty(c.pedido)+' cajas. '+(r.embalaje?'Embalaje registrado.':'Embalaje aún no registrado.')+'\n'+lineas+(r.picking_guia?.texto?'\nSiguiente instrucción de picking: '+r.picking_guia.texto:'')+(b.length?'\nAvance reportado: '+b.map(l=>nombre(l.id_producto)+': '+qty(l.cajas)+' cajas').join('; '):'');};
 const transporte=()=>{const g=(r.guias||[]).at(-1),t=g?.transporte||{},pos=g?posicionDemo(g):null;return 'Despachadas: '+qty(c.despachado)+'; entregadas: '+qty(c.entregado)+' de '+qty(c.pedido)+' cajas. '+(g?'Última guía: '+g.numero+' · '+g.estado+' · '+fmt(g.fecha)+'. Vehículo: '+(t.vehiculo||t.vehiculo_tipo||'no asignado')+'. '+(t.ruta?.id?'Ruta elegida: '+t.ruta.id+'. ':'')+(t.eta_actual?'ETA registrada: '+t.eta_actual+'. ':'')+(pos?'Ubicación simulada: '+pos.estado+(pos.porcentaje===null?'':' · '+pos.porcentaje+' %')+'. ':''):'Todavía no hay guía. ')+((r.recepciones||[]).length?'Hay constancia de entrega registrada.':'No hay constancia de entrega registrada.')+' No hay GPS en vivo conectado.';};
 const finanzas=()=> (r.decision_factura?'Decisión de facturación: '+r.decision_factura.estado.replaceAll('_',' ')+'. '+r.decision_factura.motivo+' '+r.decision_factura.recomendacion+'\n':'')+'Total del pedido: '+money(r.pedido.total)+'. Facturado: '+money(fin.facturado)+'. Cobrado: '+money(fin.cobrado)+'. Saldo por cobrar: '+money(c.saldo_por_cobrar)+'. Por facturar: '+money(fin.por_facturar)+'. Conciliación: '+(r.conciliacion?.estado||'pendiente')+'.\n'+((r.facturas||[]).map(f=>f.numero+': '+money(f.total)+' ('+fmt(f.fecha)+')').join('\n')||'Sin facturas registradas.')+'\n'+((r.cuentas_por_cobrar||[]).map(x=>'Cuenta '+x.id+': saldo '+money(x.saldo)+', vence '+fmt(x.vencimiento)).join('\n')||'Sin cuentas por cobrar registradas.');
 const comercial=()=> 'Estado: '+r.pedido.estado+'. Modalidad: '+r.pedido.forma_pago+'. Total: '+money(r.pedido.total)+'. Entregas acordadas: '+((r.promesa_vigente?.partes||[]).map(p=>p.cajas+' cajas el '+fmt(p.fecha)).join('; ')||'sin fechas registradas')+'. Ventana: '+(r.cliente?.ventana_desde&&r.cliente?.ventana_hasta?r.cliente.ventana_desde+'–'+r.cliente.ventana_hasta:'no registrada')+'.';
 const calidad=()=> (r.produccion||[]).length?(r.produccion||[]).map(p=>nombre(p.id_producto)+': '+p.cajas+' cajas, disponibilidad prevista '+fmt(p.fecha_disponibilidad)+', estado '+p.estado).join('\n'):'No hay producción asignada pendiente de consultar para este pedido.';
 const siguiente=()=> 'Siguiente tarea: '+(o.accion||'sin tarea registrada')+'. Responsable: '+(o.agente||'no determinado')+'. '+(o.regla||'')+' '+(o.requiere_persona?'Requiere intervención humana.':'Puede resolverse mediante reglas del sistema.');
 const bloques=[];
 if(/picking|almacen|prepara|embala|recog|lote|stock/.test(m))bloques.push(picking());
 if(/transport|despach|camion|conductor|ubicacion|ruta|eta|guia|entreg|pod/.test(m))bloques.push(transporte());
 if(/finanza|factur|pago|cobro|cobrar|saldo|anticipo|concili|deuda|vence|credito/.test(m))bloques.push(finanzas());
 if(/comercial|cotiza|promesa|fecha|horario|descuento|cliente/.test(m))bloques.push(comercial());
 if(/calidad|produccion|libera/.test(m))bloques.push(calidad());
 if(/estado|avance|agentes|como va|seguimiento|resumen|situacion/.test(m)&&!bloques.length)bloques.push(comercial(),picking(),transporte(),finanzas(),calidad(),siguiente());
 if(/inciden|bloque|alerta|excepcion|responsable|siguiente|falta|pendiente|que sigue|quien/.test(m))bloques.push(siguiente());
 if(/bitacora|evidencia|historial|eventos/.test(m))bloques.push((r.bitacora||[]).slice(-10).map(e=>(e.fecha_sim||'')+' · '+e.agente+' · '+e.accion).join('\n')||'Aún no hay eventos registrados.');
 if(!bloques.length)bloques.push(comercial(),picking(),transporte(),finanzas(),calidad(),siguiente());
 return head+bloques.join('\n\n');
}

/** Consultas generales sin modificar operaciones; identifica dominios antes de leer las fuentes. */
export function areasCEO(pregunta,seleccion=''){
 const m=norm(pregunta),a=[];
 const add=x=>{if(!a.includes(x))a.push(x);};
 if(/proveedor|compras|abastec|cuentas? por pagar|\bcxp\b|lote[s]? de pago|pago[s]? a proveedor|orden[es]* de compra|cuenta bancaria|ventana de pago|catalogo de proveedor|egreso[s]?/.test(m))add('compras');
 if(/caja|tesorer|contab|asiento|libro mayor|cierre|cartera|cuentas? por cobrar|\bcxc\b|finanzas|cobranza|facturas? vencid|liquidez|saldo bancario/.test(m))add('finanzas');
 if(/planeamiento|plan de produccion|produccion|fabricacion|capacidad|disponibilidad futura/.test(m))add('produccion');
 if(/mantenimiento|maquina|equipo|parada|gastos?/.test(m))add('mantenimiento');
 if(/jefatura|autoriza|aprobaci|excepciones|intervencion humana/.test(m))add('jefatura');
 if(/inventario|existencias|stock|calidad|lotes? (?:de|en) (?:almacen|inspeccion|cuarentena)|almacen/.test(m))add('inventario');
 if(/todos|todas|general|empresa|global|panorama|pedidos|camiones|entregas|clientes|comercial|transporte/.test(m))add('pedidos');
 if(/todas las areas|todos los agentes|resumen general|situacion (?:general|de la empresa)|panorama|estado global/.test(m))for(const x of ['pedidos','compras','finanzas','produccion','mantenimiento','jefatura','inventario'])add(x);
 // Las preguntas sobre un pedido seleccionado conservan la consulta detallada, salvo que pidan un dominio general.
 if(seleccion&&/este pedido|mi pedido|del pedido seleccionado/.test(m)&&!a.includes('compras')&&!a.includes('mantenimiento'))return [];
 if(seleccion&&!a.some(x=>['compras','finanzas','produccion','mantenimiento','jefatura'].includes(x))&&!/todos|todas|general|empresa|global|pedidos|camiones|clientes/.test(m))return [];
 return a.length?a:seleccion?[]:['pedidos'];
}
const sumar=(xs,k)=>xs.reduce((s,x)=>s+qty(x[k]),0);
const fecha=x=>String(x||'').slice(0,10);
export function responderCEOGlobal(pregunta,{areas=[],pedidos=null,compras=null,finanzas=null,datos=null,seguimientos=[],aprobaciones=null,errores=[]}={}){
 const m=norm(pregunta),bloques=[],destinos=[];
 const add=(titulo,fuente,cuerpo,area)=>{bloques.push(titulo+' · Fuente: '+fuente+'\n'+cuerpo);if(area&&!destinos.includes(area))destinos.push(area);};
 const lista=(xs,fn,max=12)=>xs.length?xs.slice(0,max).map(fn).join('\n')+(xs.length>max?'\nSe muestran '+max+' de '+xs.length+' registros.':''):'No hay registros.';
 const no='No hay datos disponibles para esta consulta; no equivale a cero.';
 const hoy=compras?.hoy||finanzas?.hoy||datos?.fecha_servidor||seguimientos[0]?.hoy;
 if(areas.includes('pedidos')){
   const xs=pedidos||[],mapa=new Map(seguimientos.map(r=>[r.pedido.id_pedido,r]));
   const detalle=lista(xs,x=>{const r=mapa.get(x.id_pedido),o=r?.orquestacion,c=r?.cifras;return x.id_pedido+' · '+x.razon_social+' · '+x.estado+' · '+money(x.total)+(c?' · Preparado '+c.preparado+'/'+c.pedido+' · Entregado '+c.entregado+'/'+c.pedido:'')+(o?' · Responsable: '+o.agente+' · '+o.accion+(o.requiere_persona?' (intervención humana)':''):'');});
   add('Comercial y recorrido de pedidos','ERP / WMS / TMS',pedidos===null?no:xs.length+' pedido(s) registrados.\n'+detalle+(xs.length>seguimientos.length?'\nSelecciona un pedido para obtener el detalle completo de sus agentes.':''),'ag_comercial');
   if(/camion|vehiculo|transport|entreg|despach|conductor|ruta|ubicacion/.test(m)){
     const gs=seguimientos.flatMap(r=>(r.guias||[]).map(g=>({g,id:r.pedido.id_pedido})));
     add('Transporte','TMS / guías',lista(gs,({g,id})=>{const p=posicionDemo(g);return g.numero+' · pedido '+id+' · '+g.estado+' · '+(g.transporte?.vehiculo||g.transporte?.vehiculo_tipo||'sin vehículo registrado')+' · '+p.estado;})+'\nUbicación simulada; no GPS real. Cobertura: '+seguimientos.length+' de '+xs.length+' pedidos.','ag_transporte');
   }
 }
 if(areas.includes('compras')){
   if(!compras)add('Compras y proveedores','ERP / compras',no,'ag_finanzas');
   else{
     const pend=compras.cxp.filter(c=>qty(c.saldo)>0),casos=compras.casos_jefatura.filter(c=>c.estado!=='RESUELTA'&&c.tipo==='PAGO_ESCALADO');
     const lotes=compras.lotes.filter(l=>l.estado==='AUTORIZADO'),nombre=id=>compras.proveedores.find(p=>p.id===id)?.razon_social||id;
     const oc=compras.ordenes;
     add('Abastecimiento y cuentas por pagar','ERP / órdenes, recepciones, facturas y pagos',compras.proveedores.length+' proveedor(es) registrados. '+oc.length+' orden(es). Saldo por pagar: '+money(sumar(pend,'saldo'))+'. '+casos.length+' caso(s) de pago en Jefatura y '+lotes.length+' lote(s) autorizados sin aplicar.\n'+lista(oc,o=>{
       const c=o.confirmacion||{},fs=compras.facturas.filter(f=>f.id_oc===o.id),deudas=pend.filter(d=>fs.some(f=>f.id===d.id_factura_prov)),pagadas=compras.cxp.filter(d=>fs.some(f=>f.id===d.id_factura_prov)&&qty(d.saldo)===0);
       const siguiente=o.estado!=='EMITIDA'?o.estado:c.requiere&&!c.confirmada?'Proveedor: confirmar orden y fecha':fs.some(f=>f.estado==='INCIDENCIA')?'Proveedor / Finanzas: corregir factura':deudas.length?deudas.some(d=>casos.some(k=>k.expediente?.items?.some(i=>i.id_cxp===d.id)))?'Jefatura: autorización':deudas.some(d=>lotes.some(l=>l.items?.some(i=>i.id_cxp===d.id)))?'Finanzas: aplicar pago bancario':'Finanzas: programar pago':qty(o.recibido)<qty(o.cantidad)?'Almacén: recepción pendiente':pagadas.length?'Pago registrado':'Proveedor: enviar factura';
       return o.numero+' · '+nombre(o.id_proveedor)+' · '+o.origen+' · recibido '+qty(o.recibido)+'/'+qty(o.cantidad)+(c.fecha_entrega?' · fecha acordada '+fmt(c.fecha_entrega):'')+' · '+siguiente;
     })+'\nProveedores: '+lista(compras.proveedores,p=>p.razon_social+' · '+(p.cuenta_verificada?'cuenta verificada':'cuenta por verificar')+' · saldo '+money(sumar(pend.filter(c=>c.id_proveedor===p.id),'saldo')))+'\nVentana de pago hasta '+fmt(compras.ventana_hasta)+'. Autorización no equivale a pago.','ag_finanzas');
   }
 }
 if(areas.includes('finanzas')){
   if(!finanzas)add('Finanzas','ERP / cartera y bancos',no,'ag_finanzas');
   else{const r=finanzas.resumen||{},e=finanzas.extractos?.[0],pr=finanzas.proyeccion;add('Finanzas','ERP / cartera neta, extractos y proyecciones','Por cobrar: '+money(r.por_cobrar)+'; vencido: '+money(r.vencido)+'. Último saldo bancario registrado: '+(e?.saldo_final!=null?money(e.saldo_final)+' (extracto '+e.referencia+')':'no registrado')+'. '+(pr?'Última proyección guardada el '+fmt(pr.fecha)+': saldo final previsto '+money(pr.resultado?.saldo_final)+'; no es efectivo real.':'No hay proyección guardada.')+'\nAsientos recientes: '+(finanzas.asientos||[]).length+'; cierres registrados: '+(finanzas.cierres||[]).length+'. Consulta Finanzas para contabilizar o actualizar datos.','ag_finanzas');}
 }
 if(areas.includes('produccion'))add('Planeamiento y producción','ERP / plan de producción',datos?lista(datos.planes||[],x=>(x.referencia_pp_pi||x.id_plan)+' · '+x.producto+' · '+x.cajas+' cajas · disponibilidad '+fmt(x.fecha_disponibilidad)+' · '+x.estado)+'\nLas fechas previstas no acreditan una liberación de Calidad.':no,'produccion');
 if(areas.includes('inventario'))add('Almacén y Calidad','WMS / lotes de inventario',datos?lista(datos.lotes||[],x=>x.id_lote+' · '+x.producto+' · '+x.cajas+' cajas físicas · '+x.calidad+' · vence '+fmt(x.fecha_vencimiento))+'\nLa existencia física no equivale a stock libre.':no,'ag_almacen');
 if(areas.includes('mantenimiento')){
   const g=finanzas?.gastos||[],ma=datos?.escenario_pc3?.mantenimiento||[];
   add('Mantenimiento','ERP / mantenimiento y solicitudes de gasto',!datos&&!finanzas?no:(datos?(ma.length?lista(ma,x=>(x.id_evento||'Evento')+' · '+x.duracion_horas+' horas'):'No hay paradas de mantenimiento registradas en esta sesión.'):'No se pudo consultar el plan de mantenimiento.')+'\n'+(finanzas?lista(g,x=>x.concepto+' · '+money(x.monto)+' · '+x.estado):'No se pudieron consultar los gastos.'),'ag_mantenimiento');
 }
 if(areas.includes('jefatura'))add('Jefatura de Finanzas','ERP / casos escalados',compras?lista(compras.casos_jefatura.filter(x=>x.estado!=='RESUELTA'),x=>x.id+' · '+x.tipo+' · '+x.motivo)+'\nLas aprobaciones son humanas; este chat no las ejecuta.':no,'finanzas');
 if(areas.includes('jefatura')){
   if(aprobaciones?.comercial)add('Jefatura Comercial','ERP / solicitudes de descuento',lista(aprobaciones.comercial.filter(x=>x.estado==='PENDIENTE_JEFATURA'),x=>x.id_solicitud+' · '+x.razon_social+' · '+x.solicitado_pct+' % · '+x.estado)+'\nDecisión humana.','jefatura');
   if(aprobaciones?.credito)add('Jefatura de Finanzas · créditos','ERP / solicitudes de crédito',lista(aprobaciones.credito.filter(x=>x.estado==='PENDIENTE_FINANZAS'),x=>x.id_solicitud+' · '+x.razon_social+' · '+x.estado)+'\nDecisión humana.','finanzas');
 }
 return {texto:'Consulta general de Gloria'+(hoy?' · Fecha de negocio: '+fmt(hoy):'')+'\n'+bloques.join('\n\n')+(errores.length?'\n\nFuentes no disponibles: '+errores.join('; '):'')+'\n\nConsulta informativa; no modifica pedidos ni autoriza operaciones.',area:destinos.length===1?destinos[0]:null};
}
