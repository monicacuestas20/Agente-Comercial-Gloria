// Integración documental académica WMS ↔ TMS. Los eventos no son GRE reales ni SUNAT.
export const EVENTO_BORRADOR='WMS_BORRADOR_GUIA';
export const EVENTO_PLAN='TMS_PLAN_CONFIRMADO';
export const EVENTO_EMISION='WMS_GUIA_SIMULADA_EMITIDA';

// Reconstruye el estado solo con eventos append-only y el despacho registrado.
// La nueva carga inicia un nuevo ciclo y no altera la guía anterior.
export function estadoDocumental(bitacora=[],guias=[]){
  let borrador=null,plan=null,emision=null;
  for(const e of bitacora||[]){
    const d=e.detalle||{};
    if(e.accion===EVENTO_BORRADOR){borrador={...d,id_evento:e.id};plan=null;emision=null;}
    else if(e.accion===EVENTO_PLAN&&borrador&&d.id_borrador===borrador.id_evento){plan={...d,id_evento:e.id};emision=null;}
    else if(e.accion===EVENTO_EMISION&&plan&&d.id_plan===plan.id_evento){emision={...d,id_evento:e.id};}
  }
  const guia=emision?(guias||[]).find(g=>g.numero===emision.numero)||null:null;
  return {borrador,plan,emision,guia,estado:guia?guia.estado:emision?'EMITIDA_SIMULADA':plan?'PLANIFICADA':borrador?'BORRADOR':'SIN_BORRADOR'};
}

// Ubicaciones lógicas D-E-M-O, reproducibles por lote dentro de una sesión.
// No se presentan como coordenadas, almacenes ni capacidades reales de Gloria.
export function ubicacionDemo(lote){
  if(!lote||!lote.id_lote)return 'SIN_POSICION';
  const texto=String(lote.id_lote),codigo=[...texto].reduce((t,c)=>(t*31+c.charCodeAt(0))%113,0);
  const frio=lote.id_producto==='PRD-003'||/FRI|FRE/i.test(String(lote.almacen||''));
  return `${frio?'FRI':'ATE'}-Z${String(codigo%3+1).padStart(2,'0')}-R${String(Math.floor(codigo/3)%8+1).padStart(2,'0')}-P${String(Math.floor(codigo/24)%4+1).padStart(2,'0')}`;
}
