// Repositorio PostgreSQL de cuentas por pagar y proveedores (tablas de sql/11). Capa delgada: sin reglas de negocio.
// Las fechas se leen como texto (::text) para que no cambien de día por la zona horaria; los numeric se devuelven como Number.
import {db,consulta} from './db.js';
import {falla} from './http.js';

const COLS={
  proveedores:'id,ruc,razon_social,cuenta_bancaria,cuenta_verificada,estado,creado_en',
  catalogo_proveedor:'id,id_proveedor,producto,precio_unitario,creado_en',
  ordenes_compra:'id,numero,id_proveedor,origen,descripcion,cantidad,precio_unitario,subtotal,estado,solicitado_por,fecha::text AS fecha,creado_en',
  recepciones_compra:'id,numero,id_oc,cantidad,fecha::text AS fecha,recibido_por,creado_en',
  facturas_proveedor:'id,numero,id_proveedor,id_oc,reemplaza,cantidad,precio_unitario,subtotal,igv,total,fecha::text AS fecha,vencimiento::text AS vencimiento,estado,cotejo,creado_en',
  cuentas_por_pagar:'id,id_factura_prov,id_proveedor,numero,monto,saldo,vencimiento::text AS vencimiento,estado,creado_en',
  lotes_pago:'id,numero,fecha::text AS fecha,total,estado,items,autorizado_por,regla,creado_en',
  pagos_proveedor:'id,numero,id_lote,id_cxp,id_proveedor,monto,fecha::text AS fecha,referencia_banco,creado_en',
  casos_finanzas:'id,id_pedido,id_documento,tipo,motivo,estado,responsable,nivel,ruta,evidencia,expediente,decision,escalado_por,decidido_por,creado_en,resuelto_en',
  promesas_pago:'id,id_pedido,id_cxc,fecha_promesa::text AS fecha_promesa,monto,registrada_por,creado_en',
  prorrogas:'id,id_pedido,id_cxc,dias,vencimiento_anterior::text AS vencimiento_anterior,vencimiento_nuevo::text AS vencimiento_nuevo,autorizado_por,creado_en',
  suspensiones_credito:'id,id_cliente,activa,motivo,creado_en',
  notas_credito:'id,id_pedido,id_factura,id_cxc,numero,fecha::text AS fecha,motivo,monto,reduce_cxc,saldo_a_favor,estado,autorizado_por,creado_en',
  extractos_bancarios:'id,referencia,fecha_desde::text AS fecha_desde,fecha_hasta::text AS fecha_hasta,saldo_inicial,saldo_final,lineas,resultado,cargado_por,creado_en',
  proyecciones_caja:'id,fecha::text AS fecha,saldo_inicial,movimientos,resultado,creado_en',
  solicitudes_gasto:'id,solicitante,concepto,monto,id_proveedor,estado,id_oc,regla,nivel,decidido_por,creado_en',
  asientos:'id,tipo,id_documento,fecha::text AS fecha,periodo,glosa,lineas,creado_en',
  cierres_periodo:'id,periodo,estado,resultado,preparado_por,firmado_por,firmado_en,creado_en',
  bitacora_compras:'id,evento,id_documento,agente,rol,actor,accion,regla,nivel,detalle,fecha_sim::text AS fecha_sim,creado_en'
};
const NUMERICAS=['cantidad','precio_unitario','subtotal','igv','total','monto','saldo','saldo_inicial','saldo_final','reduce_cxc','saldo_a_favor','dias'];
const FILTROS=new Set(['id','id_documento','id_proveedor','id_oc','tipo','estado','responsable','id_cxc','id_pedido','id_factura','periodo','evento','id_cliente']);
const COLUMNA=/^[a-z_]+$/;
const tabla=t=>{if(!Object.hasOwn(COLS,t))throw new Error('Tabla no permitida.');return t;};
const esJson=v=>v!==null&&typeof v==='object'&&!(v instanceof Date);
function normalizar(fila){
  if(!fila)return fila;
  const f={...fila};
  for(const k of NUMERICAS)if(f[k]!==undefined&&f[k]!==null)f[k]=Number(f[k]);
  for(const k of Object.keys(f))if(f[k] instanceof Date)f[k]=f[k].toISOString();
  return f;
}

export function repoCxp(cn){
  const q=async(sql,vals=[])=>(await cn.query(sql,vals)).rows;
  return {
    async listar(t,filtro={}){
      const cols=Object.keys(filtro);
      if(!cols.every(c=>FILTROS.has(c)))throw new Error('Filtro no permitido.');
      return (await q(`SELECT ${COLS[tabla(t)]} FROM ${t} ${cols.length?'WHERE '+cols.map((c,i)=>`${c}=$${i+1}`).join(' AND '):''} ORDER BY creado_en DESC LIMIT 500`,cols.map(c=>filtro[c]))).map(normalizar).reverse();
    },
    async insertar(t,fila){
      const cols=Object.keys(fila);
      if(!cols.every(c=>COLUMNA.test(c)))throw new Error('Columna no permitida.');
      const ph=cols.map((c,i)=>esJson(fila[c])?`$${i+1}::jsonb`:`$${i+1}`);
      const vals=cols.map(c=>esJson(fila[c])?JSON.stringify(fila[c]):fila[c]);
      const [r]=await q(`INSERT INTO ${tabla(t)}(${cols.join(',')}) VALUES (${ph.join(',')}) RETURNING ${COLS[t]}`,vals);
      return normalizar(r);
    },
    async actualizar(t,id,cambios){
      const cols=Object.keys(cambios);
      if(!cols.length||!cols.every(c=>COLUMNA.test(c)))throw new Error('Columna no permitida.');
      const set=cols.map((c,i)=>esJson(cambios[c])?`${c}=$${i+1}::jsonb`:`${c}=$${i+1}`);
      const vals=cols.map(c=>esJson(cambios[c])?JSON.stringify(cambios[c]):cambios[c]);
      const [r]=await q(`UPDATE ${tabla(t)} SET ${set.join(',')} WHERE id=$${cols.length+1} RETURNING ${COLS[t]}`,[...vals,id]);
      return normalizar(r);
    },
    // Lectura (nunca escritura) de lo que ya generó el recorrido post-pedido. Si esas tablas aún no existen, devuelve vacío.
    async cartera(){
      if(!(await q("SELECT to_regclass('cuentas_por_cobrar') AS t"))[0].t)return [];
      return (await q(`SELECT c.id,c.id_pedido,c.id_factura,c.monto,c.vencimiento::text AS vencimiento,c.saldo,c.estado,f.numero,f.fecha::text AS fecha,
        p.id_cliente,cl.razon_social,(SELECT max(b.fecha)::text FROM cobros b WHERE b.id_cxc=c.id) AS fecha_pago
        FROM cuentas_por_cobrar c JOIN facturas f ON f.id=c.id_factura LEFT JOIN pedidos p ON p.id_pedido=c.id_pedido
        LEFT JOIN clientes cl ON cl.id_cliente=p.id_cliente ORDER BY c.creado_en`)).map(normalizar);
    },
    async facturasCliente(){
      if(!(await q("SELECT to_regclass('facturas') AS t"))[0].t)return [];
      return (await q('SELECT id,id_pedido,numero,fecha::text AS fecha,lineas,subtotal,igv,total,estado FROM facturas ORDER BY creado_en')).map(normalizar);
    },
    async cobrosCliente(){
      if(!(await q("SELECT to_regclass('cobros') AS t"))[0].t)return [];
      return (await q('SELECT id,id_pedido,id_cxc,monto,fecha::text AS fecha,medio FROM cobros ORDER BY creado_en')).map(normalizar);
    },
    async costos(){return Object.fromEntries((await q('SELECT id_producto,costo,margen_minimo FROM productos')).map(r=>[r.id_producto,{costo:Number(r.costo),margen_minimo:Number(r.margen_minimo)}]));},
    async parametros(){return Object.fromEntries((await q('SELECT clave,valor FROM parametros_finanzas')).map(r=>[r.clave,r.valor]));},
    async guardarParametro(clave,valor,actor){await q(`INSERT INTO parametros_finanzas(clave,valor,actualizado_por) VALUES($1,$2::jsonb,$3)
      ON CONFLICT (clave) DO UPDATE SET valor=EXCLUDED.valor,actualizado_por=EXCLUDED.actualizado_por,actualizado_en=now()`,[clave,JSON.stringify(valor),actor]);}
  };
}

// Cada acción es una sola transacción: o se registra todo (documento, estado y bitácora) o nada.
export async function conRepoCxp(funcion){
  const cn=await db().connect();
  try{
    await cn.query('BEGIN');
    await cn.query("SELECT pg_advisory_xact_lock(hashtextextended('cxp-operacion-' || current_schema(),0))");
    const r=await funcion(repoCxp(cn));
    await cn.query('COMMIT');
    return r;
  }catch(e){try{await cn.query('ROLLBACK');}catch{}throw e;}
  finally{cn.release();}
}

// Instala (si hace falta) las tablas de la simulación: sql/12 incluye sql/11. Si solo está sql/11, las cuentas por pagar siguen funcionando.
export async function configurarFinanzas(sesion,{ampliada=true}={}){
  if(ampliada){
    try{await consulta('SELECT public.demo_fin_configurar($1::uuid)',[sesion]);return true;}
    catch(e){if(e.code!=='42883')throw e;}
  }
  try{await consulta('SELECT public.demo_cxp_configurar($1::uuid)',[sesion]);return false;}
  catch(e){if(e.code==='42883')falla('Instala sql/11_cuentas_por_pagar.sql (y sql/12_finanzas_ampliada.sql) en la base de prueba.',503);throw e;}
}
