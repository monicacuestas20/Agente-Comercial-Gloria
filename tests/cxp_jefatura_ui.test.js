import test from 'node:test';
import assert from 'node:assert/strict';
import {sugerenciasPagoJefatura,rellenarSugerenciaCxp,jefaturaFinanzasCompras,accionCxp} from '../public/cxp-ui.js';
const proveedor={id:'p',razon_social:'Tapas Industriales (demo)',ruc:'20100000033',cuenta_bancaria:'00219400000000000033',cuenta_verificada:false};
const caso={id:'caso-1',tipo:'PAGO_ESCALADO',estado:'PENDIENTE',motivo:'Proveedor nuevo: primer pago. Saldo de caja desconocido.',expediente:{items:[{id_proveedor:'p'},{id_proveedor:'p'}]}};
test('Jefatura: sugerencias de primer pago y constancia académica no afirman disponibilidad de caja',()=>{
 const s=sugerenciasPagoJefatura(caso,[proveedor]);assert.equal(s.pendientes.length,1);assert.match(s.motivo,/primer pago/);assert.match(s.evidencia,/simulada.*20100000033.*0033/);assert.doesNotMatch(s.motivo,/caja|saldo/i);assert.doesNotMatch(s.evidencia,/00219400000000000033/);assert.equal(proveedor.cuenta_verificada,false);
});
test('Jefatura: botones rellenan solo su campo, no verifican ni envían el pago',()=>{
 const motivo={value:'',focus(){}},evidencia={value:'',focus(){}},check={checked:false};
 const cont={querySelector:k=>({'[data-cxp-comentario]':motivo,'[data-cxp-evidencia]':evidencia,'[data-cxp-verificar]':check})[k]};
 const el={dataset:{cxpSugerir:'evidencia',textoSugerido:'Constancia simulada'},closest:()=>cont};
 assert.equal(rellenarSugerenciaCxp(el),true);assert.equal(evidencia.value,'Constancia simulada');assert.equal(motivo.value,'');assert.equal(check.checked,false);
 el.dataset={cxpSugerir:'motivo',textoSugerido:'Motivo editable'};assert.equal(rellenarSugerenciaCxp(el),true);assert.equal(motivo.value,'Motivo editable');assert.equal(check.checked,false);
 motivo.value='Motivo revisado';el.dataset={cxpDecidir:'APROBAR',id:'caso-1'};assert.equal(rellenarSugerenciaCxp(el),false);assert.equal(accionCxp(el).body.verificacion_bancaria,false);assert.equal(accionCxp(el).body.comentario,'Motivo revisado');
 check.checked=true;assert.equal(accionCxp(el).body.verificacion_bancaria,true);
});
test('Jefatura: muestra campos editables y no solicita saldo nuevo en el caso de pago',()=>{
 const h={esc:x=>String(x??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;'),button:(t,a)=>'<button '+a+'>'+t+'</button>',badge:x=>x};
 const html=jefaturaFinanzasCompras({casos_jefatura:[caso],proveedores:[proveedor],parametros:[]},h);
 assert.match(html,/Generar constancia simulada/);assert.match(html,/Sugerir motivo de aprobación/);assert.match(html,/Confirmo que he verificado la titularidad/);assert.match(html,/<textarea data-cxp-evidencia/);assert.match(html,/<textarea data-cxp-comentario/);assert.doesNotMatch(html,/data-cxp-verificar checked|name="caja_disponible"/);
 const verificada=jefaturaFinanzasCompras({casos_jefatura:[caso],proveedores:[{...proveedor,cuenta_verificada:true}],parametros:[]},h);
 assert.match(verificada,/ya están verificadas/);assert.doesNotMatch(verificada,/data-cxp-verificar/);
});
