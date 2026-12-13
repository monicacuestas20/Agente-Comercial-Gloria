# Cuentas por pagar y proveedores

Reemplaza el flujo `compras_insumos` (pantallas "Abastecimiento" y "Finanzas · CxP").

- **Instalación:** ejecutar `sql/11_cuentas_por_pagar.sql` en Supabase (crea `demo_cxp_configurar`). `sql/10_compras_insumos.sql` queda sin uso.
- **Flujo:** Planeamiento/Mantenimiento emiten la OC con precios del catálogo del proveedor → Almacén registra la recepción → el proveedor emite su factura desde su portal (rol 🚚 Proveedor) → el Agente de Finanzas cotejará OC–recepción–factura. Diferencias: incidencia; excepción → Jefatura de Finanzas. Pagos por lote hasta `lote_pago_max` (S/ 20 000) con proveedor verificado.
- **Caja:** el agente no valida caja; el lote solo se autoriza si una persona informa el saldo, si no escala a la Jefatura.
- **Sin cambios:** Almacén, Transporte, Orquestador, CEO, Comercial y facturación/cobro al cliente.
- **Demo:** botón para cargar 3 proveedores de envases y su catálogo.

## Finanzas ampliada (cobranza, notas de crédito, banco, caja, gastos y contabilidad)

Instalación: ejecutar también `sql/12_finanzas_ampliada.sql` (incluye al 11). Si solo está el 11, las cuentas por pagar siguen funcionando y estas secciones muestran el aviso de instalación.

**No afecta a otros flujos.** Solo *lee* `facturas`, `cuentas_por_cobrar` y `cobros` del recorrido post-pedido. La prórroga, la nota de crédito y la suspensión por mora se guardan en tablas propias y se aplican en el panel de Finanzas (vencimiento efectivo y saldo neto); no cambian la cuenta del recorrido ni el flujo de Comercial, Almacén o Transporte.

| Flujo | Qué hace el Agente de Finanzas | Qué decide la Jefatura de Finanzas |
|---|---|---|
| FIN-05 Cobranza y mora | Recordatorios, antigüedad, promesas de pago, prórroga hasta `prorroga_max_dias` (una vez por factura), suspensión del crédito por mora (se registra y avisa) | Prórroga fuera de facultad; mora crítica |
| FIN-09 Notas de crédito | Emite hasta `nc_max_monto`; no más de lo facturado | NC sobre el tope |
| FIN-07 Banco | Concilia un extracto contra cobros y pagos; ajustes hasta `ajuste_bancario_max`; abonos sin factura quedan por identificar | Duplicados del banco y diferencias sobre el tope |
| FIN-12 Caja | Proyecta cobros (con promesas) y pagos; alerta bajo `caja_minima`; el saldo del último extracto es la caja con que autoriza lotes de pago | — |
| FIN-15 Gastos | Mantenimiento solicita; hasta `gasto_max` genera una OC de Mantenimiento | Gasto sobre el tope |
| FIN-13 Asientos y cierre | Un asiento por documento; prepara el cierre | **Firma el cierre** (solo si los auxiliares cuadran y no hay casos abiertos) |

Todos los topes (FIN-xx) se editan en la pantalla de la Jefatura de Finanzas y cada cambio queda en la bitácora.

**Fuera de alcance por ahora:** líneas de crédito (FIN-02), condición de facturación y compuerta financiera (FIN-03/04) y aplicación de abonos (FIN-06): su equivalente ya existe en el flujo comercial de este sistema y no se modificó.
