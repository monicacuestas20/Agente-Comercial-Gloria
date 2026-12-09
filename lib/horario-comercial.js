// Disponibilidad de recepción por fecha. Es una preferencia expresamente confirmada,
// independiente de la fecha de entrega y de las horas estimadas de traslado.
import {VENTANAS} from './transporte.js';

export const fechasEntregas=entregas=>[...new Set((entregas||[]).map(e=>String(e.fecha||'').slice(0,10)).filter(Boolean))].sort();
export function horariosPendientes(entregas=[]){
  return fechasEntregas(entregas).filter(fecha=>!horarioEnFecha(entregas,fecha));
}
export function horarioEnFecha(entregas=[],fecha){
  const tramos=(entregas||[]).filter(e=>e.fecha===fecha);
  if(!tramos.length)return null;
  const horarios=[...new Set(tramos.map(e=>e.ventana_recepcion||null))];
  return horarios.length===1&&VENTANAS.includes(horarios[0])?horarios[0]:null;
}
export function aplicarHorario(entregas=[],fecha,horario){
  if(!fechasEntregas(entregas).includes(fecha))throw Error('La fecha no corresponde a las entregas aceptadas.');
  if(!VENTANAS.includes(horario))throw Error('Selecciona un horario de recepción válido.');
  return entregas.map(e=>e.fecha===fecha?{...e,ventana_recepcion:horario}:e);
}
export function interpretarHorario(texto=''){
  const str=String(texto).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/[–—-]/g,' a ').replace(/\s+/g,' ').trim();
  if(/(?:^|\b)(?:8|08)(?::00)?\s*(?:a|hasta|al)\s*12(?::00)?\b/.test(str)||
     /(?:por la|en la) manana/.test(str))return '08:00–12:00';
  if(/(?:^|\b)12(?::00)?\s*(?:a|hasta|al)\s*16(?::00)?\b/.test(str)||
     /(?:por la|en la) tarde/.test(str))return '12:00–16:00';
  return null;
}
