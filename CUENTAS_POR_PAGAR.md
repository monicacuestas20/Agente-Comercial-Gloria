# Cuentas por pagar y proveedores

Reemplaza el flujo `compras_insumos` (pantallas "Abastecimiento" y "Finanzas · CxP").

- **Instalación:** ejecutar `sql/11_cuentas_por_pagar.sql` en Supabase (crea `demo_cxp_configurar`). `sql/10_compras_insumos.sql` queda sin uso.
- **Flujo:** Planeamiento/Mantenimiento emiten la OC con precios del catálogo del proveedor → Almacén registra la recepción → el proveedor emite su factura desde su portal (rol 🚚 Proveedor) → el Agente de Finanzas cotejará OC–recepción–factura. Diferencias: incidencia; excepción → Jefatura de Finanzas. Pagos por lote hasta `lote_pago_max` (S/ 20 000) con proveedor verificado.
- **Caja:** el agente no valida caja; el lote solo se autoriza si una persona informa el saldo, si no escala a la Jefatura.
- **Sin cambios:** Almacén, Transporte, Orquestador, CEO, Comercial y facturación/cobro al cliente.
- **Demo:** botón para cargar 3 proveedores de envases y su catálogo.
