// Asignación de fuentes del picking/packing a la carga real. No inventa stock.
// Se conserva la referencia exacta del lote (o de producción liberada) hasta la guía.
const clave=x=>[x.origen,x.referencia,x.id_producto].join('|');
export function fuentesDespachoWms(packing=[],guias=[],lineas=[]){
  const acumuladas=new Map();
  for(const l of packing){
    const k=clave(l),a=acumuladas.get(k);
    if(!a)acumuladas.set(k,{origen:l.origen,referencia:l.referencia,id_producto:l.id_producto,
      almacen:l.almacen||null,ubicacion:l.ubicacion||null,fecha_vencimiento:l.fecha_vencimiento||null,cajas:Number(l.cajas)});
    else a.cajas+=Number(l.cajas);
  }
  const usadas=new Map();
  for(const g of guias)for(const l of g.transporte?.fuentes||[]){
    const k=clave(l);usadas.set(k,(usadas.get(k)||0)+Number(l.cajas));
  }
  // Las guías antiguas no guardaban fuente; quien las tenga conserva el flujo previo.
  if(guias.some(g=>!(g.transporte?.fuentes?.length)))throw new Error('No se conoce la fuente de un despacho previo: se requiere conciliación histórica antes de continuar WMS detallado.');
  const nuevas=[];
  for(const l of lineas){
    let resto=Number(l.cajas);
    for(const [k,s] of acumuladas){
      if(s.id_producto!==l.id_producto||resto<=0)continue;
      const libre=Math.max(0,s.cajas-(usadas.get(k)||0));
      const n=Math.min(resto,libre);
      if(n>0){nuevas.push({...s,cajas:n});usadas.set(k,(usadas.get(k)||0)+n);resto-=n;}
    }
    if(resto>0)throw new Error('La carga excede las cajas embaladas y trazables por fuente del producto '+l.id_producto+'.');
  }
  return nuevas;
}
export function mismasFuentes(a=[],b=[]){
  const normal=l=>[l.origen,l.referencia,l.id_producto,Number(l.cajas)].join('|');
  return a.length===b.length&&a.map(normal).sort().join(';')===b.map(normal).sort().join(';');
}
export function validarFuentesSalida(fuentes=[],lotes=[],produccion=[],fecha){
  for(const f of fuentes){
    if(f.origen==='LOTE'){
      const l=lotes.find(x=>x.id_lote===f.referencia&&x.id_producto===f.id_producto);
      if(!l||l.calidad!=='LIBERADO'||String(l.fecha_vencimiento).slice(0,10)<=fecha||Number(l.cajas)<Number(f.cajas))
        throw new Error('El lote '+f.referencia+' no está liberado, vigente o reservado en la fecha prevista.');
    }else if(f.origen==='PRODUCCION'){
      const p=produccion.find(x=>x.id_plan===f.referencia&&x.id_producto===f.id_producto);
      if(!p||p.estado!=='LIBERADA'||String(p.fecha_disponibilidad).slice(0,10)>fecha||Number(p.cajas)<Number(f.cajas))
        throw new Error('La producción '+f.referencia+' no está liberada o disponible en la fecha prevista.');
    }else throw new Error('Fuente de despacho no reconocida.');
  }
  return true;
}
