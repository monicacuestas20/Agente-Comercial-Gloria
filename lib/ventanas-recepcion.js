// Ventanas de recepción confirmadas por el cliente, por fecha y versión de promesa.
// Almacén y Transporte consultan estos eventos: no crean una preferencia del cliente.
export const EVENTO_VENTANA='CLIENTE_CONFIRMA_VENTANA';
export function ventanasRecepcion(bitacora=[],promesa={}){
  const fechas=[...new Set((promesa.lineas||[]).map(l=>String(l.fecha).slice(0,10)))].sort();
  return fechas.map(fecha=>{
    const encontrados=(bitacora||[]).filter(e=>e.accion===EVENTO_VENTANA&&
      e.detalle?.fecha_entrega===fecha&&Number(e.detalle?.version_promesa)===Number(promesa.version));
    const ultimo=encontrados.at(-1);
    return {fecha_entrega:fecha,version_promesa:promesa.version,
      ventana:ultimo?.detalle?.ventana||null,
      estado:ultimo?'CONFIRMADA_CLIENTE':'PENDIENTE_CLIENTE',
      id_evento:ultimo?.id||null,
      confirmado_por:ultimo?.actor||null,
      registrado_en:ultimo?.creado_en||null};
  });
}
export const ventanaParaFecha=(bitacora,promesa,fecha)=>
  ventanasRecepcion(bitacora,promesa).find(x=>x.fecha_entrega===fecha)||null;
