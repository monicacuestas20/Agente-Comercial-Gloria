import {destinoReloj,referenciaDemo} from './demo-controles.js?v=1';
import {entregasCliente} from './entregas-cliente.js?v=1';
import {posicionDemo,puntoDemo} from './seguimiento-demo.js?v=2';
import {agenteFinanzasCobranza,jefaturaFinanzasCierre,gastoMantenimiento,accionFin} from './fin-ui.js?v=1';
import {SECCIONES_PROVEEDOR,vistaProveedor,ordenesDelArea,recepcionCompras,agenteFinanzasCompras,jefaturaFinanzasCompras,documentoFacturaProveedor,accionCxp,rellenarSugerenciaCxp} from './cxp-ui.js?v=5';
import {vistaTransporteEF} from './transporte-ui.js?v=ef23';
const chatsTransporte=new Map();
const $ = (sel,root=document) => root.querySelector(sel);
const $$ = (sel,root=document) => [...root.querySelectorAll(sel)];
import {nombresProducto,sinPedido,panelSeguimiento,mensajeCambioEntrega,vistaAlmacen,vistaTransporte,vistaMantenimiento,vistaFinanzas,vistaEvidencia,cambioEntregaJefatura,documento,trackerCliente,vistaSeguimientoPersonal} from './recorrido-ui.js?v=ef23';
import {vistaAlmacenChat,setFiltroInventario,setBusquedaInventario,seleccionarUbicacionWMS,reiniciarInventarioWMS} from './almacen-ui.js?v=ef22';
import {produccionCalidad} from './recorrido-ui.js?v=ef23';
const chatsAlmacen=new Map();
import {vistaOrquestador,panelCEO} from './orquestador-ui.js?v=ef26';
import {responderCEO,areaCEO,areasCEO,responderCEOGlobal} from './ceo-consultas.js?v=6';
// Portal único de venta normal. Se conservan las rutas de pruebas históricas solo en backend.
const ESCENARIO=null;
const ES_CASO_PC4=ESCENARIO==='pc4';
const ES_S15=['s15-normal','s15-excepcion'].includes(ESCENARIO);
// El caso PC4 usa los mismos datos y fechas del caso PC3 (escenario del servidor) y le suma el pedido ya confirmado.
const ES_CASO_PC3=ESCENARIO==='pc3'||ES_CASO_PC4;
const PENDIENTE_MENSAJE_PC3='gloria_demo_pc3_mensaje_pendiente';
function solicitaCasoPC3(texto=''){
  const m=String(texto).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  return /\b(?:caso\s+pc\s*3|escenario\s+pc\s*3|caso\s+del\s+informe)\b/.test(m)
    && /\b(?:quiero|prepara|preparar|iniciar|inicia|simular|mostrar|probar|trabajar|activar)\b/.test(m);
}
const DEMO_SESION_KEY=ES_S15?'gloria_demo_session_'+ESCENARIO:ES_CASO_PC4?'gloria_demo_session_pc4':ES_CASO_PC3?'gloria_demo_session_pc3_informe':'gloria_demo_session_v1';
function nuevaSesionId(){
  const id=crypto.randomUUID();
  sessionStorage.setItem(DEMO_SESION_KEY,id);
  return id;
}
const sesionActual=sessionStorage.getItem(DEMO_SESION_KEY)||nuevaSesionId();
const fechaKey=id=>'gloria_fecha_sim_'+id;
const fechaReal=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const guardada=sessionStorage.getItem(fechaKey(sesionActual));
let fechaDemo=!ES_CASO_PC3&&guardada&&guardada>=fechaReal()?guardada:null;
// Vista del CLIENTE (solo el chat y lo suyo) o del PERSONAL de Gloria (agentes, jefatura, finanzas, evidencia). Es un simulador: no hay inicio de sesión.
const ROL_KEY='gloria_rol_v1';
const rolInicial=(()=>{try{const r=new URLSearchParams(location.search).get('vista')||sessionStorage.getItem(ROL_KEY);return ['personal','proveedor'].includes(r)?r:'cliente';}catch{return 'cliente';}})();
const app={sesionId:sesionActual,view:rolInicial==='personal'?'ag_orquestador':rolInicial==='proveedor'?'prov_datos':'chat',rol:rolInicial,proveedorId:null,panelCxp:null,cxpUltimo:null,clienteId:'CLI-LA-001',cotizacionId:null,conversacionId:null,mensajes:[],datos:null,staff:{finanzas:[],jefatura:[]},ultimoMotor:null,ultimoProveedor:null,diagnosticoGroq:null,busy:false,recorrido:null,recorridoError:null};
// Cuentas por pagar y proveedores (api/compras): un solo panel alimenta el portal del proveedor, el Agente de Finanzas, Almacén, Planeamiento y Mantenimiento.
const VISTAS_CXP=['ag_finanzas','ag_almacen','ag_mantenimiento','produccion','finanzas'];
const conPanelCxp=v=>String(v).startsWith('prov_')||VISTAS_CXP.includes(v);
async function cargarPanelCxp(){
  try{const d=await api('/api/compras');app.panelCxp=d.panel;app.errorCxp=null;}catch(e){app.panelCxp=null;app.errorCxp=e.message;}
  // Finanzas ampliada (sql/12) es opcional: si aún no está instalada, las cuentas por pagar siguen funcionando.
  try{const d=await api('/api/finanzas');app.panelFin=d.panel;app.errorFin=null;}catch(e){app.panelFin=null;app.errorFin=e.message;}
  render();
}
const ceo={pedidos:[],seleccion:'',mensajes:[],cargando:false,error:null};
const esc=x=>String(x??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const money=x=>new Intl.NumberFormat('es-PE',{style:'currency',currency:'PEN'}).format(Number(x||0));
const day=x=>!x?'—':new Date(String(x).slice(0,10)+'T12:00:00Z').toLocaleDateString('es-PE',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'});
const badge=(v,style='neutral')=>`<span class="badge ${style}">${esc(v)}</span>`;
const head=(icon,title,subtitle)=>`<div class="page-heading"><div class="heading-icon">${icon}</div><div><h1>${esc(title)}</h1><p>${esc(subtitle)}</p></div></div>`;
const button=(txt,attr='',variant='secondary')=>`<button type="button" class="btn ${variant}" ${attr}>${esc(txt)}</button>`;
const nombreCliente=()=>app.datos?.cliente?.cliente?.razon_social||'Seleccionar cliente';
const quote=()=>app.datos?.cotizacion;
// El resumen SOLO aparece al cerrar la negociación; una cotización borrador permanece en el chat.
function mostrarResumenFinal(q){
  if(!q)return false;
  if(q.estado==='CONFIRMADA')return true;
  const pendiente=(q.aprobaciones||[]).some(x=>['PENDIENTE_JEFATURA','OFERTADO'].includes(x.estado));
  const creditoOk=q.forma_pago!=='CREDITO'||(Number(q.linea_credito)-Number(q.deuda_vigente)>=Number(q.total));
  return !!q.direccion_confirmada && q.ventana_confirmada!==false && !!q.entrega_aceptada && !!q.entregas?.length &&
    !!q.forma_pago && q.forma_pago!=='SIN_DEFINIR' && !pendiente && creditoOk;
}
const dato=(str)=>esc(str);
let toastTimer;
// Los mensajes del servidor pueden citar códigos internos (PRD-002): se muestran con el nombre de la leche.
const sinCodigos=m=>String(m??'').replace(/PRD-\d{3}/g,id=>app.datos?.productos?.find(p=>p.id_producto===id)?.nombre||id);
function toast(mensaje,esError=false){const t=$('#toast');t.textContent=sinCodigos(mensaje);t.className='toast'+(esError?' error':'');t.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{t.hidden=true},6000);}
// Las lecturas (GET) se reintentan una vez ante un corte transitorio; las escrituras (POST) NO,
// para no duplicar mensajes, cotizaciones ni pedidos. Todas tienen un tiempo máximo de espera.
const pausaMs=ms=>new Promise(r=>setTimeout(r,ms));
async function api(url,{method='GET',body}={}){
  const headers={'Content-Type':'application/json','X-Demo-Session':app.sesionId,'X-Demo-Scenario':ES_S15?ESCENARIO:ES_CASO_PC3?'pc3':'normal'};
  if(fechaDemo&&!ES_CASO_PC3)headers['X-Demo-Date']=fechaDemo;
  const intentos=method==='GET'?2:1;
  for(let i=1;i<=intentos;i++){
    const ctl=new AbortController();const reloj=setTimeout(()=>ctl.abort(),25000);
    let error=null,reintentable=false;
    try{
      const r=await fetch(url,{method,headers,body:body?JSON.stringify(body):undefined,cache:'no-store',signal:ctl.signal});
      let data=null;try{data=await r.json()}catch{}
      if(data&&r.ok&&data.ok)return data;
      reintentable=!data?[502,503,504].includes(r.status):data.reintentable===true;
      error=new Error(data?(data.error||`Error HTTP ${r.status}`):`El servidor no respondió bien (HTTP ${r.status}). Vuelve a intentarlo en unos segundos.`);
    }catch(err){
      reintentable=true;
      error=new Error(err?.name==='AbortError'?'El servidor tardó demasiado en responder. Vuelve a intentarlo.':'No hay conexión con el servidor. Revisa tu internet y vuelve a intentarlo.');
    }finally{clearTimeout(reloj);}
    if(i<intentos&&reintentable){await pausaMs(1200);continue;}
    throw error;
  }
}
// ---- Recorrido posterior al pedido (PC4): seguimiento, agentes por área y evidencia ----
const VISTAS_REC=['ag_comercial','ag_almacen','ag_transporte','ag_mantenimiento','ag_finanzas','ag_orquestador','evidencia'];
const hUI={esc,money,day,badge,button,head,fechaLarga:iso=>fechaLarga(iso)};
const pedidoActual=()=>app.rol==='personal'&&app.pedidoOperativo?{id_pedido:app.pedidoOperativo}:app.datos?.cliente?.pedidos?.[0]||null;
// El recorrido solo se consulta donde se usa (no frena el resto de la aplicación ni exige el SQL 06 en la venta normal).
function necesitaRecorrido(){return !!pedidoActual()&&(VISTAS_REC.includes(app.view)||app.view==='jefatura'||(app.view==='chat'||app.view==='pedidos'));}
async function cargarRecorrido(){
  const p=pedidoActual();
  if(!p||!necesitaRecorrido()){app.recorrido=null;app.recorridoError=null;return;}
  try{const d=await api('/api/recorrido?id_pedido='+encodeURIComponent(p.id_pedido));app.recorrido=d.seguimiento;app.recorridoError=null;}
  catch(err){app.recorrido=null;app.recorridoError=err.message;}
}
const TITULOS_REC={ag_orquestador:['↔','Centro de orquestación','Coordinación y trazabilidad del pedido.'],ag_comercial:['📋','Agente Comercial · seguimiento','Vista interna: estado del pedido, indicadores y reglas de control.'],ag_almacen:['📦','Agente de Almacén','Preparación, despacho y control del pedido.'],ag_transporte:['🚚','Agente de Transporte','Entrega al cliente y confirmación de recepción.'],ag_mantenimiento:['🛠','Agente de Mantenimiento','Impacto de paradas en la producción.'],ag_finanzas:['🏦','Agente de Finanzas','Facturación, cuentas por cobrar y conciliación.'],evidencia:['🗂','Evidencia y control del pedido','Qué pasó, quién lo aprobó y cómo cuadran los documentos.']};
function avisoRecorrido(){
  if(app.recorridoError)return `<div class="notice error"><strong>No se pudo cargar el recorrido del pedido.</strong> ${esc(app.recorridoError)}<br/><small>Si es la primera vez, comprueba que el administrador ejecutó <code>sql/06_recorrido_postpedido.sql</code> en Supabase.</small></div>`;
  return '<div class="loader"><div class="spin"></div><p>Cargando el recorrido del pedido...</p></div>';
}
async function cargarPedidosCEO(){
  if(app.rol!=='personal'||ceo.cargando)return;
  ceo.cargando=true;ceo.error=null;
  try{const d=await api('/api/recorrido?listar=1');ceo.pedidos=d.pedidos||[];if(!ceo.pedidos.some(p=>p.id_pedido===ceo.seleccion))ceo.seleccion='';}
  catch(e){ceo.error=e.message;}finally{ceo.cargando=false;}
}
async function consultarCEO(texto){
  if(app.rol!=='personal')return;
  const m=String(texto||'').trim();if(!m)return;
  const id=ceo.seleccion,areas=areasCEO(m,id);
  ceo.mensajes.push({rol:'usuario',texto:m});render();
  try{
    if(areas.length){
      const errores=[],leer=async(url,etiqueta)=>{try{return await api(url);}catch(e){errores.push(etiqueta+': '+e.message);return null;}};
      const necesitaCompras=areas.some(x=>['compras','jefatura','mantenimiento'].includes(x)),necesitaFin=areas.some(x=>['finanzas','mantenimiento'].includes(x)),necesitaDatos=areas.some(x=>['produccion','inventario','mantenimiento'].includes(x));
      const [d,c,fin,b]=await Promise.all([areas.includes('pedidos')?leer('/api/recorrido?listar=1','Pedidos'):null,necesitaCompras?leer('/api/compras','Compras'):null,necesitaFin?leer('/api/finanzas','Finanzas'):null,necesitaDatos?leer('/api/bootstrap?cliente_id='+encodeURIComponent(app.clienteId),'Inventario/producción'):null]);
      const pedidos=d?.pedidos??null,seguimientos=[];
      for(const ped of (pedidos||[]).slice(0,12)){const r=await leer('/api/recorrido?id_pedido='+encodeURIComponent(ped.id_pedido),'Pedido '+ped.id_pedido);if(r?.seguimiento)seguimientos.push(r.seguimiento);}
      if(pedidos)ceo.pedidos=pedidos;
      const aprobaciones=areas.includes('jefatura')?{comercial:(await leer('/api/gestion?rol=jefatura','Jefatura Comercial'))?.solicitudes,credito:(await leer('/api/gestion?rol=finanzas','Créditos'))?.solicitudes}:null;
      const r=responderCEOGlobal(m,{areas,pedidos,compras:c?.panel,finanzas:fin?.panel,datos:b,seguimientos,aprobaciones,errores});
      ceo.mensajes.push({rol:'agente',...r});
    }else{
      const d=await api('/api/recorrido?id_pedido='+encodeURIComponent(id));
      ceo.mensajes.push({rol:'agente',texto:responderCEO(m,d.seguimiento,app.datos?.productos||[]),area:areaCEO(m,d.seguimiento),id_pedido:id});
    }
  }catch(e){ceo.mensajes.push({rol:'agente',texto:'No pude completar la consulta: '+e.message});}render();
}
// Bloques de cuentas por pagar que se suman a las pantallas existentes sin alterarlas.
const avisoCxp=()=>app.errorCxp?`<div class="notice warn">${esc(app.errorCxp)}</div>`:'';
const ordenesCxp=origen=>ordenesDelArea(app.panelCxp,hUI,origen)+avisoCxp();
function vistaCxpProveedor(v){
  const sel=app.proveedorId||app.panelCxp?.proveedores?.[0]?.id;
  return vistaProveedor(app.panelCxp,sel,v,hUI)+avisoCxp();
}
const extraCxp={ag_finanzas:()=>agenteFinanzasCompras(app.panelCxp,app.cxpUltimo,hUI)+avisoCxp()+agenteFinanzasCobranza(app.panelFin,app.finUltimo,hUI,app.errorFin),ag_almacen:()=>recepcionCompras(app.panelCxp,hUI)+avisoCxp(),ag_mantenimiento:()=>ordenesCxp('MANTENIMIENTO')+gastoMantenimiento(app.panelCxp,app.panelFin,app.finUltimo,hUI)};
function recorridoView(v){return recorridoBase(v)+(extraCxp[v]?.()||'');}
function recorridoBase(v){
  const n=nombresProducto(app.datos.productos),t=TITULOS_REC[v];
  if(v==='ag_orquestador')return panelCEO(ceo,hUI)+(app.recorrido?.pedido.id_pedido===ceo.seleccion&&ceo.seleccion?vistaOrquestador(app.recorrido,hUI):head('↔','Centro de orquestación','Consulta los pedidos registrados en esta sesión.'));
  if(v==='ag_mantenimiento')return vistaMantenimiento(app.datos,app.recorrido,hUI,n);
  if(!pedidoActual())return head(...t)+sinPedido(hUI);
  if(!app.recorrido)return head(...t)+avisoRecorrido();
  if(v==='ag_transporte')return vistaTransporteEF(app.recorrido,hUI,n,chatsTransporte.get(app.recorrido.pedido.id_pedido));
  if(v==='ag_almacen')return vistaAlmacenChat(app.recorrido,hUI,n,chatsAlmacen.get(app.recorrido.pedido.id_pedido),produccionCalidad);
  return {ag_orquestador:vistaOrquestador,ag_comercial:vistaSeguimientoPersonal,ag_almacen:vistaAlmacen,ag_transporte:vistaTransporte,ag_finanzas:vistaFinanzas,evidencia:vistaEvidencia}[v](app.recorrido,hUI,n);
}
const MENSAJES_REC={
  registrar_anticipo:r=>r.duplicado?'Abono ya registrado.':'Adelanto validado. Factura '+r.factura.numero+' emitida por '+money(r.factura.total)+'.',
  revisar_incidencia:()=> 'Revisión registrada. No se modificó el inventario ni la promesa de entrega.',
  finalizar_almacen:r=>r.mensaje,
  embalar:()=> 'Embalaje confirmado. Transporte puede planificar la carga.',planificar_transporte:r=>'Almacén emitió '+r.numero+'. Guía disponible para el conductor.',salida_guia:r=>'Salida registrada con '+r.numero+'.',retraso:r=>'ETA actualizada: '+r.transporte.eta_actual,
  preparar:r=>r.completo?'Pedido preparado completo.':`Preparación registrada: faltan ${r.faltante_total} cajas.${r.solicitud?' El agente propuso una entrega parcial y la escaló a Jefatura Comercial.':''}`,
  liberar_calidad:r=>r.movimientos?.length?`Inventario actualizado: ${r.movimientos.reduce((t,x)=>t+x.cajas,0)} cajas incorporadas y reservadas.`:`Calidad liberó ${r.liberadas.reduce((t,x)=>t+x.cajas,0)} cajas de producción el ${day(r.fecha)}.`,
  despachar:r=>`Despachado con la guía ${r.numero}.`,confirmar_recepcion:r=>r.bloqueado?r.mensaje:r.factura?'Entrega confirmada. Factura '+r.factura.numero+' emitida automáticamente.':r.decision?'Entrega registrada. Finanzas debe revisar y autorizar la factura.':'Entrega registrada.',
  facturar:r=>r.bloqueado?r.mensaje:r.factura?`Factura ${r.factura.numero} emitida por ${money(r.factura.total)}.`:'Entrega cubierta por el anticipo; no se emitió una factura duplicada.',conciliar:r=>`Conciliación: ${String(r.estado).replaceAll('_',' ').toLowerCase()}.`,
  registrar_cobro:r=>r.bloqueado?r.mensaje:r.duplicado?'Abono ya registrado.':'Cobro registrado.',responder_cambio_entrega:r=>r.estado==='RECHAZADA_CLIENTE'?'Rechazaste la nueva entrega.':r.estado==='APLICADA'?'Aceptado: ya rige la promesa renegociada.':'Aceptaste la nueva entrega; falta la aprobación de Jefatura Comercial.',
  decidir_cambio_entrega:r=>r.estado==='APLICADA'?'Aprobado: ya rige la promesa renegociada.':r.estado==='APROBADA_JEFATURA'?'Aprobado; falta la aceptación del cliente.':'Cambio de entrega rechazado.'
};
async function accionRecorrido(el){
  const p=pedidoActual();if(!p)return toast('Primero confirma un pedido.',true);
  const sol=el.dataset.sol,comentario=$('[data-cambio-comentario]')?.value||'';
  const acciones={
    registrar_anticipo:['registrar_anticipo',{monto:Number($('#anticipoMonto')?.value),referencia:$('#anticipoReferencia')?.value||''}],
    revisar_incidencia:['revisar_incidencia',{id_incidencia:el.dataset.incidencia,comentario:$(`[data-revision-incidencia="${el.dataset.incidencia}"]`)?.value||''}],
    finalizar_almacen:['finalizar_almacen',{}],
    embalar:['embalar',{conforme:$('#embalajeConforme')?.checked===true}],
    planificar_transporte:['planificar_transporte',{vehiculo:$('[data-veh]')?.value,ventana:$('[data-ventana]')?.value,fecha:$('[data-despacho-fecha]')?.value||undefined,hora_salida:$('[data-hora-salida]')?.value||undefined}],
    salida_guia:['salida_guia',{id_guia:el.dataset.guia}],
    retraso:['retraso',{id_guia:el.dataset.guia,minutos:Number($('[data-retraso]')?.value)}],
    preparar:['preparar',{}],liberar_calidad:['liberar_calidad',{fecha:$('[data-calidad-fecha]')?.value||undefined}],
    preparar_manual:['preparar',{lineas:$$('[data-prep]').map(i=>({id_producto:i.dataset.prep,cajas:Number(i.value||0)})).filter(l=>l.cajas>0)}],
    despachar:['despachar',{vehiculo:$('[data-veh]')?.value||undefined,ventana:$('[data-ventana]')?.value||undefined,fecha:$('[data-despacho-fecha]')?.value||undefined}],recepcion:['confirmar_recepcion',{id_guia:el.dataset.guia,recibido_por:$(`[data-pod-nombre="${el.dataset.guia}"]`)?.value||'',hora:$(`[data-pod-hora="${el.dataset.guia}"]`)?.value||''}],facturar:['facturar',{autoriza:app.rol==='personal'&&app.view==='ag_finanzas'&&app.recorrido?.decision_factura?.estado==='PUEDE_FACTURARSE'}],conciliar:['conciliar',{}],
    proyectar_cobro:['proyectar_cobro',{id_cxc:el.dataset.cxc,fecha:$(`[data-proyeccion="${el.dataset.cxc}"]`)?.value}],
    cobrar:['registrar_cobro',{id_cxc:el.dataset.cxc,monto:Number($(`[data-cobro="${el.dataset.cxc}"]`)?.value),referencia:$(`[data-cobro-ref="${el.dataset.cxc}"]`)?.value||'',fecha:$(`[data-cobro-fecha="${el.dataset.cxc}"]`)?.value||undefined}],
    cliente_acepta:['responder_cambio_entrega',{id_solicitud:sol,aceptar:true}],cliente_rechaza:['responder_cambio_entrega',{id_solicitud:sol,aceptar:false}],
    jefatura_aprueba:['decidir_cambio_entrega',{id_solicitud:sol,decision:'APROBAR',comentario}],jefatura_rechaza:['decidir_cambio_entrega',{id_solicitud:sol,decision:'RECHAZAR',comentario}]
  };
  const par=acciones[el.dataset.rec];if(!par)return;
  const [accion,extra]=par;
  const d=await api('/api/recorrido',{method:'POST',body:{accion,id_pedido:p.id_pedido,...extra}});
  app.recorrido=d.seguimiento;app.recorridoError=null;
  toast((MENSAJES_REC[accion]||(()=>'Operación registrada.'))(d.resultado),!!d.resultado.bloqueado);
  await cargar({silencioso:true,recorridoListo:true});
}
async function iniciarCasoS15(){
  const d=await api('/api/recorrido',{method:'POST',body:{accion:'iniciar_caso_s15'}});
  app.recorrido=d.seguimiento;app.cotizacionId=d.resultado.id_cotizacion;
  app.rol='personal';app.view='ag_transporte';
  toast(d.resultado.ya_iniciado?'Caso S15 existente recuperado.':'Caso S15 listo: pedido y guía despachada, falta la recepción.');
  await cargar({silencioso:true,recorridoListo:true});
}
async function iniciarCasoPC4(){
  const d=await api('/api/recorrido',{method:'POST',body:{accion:'iniciar_caso_pc4'}});
  app.recorrido=d.seguimiento;app.view=vistaInicial();
  toast(d.resultado.ya_iniciado?'El caso PC4 ya estaba iniciado.':'Caso PC4 listo: pedido confirmado de 360 cajas, prometido completo.');
  await cargar({silencioso:true});
}
async function cargar({silencioso=false,recorridoListo=false}={}){
  try{
    const qs=new URLSearchParams({cliente_id:app.clienteId});if(app.cotizacionId)qs.set('cotizacion_id',app.cotizacionId);
    const d=await api('/api/bootstrap?'+qs);
    app.datos=d;
    if(!app.conversacionId && d.cliente?.ultima_conversacion){
      app.conversacionId=d.cliente.ultima_conversacion.id_conversacion;
      app.mensajes=d.cliente.ultima_conversacion.mensajes||[];
    }
    if(!app.cotizacionId && d.cotizacion?.id_cotizacion)app.cotizacionId=d.cotizacion.id_cotizacion;
    if(!d.cliente && d.clientes.length)app.clienteId=d.clientes[0].id_cliente;
    if(!recorridoListo)await cargarRecorrido();
    if(app.view==='ag_orquestador'){await cargarPedidosCEO();if(ceo.seleccion&&app.recorrido?.pedido.id_pedido!==ceo.seleccion){app.pedidoOperativo=ceo.seleccion;await cargarRecorrido();}}
    if(conPanelCxp(app.view))await cargarPanelCxp();
    render();
  }catch(err){
    if(silencioso)toast(err.message,true);
    else $('#workspace').innerHTML=head('⚠️','Configuración pendiente','Conecta Supabase y ejecuta el SQL del proyecto nuevo.')+`<div class="notice warn"><strong>${esc(err.message)}</strong><p>Revisa el archivo <code>README.md</code>, configura <code>DATABASE_URL</code> en Vercel y ejecuta <code>01_esquema.sql</code> y <code>02_datos_demo.sql</code> en Supabase.</p></div>`;
  }
}
const VISTAS_CLIENTE=['chat','productos','cotizaciones','pedidos'];
const vistaInicial=()=>app.rol==='personal'?'ag_orquestador':app.rol==='proveedor'?'prov_datos':'chat';
const permitida=v=>app.rol==='personal'?v!=='chat'&&!String(v).startsWith('prov_'):app.rol==='proveedor'?String(v).startsWith('prov_'):VISTAS_CLIENTE.includes(v);
function aplicarRol(){
  document.body.classList.toggle('modo-personal',app.rol==='personal');
  document.body.classList.toggle('modo-cliente',app.rol==='cliente');
  document.body.classList.toggle('modo-proveedor',app.rol==='proveedor');
  $$('[data-modo]').forEach(b=>b.classList.toggle('selected',b.dataset.modo===app.rol));
}
function setRol(rol){
  app.rol=['personal','proveedor'].includes(rol)?rol:'cliente';app.pedidoOperativo=null;
  try{sessionStorage.setItem(ROL_KEY,app.rol);}catch{}
  elegirVista(vistaInicial());
}
async function elegirVista(view){
  if(view==='agentes')view='ag_orquestador';
  if(!permitida(view))view=vistaInicial();
  app.view=view;render();
  if(['finanzas','jefatura'].includes(view))cargarStaff(view);
  if(conPanelCxp(view))await cargarPanelCxp();
  if(necesitaRecorrido()){await cargarRecorrido();render();}
  if(view==='ag_orquestador'){await cargarPedidosCEO();if(ceo.seleccion){app.pedidoOperativo=ceo.seleccion;await cargarRecorrido();}render();}
}
function cambiarCliente(id){app.pedidoOperativo=null;app.clienteId=id;app.cotizacionId=null;app.conversacionId=null;app.mensajes=[];app.view=vistaInicial();cargar();}
function menu(){
  aplicarRol();
  // «Agente Comercial» (sublista) comparte vista con «Atención de Clientes»: solo esta se resalta.
  $$('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===app.view&&!(b.classList.contains('side-sub-link')&&app.view==='chat')));
  const topActual=['finanzas','jefatura','evidencia'].includes(app.view)?app.view:app.view.startsWith('ag_')?'agentes':'chat';
  $$('[data-top]').forEach(b=>b.classList.toggle('selected',b.dataset.top===topActual));
  $('#subAgentes')?.classList.toggle('abierto',app.view.startsWith('ag_')||$('#subAgentes').classList.contains('abierto'));
  const corte=ES_CASO_PC3?app.datos?.escenario_pc3?.fecha_corte:fechaDemo;
  const control=$('#demoDateControl'),entrada=$('#demoDate');if(control&&entrada){control.hidden=ES_CASO_PC3||app.rol!=='personal';entrada.min=fechaDemo||app.datos?.fecha_servidor||fechaReal();entrada.value=fechaDemo||app.datos?.fecha_servidor||fechaReal();}
  // En el caso PC3 la pantalla muestra la fecha SIMULADA (la del caso), no la real, para que todo sea coherente.
  $('#dateBadge').textContent=corte?'Simulación: '+new Intl.DateTimeFormat('es-PE',{timeZone:'UTC',weekday:'short',day:'2-digit',month:'short',year:'numeric'}).format(new Date(corte+'T12:00:00Z')):new Intl.DateTimeFormat('es-PE',{timeZone:'America/Lima',weekday:'short',day:'2-digit',month:'short',year:'numeric'}).format(new Date());
}
async function enviarTransporte(mensaje){
 const p=pedidoActual();if(!p||!app.recorrido)return;
 const chat=chatsTransporte.get(p.id_pedido)||{mensajes:[]};chatsTransporte.set(p.id_pedido,chat);
 chat.mensajes.push({rol:'conductor',texto:mensaje});render();
 try{const d=await api('/api/recorrido',{method:'POST',body:{accion:'chat_transporte',id_pedido:p.id_pedido,mensaje}});
 app.recorrido=d.seguimiento;app.recorridoError=null;chat.motor=d.resultado.motor;chat.mensajes.push({rol:'agente',texto:d.resultado.mensaje});await cargar({silencioso:true,recorridoListo:true});}
 catch(e){chat.mensajes.push({rol:'agente',texto:e.message||'No se pudo registrar la operación.'});render();}
}
async function enviarAlmacen(mensaje){
  const p=pedidoActual();if(!p||!app.recorrido||app.rol!=='personal')return;
  const m=String(mensaje||'').trim();if(!m)return;
  const chat=chatsAlmacen.get(p.id_pedido)||{mensajes:[],producto:app.recorrido.picking_guia?.producto||null,bienvenida:{rol:'agente',texto:'Buenos días, Sebastián. 🙂\nTienes un pedido de '+(app.recorrido.cliente?.razon_social||'cliente')+' por '+app.recorrido.cifras.pedido+' cajas:\n'+app.recorrido.lineas.map(l=>(app.datos.productos.find(p=>p.id_producto===l.id_producto)?.nombre||l.id_producto)+': '+l.pedido+' cajas').join('\n')+'\n'+(app.recorrido.picking_guia?.texto||'Consulta la siguiente tarea.')}};chatsAlmacen.set(p.id_pedido,chat);
  chat.mensajes.push({rol:'operario',texto:m});render();
  try{const d=await api('/api/recorrido',{method:'POST',body:{accion:'chat_almacen',id_pedido:p.id_pedido,mensaje:m,producto_contexto:chat.producto}});
    chat.producto=d.resultado.producto_contexto||null;
    chat.mensajes.push({rol:'agente',texto:d.resultado.mensaje});chat.motor=d.resultado.motor;app.recorrido=d.seguimiento;app.recorridoError=null;render();
  }catch(err){chat.mensajes.push({rol:'agente',texto:'No pude registrar la operación: '+err.message+'. Revisa el estado antes de repetir.'});render();}
}
function render(){menu();if(!app.datos)return;
  const v=app.view;
  $('#workspace').innerHTML=selectorEscenario()+(v.startsWith('prov_')?vistaCxpProveedor(v):v==='chat'?chatView():v==='clientes'?clientesView():v==='productos'?productosView():v==='cotizaciones'?cotizacionesView():v==='pedidos'?pedidosView():v==='stock'?stockView():v==='produccion'?produccionView()+ordenesCxp('PLANEAMIENTO'):v==='finanzas'?staffView(v)+jefaturaFinanzasCompras(app.panelCxp,hUI)+jefaturaFinanzasCierre(app.panelFin,hUI)+avisoCxp():v==='jefatura'?staffView(v):VISTAS_REC.includes(v)?recorridoView(v):chatView());
  if(v==='chat'||v==='ag_almacen'||v==='ag_transporte'){const box=$('.chat-messages');if(box)box.scrollTop=box.scrollHeight;}
}
function barCliente(){const c=app.datos.cliente?.cliente;return `<div class="client-bar card"><strong>Cliente:</strong><select id="selectCliente" aria-label="Seleccionar cliente">${app.datos.clientes.map(x=>`<option value="${esc(x.id_cliente)}" ${x.id_cliente===app.clienteId?'selected':''}>${esc(x.razon_social)}</option>`).join('')}</select>${c?`<div class="credit">${Number(c.linea_credito)>0?badge('✓ Crédito aprobado','success'):badge('Sin crédito aprobado','warn')}<small>Línea: ${money(c.linea_credito)} &nbsp; | &nbsp; Plazo: ${c.plazo_credito_dias||0} días</small></div>`:''}</div>`;}
function welcome(){return [{rol:'agente',texto:`¡Hola! Soy el Agente Comercial Gloria 👋\nYa tengo registrada a ${nombreCliente()}.\n¿En qué puedo ayudarte hoy?`,fecha:new Date().toISOString()}];}
function sugerenciasDelMomento(q){
  if(q?.estado==='CONFIRMADA')return [['Nueva cotización','Quiero otra cotización'],['Ver pedido','¿Cómo va mi pedido?']];
  const ultimo=[...app.mensajes].reverse().find(m=>m.rol==='agente'&&m.estado_chat);
  const estado=ultimo?.estado_chat||{};
  const espera=estado.esperando;
  if(espera==='ACLARAR_CAMBIO_PRODUCTOS')return [['Reemplazar productos','Reemplazar productos'],['Conservar los demás','Conservar los demas'],['Cancelar','Cancelar']];
  if(espera==='ACLARAR_FECHA_CANTIDAD')return [['Solo cambiar fecha','Solo fecha'],['Modificar cantidades','Modificar cantidades']];
  if(espera==='PEDIR_FECHA_EXACTA' && estado.fechas_sugeridas?.length){
    return estado.fechas_sugeridas.map(f=>[day(f),f]);
  }
  if(espera==='ELEGIR_FECHA')return [['La próxima semana','La próxima semana'],['Esta semana','Esta semana'],['Lo antes posible','Lo antes posible']];
  if(espera==='ACLARAR_SELECCION_PRODUCTOS')return [['Reemplazar selección','Reemplazar selección'],['Añadir leche','Añadir leche'],['Cancelar','Cancelar']];
  if(espera==='CONFIRMAR_PRODUCTOS_INTERPRETADOS')return [['Sí, es correcto','Sí'],['Corregir','Corregir']];
  if(espera==='ELEGIR_ACCION_MULTIPRODUCTO')return [['Reemplazar cantidades','Quiero modificar'],['Sumar esas cajas','Quiero sumar'],['Cancelar cambio','Cancelar']];
  if(espera==='SELECCIONAR_LECHES')return [['Leche UHT entera','Leche entera'],['Leche evaporada','Leche evaporada'],['Leche fresca','Leche fresca']];
  if(espera==='CANTIDAD_SELECCION'){
    const faltan=(estado.seleccion_productos?.items||[]).filter(x=>x.cantidad===null).length;
    return faltan>1?[['50 de cada una','50 cajas de cada una'],['100 de cada una','100 cajas de cada una']]:[['10 cajas','10 cajas'],['30 cajas','30 cajas'],['50 cajas','50 cajas']];
  }
  if(espera==='MODIFICAR_LINEAS')return [['Ver cotización','¿Cómo va mi cotización?'],['Añadir otra leche','¿Puedo añadir otro producto?']];
  if(espera==='PEDIR_PRODUCTO')return [['Leche UHT entera','Leche entera'],['Leche evaporada','Leche evaporada'],['Leche fresca','Leche fresca']];
  if(espera==='PEDIR_CANTIDAD')return [['10 cajas','10 cajas'],['30 cajas','30 cajas'],['50 cajas','50 cajas'],['Consultar stock','¿Cuánto stock hay?']];
  if(espera==='CONFIRMAR_TIPO_LECHE')return [['Sí, es ese','Sí'],['No, otro producto','No']];
  if(espera==='AGREGAR_PRODUCTO')return [['Leche UHT','Leche UHT'],['Leche evaporada','Leche evaporada'],['Leche fresca','Leche fresca']];
  if(espera==='ELEGIR_CAMBIO_LINEA')return [['Sumar cajas','Sumar esas cajas'],['Cambiar cantidad','Cambiar a esa cantidad']];
  if(espera==='CANTIDAD_ADICIONAL')return [['10 cajas','10 cajas'],['30 cajas','30 cajas'],['50 cajas','50 cajas']];
  if(espera==='ACEPTAR_DESCUENTO')return [['Acepto descuento','Acepto el descuento'],['Consultar Jefatura','¿Qué decidió Jefatura?'],['Seguir negociando','Quiero negociar otro descuento']];
  if(espera==='ESPERAR_JEFATURA')return [['Estado de descuento','¿Ya respondió Jefatura?'],['Revisar cotización','¿Cómo va mi cotización?']];
  if(espera==='ACEPTAR_DIRECCION_NUEVA'||espera==='CONFIRMAR_DIRECCION')return [['Confirmar dirección','Sí'],['Cambiar dirección','Quiero cambiar la dirección']];
  if(espera==='ACEPTAR_ENTREGA')return [['Aceptar entregas','Acepto la entrega'],['Quiero otra fecha','Quiero cambiar la fecha'],['Todo junto','Prefiero todo junto']];
  if(espera==='ELEGIR_PAGO')return [['Pagar a crédito','Con mi crédito aprobado'],['Pago al contado','Pagar al contado'],['Adelanto negociable','Quiero pagar con anticipo'],['Pago anticipado 100 %','Contado anticipado']];
  if(espera==='DESCUENTO_OPCIONAL'||espera==='PEDIR_DESCUENTO')return [['Sin descuento','Sin descuento'],['Solicitar 5 %','Quiero 5% de descuento'],['Solicitar 8 %','Quiero 8% de descuento']];
  if(espera==='CONFIRMAR_PEDIDO'&&mostrarResumenFinal(q))return [['Confirmar pedido','Sí'],['Cambiar algo','Quiero modificar mi cotización']];
  if(espera==='ACLARAR_FECHA')return [['Vencimiento','Fecha de vencimiento'],['Entrega','Fecha de entrega']];
  if(espera==='REDUCIR_CANTIDAD'&&q)return [['Mantener cantidad','Quiero mantener el pedido completo'],['Entrega parcial','Prefiero entrega parcial'],['Revisar Planeamiento','Consultar Planeamiento']];
  if(!q)return [['Ver tipos de leche','¿Qué leches tienes?'],['Consultar stock','¿Qué stock tienes de leche UHT?'],['Cotizar leche fresca','Quiero cotizar leche fresca']];
  if(!q.entregas?.length)return [['Añadir otra leche','¿Puedo añadir otro producto?'],['Modificar cantidades','Quiero modificar'],['Consultar disponibilidad','¿Qué stock tienes del producto?'],['Negociar entrega','Quiero acordar una fecha de entrega']];
  if(!q.entrega_aceptada)return [['Aceptar propuesta','Acepto la entrega'],['Cambiar fechas','Quiero cambiar las fechas']];
  if(q.forma_pago==='SIN_DEFINIR')return [['Con mi crédito','Quiero pagar con el crédito aprobado'],['Pago contado','Quiero pagar al contado'],['Adelanto negociable','Quiero pagar con anticipo']];
  return [['Añadir otra leche','¿Puedo añadir otro producto?'],['Consultar cotización','¿Cómo va mi cotización?'],['Solicitar descuento','Quiero solicitar descuento']];
}
function panelCasoPC3(){
  const e=app.datos?.escenario_pc3;
  if(!e)return '';
  const m=e.mantenimiento?.[0];
  const hoy=fechaLarga(e.fecha_corte),f1=fechaLarga(e.fecha_solicitada),f2=fechaLarga(e.fecha_alternativa);
  return `<details class="card" style="padding:12px 18px;margin:0 0 15px;border-left:4px solid #0c58ca;background:#f3f7ff">
    <summary style="cursor:pointer;font-weight:700">Caso PC3 · Datos del escenario (consulta opcional)</summary>
    <p style="margin:9px 0 5px">Solicitud: 180 cajas UHT, 60 de evaporada 400 g y 120 de fresca. Inventario liberado para el ${esc(f1)}: 340 de las 360 cajas. Las otras 20 son de evaporada y se prevén desde el ${esc(f2)} por OP-EVA-1711; no hay promesa de despacho.</p>
    <p style="margin:6px 0">Parada de cerradora: ${esc(m?.duracion_horas||2)} h el ${esc(hoy)} (día de la simulación). Capacidad: 19,200 → 17,600 cajas; brecha agregada: 400.</p>
    ${!quote()?'<button class="quick-btn" style="margin:8px 0 4px;font-size:15px;padding:11px 18px" data-chat-suggest="Quiero preparar el caso PC3 del informe">▶ Iniciar caso PC3 · 360 cajas</button><br>':''}
    <small>Información académica sintética. Para iniciar el caso pulsa «Iniciar caso PC3» (o escribe «Quiero preparar el caso PC3 del informe») y acepta las entregas con los botones del chat. Stock, Calidad, logística y aceptación se validan por separado.</small>
  </details>`;
}
const MESES=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
function fechaLarga(iso){const p=String(iso||'').slice(0,10).split('-').map(Number);return p.length===3&&p[1]?`${p[2]} de ${MESES[p[1]-1]}`:'';}
function selectorEscenario(){
  return `<div class="scenario-nav" aria-label="Entorno de operación"><span>Venta normal</span><span class="scenario-actions"><button class="btn outline sm" type="button" data-nueva-simulacion title="Iniciar una sesión independiente">↻ Nueva simulación</button></span></div>`;
}
// En el caso PC4 el chat va a la izquierda y el seguimiento del pedido a la derecha.
function chatView(){
  const base=chatBase();
  const estado=pedidoActual()&&app.recorrido?trackerCliente(app.recorrido,hUI):'';
  if(!estado)return base;
  return `<div class="rc-cliente">${base}${estado}</div>`;
}
function chatBase(){
  const mensajes=app.mensajes.length?app.mensajes:welcome();
  const q=quote();
  const qactions=sugerenciasDelMomento(q);
  return `${head('🤖','Atención Comercial con IA','Conversa, cotiza, negocia y gestiona pedidos.')}
  ${barCliente()}
  <section class="card chat-card" aria-label="Conversación"><div class="chat-messages" id="chatHistory">${mensajes.map(m=>`<div class="chat-row ${m.rol==='cliente'?'client':'agente'}">${m.rol==='cliente'?'':'<div class="avatar">🤖</div>'}<div class="bubble">${esc(m.texto)}<div class="msg-meta">${m.fecha?new Date(m.fecha).toLocaleTimeString('es-PE',{hour:'2-digit',minute:'2-digit',timeZone:'America/Lima'}):''}</div></div></div>`).join('')}${app.recorrido?mensajeCambioEntrega(app.recorrido,hUI,nombresProducto(app.datos.productos)):''}</div></section>
  <div class="chat-actions">${qactions.map(([label,mensaje])=>`<button class="quick-btn" data-chat-suggest="${esc(mensaje)}">${esc(label)}</button>`).join('')}</div>
  <form id="chatForm" class="composer"><textarea id="chatMessage" placeholder="Escribe tu mensaje al Agente Comercial Gloria..." aria-label="Mensaje" rows="1" maxlength="1200" required></textarea><button title="Enviar" aria-label="Enviar mensaje" type="submit" ${app.busy?'disabled':''}>➤</button></form>
  <p class="compact-note" data-solo="personal">${app.ultimoMotor==='groq'?`✓ ${app.ultimoProveedor==='deepseek'?'DeepSeek':'Groq'} respondió · Operaciones validadas por el backend`:app.ultimoMotor==='respaldo_groq'?`⚠ La IA no respondió (${esc(app.diagnosticoGroq||'causa por revisar')}). Modo guiado activo; revisa Vercel → Logs → /api/chat.`:app.ultimoMotor==='reglas_contextuales'?'✓ Consulta resuelta con reglas ERP/CRM verificadas (sin consumir cuota de IA).':app.ultimoMotor==='reglas_sin_groq'?'Modo guiado: falta configurar la clave de IA.':app.datos.con_groq?'IA configurada · Envía un mensaje para verificar la conexión':'Modo guiado: envía un mensaje para verificar la conexión.'}</p>
  ${creditoOferta()?creditoOferta():''}${mostrarResumenFinal(q)?summaryView(q):''}`;
}
function creditoOferta(){const c=app.datos.cliente?.creditos?.find(x=>x.estado==='OFERTADO');if(!c)return '';return `<section class="card panel" style="margin-top:12px"><strong>🏦 Finanzas respondió a tu solicitud</strong><p>Se ha autorizado ofrecer ${money(c.monto_ofrecido)} a ${c.plazo_ofrecido} días; la línea todavía no está activada.</p><div class="chat-actions">${button('Aceptar crédito',`data-responder-credit="${esc(c.id_solicitud)}" data-acepta="true"`,'primary')}${button('Rechazar oferta',`data-responder-credit="${esc(c.id_solicitud)}" data-acepta="false"`,'outline')}</div></section>`;}
function summaryView(q){
  const ap=q.aprobaciones?.find(x=>['PENDIENTE_JEFATURA','OFERTADO'].includes(x.estado));
  const credito=app.datos.cliente?.creditos?.find(x=>x.estado==='OFERTADO');
  const deliveries=q.entregas?.length?(app.rol==='cliente'?entregasCliente(q.entregas):q.entregas).map(e=>`${(q.items||[]).find(i=>i.id_producto===e.id_producto)?.producto_nombre||q.producto_nombre}: ${e.cajas} cajas · ${day(e.fecha)}${e.origen==='PRODUCCION'?' (producción pendiente QM)':''}`).join(' / '):'Pendiente de acordar';
  const reservadas=q.estado==='CONFIRMADA'?(q.entregas||[]).filter(e=>e.origen==='STOCK').reduce((n,e)=>n+Number(e.cajas||0),0):0;
  const pendientes=[];if(!q.direccion_confirmada)pendientes.push('confirmar dirección');if(q.ventana_confirmada===false)pendientes.push('indicar horario de recepción');if(q.forma_pago==='SIN_DEFINIR')pendientes.push('definir pago');if(!q.entrega_aceptada)pendientes.push('aceptar entregas');if(ap)pendientes.push('resolver descuento con Jefatura y cliente');
  const listo=!pendientes.length&&q.estado!=='CONFIRMADA';
  return `<section class="card summary"><div class="summary-header"><h2>▤ Resumen final ${q.estado==='CONFIRMADA'?'del pedido':'de la cotización'} · V${q.version}</h2>${badge(q.estado==='CONFIRMADA'?'CONFIRMADA':pendientes.length?'EN NEGOCIACIÓN':'LISTA PARA CONFIRMAR',q.estado==='CONFIRMADA'||!pendientes.length?'success':'warn')}</div>
  <div class="table-wrap"><table class="data-table"><thead><tr><th>Producto</th><th>Cajas</th><th>Unidades</th><th>Precio/caja sin IGV</th><th>Importe con descuento, sin IGV</th></tr></thead><tbody>${(q.items||[]).map(x=>`<tr><td>${esc(x.producto_nombre)}</td><td>${x.cantidad}</td><td>${x.unidades_caja?Number(x.cantidad)*Number(x.unidades_caja):'—'}</td><td>${money(x.precio_unitario)}</td><td>${money(x.subtotal)}</td></tr>`).join('')}</tbody></table></div>
  <div class="summary-body">
    <div class="kv"><span class="key">Cliente</span><span class="value">${esc(q.razon_social)}</span></div>
    <div class="kv"><span class="key">Producto</span><span class="value">${esc((q.items||[]).map(x=>`${x.cantidad} cajas · ${x.producto_nombre}`).join(' / ')||q.producto_nombre)}</span></div>
    <div class="kv"><span class="key">Dirección</span><span class="value">${esc((q.direccion||'')+', '+(q.distrito||''))} ${q.direccion_confirmada?'✓':'(por confirmar)'}</span></div>
    ${q.ventana_confirmada!==undefined?`<div class="kv"><span class="key">Horario de recepción</span><span class="value">${q.ventana_desde&&q.ventana_hasta?`${esc(q.ventana_desde)} a ${esc(q.ventana_hasta)} ✓`:'(por indicar)'}</span></div>`:''}
    <div class="kv"><span class="key">Cantidad</span><span class="value">${q.cantidad} cajas</span></div>
    <div class="kv"><span class="key">${q.estado==='CONFIRMADA'?'Stock reservado para este pedido':'Stock disponible ahora'}</span><span class="value">${q.estado==='CONFIRMADA'?reservadas+' cajas reservadas de lotes liberados':(q.items||[]).map(x=>`${x.producto_nombre}: ${x.disponibilidad?.disponibles??0} cajas`).join(' / ')}</span></div>
    ${q.estado==='CONFIRMADA'?`<div class="kv"><span class="key">Stock libre tras la reserva</span><span class="value">${(q.items||[]).map(x=>`${x.producto_nombre}: ${x.disponibilidad?.disponibles??0}`).join(' / ')} cajas libres para otros pedidos</span></div>`:''}
    <div class="kv"><span class="key">Descuento aplicado</span><span class="value">${q.descuento_pct}% ${ap?'(solicitud pendiente)':''}</span></div>
    <div class="kv"><span class="key">Pago</span><span class="value">${esc(q.forma_pago==='ANTICIPO'?'Adelanto '+Number(q.porcentaje_anticipo??40)+' %':q.forma_pago.replaceAll('_',' '))}</span></div>
    <div class="kv"><span class="key">Entrega</span><span class="value">${esc(deliveries)}</span></div>
    <div class="kv"><span class="key">Subtotal sin IGV</span><span class="value">${money(q.calculo?.subtotal??q.subtotal)}</span></div>
    <div class="kv"><span class="key">IGV (18%)</span><span class="value">${money(q.calculo?.igv??q.igv)}</span></div>
    <div class="kv"><span class="key">Total con IGV</span><span class="value">${money(q.total)}</span></div>
  </div>
  ${!q.direccion_confirmada?`<div class="notice" style="margin:0 20px 14px"><strong>Confirma la dirección de entrega:</strong><div class="chat-actions"><select id="direccionSeleccionada" aria-label="Dirección de entrega">${(app.datos.cliente?.direcciones||[]).map(dir=>`<option value="${esc(dir.id_direccion)}" ${dir.id_direccion===q.id_direccion?'selected':''}>${esc(dir.direccion+', '+dir.distrito)}</option>`).join('')}</select>${button('Confirmar dirección','data-confirmar-direccion','primary')}</div></div>`:''}
  ${q.direccion_confirmada&&q.ventana_confirmada===false?`<div class="notice" style="margin:0 20px 14px"><strong>${q.ventana_habitual_desde?'Confirma el horario de recepción:':'¿En qué horario pueden recibir el pedido ese día?'}</strong>${q.ventana_habitual_desde?` <small>Es el último que indicaron en esta dirección; cámbialo si ese día solo pueden en otro.</small>`:''}<div class="chat-actions"><label>Desde <input type="time" id="ventanaDesde" value="${esc(q.ventana_habitual_desde||'')}" min="06:00" max="20:00" step="900"/></label><label>Hasta <input type="time" id="ventanaHasta" value="${esc(q.ventana_habitual_hasta||'')}" min="06:00" max="20:00" step="900"/></label>${button('Confirmar horario','data-confirmar-ventana','primary')}</div></div>`:''}
  ${ap?.estado==='OFERTADO'?`<div class="notice" style="margin:0 20px 14px">Jefatura ofrece <strong>${ap.ofrecido_pct}%</strong>. ¿Aceptas el porcentaje?<div class="chat-actions">${button('Aceptar descuento',`data-responder-desc="${esc(ap.id_solicitud)}" data-acepta="true"`,'primary')}${button('Rechazar oferta',`data-responder-desc="${esc(ap.id_solicitud)}" data-acepta="false"`,'outline')}</div></div>`:''}
  ${credito?`<div class="notice" style="margin:0 20px 14px">Finanzas ofrece ${money(credito.monto_ofrecido)} a ${credito.plazo_ofrecido} días.${button('Aceptar crédito',`data-responder-credit="${esc(credito.id_solicitud)}" data-acepta="true"`,'primary')} ${button('Rechazar',`data-responder-credit="${esc(credito.id_solicitud)}" data-acepta="false"`,'outline')}</div>`:''}
  ${pendientes.length&&q.estado!=='CONFIRMADA'?`<div class="notice warn" style="margin:0 20px 14px">Antes de confirmar: ${esc(pendientes.join(' · '))}.</div>`:''}
  <div class="summary-footer">
   ${q.estado!=='CONFIRMADA'?`${button('Modificar cotización','data-fast="modificar"','outline')} ${!q.entrega_aceptada&&q.entregas?.length?button('Aceptar entregas','data-aceptar-entrega="true"','secondary'):''} ${button('Confirmar pedido','data-confirmar="true" '+(listo?'':'disabled'),'primary')}`:badge('Pedido registrado','success')}
  </div></section>`;
}
function clientesView(){const c=app.datos.cliente;return `${head('♧','Clientes','Solo empresas mayoristas y distribuidoras.')}
  <div class="toolbar">${button('+ Registrar nuevo cliente','data-fast="nuevo_cliente"','primary')} ${button('Solicitar crédito a Finanzas','data-fast="credito"','secondary')}</div>
  <div class="cards">${app.datos.clientes.map(x=>`<article class="card item-card"><div class="staff-meta"><h3>${esc(x.razon_social)}</h3>${badge(x.segmento,'neutral')}</div><p>RUC demo: ${esc(x.ruc)}<br/>Celular: ${esc(x.celular)}<br/>Correo: ${esc(x.correo)}</p><div class="smallinfo">Crédito: <strong>${money(x.linea_credito)}</strong> · ${x.plazo_credito_dias} días</div><div class="card-actions">${button('Seleccionar cliente',`data-cliente="${esc(x.id_cliente)}"`,'secondary')}</div></article>`).join('')}</div>
  ${c?`<h2 class="section-title">Datos registrados de ${esc(c.cliente.razon_social)}</h2><div class="grid2"><div class="card panel"><h2>Contactos</h2>${c.contactos.map(x=>`<p><strong>${esc(x.nombre)}</strong> · ${esc(x.cargo)}<br/>${esc(x.celular)} · ${esc(x.correo)}</p>`).join('')}</div><div class="card panel"><h2>Direcciones</h2>${c.direcciones.map(x=>`<p><strong>${esc(x.distrito)}</strong> · ${esc(x.direccion)}<br/>${esc(x.referencia)}</p>`).join('')}</div></div>`:''}
  <p class="footnote">Los RUC, correos y teléfonos precargados son datos sintéticos. Un cliente nuevo empieza sin crédito y solicita evaluación opcional.</p>`;}
function productosView(){return `${head('▣','Catálogo de productos','Solo leches Gloria · Imágenes ilustrativas del prototipo.')}<div class="cards">${app.datos.productos.map(p=>`<article class="card item-card"><img class="product-img" src="${esc(p.imagen)}" alt="Ilustración de ${esc(p.nombre)}"/><h3>${esc(p.nombre)}</h3><p>${esc(p.presentacion)} · SKU ${esc(p.sku)}</p><div class="smallinfo">Precio lista sin IGV: <strong>${money(p.precio)} / caja</strong></div><div class="card-actions">${button(quote()&&quote().estado!=='CONFIRMADA'?'Añadir a la cotización':'Cotizar producto',`data-producto-cotizar="${esc(p.id_producto)}"`,'primary')}</div></article>`).join('')}</div>`;}
function cotizacionesView(){const arr=app.datos.cliente?.cotizaciones||[];return `${head('▤','Cotizaciones','Versiones y estados de negociación del cliente seleccionado.')}${barCliente()}<div class="toolbar">${button('+ Nueva cotización','data-fast="cotizar"','primary')}</div>${arr.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Creada</th><th>Versión</th><th>Producto</th><th>Cajas</th><th>Descuento</th><th>Total</th><th>Estado</th><th></th></tr></thead><tbody>${arr.map(q=>`<tr><td>${day(q.fecha_emision)}</td><td>V${q.version}</td><td>${esc(q.producto_nombre)}</td><td>${q.cantidad}</td><td>${q.descuento_pct}%</td><td>${money(q.total)}</td><td>${badge(q.estado,q.estado==='CONFIRMADA'?'success':'warn')}</td><td>${button('Continuar',`data-abrir-cotizacion="${esc(q.id_cotizacion)}"`,'secondary')}</td></tr>`).join('')}</tbody></table></div>`:'<div class="card empty">Aún no hay cotizaciones para este cliente.</div>'}`;}
function pedidosView(){const arr=app.datos.cliente?.pedidos||[];return `${head('▧','Pedidos','Solo se crean después de aprobaciones y aceptación del cliente.')}${barCliente()}${arr.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Fecha</th><th>Pedido</th><th>Estado</th><th>Total</th><th>Forma de pago</th><th>Entregas</th></tr></thead><tbody>${arr.map(p=>`<tr><td>${day(p.creado_en)}</td><td>${esc(p.id_pedido.slice(0,8).toUpperCase())}</td><td>${badge(p.estado,p.estado==='PROGRAMADO_CONDICIONAL'?'warn':'success')}</td><td>${money(p.total)}</td><td>${esc(p.forma_pago)}</td><td>${(app.rol==='cliente'?entregasCliente(p.entregas):p.entregas).map(e=>`${esc(app.datos.productos.find(x=>x.id_producto===e.id_producto)?.nombre||'Leche')}: ${e.cajas} cajas (${day(e.fecha)})`).join(' / ')}</td></tr>`).join('')}</tbody></table></div>`:'<div class="card empty">Aún no hay pedidos confirmados.</div>'}<div class="notice" style="margin-top:14px">${app.rol==='cliente'?'Te avisaremos si cambia la disponibilidad o la fecha acordada.':'Un pedido con producción programada queda condicionado a Calidad y a la confirmación logística.'}</div>`;}
function stockView(){const l=app.datos.lotes||[];return `${head('◫','Stock y lotes','El ERP considera disponibles solo los lotes liberados por Calidad y no reservados.')}
  <div class="table-wrap"><table class="data-table"><thead><tr><th>Lote</th><th>Producto</th><th>Almacén</th><th>Cajas físicas</th><th>Calidad</th><th>Vencimiento</th></tr></thead><tbody>${l.map(x=>`<tr><td>${esc(x.id_lote)}</td><td>${esc(x.producto)}</td><td>${esc(x.almacen)}</td><td>${x.cajas}</td><td>${badge(x.calidad,x.calidad==='LIBERADO'?'success':'warn')}</td><td>${day(x.fecha_vencimiento)}</td></tr>`).join('')}</tbody></table></div><div class="notice" style="margin-top:14px">Ejemplo central: UHT tiene 250 cajas liberadas y otras 40 en inspección que <strong>NO</strong> se cuentan en la disponibilidad comercial. Las reservas de pedidos confirmados también descuentan stock.</div>`;}
function produccionView(){const l=app.datos.planes||[];return `${head('▥','Plan de producción (PP-PI)','El agente consulta esta tabla al detectar un faltante de stock.')}
  <div class="table-wrap"><table class="data-table"><thead><tr><th>Referencia PP-PI</th><th>Producto</th><th>Cajas</th><th>Producción</th><th>Disponible estimado</th><th>Estado</th></tr></thead><tbody>${l.map(x=>`<tr><td>${esc(x.referencia_pp_pi)}</td><td>${esc(x.producto)}</td><td>${x.cajas}</td><td>${day(x.fecha_produccion)}</td><td>${day(x.fecha_disponibilidad)}</td><td>${badge(x.estado,'warn')}</td></tr>`).join('')}</tbody></table></div><div class="notice warn" style="margin-top:14px">Una fecha de producción NO significa que el producto ya está liberado ni que se puede prometer una entrega. El agente ofrece alternativas tentativas y revalida al confirmar.</div>`;}
function staffView(rol){const fin=rol==='finanzas',arr=app.staff[rol];return `${head(fin?'▤':'♙',fin?'Jefatura de Finanzas':'Jefatura Comercial',fin?'Aprobaciones humanas de crédito, excepciones financieras y cierre.':'Descuentos especiales mayores al 5 % y hasta 12 %, sujetos a margen mínimo.')}
  <div class="notice">${fin?'Finanzas puede aprobar una línea, ofrecer un monto menor o rechazarla. El cliente debe aceptar antes de que se active el crédito.':'Jefatura puede aprobar el porcentaje, ofrecer uno menor o rechazarlo; el descuento nunca se aplica sin aceptación del cliente.'}</div>
  <div class="toolbar" style="margin-top:13px">${button('Actualizar solicitudes',`data-actualizar-staff="${rol}"`,'secondary')}</div>
  <h2 class="section-title">Solicitudes recibidas</h2>
  ${!arr.length?'<div class="card empty">No hay solicitudes cargadas o pendientes. Pulsa «Actualizar solicitudes» para revisar.</div>':arr.map(s=>renderSolicitud(s,rol)).join('')}
  ${rol==='jefatura'&&app.recorrido?cambioEntregaJefatura(app.recorrido,hUI,nombresProducto(app.datos.productos)):''}`;}
function renderSolicitud(s,rol){const fin=rol==='finanzas';const pending=fin?s.estado==='PENDIENTE_FINANZAS':s.estado==='PENDIENTE_JEFATURA';return `<article class="card staff-card" data-staff-card="${esc(s.id_solicitud)}"><div class="staff-meta"><strong>${esc(s.razon_social)}</strong>${badge(s.estado,pending?'warn':s.estado==='OFERTADO'||s.estado==='ACEPTADA_CLIENTE'?'success':'neutral')}</div>
  <p>${fin?`Solicitó crédito: <strong>${money(s.monto_solicitado)}</strong> · ${s.plazo_solicitado} días. Línea actual: ${money(s.linea_credito)}.`:`Descuento solicitado: <strong>${s.solicitado_pct}%</strong> · ${esc(s.producto_nombre)} · ${s.cantidad} cajas. Margen mínimo: ${s.margen_minimo}%.`}</p>
  ${pending?`<div class="staff-actions">${fin?`<label class="field">Monto a ofrecer<input data-value="monto" type="number" step="0.01" min="1" value="${s.monto_solicitado}"/></label><label class="field">Plazo días<input data-value="plazo" type="number" min="1" max="120" value="${s.plazo_solicitado}"/></label>`:`<label class="field">% a ofrecer (máx. 12)<input data-value="pct" type="number" min="0" max="12" step="0.5" value="${s.solicitado_pct}"/></label>`}<label class="field comment">Observación<input data-value="comentario" maxlength="500" placeholder="Motivo / evidencia"/></label>${button('Aprobar',`data-staff-decision="APROBAR" data-id="${esc(s.id_solicitud)}" data-rol="${rol}"`,'primary')}${button('Ofrecer otro monto / %',`data-staff-decision="CONTRAOFERTAR" data-id="${esc(s.id_solicitud)}" data-rol="${rol}"`,'secondary')}${button('Rechazar',`data-staff-decision="RECHAZAR" data-id="${esc(s.id_solicitud)}" data-rol="${rol}"`,'danger')}</div>`:`<p><strong>Decisión:</strong> ${esc(s.estado)}${s.monto_ofrecido?' · '+money(s.monto_ofrecido):''}${s.ofrecido_pct!=null?' · '+s.ofrecido_pct+'%':''}${s.comentario?' · '+esc(s.comentario):''}</p>`}</article>`;}
function modal(titulo,cuerpo,botones=''){const dlg=$('#modal');$('#modalInner').innerHTML=`<div class="modal-head"><h2>${esc(titulo)}</h2><button class="close-x" data-close aria-label="Cerrar">×</button></div><div class="modal-body">${cuerpo}</div>${botones?`<div class="modal-foot">${botones}</div>`:''}`;dlg.showModal();}
function cerrarModal(){const dlg=$('#modal');if(dlg.open)dlg.close();}
function formQuote(idProduct){const products=app.datos.productos;const anadir=!!idProduct&&quote()&&quote().estado!=='CONFIRMADA';modal(anadir?'Añadir producto a la cotización':'Nueva cotización',`<form id="modalQuoteForm" data-anadir="${anadir?'1':'0'}" class="form-grid"><label class="field wide">Producto<select name="producto">${products.map(p=>`<option value="${esc(p.id_producto)}" ${(idProduct||'PRD-001')===p.id_producto?'selected':''}>${esc(p.nombre)} · ${money(p.precio)}/caja</option>`).join('')}</select></label><label class="field wide">Cantidad de cajas<input name="cantidad" type="number" min="1" max="10000" value="300" required /></label><button type="submit" class="btn">Preparar cotización</button></form><p class="footnote">El agente verificará inventario, calidad y planes de producción.</p>`);}
function formModificacion(){const q=quote();if(!q)return toast('Primero crea una cotización.',true);if(q.items?.length>1){toast('Esta cotización tiene varias líneas. Puedes decir en el chat: cambia UHT a 20 cajas o quita leche fresca.',true);return;}modal('Modificar cotización',`<form id="modalEditQuote" class="form-grid"><label class="field wide">Producto<select name="producto">${app.datos.productos.map(p=>`<option value="${esc(p.id_producto)}" ${p.id_producto===q.id_producto?'selected':''}>${esc(p.nombre)}</option>`).join('')}</select></label><label class="field wide">Cantidad de cajas<input name="cantidad" type="number" value="${q.cantidad}" min="1" max="10000" required /></label><button type="submit" class="btn">Guardar nueva versión</button></form><p class="footnote">Cambiar producto o cantidad obliga a revisar las aprobaciones de descuentos y las entregas anteriores.</p>`);}
function formDescuento(){if(!quote())return toast('Primero prepara una cotización.',true);modal('Solicitar descuento',`<form id="modalDiscount" class="form-grid"><label class="field wide">Porcentaje solicitado<input type="number" name="pct" step="0.5" min="0" max="12" value="8" required /></label><div class="notice wide">Hasta 5 %: agente, si se cumple margen. Más de 5 % y hasta 12 %: Jefatura Comercial; puede aprobar menos de lo solicitado.</div><button class="btn" type="submit">Presentar solicitud</button></form>`);}
function formPago(){const q=quote();if(!q)return toast('Primero prepara una cotización.',true);modal('Condiciones de pago',`<p>Selecciona la modalidad de pago para ${money(q.total)}.</p><div class="chat-actions" style="padding-top:0">${button('Contado contra entrega','data-pago="CONTADO"','primary')}${button('Crédito aprobado','data-pago="CREDITO"','secondary')}<label>Adelanto (%) <input type="number" id="anticipoPct" min="1" max="100" step="1" placeholder="Ej. 25" value="${q.forma_pago==='ANTICIPO'?Number(q.porcentaje_anticipo??40):''}"></label>${button('Confirmar adelanto','data-pago="ANTICIPO"','secondary')}</div><p class="footnote">El anticipo es una política académica simulada. No registra un pago real.</p>`);}
function formEntrega(){const q=quote();if(!q)return toast('Primero prepara una cotización.',true);if(q.items?.length>1){modal('Entregas por producto',`<p>Esta cotización incluye ${q.items.length} leches. Las fechas se validan para cada tipo y lote.</p><div class=\"chat-actions\">${button('Entregas por partes','data-quick-entrega=\"DOS_PARTES\"','primary')}${button('Todo junto','data-quick-entrega=\"TODO_DESPUES\"','secondary')}</div><p class=\"footnote\">Puedes negociar fechas precisas por chat.</p>`);return;}const d=q.disponibilidad;const f=d.planes?.[0]?.fecha_disponibilidad;const dp=f?String(f).slice(0,10):'';const hoy=app.datos.fecha_servidor;const manana=new Date(hoy+'T12:00:00Z');manana.setUTCDate(manana.getUTCDate()+1);const f1=ES_CASO_PC3?'2026-11-16':manana.toISOString().slice(0,10);const primero=Math.min(q.cantidad,d.disponibles);const segundo=q.cantidad-primero;
  modal('Proponer entregas y fechas',`<p>Pedido: <strong>${q.cantidad} cajas</strong>. Stock libre: <strong>${d.disponibles}</strong> · Producción prevista: <strong>${d.planificadas}</strong>.</p>
  <div class="chat-actions" style="padding:0 0 15px">${button('250 ahora + faltante después','data-quick-entrega="DOS_PARTES"','primary')}${button('Todo junto después','data-quick-entrega="TODO_DESPUES"','secondary')}</div>
  <div class="notice">O también registra una distribución de fechas propuesta por el cliente. Se verificará contra el stock y PP-PI.</div>
  <form id="modalCustomDelivery" class="form-grid" style="margin-top:14px"><label class="field">Primera entrega (cajas)<input type="number" name="cantidad1" min="1" max="${q.cantidad}" value="${primero}" required /></label><label class="field">Fecha primera entrega<input type="date" name="fecha1" value="${f1}" min="${hoy}" required /></label><label class="field">Segunda entrega (cajas)<input type="number" name="cantidad2" min="0" max="${q.cantidad}" value="${segundo}" required /></label><label class="field">Fecha segunda entrega<input type="date" name="fecha2" value="${dp||f1}" min="${hoy}" required /></label><button type="submit" class="btn">Validar fechas y proponer</button></form><p class="footnote">Las fechas se proponen, no se prometen automáticamente. La liberación QM y la logística son condiciones posteriores.</p>`);}
function formCredito(){const previo=Number(app.datos?.cliente?.cliente?.linea_credito||0);const sugerido=previo>0?previo+5000:3000;modal('Solicitar línea de crédito a Finanzas',`<p>Cliente seleccionado: <strong>${esc(nombreCliente())}</strong>. Línea actual: <strong>${money(previo)}</strong>; el importe solicitado representa la nueva línea total, no un adicional.</p><form id="modalCredit" class="form-grid"><label class="field">Línea total solicitada (S/)<input name="monto" type="number" min="1" step="100" value="${sugerido}" required /></label><label class="field">Plazo (días)<select name="plazo"><option value="15">15 días</option><option value="30" selected>30 días</option><option value="45">45 días</option></select></label><button type="submit" class="btn">Enviar a Finanzas</button></form><p class="footnote">Finanzas puede aprobar, ofrecer un monto menor o rechazar; después responde el cliente.</p>`);}
function formCliente(){modal('Registrar cliente nuevo',`<p>Solo mayoristas o distribuidores. Ejemplo con datos ficticios.</p><form id="modalClient" class="form-grid"><label class="field wide">Razón social<input name="razon_social" required maxlength="120" placeholder="Distribuidora Ejemplo S.A.C."/></label><label class="field">RUC de prueba<input name="ruc" required pattern="[0-9]{11}" maxlength="11" placeholder="20600000004"/></label><label class="field">Segmento<select name="segmento"><option value="MAYORISTA">Mayorista</option><option value="DISTRIBUIDOR">Distribuidor</option></select></label><label class="field">Contacto<input name="contacto" required placeholder="Persona encargada"/></label><label class="field">Celular<input name="celular" required placeholder="900000404"/></label><label class="field wide">Correo<input name="correo" type="email" required placeholder="contacto@ejemplo.invalid"/></label><label class="field wide">Dirección<input name="direccion" required placeholder="Av. Ejemplo 123"/></label><label class="field">Distrito<input name="distrito" required placeholder="Ate"/></label><button class="btn" type="submit">Guardar cliente</button></form>`);}
async function cargarStaff(rol){try{const a=await api('/api/gestion?rol='+rol);app.staff[rol]=a.solicitudes;render();}catch(err){toast(err.message,true);app.staff[rol]=[];render();}}
async function action(accion,rest={},notify=true){const d=await api('/api/action',{method:'POST',body:{accion,...rest}});const r=d.resultado;if(notify)toast(r.mensaje||'Operación realizada.');if(r.cotizacion?.id_cotizacion)app.cotizacionId=r.cotizacion.id_cotizacion; if(r.id_cotizacion)app.cotizacionId=r.id_cotizacion;await cargar({silencioso:true});return r;}
async function sendChat(){const textarea=$('#chatMessage');const msg=textarea?.value.trim();if(!msg||app.busy)return;
  app.busy=true;const history=$('.chat-messages');if(history)history.insertAdjacentHTML('beforeend',`<div class="chat-row client"><div class="bubble">${esc(msg)}</div></div>`);textarea.value='';try{
  const d=await api('/api/chat',{method:'POST',body:{mensaje:msg,id_cliente:app.clienteId,id_conversacion:app.conversacionId,id_cotizacion:app.cotizacionId}});
  app.mensajes=d.mensajes;app.ultimoMotor=d.motor;app.ultimoProveedor=d.proveedor_ia||null;app.diagnosticoGroq=d.diagnostico_groq||null;app.conversacionId=d.id_conversacion;app.cotizacionId=d.cotizacion?.id_cotizacion||null;await cargar({silencioso:true});
 }catch(err){toast(err.message,true);app.mensajes.push({rol:'cliente',texto:msg,fecha:new Date().toISOString()});render();}finally{app.busy=false;$('#chatForm button[type="submit"]')?.removeAttribute('disabled');}
}
async function run(fn){if(app.busy)return;app.busy=true;try{await fn();}catch(err){toast(err.message,true);}finally{app.busy=false;$('#chatForm button[type="submit"]')?.removeAttribute('disabled');}}
function enviarDatos(form){return Object.fromEntries(new FormData(form).entries());}
document.addEventListener('submit',e=>{const g=e.target.closest('[data-fin]');if(g){e.preventDefault();const tipo={nota_credito:'nc',conciliar_extracto:'extracto',solicitar_gasto:'gasto'}[g.dataset.fin]||g.dataset.fin;run(async()=>{const r=await api('/api/finanzas',{method:'POST',body:{accion:g.dataset.fin,...Object.fromEntries(new FormData(g))}});app.panelFin=r.panel;app.finUltimo={tipo,r:r.resultado};await cargarPanelCxp();toast('Registrado en la bitácora.');});return;}
  const f=e.target.closest('[data-cxp]');if(!f)return;e.preventDefault();run(async()=>{const r=await api('/api/compras',{method:'POST',body:{accion:f.dataset.cxp,...Object.fromEntries(new FormData(f))}});app.panelCxp=r.panel;toast('Registrado en la bitácora.');render();});});
document.addEventListener('change',ev=>{
 if(ev.target.id==='selectProveedor'){app.proveedorId=ev.target.value;render();}
 if(ev.target.id==='selectCliente')cambiarCliente(ev.target.value);
 if(ev.target.matches('[data-wms-filtro]')){setFiltroInventario(ev.target.value);render();}
 if(ev.target.matches('[data-wms-buscar]')){setBusquedaInventario(ev.target.value);render();}
 if(ev.target.id==='ceoPedido'){ceo.seleccion=ev.target.value;ceo.mensajes=[];app.pedidoOperativo=ceo.seleccion||null;app.recorrido=null;render();if(ceo.seleccion)run(async()=>{await cargarRecorrido();render();});}
 if(ev.target.matches('[data-veh]')&&app.recorrido?.carga_pendiente){
  const f=app.recorrido.flota.find(v=>v.id===ev.target.value),c=app.recorrido.carga_pendiente;
  if(!f)return;
  const tipo=$('[data-tipo-vehiculo]');if(tipo)tipo.textContent=f.tipo+' · '+f.id;
  for(const [u,v,m] of [['kg',c.peso_kg,f.capacidad_kg],['m³',c.volumen_m3,f.capacidad_m3]]){
   const fila=$('[data-capacidad="'+u+'"]');if(!fila)continue;
   const porcentaje=Math.round(100*v/m);
   fila.querySelector('b').textContent=Number(v).toLocaleString('es-PE')+' / '+Number(m).toLocaleString('es-PE')+' '+u+' ('+porcentaje+'%)';
   const i=fila.querySelector('i');i.style.width=Math.min(100,porcentaje)+'%';i.style.background=porcentaje>100?'#b91c2b':'#16864b';
  }
 }
});
document.addEventListener('submit',e=>{const form=e.target;e.preventDefault();
  if(form.id==='chatForm'){sendChat();return;}
  if(form.id==='ceoChatForm'){const m=form.elements.mensaje.value;return run(()=>consultarCEO(m));}
  if(form.id==='transporteChatForm'){return run(()=>enviarTransporte(form.elements.mensaje.value));}
  if(form.id==='almacenChatForm'){const m=form.elements.mensaje.value;return run(()=>enviarAlmacen(m));}
  run(async()=>{
    if(form.id==='modalQuoteForm'){const x=enviarDatos(form);const actual=quote();const anadir=form.dataset.anadir==='1'&&actual&&actual.estado!=='CONFIRMADA';const r=anadir?await action('agregar_producto',{id_cotizacion:actual.id_cotizacion,id_producto:x.producto,cantidad:Number(x.cantidad)}):await action('crear_cotizacion',{id_cliente:app.clienteId,id_producto:x.producto,cantidad:Number(x.cantidad)});app.cotizacionId=r.id_cotizacion;app.view='chat';cerrarModal();await cargar();return;}
    if(form.id==='modalEditQuote'){const x=enviarDatos(form);await action('modificar_cotizacion',{id_cotizacion:app.cotizacionId,cambios:{id_producto:x.producto,cantidad:Number(x.cantidad)}});cerrarModal();return;}
    if(form.id==='modalDiscount'){await action('solicitar_descuento',{id_cotizacion:app.cotizacionId,porcentaje:Number(form.pct.value)});cerrarModal();return;}
    if(form.id==='modalCustomDelivery'){const x=enviarDatos(form);const partes=[{cajas:Number(x.cantidad1),fecha:x.fecha1}];if(Number(x.cantidad2)>0)partes.push({cajas:Number(x.cantidad2),fecha:x.fecha2});await action('proponer_entrega',{id_cotizacion:app.cotizacionId,datos:{modo:'PERSONALIZADA',partes}});cerrarModal();return;}
    if(form.id==='modalCredit'){await action('solicitar_credito',{id_cliente:app.clienteId,monto:Number(form.monto.value),plazo_dias:Number(form.plazo.value)});cerrarModal();return;}
    if(form.id==='modalClient'){const r=await action('nuevo_cliente',{datos:enviarDatos(form)});cerrarModal();cambiarCliente(r.cliente.id_cliente);toast('Nuevo cliente registrado. Puede solicitar crédito opcionalmente desde Clientes.');return;}
  });
});
document.addEventListener('keydown',e=>{
 if(e.target.matches('[data-wms-ubicacion]')&&(e.key==='Enter'||e.key===' ')){e.preventDefault();seleccionarUbicacionWMS(e.target.dataset.wmsUbicacion||'');render();return;}
 if(e.target.id==='chatMessage'&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();e.target.closest('form')?.requestSubmit();}
});
document.addEventListener('click',e=>{const el=e.target.closest('button,[data-wms-ubicacion]');if(!el||el.disabled)return;
  if(el.dataset.wmsUbicacion!==undefined){seleccionarUbicacionWMS(el.dataset.wmsUbicacion);render();return;}
  if(el.dataset.avanzarFecha!==undefined||el.dataset.irFecha!==undefined)return run(async()=>{
    if(app.rol!=='personal')throw Error('El reloj lo controla el personal.');
    const min=fechaDemo||app.datos?.fecha_servidor||fechaReal(),nueva=destinoReloj(min,el.dataset.irFecha||$('#demoDate')?.value);
    if(nueva===fechaDemo)return;
    const anterior=fechaDemo;fechaDemo=nueva;
    try{const d=await api('/api/bootstrap?'+new URLSearchParams({cliente_id:app.clienteId}));if(d.fecha_servidor!==nueva)throw Error('El servidor no confirmó la fecha simulada.');}
    catch(e){fechaDemo=anterior;render();throw e;}
    sessionStorage.setItem(fechaKey(app.sesionId),nueva);
    await cargar({silencioso:true});toast('Fecha de simulación: '+day(nueva)+'. Se conservan los pedidos y las promesas.');
  });
  if(el.dataset.refDemo!==undefined){
    const tipo=el.dataset.refDemo,id=el.dataset.cxc||app.recorrido?.pedido?.id_pedido;
    const campo=tipo==='factura'?el.closest('form')?.elements.numero:tipo==='anticipo'?$('#anticipoReferencia'):$("[data-cobro-ref='"+CSS.escape(el.dataset.cxc||'')+"']");
    const origen=tipo==='factura'?el.closest('form')?.elements.id_oc?.value:id;
    if(campo&&origen&&!campo.value.trim()){campo.value=referenciaDemo(tipo,origen,crypto.randomUUID());campo.focus();}
    return;
  }
  if(el.dataset.docprov!==undefined){const d=documentoFacturaProveedor(el.dataset.docprov,app.panelCxp,hUI);if(!d)return toast('No se encontró el documento.',true);return modal(d.titulo,d.html,button('Imprimir / guardar PDF','data-imprimir','primary'));}
  {const a=accionFin(el);if(a)return run(async()=>{const r=await api('/api/finanzas',{method:'POST',body:a.body});app.panelFin=r.panel;app.finUltimo={tipo:a.tipo,r:r.resultado};await cargarPanelCxp();toast('Registrado en la bitácora.');});}
  if(rellenarSugerenciaCxp(el))return;
  {const a=accionCxp(el);if(a)return run(async()=>{const r=await api('/api/compras',{method:'POST',body:a.body});app.panelCxp=r.panel;app.cxpUltimo={tipo:a.tipo,r:r.resultado};toast('Registrado en la bitácora.');render();});}
  if(el.dataset.ceoAbrir&&app.rol==='personal')return run(async()=>{app.pedidoOperativo=el.dataset.pedido||null;await elegirVista(el.dataset.ceoAbrir);});
  if(el.dataset.ceoActualizar!==undefined)return run(async()=>{await cargarPedidosCEO();render();});
  if(el.dataset.nuevaSimulacion!==undefined){
    if(!confirm('¿Iniciar otra simulación limpia? Se conservarán los datos originales de Gloria.'))return;
    app.sesionId=nuevaSesionId();app.pedidoOperativo=null;reiniciarInventarioWMS();app.panelCxp=null;app.panelFin=null;app.cxpUltimo=null;app.finUltimo=null;app.proveedorId=null;fechaDemo=null;chatsAlmacen.clear();chatsTransporte.clear();ceo.pedidos=[];ceo.seleccion='';ceo.mensajes=[];ceo.error=null;
    app.view=vistaInicial();app.clienteId='CLI-LA-001';app.cotizacionId=null;app.conversacionId=null;
    app.mensajes=[];app.datos=null;app.staff={finanzas:[],jefatura:[]};app.ultimoMotor=null;app.ultimoProveedor=null;app.diagnosticoGroq=null;
    return cargar();
  }
  if(el.dataset.close!==undefined)return cerrarModal();
  if(el.dataset.modo!==undefined)return setRol(el.dataset.modo);
  if(el.dataset.doc!==undefined){const d=app.recorrido&&documento(el.dataset.doc,el.dataset.id,app.recorrido,app.datos.productos,hUI);if(!d)return toast('No se encontró el documento.',true);return modal(d.titulo,d.html,button('Imprimir / guardar PDF','data-imprimir','primary'));}
  if(el.dataset.imprimir!==undefined)return window.print();
  if(el.dataset.toggleAgentes!==undefined)return $('#subAgentes')?.classList.toggle('abierto');
  if(el.dataset.iniciarS15!==undefined)return run(iniciarCasoS15);
  if(el.dataset.iniciarPc4!==undefined)return run(iniciarCasoPC4);
  if(el.dataset.transporteMsg!==undefined)return run(()=>enviarTransporte(el.dataset.transporteMsg));
  if(el.dataset.almacenMsg!==undefined)return run(()=>enviarAlmacen(el.dataset.almacenMsg));
  if(el.dataset.rec!==undefined)return run(async()=>{await accionRecorrido(el);if(app.view==='jefatura')await cargarStaff('jefatura');});
  if(el.dataset.top!==undefined)return elegirVista(el.dataset.top);
  if(el.dataset.view!==undefined)return elegirVista(el.dataset.view);
  if(el.dataset.actualizarStaff!==undefined)return cargarStaff(el.dataset.actualizarStaff);
  if(el.dataset.chatSuggest!==undefined){const input=$('#chatMessage');if(input){input.value=el.dataset.chatSuggest;sendChat();}return;}
  if(el.dataset.cliente!==undefined)return cambiarCliente(el.dataset.cliente);
  if(el.dataset.productoCotizar!==undefined)return formQuote(el.dataset.productoCotizar);
  if(el.dataset.abrirCotizacion!==undefined){app.cotizacionId=el.dataset.abrirCotizacion;app.view='chat';return cargar();}
  if(el.dataset.fast!==undefined){const k=el.dataset.fast;return ({catalogo:()=>elegirVista('productos'),cotizar:()=>formQuote(),nuevo_cliente:formCliente,credito:formCredito,modificar:formModificacion,descuento:formDescuento,pago:formPago,entrega:formEntrega})[k]?.();}
  if(el.dataset.pago!==undefined)return run(async()=>{await action('definir_pago',{id_cotizacion:app.cotizacionId,modalidad:el.dataset.pago,porcentaje_anticipo:el.dataset.pago==='ANTICIPO'?Number($('#anticipoPct')?.value):undefined});cerrarModal();});
  if(el.dataset.quickEntrega!==undefined)return run(async()=>{await action('proponer_entrega',{id_cotizacion:app.cotizacionId,datos:{modo:el.dataset.quickEntrega}});cerrarModal();});
  if(el.dataset.confirmarDireccion!==undefined)return run(()=>action('confirmar_direccion',{id_cotizacion:app.cotizacionId,id_direccion:$('#direccionSeleccionada')?.value}));
  if(el.dataset.confirmarVentana!==undefined)return run(()=>action('confirmar_ventana',{id_cotizacion:app.cotizacionId,desde:$('#ventanaDesde')?.value,hasta:$('#ventanaHasta')?.value}));
  if(el.dataset.aceptarEntrega!==undefined)return run(()=>action('aceptar_entrega',{id_cotizacion:app.cotizacionId,aceptar:true}));
  if(el.dataset.confirmar!==undefined)return run(()=>action('confirmar_pedido',{id_cotizacion:app.cotizacionId}));
  if(el.dataset.responderDesc!==undefined)return run(()=>action('responder_descuento',{id_solicitud:el.dataset.responderDesc,aceptar:el.dataset.acepta==='true'}));
  if(el.dataset.responderCredit!==undefined)return run(()=>action('responder_credito',{id_solicitud:el.dataset.responderCredit,aceptar:el.dataset.acepta==='true'}));
  if(el.dataset.staffDecision!==undefined)return run(async()=>{const rol=el.dataset.rol,c=el.closest('[data-staff-card]');const val=key=>c.querySelector(`[data-value="${key}"]`)?.value;const body={rol,id_solicitud:el.dataset.id,decision:el.dataset.staffDecision,comentario:val('comentario')||''};if(rol==='finanzas'){body.monto=Number(val('monto'));body.plazo_dias=Number(val('plazo'));}else body.porcentaje=Number(val('pct'));const r=await api('/api/gestion',{method:'POST',body});toast(r.resultado.mensaje);await cargarStaff(rol);await cargar({silencioso:true});});
});
async function iniciarAplicacion(){
  await cargar();
  // Tras entrar al caso desde el chat normal, enviar el mensaje que lo activó.
  if(ES_CASO_PC3 && app.datos){
    const pendiente=sessionStorage.getItem(PENDIENTE_MENSAJE_PC3);
    if(pendiente){
      sessionStorage.removeItem(PENDIENTE_MENSAJE_PC3);
      const input=$('#chatMessage');
      if(input){input.value=pendiente;await sendChat();}
    }
  }
}
iniciarAplicacion();

// Actualiza la maqueta localmente, sin llamadas continuas ni escrituras automáticas.
setInterval(()=>{if(app.view!=='ag_transporte'||!app.recorrido)return;const r=app.recorrido,g=r.guia_pendiente||r.guias?.findLast(x=>x.estado==='DESPACHADA')||r.guias?.at(-1),p=posicionDemo(g),pt=puntoDemo(p.porcentaje,g?.transporte?.ruta?.id);const marcador=document.querySelector('[data-posicion-demo]'),estado=document.querySelector('[data-estado-demo]');if(marcador)marcador.setAttribute('transform','translate('+pt.join(' ')+')');if(estado)estado.textContent=p.estado+(p.porcentaje===null?'':' · '+p.porcentaje+' %');},1000);
