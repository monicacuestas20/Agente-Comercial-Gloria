# Plan de mejora WMS → TMS — Agente Comercial Gloria

> Documento de planificación académica, no implementación. Los escenarios, ubicaciones y documentos son sintéticos. No reemplaza la emisión real de GRE ante SUNAT.

## Alcance acordado
- Conservar WMS 01 (fechas/vencimientos), WMS 02 (disponibilidad por fecha) y WMS 03 (picking y packing separados).
- Simplificar selector de demostración a **Venta normal** y **Prueba**; asegurar que Prueba use fechas sintéticas consistentes sin afectar venta normal ni datos globales.
- Agregar inventario por producto/lote/ubicación con capacidad, calidad, fecha de vencimiento y disponibilidad; no inventar ubicaciones reales de Gloria.
- Mostrar estado y bitácora correlacionada entre pedido, WMS, TMS y ERP.
- Separar el borrador de la guía de remisión de su emisión simulada y del seguimiento de su entrega; no editar retroactivamente la guía emitida para marcar recepción.

## Secuencia propuesta
1. **ERP → WMS:** orden de preparación aprobada, identificador del pedido, líneas por producto, cantidades y fechas prometidas.
2. **WMS:** validación por fecha, FEFO, vigencia, ubicación, reservas y liberación de QM.
3. **WMS:** picking por lote y ubicación; packing confirmado con evidencia y responsable.
4. **WMS → TMS:** solicitud de planificación de traslado con carga lista físicamente, peso, volumen, requisitos de temperatura y fecha comprometida.
5. **TMS:** asigna vehículo y conductor aptos, capacidad, ruta y ventana. Responde plan confirmado o causa de rechazo.
6. **WMS / Despacho:** prepara y confirma datos documentales; **emite guía de remisión simulada del remitente antes de la salida**, asociada a vehículo y carga. En una integración tributaria real se requerirían validaciones de SUNAT.
7. **WMS → TMS:** transmite identificador y datos inmutables de guía emitida.
8. **TMS:** valida documentación, autoriza y registra salida y seguimiento.
9. **TMS → ERP/CRM:** comunica entrega, fecha real y POD con acuse de recepción; seguimiento logístico cambia a ENTREGADA sin modificar campos de la guía emitida.

## Contrato mínimo de evento
- id_evento único (idempotencia), id_pedido, id_carga, id_guia (si existe)
- tipo_evento, sistema_origen, sistema_destino, estado, versión
- fecha_hora_simulada, fecha_hora_registro, responsable
- payload validado y resultado/error; correlación a evento previo

## Controles para no romper casos
- Nunca tratar producción programada o pendiente de QM como stock físico utilizable.
- No permitir una salida sin packing, vehículo apto, autorización comercial aplicable y guía emitida.
- Distinguir entregas parciales pactadas de entregas parciales renegociadas, que exigen aceptación/autoridad.
- Conservar trazabilidad por línea de pedido y por fecha, sin números 360/340/20 fijos en las reglas generales.
- Ejecutar `npm test` y `npm run check` en Codespaces o CI antes de aprobar cualquier PR.
- No tocar `main`, configuraciones de Vercel, variables de entorno ni Supabase sin un plan y revisión explícita.
