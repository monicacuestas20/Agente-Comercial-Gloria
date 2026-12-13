// Finanzas ampliada (cobranza, mora, notas de crédito, banco, caja, gastos, asientos y cierre).
// · Agente de Finanzas (menú Agentes): opera dentro de sus topes y escala lo demás.
// · Jefatura de Finanzas (persona): firma el cierre; los casos y los topes (FIN) se ven en su misma pantalla de compras y pagos.
// · Mantenimiento: solicita gastos.
// Estas vistas solo presentan datos ya calculados por el backend: no calculan importes.
const tabla=(cab,arr,vacio='Sin registros.')=>arr.length?`<div class="table-wrap"><table class="data-table"><thead><tr>${cab.map(c=>`<th>${c}</th>`).join('')}</tr></thead><tbody>${arr.map(f=>`<tr>${f.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:`<p class="rc-nota">${vacio}</p>`;
const soles=n=>`S/ ${Number(n||0).toFixed(2)}`;
const campo=(n,t,tipo='text',extra='')=>`<label class="field">${t}<input name="${n}" type="${tipo}" step="any" ${extra}></label>`;
const form=(h,accion,titulo,campos,boton=titulo)=>`<form class="card rc-bloque form-grid" data-fin="${accion}"><h2 class="wide">${h.esc(titulo)}</h2>${campos}<button type="submit" class="btn primary">${h.esc(boton)}</button></form>`;
const sinFin='<div class="card empty">Instala <b>sql/12_finanzas_ampliada.sql</b> en la base de prueba y pulsa «Actualizar» para ver cobranza, banco, caja y contabilidad.</div>';

// ======================= AGENTE DE FINANZAS =======================
export function agenteFinanzasCobranza(f,u,h,error=''){
  const e=h.esc;
  if(!f)return `<h2 class="section-title">Cuentas por cobrar, banco, caja y contabilidad</h2>${error?`<div class="notice warn">${e(error)}</div>`:sinFin}`;
  let r='';
  if(u?.tipo==='cartera')r=`<p>Cartera revisada: ${u.r.recordatorios.length} recordatorio(s); ${u.r.mora.length?u.r.mora.map(m=>`${e(m.cliente)}: ${e(m.accion)}${m.motivo?` (${e(m.motivo)})`:''}`).join('; '):'sin cambios de mora'}.</p>`;
  if(u?.tipo==='extracto')r=`<p>Extracto ${e(u.r.extracto.referencia)}: ${Object.entries(u.r.conteo).filter(([,v])=>v).map(([k,v])=>`${v} ${e(k)}`).join(', ')||'sin movimientos'}; control ${soles(u.r.control)}. ${u.r.acciones.length} partida(s) con acción (ver casos).</p>`;
  if(u?.tipo==='caja')r=`<p>Caja proyectada a ${u.r.hasta}: saldo inicial ${soles(u.r.saldo_inicial)} (${e(u.r.origen_saldo_inicial)}) → final ${soles(u.r.saldo_final)}. ${u.r.alerta?`<b>${e(u.r.alerta.motivo)}</b>`:'Sin alerta de caja.'}</p>`;
  if(u?.tipo==='contabilizar')r=`<p>Contabilizó ${u.r.creados} documento(s)${u.r.bloqueados.length?`; ${u.r.bloqueados.length} en periodo cerrado`:''}.</p>`;
  if(u?.tipo==='cierre')r=`<p>Cierre ${e(u.r.cierre.periodo)} preparado: ${u.r.evaluacion.puede_firmarse?'listo para la firma de la Jefatura de Finanzas.':`no se puede firmar: ${e(u.r.evaluacion.motivos.join(' '))}`}</p>`;
  if(u?.tipo==='nc')r=u.r.estado==='EMITIDA'?`<p>Emitió ${e(u.r.nota.numero)} por ${soles(u.r.nota.monto)}.</p>`:`<p>${e(u.r.mensaje)}</p>`;
  if(u?.tipo==='prorroga')r=u.r.decision==='CONCEDER'?`<p>Prórroga concedida: vence ${e(u.r.vencimiento_nuevo)}.</p>`:`<p>Prórroga fuera de facultad: pasó a la Jefatura de Finanzas.</p>`;
  if(u?.tipo==='promesa')r=`<p>Promesa de pago registrada (el vencimiento no cambia: ${e(u.r.vencimiento)}).</p>`;
  const ultimo=f.cobros[0];
  const aviso=ultimo?`<div class="notice" style="background:#ecfdf3;border:1px solid #6ce9a6;color:#05603a"><b>Cobro registrado:</b> ${soles(ultimo.monto)} ${ultimo.factura?`de la factura ${e(ultimo.factura)}`:''} ${ultimo.cliente?`(${e(ultimo.cliente)})`:''} el ${h.day(ultimo.fecha)}${ultimo.referencia?` · ref. ${e(ultimo.referencia)}`:''}${ultimo.cobrada?' · factura cobrada en su totalidad':ultimo.saldo!=null?` · saldo pendiente ${soles(ultimo.saldo)}`:''}.</div>`:'';
  const filas=f.filas.map(c=>[e(c.numero),e(c.cliente)+(c.suspendido?' <span class="badge warn">crédito suspendido</span>':''),soles(c.monto),soles(c.saldo),h.day(c.vencimiento)+(c.prorrogas?` <span class="footnote">(prórroga)</span>`:''),
    `${e(c.estado)}${c.dias_mora?` · ${c.dias_mora} d`:''}`,c.promesa?`${h.day(c.promesa.fecha)} · ${soles(c.promesa.monto)}`:'—',
    Number(c.saldo)>0?`${h.button('Promesa',`data-fin-accion="promesa" data-id="${e(c.id)}"`,'secondary')} ${h.button('Prórroga',`data-fin-accion="prorroga" data-id="${e(c.id)}"`,'secondary')}`:'—']);
  const optFac=f.facturas.map(x=>`<option value="${e(x.id)}">${e(x.numero)} · ${soles(x.total)}${x.nc_emitidas?` (NC ${soles(x.nc_emitidas)})`:''}</option>`).join('');
  const cierres=f.cierres.map(c=>[e(c.periodo),e(c.estado),c.estado==='CERRADO'?e(c.firmado_por):'por firmar',c.resultado?.evaluacion?.puede_firmarse?'Sí':e((c.resultado?.evaluacion?.motivos||[]).join(' '))]);
  const A=f.antiguedad.tramos;
  return `<h2 class="section-title">Cuentas por cobrar y cobranza</h2>
    ${aviso}
    <div class="rc-strip card"><span><b>Por cobrar:</b> ${soles(f.resumen.por_cobrar)}</span><span><b>Vencido:</b> ${soles(f.resumen.vencido)}</span><span><b>Facturas abiertas:</b> ${f.resumen.facturas_abiertas}</span><span><b>Créditos suspendidos:</b> ${f.resumen.clientes_suspendidos}</span></div>
    <div class="toolbar"><button class="btn secondary" data-fin-accion="cartera">Revisar cartera (recordatorios y mora)</button><button class="btn secondary" data-fin-accion="caja">Proyectar caja</button><button class="btn secondary" data-fin-accion="contabilizar">Contabilizar</button><button class="btn secondary" data-fin-accion="cierre">Preparar cierre del mes</button></div>
    ${r?`<div class="card">${r}</div>`:''}
    <div class="card">${tabla(['Factura','Cliente','Monto','Saldo','Vence','Estado','Promesa de pago',''],filas,'Aún no hay facturas a crédito. Se generan en el recorrido del pedido.')}
      <p class="footnote">Antigüedad: vigente ${soles(A.VIGENTE.saldo)} · 1–30 d ${soles(A['1-30'].saldo)} · 31–60 d ${soles(A['31-60'].saldo)} · 61–90 d ${soles(A['61-90'].saldo)} · más de 90 d ${soles(A.MAS_90.saldo)}. La prórroga y la nota de crédito se registran aquí y no modifican la cuenta del recorrido.</p></div>
    <div class="rc-grid2"><section class="card rc-bloque"><h2>Cobros registrados (${f.cobros.length})</h2>${tabla(['Fecha','Factura','Cliente','Monto','Referencia'],f.cobros.slice(0,12).map(c=>[h.day(c.fecha),e(c.factura||'—'),e(c.cliente||'—'),soles(c.monto),e(c.referencia||'—')]),'Aún no hay cobros.')}</section>
      <section class="card rc-bloque"><h2>Notas de crédito (${f.notas_credito.length})</h2>${tabla(['Nota','Motivo','Monto','Autorizó'],f.notas_credito.map(n=>[e(n.numero),e(n.motivo),soles(n.monto),e(n.autorizado_por)]),'Sin notas de crédito.')}</section></div>
    ${f.facturas.length?form(h,'nota_credito','Emitir nota de crédito',`<label class="field">Factura<select name="id_factura">${optFac}</select></label>`+campo('monto','Monto (S/ con IGV)','number','required min="0.01"')+`<label class="field">Motivo<select name="motivo">${['DEVOLUCION','MERMA','DISCREPANCIA','CANCELACION','LOTE_RECHAZADO','AJUSTE_PRECIO'].map(m=>`<option>${m}</option>`).join('')}</select></label>`,'Emitir'):''}
    <h2 class="section-title">Banco y caja</h2>
    <div class="rc-grid2">${form(h,'conciliar_extracto','Conciliar extracto bancario',campo('referencia','Referencia del extracto')+campo('saldo_final','Saldo final del banco (S/)','number')+`<label class="field wide">Movimientos (uno por línea: <code>AAAA-MM-DD, monto, referencia, descripción</code>; abonos +, cargos −)<textarea name="lineas" rows="5" required></textarea></label>`,'Conciliar')}
      <section class="card rc-bloque"><h2>Últimos extractos</h2>${tabla(['Extracto','Periodo','Saldo final','Resultado'],f.extractos.map(x=>[e(x.referencia),`${h.day(x.fecha_desde)} – ${h.day(x.fecha_hasta)}`,x.saldo_final==null?'—':soles(x.saldo_final),Object.entries(x.resultado.conteo||{}).filter(([,v])=>v).map(([k,v])=>`${v} ${e(k)}`).join(', ')]),'Aún no hay extractos.')}
        <p class="footnote">El saldo final del último extracto es la caja que usa el agente para autorizar lotes de pago.</p>
        ${f.proyeccion?`<p><b>Última proyección de caja (${h.day(f.proyeccion.fecha)}):</b> inicial ${soles(f.proyeccion.saldo_inicial)} → final ${soles(f.proyeccion.resultado.saldo_final)}${f.proyeccion.resultado.alerta?` · <b>${e(f.proyeccion.resultado.alerta.motivo)}</b>`:''}</p>`:''}</section></div>
    <h2 class="section-title">Contabilidad y cierre</h2>
    <div class="rc-grid2"><section class="card rc-bloque"><h2>Mayor (saldos por cuenta)</h2>${tabla(['Cuenta','Debe','Haber','Saldo'],f.mayor.map(m=>[`${e(m.cuenta)} ${e(m.nombre)}`,soles(m.debe),soles(m.haber),soles(m.saldo)]),'Pulsa «Contabilizar» para generar los asientos.')}</section>
      <section class="card rc-bloque"><h2>Cierres de periodo</h2>${tabla(['Periodo','Estado','Firmó','¿Se puede firmar?'],cierres,'Sin cierres.')}<p class="footnote">El agente prepara el cierre; lo firma la Jefatura de Finanzas.</p></section></div>
    <section class="card rc-bloque"><h2>Últimos asientos (${f.asientos.length})</h2>${tabla(['Fecha','Tipo','Glosa','Debe','Haber'],f.asientos.slice(0,10).map(a=>[h.day(a.fecha),e(a.tipo),e(a.glosa),soles(a.lineas.reduce((t,l)=>t+l.debe,0)),soles(a.lineas.reduce((t,l)=>t+l.haber,0))]),'Sin asientos.')}</section>`;
}

// ======================= JEFATURA DE FINANZAS: firma del cierre =======================
export function jefaturaFinanzasCierre(f,h){
  const e=h.esc;
  if(!f)return '';
  const pend=f.cierres.filter(c=>c.estado==='PREPARADO');
  return `<h2 class="section-title">Jefatura de Finanzas · cierre de periodo (${pend.length} por firmar)</h2>
    ${pend.length?pend.map(c=>`<article class="card staff-card"><div class="staff-meta"><strong>Cierre ${e(c.periodo)}</strong>${h.badge(c.resultado?.evaluacion?.puede_firmarse?'Listo para firma':'Con observaciones',c.resultado?.evaluacion?.puede_firmarse?'success':'warn')}</div>
      <p class="footnote">${c.resultado?.evaluacion?.puede_firmarse?'Los auxiliares cuadran con el mayor y no hay casos abiertos.':e((c.resultado?.evaluacion?.motivos||[]).join(' '))}</p>
      <div class="staff-actions">${h.button('Firmar cierre',`data-fin-accion="firmar" data-id="${e(c.id)}"`,'primary')}</div></article>`).join(''):'<div class="card empty">No hay cierres por firmar. El Agente de Finanzas los prepara.</div>'}`;
}

// ======================= MANTENIMIENTO: solicitud de gasto =======================
export function gastoMantenimiento(p,f,u,h){
  if(!p||!p.proveedores.length)return '';
  const e=h.esc,gastos=f?.gastos||[];
  const r=u?.tipo==='gasto'?`<div class="card"><p>${u.r.decision==='APROBAR'?`El Agente de Finanzas aprobó el gasto y emitió la orden ${e(u.r.oc.numero)}.`:'El gasto supera la facultad del agente: pasó a la Jefatura de Finanzas.'}</p></div>`:'';
  return `<h2 class="section-title">Solicitud de gasto</h2>${r}
    ${form(h,'solicitar_gasto','Solicitar un gasto a Finanzas',`<label class="field">Proveedor<select name="id_proveedor">${p.proveedores.map(x=>`<option value="${e(x.id)}">${e(x.razon_social)}</option>`).join('')}</select></label>`+campo('concepto','Concepto','text','required maxlength="200"')+campo('monto','Monto sin IGV (S/)','number','required min="0.01"'),'Solicitar')}
    <div class="card">${tabla(['Concepto','Monto','Estado'],gastos.map(g=>[e(g.concepto),soles(g.monto),e(g.estado)]),'Sin solicitudes.')}</div>`;
}

// ======================= Clics y formularios =======================
// Devuelve {tipo,body} para POST /api/finanzas, o null (no era una acción de Finanzas o se canceló).
export function accionFin(el){
  const k=el.dataset.finAccion;
  if(k===undefined)return null;
  if(k==='cartera')return {tipo:'cartera',body:{accion:'revisar_cartera'}};
  if(k==='caja')return {tipo:'caja',body:{accion:'proyectar_caja'}};
  if(k==='contabilizar')return {tipo:'contabilizar',body:{accion:'contabilizar'}};
  if(k==='cierre'){const p=prompt('Periodo a cerrar (AAAA-MM). Vacío = mes actual','');if(p===null)return null;return {tipo:'cierre',body:{accion:'preparar_cierre',periodo:p}};}
  if(k==='firmar')return {tipo:'firma',body:{accion:'firmar_cierre',id_cierre:el.dataset.id}};
  if(k==='promesa'){const fch=prompt('Fecha prometida de pago (AAAA-MM-DD)');if(!fch)return null;const m=prompt('Monto prometido (S/). Vacío = saldo completo','');if(m===null)return null;return {tipo:'promesa',body:{accion:'promesa_pago',id_cxc:el.dataset.id,fecha:fch,monto:m}};}
  if(k==='prorroga'){const d=prompt('Días de prórroga');if(!d)return null;return {tipo:'prorroga',body:{accion:'prorroga',id_cxc:el.dataset.id,dias:d}};}
  return null;
}
