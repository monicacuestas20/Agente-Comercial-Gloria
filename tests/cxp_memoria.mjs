// Repositorio en memoria de cuentas por pagar (imita sql/11): mismas operaciones que lib/cxp-db.js, sin base de datos.
const clonar=x=>x===undefined?x:structuredClone(x);
let n=0;
export function repoMemoria(){
  const tablas=Object.fromEntries(['proveedores','catalogo_proveedor','ordenes_compra','recepciones_compra','facturas_proveedor','cuentas_por_pagar','lotes_pago','pagos_proveedor','casos_finanzas','bitacora_compras','promesas_pago','prorrogas','suspensiones_credito','notas_credito','extractos_bancarios','proyecciones_caja','solicitudes_gasto','asientos','cierres_periodo','_cxc','_facturas','_cobros'].map(t=>[t,[]]));
  return {
    tablas,ajustes:{},
    async listar(t,filtro={}){return clonar(tablas[t].filter(f=>Object.entries(filtro).every(([k,v])=>f[k]===v)));},
    async insertar(t,fila){const f={id:`00000000-0000-4000-8000-${String(++n).padStart(12,'0')}`,creado_en:new Date(2026,11,14,0,0,n).toISOString(),...clonar(fila)};tablas[t].push(f);return clonar(f);},
    async actualizar(t,id,c){const f=tablas[t].find(x=>x.id===id);if(!f)return null;Object.assign(f,clonar(c));return clonar(f);},
    // Lo que genera el recorrido post-pedido (solo lectura para Finanzas): se siembra directamente en estas tablas.
    async cartera(){return clonar(tablas._cxc);},
    async facturasCliente(){return clonar(tablas._facturas);},
    async cobrosCliente(){return clonar(tablas._cobros);},
    async costos(){return {UHT:{costo:60,margen_minimo:15}};},
    async parametros(){return clonar(this.ajustes);},
    async guardarParametro(clave,valor){this.ajustes[clave]=valor;}
  };
}
