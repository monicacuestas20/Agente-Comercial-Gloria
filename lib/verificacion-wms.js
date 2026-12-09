// Evaluación no transaccional de la promesa vigente antes del picking.
// Entradas: cantidades/fechas comprometidas, lotes RESERVADOS al pedido, producción ASIGNADA
// y guías que ya salieron. Nunca crea una nueva promesa ni convierte planes en stock físico.
const iso = valor => String(valor || '').slice(0, 10);
const cantidad = valor => Math.max(0, Number(valor) || 0);

export function verificarDisponibilidadPorFecha({entregas = [], lotes = [], produccion = [], guias = [], hoy = ''} = {}) {
  const fechaHoy = iso(hoy);
  const compromisos = new Map();
  for (const e of entregas) {
    const id_producto = String(e.id_producto || '');
    const fecha = iso(e.fecha);
    if (!id_producto || !/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !Number.isFinite(Number(e.cajas)) || Number(e.cajas) <= 0) continue;
    const clave = `${id_producto}|${fecha}`;
    compromisos.set(clave, (compromisos.get(clave) || 0) + cantidad(e.cajas));
  }
  const porProducto = new Map();
  for (const [clave, cajas] of compromisos) {
    const [id_producto, fecha] = clave.split('|');
    if (!porProducto.has(id_producto)) porProducto.set(id_producto, []);
    porProducto.get(id_producto).push({id_producto, fecha, cajas});
  }
  const resultados = [];
  for (const [id_producto, fechas] of porProducto) {
    const envios = guias.flatMap(g => (g.lineas || [])
      .filter(l => l.id_producto === id_producto)
      .map(l => ({tipo: 'despacho', disponible: iso(g.fecha), vence: '9999-12-31', restante: cantidad(l.cajas)})))
      .filter(g => g.restante > 0);
    const fisicos = lotes.filter(l => l.id_producto === id_producto && l.calidad === 'LIBERADO')
      .map(l => ({tipo: 'lote', disponible: fechaHoy, vence: iso(l.fecha_vencimiento), restante: cantidad(l.cajas)}))
      .filter(l => l.restante > 0 && /^\d{4}-\d{2}-\d{2}$/.test(l.vence));
    const liberados = produccion.filter(p => p.id_producto === id_producto && p.estado === 'LIBERADA')
      .map(p => ({tipo: 'liberada', disponible: iso(p.fecha_disponibilidad), vence: '9999-12-31', restante: cantidad(p.cajas)}));
    const condicionales = produccion.filter(p => p.id_producto === id_producto && p.estado !== 'LIBERADA')
      .map(p => ({tipo: 'condicional', disponible: iso(p.fecha_disponibilidad), vence: '9999-12-31', restante: cantidad(p.cajas)}));
    // FEFO: priorizar lotes que vencen antes para no reservarlos ficticiamente para una fecha posterior.
    fisicos.sort((a,b) => a.vence.localeCompare(b.vence));
    envios.sort((a,b) => a.disponible.localeCompare(b.disponible));
    liberados.sort((a,b) => a.disponible.localeCompare(b.disponible));
    condicionales.sort((a,b) => a.disponible.localeCompare(b.disponible));
    const tomar = (fuentes, fecha, requerido, permitirInventario) => {
      let asignadas = 0;
      for (const s of fuentes) {
        if (asignadas >= requerido) break;
        if (s.disponible && s.disponible > fecha) continue;
        if (s.vence <= fecha) continue;
        if (!permitirInventario && s.tipo !== 'despacho') continue;
        const n = Math.min(requerido - asignadas, s.restante);
        s.restante -= n;
        asignadas += n;
      }
      return asignadas;
    };
    for (const e of fechas.sort((a,b) => a.fecha.localeCompare(b.fecha))) {
      const enPlazo = !fechaHoy || e.fecha >= fechaHoy;
      let pendiente = e.cajas;
      const despachado = tomar(envios, e.fecha, pendiente, true); pendiente -= despachado;
      const desdeLotes = enPlazo ? tomar(fisicos, e.fecha, pendiente, true) : 0; pendiente -= desdeLotes;
      const desdeProduccion = enPlazo ? tomar(liberados, e.fecha, pendiente, true) : 0; pendiente -= desdeProduccion;
      const condicionado = enPlazo ? tomar(condicionales, e.fecha, pendiente, true) : 0; pendiente -= condicionado;
      const respaldado = despachado + desdeLotes + desdeProduccion;
      const faltante = pendiente;
      const estado = faltante > 0 ? (enPlazo ? 'RIESGO' : 'ATRASADA')
        : condicionado > 0 ? 'CONDICIONAL_QM'
        : despachado === e.cajas ? 'DESPACHADA'
        : 'RESPALDADA';
      resultados.push({
        id_producto, fecha: e.fecha, requeridas: e.cajas, despachadas: despachado,
        fisico_vigente: desdeLotes, produccion_liberada: desdeProduccion,
        pendiente_calidad: condicionado, respaldadas: respaldado, faltantes: faltante, estado
      });
    }
  }
  return resultados.sort((a,b) => a.fecha.localeCompare(b.fecha) || a.id_producto.localeCompare(b.id_producto));
}
