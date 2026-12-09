// Planificación de transporte (TMS simulado): carga estimada, vehículo, ruta y ventana horaria. Funciones puras, sin base de datos ni IA.
// ATENCIÓN: los valores de este archivo son SUPUESTOS SINTÉTICOS de demostración, no datos reales de Gloria (peso y volumen por caja,
// flota, distancia y tiempos). Se declaran en FLUJO_PC4.md. No hay GPS, transportistas ni rutas reales.
export const PESO_CAJA_KG=12;        // peso aproximado de una caja de leche (supuesto)
export const VOLUMEN_CAJA_M3=0.04;   // volumen aproximado de una caja (supuesto)
export const FLOTA=[
  {id:'VEH-01',tipo:'Camión pequeño (3 t)',capacidad_kg:3000,capacidad_m3:14,conductor:'Conductor A',refrigerado:false},
  {id:'VEH-02',tipo:'Camión mediano (8 t)',capacidad_kg:8000,capacidad_m3:32,conductor:'Conductor B',refrigerado:true},
  {id:'VEH-03',tipo:'Camión grande (15 t)',capacidad_kg:15000,capacidad_m3:55,conductor:'Conductor C',refrigerado:true}
];
export const VENTANAS=['08:00–12:00','12:00–16:00'];
// El TMS propone horas a partir de la recepción previamente confirmada por el cliente.
// No asigna ni confirma disponibilidad comercial por su cuenta.
export function proponerHorarioViaje(ventana,tiempoMin){
  if(!VENTANAS.includes(ventana))throw new Error('Ventana de recepción no reconocida.');
  const [desde,hasta]=ventana.split('–');
  const minutos=x=>{const [h,m]=x.split(':').map(Number);return h*60+m;};
  const formato=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
  const inicio=minutos(desde),fin=minutos(hasta);
  const trayecto=Number(tiempoMin);
  if(!Number.isFinite(trayecto)||trayecto<0)throw new Error('La duración estimada de la ruta es inválida.');
  const llegada=inicio+Math.min(60,Math.floor((fin-inicio)/2));
  const salida=Math.round(llegada-trayecto);
  if(salida<0||llegada>fin)throw new Error('No es posible cumplir la ventana con la duración estimada; solicita otra alternativa.');
  return {hora_salida_estimada:formato(salida),hora_llegada_estimada:formato(llegada)};
}
const redondear=n=>Math.round((n+Number.EPSILON)*100)/100;

// Peso y volumen estimados de una lista de líneas [{cajas}].
export function cargaDe(lineas){
  const cajas=(lineas||[]).reduce((t,l)=>t+Number(l.cajas),0);
  return {cajas,peso_kg:redondear(cajas*PESO_CAJA_KG),volumen_m3:redondear(cajas*VOLUMEN_CAJA_M3),requiere_frio:(lineas||[]).some(l=>l.id_producto==='PRD-003'&&Number(l.cajas)>0)};
}
// El vehículo más pequeño de la flota en el que cabe la carga; null si no cabe en ninguno.
export function vehiculoSugerido(carga){
  return FLOTA.find(v=>carga.peso_kg<=v.capacidad_kg&&carga.volumen_m3<=v.capacidad_m3&&(!carga.requiere_frio||v.refrigerado))||null;
}
// Control del TMS: la carga no puede exceder la capacidad del vehículo elegido (peso ni volumen).
export function validarCarga(carga,vehiculo){
  if(!vehiculo)throw new Error('Vehículo no encontrado en la flota.');
  if(carga.peso_kg>vehiculo.capacidad_kg)throw new Error(`La carga (${carga.peso_kg} kg) excede la capacidad del ${vehiculo.tipo} (${vehiculo.capacidad_kg} kg). Elige un vehículo mayor.`);
  if(carga.volumen_m3>vehiculo.capacidad_m3)throw new Error(`El volumen de la carga (${carga.volumen_m3} m³) excede la capacidad del ${vehiculo.tipo} (${vehiculo.capacidad_m3} m³). Elige un vehículo mayor.`);
  if(carga.requiere_frio&&!vehiculo.refrigerado)throw new Error('La carga incluye leche fresca: selecciona un vehículo refrigerado para mantener la cadena de frío.');
  return true;
}
// Ruta simulada del almacén al cliente (distancia y tiempo fijos de demostración).
export function rutaPara(destino){
  return {origen:'Almacén Gloria',destino:destino||'Dirección de entrega del pedido',distancia_km:18,tiempo_min:55};
}
