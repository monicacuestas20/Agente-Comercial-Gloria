import {referenciaDemo} from './demo-controles.js?v=1';
// Cuentas por pagar y proveedores con jerarquía: cada paso lo hace quien corresponde y en su propia pantalla.
// · Proveedor (vista «Proveedor»): ingresa como un proveedor YA registrado por Finanzas y, en secciones separadas, ve sus datos,
//   mantiene su catálogo, ve sus órdenes de compra, ENVÍA sus facturas y ve sus pagos. No se da de alta a sí mismo ni cambia su cuenta.
// · Planeamiento (Plan de producción) y Mantenimiento: emiten órdenes de compra desde el catálogo del proveedor.
// · Almacén: registra la recepción de lo comprado (segunda vía del cotejo), sin alterar su picking ni su chat.
// · Agente de Finanzas: alta de proveedores, cotejo, incidencias, lotes de pago y su aplicación.
// · Jefatura de Finanzas (persona): decide lo que el agente escala y fija los topes.
// Estas vistas solo presentan datos ya calculados por el backend: no calculan importes.
const tabla=(cab,arr,vacio='Sin registros.')=>arr.length?`<div class="table-wrap"><table class="data-table"><thead><tr>${cab.map(c=>`<th>${c}</th>`).join('')}</tr></thead><tbody>${arr.map(f=>`<tr>${f.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:`<p class="rc-nota">${vacio}</p>`;
const campo=(n,t,tipo='text',extra='')=>`<label class="field">${t}<input name="${n}" type="${tipo}" step="any" required ${extra}></label>`;
const lista=(h,n,t,arr,txt)=>`<label class="field">${t}<select name="${n}">${arr.map(x=>`<option value="${h.esc(x.id)}">${h.esc(txt(x))}</option>`).join('')}</select></label>`;
const form=(h,accion,titulo,campos,boton=titulo)=>`<form class="card rc-bloque form-grid" data-cxp="${accion}"><h2 class="wide">${h.esc(titulo)}</h2>${campos}<button type="submit" class="btn primary">${h.esc(boton)}</button></form>`;
const oculto=(n,v,h)=>`<input type="hidden" name="${n}" value="${h.esc(v)}">`;
const estadoOC=o=>o.confirmacion?.confirmada?'Confirmada para '+o.confirmacion.fecha_entrega:o.confirmacion?.requiere?'Pendiente de confirmación':'Confirmación asumida (orden anterior o S13)';
const flujoCompras='<div class="notice"><b>Recorrido de compra:</b> Planeamiento / Mantenimiento emite la orden → Proveedor confirma fecha → Almacén recibe → Proveedor envía factura → Finanzas valida y programa el pago → Jefatura decide excepciones → Banco simulado ejecuta → Finanzas aplica el pago.</div>';
const sinFase3='<div class="notice">Cargando. Si no aparece, ejecuta <code>sql/11_cuentas_por_pagar.sql</code> en Supabase.</div>';

// ---------- Portal del proveedor ----------
export const SECCIONES_PROVEEDOR={prov_datos:'Mis datos',prov_catalogo:'Mi catálogo',prov_ordenes:'Órdenes de compra',prov_facturas:'Mis facturas',prov_pagos:'Mis pagos'};
export function vistaProveedor(eg,sel,seccion,h){
  const titulo=h.head('🚚',`Portal del proveedor · ${SECCIONES_PROVEEDOR[seccion]||'Mis datos'}`,'Lo que ve un proveedor de Gloria. Simulación: no hay inicio de sesión real.');
  if(!eg)return titulo+sinFase3;
  if(!eg.proveedores.length)return titulo+'<div class="card empty">Aún no hay proveedores registrados. El alta la hace el Agente de Finanzas de Gloria (Personal de Gloria → Agentes → Agente de Finanzas → Maestro de proveedores).</div>';
  const p=eg.proveedores.find(x=>x.id===sel)||eg.proveedores[0];
  const ingreso=`<div class="client-bar card"><strong>Ingresar como:</strong><select id="selectProveedor" aria-label="Proveedor">${eg.proveedores.map(x=>`<option value="${h.esc(x.id)}" ${x.id===p.id?'selected':''}>${h.esc(x.razon_social)}</option>`).join('')}</select></div>`;
  const mias=a=>(a||[]).filter(x=>x.id_proveedor===p.id),oc=mias(eg.ordenes),fac=mias(eg.facturas);
  let cuerpo='';
  if(seccion==='prov_catalogo')cuerpo=`<section class="card rc-bloque"><h2>Productos y precios que ofreces a Gloria</h2>${tabla(['Producto','Precio sin IGV'],mias(eg.catalogo).map(c=>[h.esc(c.producto),h.money(c.precio_unitario)]),'Tu catálogo está vacío.')}
      <small class="rc-nota">El nuevo precio solo afecta órdenes futuras. Las emitidas conservan el precio acordado.</small></section>
    ${form(h,'catalogo','Añadir producto al catálogo',oculto('id_proveedor',p.id,h)+campo('producto','Producto')+campo('precio_unitario','Precio sin IGV','number','min="0.01"'),'Añadir producto')}${mias(eg.catalogo).map(c=>form(h,'precio_catalogo','Actualizar precio · '+c.producto,oculto('id_proveedor',p.id,h)+oculto('id_item',c.id,h)+campo('precio_unitario','Nuevo precio sin IGV','number','min="0.01" value="'+h.esc(c.precio_unitario)+'"'),'Guardar precio')).join('')}`;
  else if(seccion==='prov_ordenes')cuerpo=`<section class="card rc-bloque"><h2>Órdenes de compra que te emitió Gloria</h2>${tabla(['Orden','Detalle','Cantidad','Precio sin IGV','Estado'],oc.map(o=>[h.esc(o.numero),h.esc(o.descripcion),o.cantidad,h.money(o.precio_unitario),h.esc(estadoOC(o))]),'Aún no tienes órdenes de compra.')}</section>${oc.filter(o=>o.estado==='EMITIDA'&&!o.confirmacion?.confirmada&&!o.recibido).map(o=>form(h,'confirmar_oc','Confirmar '+o.numero,oculto('id_proveedor',p.id,h)+oculto('id_oc',o.id,h)+campo('fecha_entrega','Fecha comprometida','date','min="'+h.esc(eg.hoy)+'"'),'Confirmar orden y fecha')).join('')}`;
  else if(seccion==='prov_facturas'){
    const incid=fac.filter(f=>f.estado==='INCIDENCIA');
    cuerpo=`<section class="card rc-bloque"><h2>Facturas enviadas</h2>${tabla(['Factura','Orden','Total','Estado','Observación','Documento'],fac.map(f=>[h.esc(f.numero),h.esc(oc.find(o=>o.id===f.id_oc)?.numero||'—'),h.money(f.total),h.esc(f.estado),h.esc((f.cotejo?.diferencias||[]).map(d=>d.detalle).join('; ')),h.button('Ver documento',`data-docprov="${h.esc(f.id)}"`,'outline')]),'Aún no enviaste facturas.')}
      ${incid.length?'<div class="notice warn">Tienes facturas en incidencia: no coinciden con la orden o con lo recibido. Envía una factura corregida e indica cuál reemplaza.</div>':''}</section>
    ${oc.length?form(h,'factura_proveedor','Enviar factura',oculto('id_proveedor',p.id,h)+lista(h,'id_oc','Orden de compra',oc,o=>`${o.numero} · ${o.descripcion}`)+campo('numero','Número de factura')+'<div><button type="button" class="btn outline" data-ref-demo="factura">Generar número de factura demo</button><small class="rc-nota">El proveedor emite el número; en esta simulación puedes generarlo sin escribirlo.</small></div>'+campo('cantidad','Cantidad facturada','number','min="1"')+campo('fecha','Fecha de emisión','date')+campo('vencimiento','Fecha de vencimiento','date')
      +(incid.length?`<label class="field">Corrige a<select name="reemplaza"><option value="">Ninguna</option>${incid.map(f=>`<option value="${h.esc(f.id)}">${h.esc(f.numero)}</option>`).join('')}</select></label>`:''),'Enviar factura')
      :'<div class="card empty">Solo puedes facturar contra una orden de compra de Gloria.</div>'}`;
  }
  else if(seccion==='prov_pagos')cuerpo=`<section class="card rc-bloque"><h2>Cuentas por cobrar a Gloria</h2>${tabla(['Factura','Monto','Saldo','Vence','Estado'],mias(eg.cxp).map(c=>[h.esc(c.numero),h.money(c.monto),h.money(c.saldo),h.day(c.vencimiento),h.esc(c.estado)]),'Aún no tienes facturas aprobadas.')}</section>
    <section class="card rc-bloque"><h2>Pagos recibidos</h2>${tabla(['Pago','Monto','Fecha','Operación'],mias(eg.pagos).map(x=>[h.esc(x.numero),h.money(x.monto),h.day(x.fecha),h.esc(x.referencia_banco||'—')]),'Aún no recibiste pagos.')}</section>`;
  else cuerpo=`<section class="card rc-bloque"><h2>Datos registrados en Gloria</h2><p><b>${h.esc(p.razon_social)}</b><br/>RUC: ${h.esc(p.ruc)}<br/>Cuenta bancaria (CCI): ${h.esc(p.cuenta_bancaria)} ${p.cuenta_verificada?h.badge('Verificada','success'):h.badge('Por verificar','warn')}<br/>Estado: ${h.esc(p.estado||'ACTIVO')}</p>
    <small class="rc-nota">Tu registro y cualquier cambio de cuenta bancaria los hace el área de Finanzas de Gloria. Por control antifraude, una cuenta nueva se verifica antes del siguiente pago.</small></section>`;
  return titulo+ingreso+flujoCompras+cuerpo;
}

// ---------- Órdenes de compra por área (Planeamiento o Mantenimiento) ----------
export function ordenesDelArea(eg,h,origen){
  const area=origen==='MANTENIMIENTO'?'Mantenimiento':'Planeamiento';
  if(!eg)return `<h2 class="section-title">Compras de ${area}</h2>${sinFase3}`;
  const nombre=id=>eg.proveedores.find(p=>p.id===id)?.razon_social||'';
  const propias=eg.ordenes.filter(o=>o.origen===origen);
  const emitir=eg.catalogo?.length?form(h,'orden_compra',`Emitir orden de compra (${area})`,oculto('origen',origen,h)+lista(h,'id_item','Producto del catálogo',eg.catalogo,c=>`${nombre(c.id_proveedor)} · ${c.producto} · ${h.money(c.precio_unitario)}`)+campo('cantidad','Cantidad','number','min="1"'),'Emitir orden')
    :'<div class="card empty">Para comprar, el proveedor debe cargar antes su catálogo (Portal del proveedor → Mi catálogo).</div>';
  return `<h2 class="section-title">Compras de ${area}</h2><div class="rc-grid2"><section class="card rc-bloque"><h2>Órdenes emitidas por ${area}</h2>${tabla(['Orden','Proveedor','Detalle','Cantidad','Estado'],propias.map(o=>[h.esc(o.numero),h.esc(nombre(o.id_proveedor)),h.esc(o.descripcion),o.cantidad,h.esc(estadoOC(o))]),'Sin órdenes.')}</section>${emitir}</div>`;
}
export function recepcionCompras(eg,h){
  if(!eg)return `<h2 class="section-title">Recepción de compras</h2>${sinFase3}`;
  const nombre=id=>eg.proveedores.find(p=>p.id===id)?.razon_social||'';
  const pendientes=eg.ordenes.filter(o=>o.estado==='EMITIDA'&&o.confirmacion?.requiere&&!o.confirmacion.confirmada);
  const abiertas=eg.ordenes.filter(o=>o.estado==='EMITIDA'&&(!o.confirmacion?.requiere||o.confirmacion.confirmada)&&Number(o.recibido||0)<Number(o.cantidad));
  return `<h2 class="section-title">Recepción de compras (segunda vía del cotejo)</h2>${flujoCompras}<p>${pendientes.length} orden(es) esperan confirmación del proveedor. Almacén registra únicamente la recepción física.</p><div class="rc-grid2"><section class="card rc-bloque"><h2>Órdenes por recibir</h2>${tabla(['Orden','Proveedor','Detalle','Pedido','Recibido','Fecha comprometida'],abiertas.map(o=>[h.esc(o.numero),h.esc(nombre(o.id_proveedor)),h.esc(o.descripcion),o.cantidad,Number(o.recibido||0),h.esc(o.confirmacion?.fecha_entrega||'Sin fecha (orden anterior)')]),'No hay órdenes por recibir.')}</section>
    ${abiertas.length?form(h,'recepcion_compra','Registrar recepción',lista(h,'id_oc','Orden',abiertas,o=>`${o.numero} · ${o.descripcion}`)+campo('cantidad','Cantidad recibida','number','min="1"')+campo('recibido_por','Recibido por'),'Registrar recepción'):''}</div>`;
}


// ---------- Documento: factura de proveedor (ventana emergente) ----------
export function documentoFacturaProveedor(id,eg,h){
  const f=(eg?.facturas||[]).find(x=>x.id===id);if(!f)return null;
  const pr=eg.proveedores.find(x=>x.id===f.id_proveedor)||{},oc=eg.ordenes.find(x=>x.id===f.id_oc)||{};
  const dif=(f.cotejo?.diferencias||[]).map(d=>d.detalle);
  const html=`<div class="doc-factura">
    <div class="doc-cab"><div><h3>${h.esc(pr.razon_social||'Proveedor')}</h3><small>RUC: ${h.esc(pr.ruc||'—')} · Documento sintético de demostración</small></div>
    <div class="doc-num"><b>FACTURA</b><br/><span>${h.esc(f.numero)}</span><br/><small>Emisión: ${h.day(f.fecha)}</small></div></div>
    <p><b>Cliente:</b> Leche Gloria S.A. · <b>Orden de compra:</b> ${h.esc(oc.numero||'—')} ${oc.descripcion?`(${h.esc(oc.descripcion)})`:''}<br/><b>Vence:</b> ${h.day(f.vencimiento)} · <b>Estado:</b> ${h.esc(f.estado)}</p>
    ${tabla(['Detalle','Cantidad','Precio sin IGV','Importe'],[[h.esc(oc.descripcion||'—'),f.cantidad,h.money(f.precio_unitario),h.money(f.subtotal)]])}
    <p style="text-align:right">Subtotal ${h.money(f.subtotal)} · IGV ${h.money(f.igv)} · <b>Total ${h.money(f.total)}</b></p>
    ${dif.length?`<div class="notice warn"><b>Observación del cotejo:</b> ${h.esc(dif.join('; '))}</div>`:''}
    <small class="footnote">Documento sintético: no es un comprobante electrónico con validez tributaria.</small></div>`;
  return {titulo:`Factura ${f.numero}`,html};
}

// ======================= AGENTE DE FINANZAS (opera) =======================
const soles=n=>`S/ ${Number(n||0).toFixed(2)}`;
export function agenteFinanzasCompras(p,u,h){
  const e=h.esc;
  if(!p)return `<h2 class="section-title">Proveedores y cuentas por pagar</h2>${sinFase3}`;
  const prov=id=>p.proveedores.find(x=>x.id===id)?.razon_social||'—';
  const cxp=p.cxp.filter(c=>c.estado!=='PAGADA'),lotes=p.lotes.filter(l=>l.estado==='AUTORIZADO'),inc=p.facturas.filter(f=>f.estado==='INCIDENCIA');
  let r='';
  if(u?.tipo==='lote')r=`<p>${u.r.lote?`Autorizó el lote ${e(u.r.lote.numero)} por ${soles(u.r.lote.total)}.`:'Nada que el agente pueda autorizar solo.'} ${u.r.caso?`Escaló a la Jefatura de Finanzas: ${e(u.r.caso.motivo)}`:''}</p>`;
  if(u?.tipo==='demo')r=`<p>OC ${e(u.r.oc)}: incidencia de ${soles(u.r.incidencia.importe_diferencia)} sin IGV; corregida y aprobada (CxP ${soles(u.r.cxp?.monto)}). ${e(u.r.siguiente)}</p>`;
  if(u?.tipo==='cargar')r=`<p>${u.r.creados.length?`Proveedores cargados: ${e(u.r.creados.join(', '))}.`:'Los proveedores de demostración ya estaban cargados.'}</p>`;
  if(u?.tipo==='aplicar')r=`<p>Lote ${e(u.r.lote)} aplicado: ${u.r.pagos.length} pago(s).</p>`;
  if(u?.tipo==='diferencia')r=`<p>Excepción enviada a la Jefatura de Finanzas: ${e(u.r.caso?.motivo||'')}</p>`;
  const opProv=p.proveedores.map(x=>`<option value="${e(x.id)}">${e(x.razon_social)}</option>`).join('');
  const saldo=cxp.reduce((t,c)=>t+Number(c.saldo),0);
  const dias=p.parametros.find(x=>x.clave==='pago_ventana_dias')?.valor;
  const casos=p.casos_jefatura.filter(c=>c.estado!=='RESUELTA'&&c.tipo==='PAGO_ESCALADO');
  const tarea=c=>lotes.some(l=>l.items.some(i=>i.id_cxp===c.id))?'Finanzas: aplicar pago tras ejecución bancaria':casos.some(k=>k.expediente?.items?.some(i=>i.id_cxp===c.id))?'Jefatura: revisar autorización':String(c.vencimiento).slice(0,10)>p.ventana_hasta?'Finanzas: esperar ventana de pago':'Finanzas: proponer lote';

  return `<h2 class="section-title">Proveedores y cuentas por pagar</h2>${flujoCompras}<div class="notice"><b>Ventana de pago: ${e(dias)} días.</b> Desde ${h.day(p.hoy)} se evalúan facturas vencidas o que vencen hasta ${h.day(p.ventana_hasta)}, inclusive. Entrar en la ventana no significa autorización. La caja se informa al proponer el lote o se obtiene del último extracto registrado; si es desconocida se escala.</div>
    <div class="rc-strip card"><span><b>Por pagar:</b> ${soles(saldo)}</span><span><b>Facturas pendientes de pago:</b> ${cxp.length}</span><span><b>En incidencia:</b> ${inc.length}</span><span><b>Lotes por aplicar:</b> ${lotes.length}</span></div>
    <div class="toolbar"><button class="btn secondary" data-cxp-accion="lote">Proponer lote de pago</button><button class="btn outline" data-cxp-accion="cargar_demo">Cargar proveedores de demostración</button><button class="btn outline" data-cxp-accion="caso_demo">Cargar caso demo de egresos (S13)</button></div>
    ${r?`<div class="card">${r}</div>`:''}
    <div class="rc-grid2"><section class="card rc-bloque"><h2>Cuentas por pagar (${cxp.length})</h2>${tabla(['Factura','Proveedor','Saldo','Vence','Estado','Responsable y siguiente paso'],cxp.map(c=>[e(c.numero),e(prov(c.id_proveedor)),soles(c.saldo),h.day(c.vencimiento),e(c.estado),e(tarea(c))]),'Nada por pagar.')}
      <h2>Lotes autorizados, por aplicar (${lotes.length})</h2><p>Autorizar no es pagar. Confirma la ejecución simulada del banco y luego aplica el pago.</p>${tabla(['Lote','Total','Autorizó',''],lotes.map(l=>[e(l.numero),soles(l.total),e(l.autorizado_por),h.button('Aplicar pago del banco',`data-cxp-accion="aplicar" data-id="${e(l.id)}"`,'secondary')]),'Sin lotes por aplicar.')}</section>
    <section class="card rc-bloque"><h2>Facturas de proveedores (${p.facturas.length})</h2>${tabla(['Factura','Proveedor','Total','Estado',''],p.facturas.map(f=>[e(f.numero),e(prov(f.id_proveedor)),soles(f.total),e(f.estado),h.button('Ver documento',`data-docprov="${e(f.id)}"`,'outline')]),'Ningún proveedor ha enviado facturas todavía.')}</section>
    <section class="card rc-bloque"><h2>Facturas de proveedor en incidencia (${inc.length})</h2>${tabla(['Factura','Proveedor','Diferencia sin IGV','Motivo',''],inc.map(f=>[e(f.numero),e(prov(f.id_proveedor)),soles(f.cotejo?.importe_diferencia),`<span class="footnote">${e((f.cotejo?.diferencias||[]).map(d=>d.detalle).join('; '))}</span>`,h.button('Pedir excepción a la Jefatura',`data-cxp-accion="diferencia" data-id="${e(f.id)}"`,'outline')]),'Ninguna: todas cuadran con la orden y la recepción.')}
      <p class="footnote">El agente pide la corrección al proveedor. Aprobar una diferencia fuera de tolerancia solo lo decide la Jefatura de Finanzas.</p></section></div>
    <h2 class="section-title">Maestro de proveedores</h2>
    <div class="rc-grid2"><section class="card rc-bloque">${tabla(['Proveedor','RUC','Cuenta (CCI)','Verificada'],p.proveedores.map(x=>[e(x.razon_social),e(x.ruc),e(x.cuenta_bancaria),x.cuenta_verificada?'Sí':'No: su próximo pago escala']),'Aún no hay proveedores registrados.')}</section>
    <div>${form(h,'proveedor','Registrar proveedor',campo('razon_social','Razón social')+campo('ruc','RUC (11 dígitos)','text','pattern="[0-9]{11}" maxlength="11"')+campo('cuenta_bancaria','Cuenta bancaria (CCI)'))}
      ${p.proveedores.length?form(h,'cuenta_proveedor','Cambiar cuenta bancaria',`<label class="field">Proveedor<select name="id_proveedor">${opProv}</select></label>`+campo('cuenta_bancaria','Nueva cuenta (CCI)'),'Cambiar cuenta'):''}
      <p class="footnote">El alta y el cambio de cuenta los hace Finanzas, no el proveedor. Una cuenta nueva queda sin verificar y su primer pago lo autoriza la Jefatura.</p></div></div>
    <h2 class="section-title">Bitácora de compras y pagos (solo altas)</h2>
    <div class="card">${tabla(['Hora','Evento','Actor','Acción'],p.bitacora.slice(0,15).map(b=>[e(String(b.creado_en||'').replace('T',' ').slice(0,16)),e(b.evento),e(b.actor),`<span class="footnote">${e(b.accion)}${b.evento==='CUENTA_VERIFICADA'?'<br>CCI termina en '+e(b.detalle?.cuenta_ultimos4)+' · '+e(b.detalle?.evidencia):''}</span>`]),'Aún no hay movimientos.')}</div>`;
}

// Sugerencias de texto para revisión humana. No verifican cuentas, no autorizan ni aplican pagos.
export function sugerenciasPagoJefatura(c,proveedores=[]){
  const ids=[...new Set((c.expediente?.items||[]).map(i=>i.id_proveedor))];
  const pv=ids.map(id=>proveedores.find(p=>p.id===id)).filter(Boolean);
  const pendientes=pv.filter(p=>!p.cuenta_verificada);
  const nombres=pv.map(p=>p.razon_social).join(', ')||'los proveedores del expediente';
  const datos=pendientes.map(p=>p.razon_social+' · RUC '+p.ruc+' · CCI terminada en '+String(p.cuenta_bancaria||'').slice(-4)).join('; ');
  const primero=/proveedor nuevo|primer pago/i.test(c.motivo||'');
  return {
    motivo:('Se autoriza '+(primero?'el primer pago correspondiente al lote':'el lote de pago')+' de '+nombres+' tras la revisión humana del expediente'+(pendientes.length?' y la confirmación de los datos bancarios':'')+'. La autorización no constituye un pago ejecutado.').slice(0,500),
    evidencia:('Constancia bancaria simulada (demo académica; no emitida por un banco). Datos registrados a contrastar por Jefatura: '+(datos||'No hay cuentas pendientes de verificación en este expediente.')+'. La revisión debe confirmarse manualmente.').slice(0,500),
    pendientes
  };
}
export function rellenarSugerenciaCxp(el){
  const tipo=el.dataset.cxpSugerir;
  if(!['motivo','evidencia'].includes(tipo))return false;
  const c=el.closest('[data-cxp-caso]');
  const campo=c?.querySelector(tipo==='motivo'?'[data-cxp-comentario]':'[data-cxp-evidencia]');
  if(campo){campo.value=el.dataset.textoSugerido||'';campo.focus();}
  return true;
}
// ======================= JEFATURA DE FINANZAS (decide) =======================
export function jefaturaFinanzasCompras(p,h){
  const e=h.esc;
  if(!p)return `<h2 class="section-title">Jefatura de Finanzas · compras y pagos</h2>${sinFase3}`;
  const abiertos=p.casos_jefatura.filter(c=>c.estado!=='RESUELTA'),cerrados=p.casos_jefatura.filter(c=>c.estado==='RESUELTA');
  const verificar=c=>{
    if(c.tipo!=='PAGO_ESCALADO')return '';
    const s=sugerenciasPagoJefatura(c,p.proveedores);
    const filas=[...new Set((c.expediente?.items||[]).map(i=>i.id_proveedor))].map(id=>p.proveedores.find(v=>v.id===id)).filter(Boolean);
    return `<section class="notice cxp-verificacion"><b>Verificación bancaria simulada</b><p>Contrasta el RUC, titular y CCI con los datos del proveedor. La constancia generada es académica, no bancaria real.</p>
      ${filas.map(pv=>`<p>${e(pv.razon_social)} · RUC ${e(pv.ruc)} · CCI ${e(pv.cuenta_bancaria)} · ${pv.cuenta_verificada?'Verificada':'Por verificar'}</p>`).join('')}
      ${s.pendientes.length?`<div class="cxp-campo-titulo"><b>Evidencia de verificación</b>${h.button('Generar constancia simulada',`data-cxp-sugerir="evidencia" data-texto-sugerido="${e(s.evidencia)}"`,'secondary')}</div>
      <textarea data-cxp-evidencia aria-label="Evidencia de verificación" rows="3" maxlength="500" placeholder="Genera la constancia simulada o escribe la evidencia de la revisión."></textarea>
      <label class="cxp-check"><input type="checkbox" data-cxp-verificar> <span>Confirmo que he verificado la titularidad y los datos de ${s.pendientes.length===1?'la cuenta bancaria del proveedor':'las cuentas bancarias de los proveedores indicados'}.</span></label>
      <p class="footnote">La sugerencia no verifica la cuenta automáticamente. Jefatura debe revisar los datos y marcar la confirmación.</p>`:'<p>Las cuentas bancarias de este expediente ya están verificadas.</p>'}</section>`;
  };
  const decision=c=>c.tipo==='PAGO_ESCALADO'?`<div class="cxp-decision" data-cxp-caso="${e(c.id)}">${verificar(c)}
    <div class="cxp-campo-titulo"><b>Motivo de la decisión</b>${h.button('Sugerir motivo de aprobación',`data-cxp-sugerir="motivo" data-texto-sugerido="${e(sugerenciasPagoJefatura(c,p.proveedores).motivo)}"`,'secondary')}</div>
    <textarea data-cxp-comentario aria-label="Motivo de la decisión" rows="3" maxlength="500" placeholder="Escribe el motivo o revisa y edita la sugerencia. Si rechazas, indica la causa del rechazo."></textarea>
    <div class="cxp-decision-botones">${h.button('Aprobar',`data-cxp-decidir="APROBAR" data-id="${e(c.id)}"`,'primary')}${h.button('Rechazar',`data-cxp-decidir="RECHAZAR" data-id="${e(c.id)}"`,'danger')}</div></div>`:
    `<div class="staff-actions" data-cxp-caso="${e(c.id)}"><label class="field comment">Motivo de la decisión<input data-cxp-comentario maxlength="500" placeholder="Obligatorio"/></label>
    ${h.button('Aprobar',`data-cxp-decidir="APROBAR" data-id="${e(c.id)}"`,'primary')}${h.button('Rechazar',`data-cxp-decidir="RECHAZAR" data-id="${e(c.id)}"`,'danger')}</div>`;
  const caso=c=>`<article class="card staff-card"><div class="staff-meta"><strong>${e(c.tipo)}</strong>${h.badge(c.estado,c.estado==='RESUELTA'?'success':'warn')}</div>
    <p>${e(c.motivo)} · nivel ${e(c.nivel||'N4')} · escaló: ${e(c.escalado_por||'—')}</p>
    ${c.expediente?`<details><summary>Expediente armado por el agente</summary><pre class="footnote">${e(JSON.stringify(c.expediente,null,2))}</pre></details>`:''}
    ${c.estado!=='RESUELTA'?decision(c)
      :`<p><strong>Decisión:</strong> ${e(c.decision?.resolucion||'')} · ${e(c.decidido_por||'')}</p>`}</article>`;
  const entrada=x=>x.tipo==='booleano'?`<select data-cxp-param="${e(x.clave)}"><option value="true"${x.valor===true?' selected':''}>Sí</option><option value="false"${x.valor===false?' selected':''}>No</option></select>`:`<input data-cxp-param="${e(x.clave)}" type="number" min="0" step="any" value="${e(x.valor)}" style="width:110px"/>`;
  const par=x=>`<tr><td><span class="badge">${e(x.flujo||'')}</span> <strong>${e(x.clave)}</strong><br><span class="footnote">${e(x.descripcion)}</span></td><td>${entrada(x)}${x.ajustado?` <span class="footnote">(defecto ${e(String(x.defecto))})</span>`:''}</td><td>${h.button('Guardar',`data-cxp-guardar="${e(x.clave)}"`,'secondary')}</td></tr>`;
  return `<div class="toolbar"><a class="btn secondary" href="#topes-fin">Ir a los topes de facultad (FIN)</a></div>
    <h2 class="section-title">Jefatura de Finanzas · compras y pagos (${abiertos.length} por decidir)</h2>
    <p class="footnote">Aquí solo decide la persona: el agente arma el caso y la Jefatura aprueba o rechaza con un motivo. No ejecuta las operaciones del agente.</p>
    ${abiertos.length?abiertos.map(caso).join(''):'<div class="card empty">No hay casos de compras o pagos fuera de la facultad del agente.</div>'}
    <h2 class="section-title" id="topes-fin">Topes de facultad del Agente de Finanzas (FIN)</h2>
    <div class="card"><table class="data-table"><thead><tr><th>Parámetro</th><th>Valor</th><th></th></tr></thead><tbody>${p.parametros.map(par).join('')}</tbody></table></div>
    ${cerrados.length?`<h2 class="section-title">Casos resueltos</h2>${cerrados.slice(0,20).map(caso).join('')}`:''}`;
}

// ======================= Clics y formularios =======================
// Devuelve {tipo,body} para POST /api/compras, o null (no era una acción de compras o se canceló un aviso).
export function accionCxp(el){
  const k=el.dataset.cxpAccion;
  if(el.dataset.cxpDecidir){const c=el.closest('[data-cxp-caso]');return {tipo:'decidir',body:{accion:'decidir_caso',id_caso:el.dataset.id,decision:el.dataset.cxpDecidir,comentario:c.querySelector('[data-cxp-comentario]').value,verificacion_bancaria:c.querySelector('[data-cxp-verificar]')?.checked===true,evidencia_bancaria:c.querySelector('[data-cxp-evidencia]')?.value||''}};}
  if(el.dataset.cxpGuardar){const i=document.querySelector(`[data-cxp-param="${CSS.escape(el.dataset.cxpGuardar)}"]`);return {tipo:'param',body:{accion:'fijar_parametro',clave:el.dataset.cxpGuardar,valor:i.value}};}
  if(k===undefined)return null;
  if(k==='cargar_demo')return {tipo:'cargar',body:{accion:'cargar_demo'}};
  if(k==='caso_demo')return {tipo:'demo',body:{accion:'caso_demo'}};
  if(k==='lote'){const c=prompt('Saldo de caja disponible (S/). Déjalo vacío para usar el último extracto; si no existe, el caso pasa a Jefatura.','');if(c===null)return null;return {tipo:'lote',body:{accion:'proponer_lote',caja_disponible:c}};}
  if(k==='aplicar'){const sugerida=referenciaDemo('pago',el.dataset.id,crypto.randomUUID());const ref=prompt('Confirma la ejecución simulada del banco. Referencia de operación (puedes sustituirla por una existente):',sugerida);if(ref===null||!ref.trim())return null;return {tipo:'aplicar',body:{accion:'aplicar_pago',id_lote:el.dataset.id,referencia_banco:ref}};}
  if(k==='diferencia'){const m=prompt('¿Por qué debería aprobarse la factura con la diferencia? (lo decide la Jefatura)');if(!m)return null;return {tipo:'diferencia',body:{accion:'aprobar_diferencia',id_factura:el.dataset.id,motivo:m}};}
  return null;
}
