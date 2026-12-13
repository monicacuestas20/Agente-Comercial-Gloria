// Asistencia explícita: ni adelantar el reloj ni generar una referencia registra una operación.
export function destinoReloj(actual,destino){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(actual||'')||!/^\d{4}-\d{2}-\d{2}$/.test(destino||'')||!Number.isFinite(Date.parse(destino+'T00:00:00Z'))||new Date(destino+'T00:00:00Z').toISOString().slice(0,10)!==destino||destino<actual)throw Error('Selecciona una fecha válida, igual o posterior a la fecha simulada.');
 return destino;
}
export function referenciaDemo(tipo,id,uuid){
 const pref={cobro:'SIM-COB',anticipo:'SIM-ANT',factura:'SIM-FAC',pago:'SIM-PAG'}[tipo];
 if(!pref||!id||!uuid)throw Error('Faltan datos de la referencia.');
 const doc=String(id).replace(/[^A-Za-z0-9]/g,'').slice(0,8).toUpperCase();
 const unico=String(uuid).replace(/[^A-Za-z0-9]/g,'').slice(0,20).toUpperCase();
 if(!doc||!unico)throw Error('Identificador inválido.');
 return pref+'-'+doc+'-'+unico;
}
