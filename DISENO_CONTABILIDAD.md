# Diseño: contabilidad automática y los cuatro estados financieros

Estado: **propuesta de diseño, sin implementar**. Parte de lo que ya existe (`lib/fin-contable.js`, tabla `asientos`, cierre de periodo, `sql/12`) y lo extiende. Las decisiones marcadas **[D]** tienen una recomendación por defecto; si no hay objeción se toma esa.

## 1. Objetivo y principios

Que **cada hecho económico** del sistema (recepción de insumos, producción, despacho, factura, cobro, nota de crédito, compra, pago, gasto) genere **solos** sus asientos contables, y que de esos asientos salgan los **cuatro estados financieros** (estado de resultados, balance general, estado de flujos de efectivo y estado de cambios en el patrimonio) y el **flujo de caja proyectado**.

1. **Nadie digita asientos.** Un asiento nace de un evento mediante una regla de contabilización; no se crea ni se edita a mano.
2. **Partida doble verificada**: debe = haber o el asiento no se registra (también en la base de datos).
3. **Trazabilidad**: cada línea apunta a su documento de origen (pedido, factura, OC, recepción…) y a la versión de la regla que la generó.
4. **Inmutable**: un error se corrige con un asiento de **reversa** y uno nuevo, nunca con UPDATE/DELETE.
5. **Idempotente**: un mismo evento no puede contabilizarse dos veces (`UNIQUE(evento, documento)`).
6. **No altera los flujos operativos.** La contabilidad *lee* o *escucha*; si falla una regla, la operación sigue y el evento queda pendiente con alerta (nunca se bloquea un despacho por un problema contable).
7. **La IA no contabiliza.** Solo reglas deterministas; la Jefatura de Finanzas supervisa, el cierre lo firma una persona.

## 2. Plan de cuentas (PCGE simplificado)

Se amplía el actual (10, 12, 21, 40, 42, 60, 69, 70). Cada cuenta lleva **naturaleza** (deudora/acreedora), **rubro del estado** (dónde aparece en ER/BG) y, si es de efectivo, **rubro de flujo**.

| Clase | Cuentas | Uso |
|---|---|---|
| Activo | 10 Efectivo · 12 Cuentas por cobrar · 20 Mercaderías/devoluciones · 24 Materias primas · 25 Materiales auxiliares y envases · 23 Productos en proceso · 21 Productos terminados · 33 Maquinaria y equipo · 39 Depreciación acumulada · 40 (crédito fiscal IGV) | |
| Pasivo | 40 IGV por pagar · 40 Impuesto a la renta por pagar · 42 Cuentas por pagar comerciales · 42 sub «Recepciones por facturar» (cuenta puente del cotejo a tres vías) · 12 sub «Anticipos de clientes» | |
| Patrimonio | 50 Capital · 59 Resultados acumulados · 59 Resultado del ejercicio | |
| Gastos | 60 Compras (solo si no hay inventario perpetuo) · 61 Variación de existencias · 63 Servicios · 65 Otros gastos de gestión (mermas, ajustes) · 68 Depreciación · 69 Costo de ventas · 88 Impuesto a la renta | |
| Ingresos | 70 Ventas (netas de notas de crédito) · 75 Otros ingresos | |

Se guarda en una tabla (`plan_cuentas`), no en código, para que el contador la vea y la amplíe.

## 3. Eventos y reglas de contabilización

Una **regla** = `evento → líneas (cuenta, lado, base)`, donde `base` es un importe del evento (`subtotal`, `igv`, `total`, `costo`, `monto`). Las reglas están en la tabla `reglas_contables` (versionadas) y un resolutor puro las aplica.

| Origen (módulo) | Evento | Debe | Haber |
|---|---|---|---|
| Almacén | Recepción de insumo/envase | 25 (o 24) valor recibido | 42-puente «recepciones por facturar» |
| Finanzas (cotejo OK) | Factura de proveedor aprobada | 42-puente · 40 IGV crédito | 42 CxP total |
| Producción | Consumo de insumos a proceso | 23 | 24 / 25 |
| Producción | Producto terminado liberado | 21 (costo estándar) | 23 |
| Comercial/Finanzas | Factura de venta | 12 total | 70 subtotal · 40 IGV |
| Transporte/Almacén | Entrega (salida de producto) | 69 costo | 21 |
| Finanzas | Anticipo del cliente | 10 | 12-anticipos |
| Finanzas | Cobro | 10 | 12 |
| Finanzas | Nota de crédito | 70 base · 40 IGV | 12 |
| Almacén | Devolución con reingreso | 21 | 69 |
| Almacén | Merma / baja | 65 | 21 / 25 |
| Finanzas | Pago a proveedor (lote) | 42 | 10 |
| Finanzas | Gasto aprobado y facturado | 63 / 65 · 40 | 42 |
| Contabilidad | Depreciación mensual | 68 | 39 |
| Contabilidad | Liquidación mensual de IGV | 40 IGV por pagar | 40 crédito fiscal |
| Contabilidad | Provisión de impuesto a la renta | 88 | 40 IR por pagar |
| Contabilidad | Cierre del ejercicio | 7x, 6x, 88 | 59 resultado del ejercicio |
| Jefatura | Apertura (saldos iniciales) | 10, 21, 25, 33… | 50, 59, 42… |

**[D1] Inventario perpetuo** (recomendado): los insumos entran a existencias (24/25) en la recepción y el costo de ventas se reconoce en la entrega. Hoy el sistema lleva compras directo a la cuenta 60; con perpetuo ya no.
**[D2] Costo del producto terminado**: costo estándar `productos.costo` (ya existe), sin planilla ni costos indirectos reales. La diferencia contra el costo real de insumos va a 61/65.
**[D3] Anticipos**: se registran como pasivo «anticipos de clientes» y se aplican contra la factura final (coherente con el flujo de anticipo existente).
**[D4] IGV 18 %** y **IR 29,5 %** como parámetros contables editables por la Jefatura.

## 4. Modelo de datos (nuevo `sql/13_contabilidad.sql`)

Mismo patrón de siempre: función `public.demo_conta_configurar(uuid)` que llama a `demo_fin_configurar` y crea las tablas en el esquema de la simulación. **No modifica ninguna tabla de Comercial, Almacén o Transporte.**

```sql
plan_cuentas      (codigo PK, nombre, tipo CHECK(ACTIVO|PASIVO|PATRIMONIO|INGRESO|GASTO),
                   naturaleza CHECK(D|A), rubro_estado, rubro_flujo, activa)
periodos          (periodo PK 'AAAA-MM', estado CHECK(ABIERTO|CERRADO), cerrado_por, cerrado_en)
reglas_contables  (id, evento, version, lineas jsonb [{cuenta,lado,base}], vigente, UNIQUE(evento,version))
eventos_contables (id, modulo, evento, id_documento, fecha, importes jsonb, estado
                   CHECK(PENDIENTE|CONTABILIZADO|SIN_REGLA|ERROR), error, UNIQUE(evento,id_documento))
asientos          (id, numero 'AS-AAAAMM-0001', fecha, periodo, origen_modulo, origen_documento,
                   id_evento, regla_version, glosa, estado CHECK(REGISTRADO|REVERTIDO), reversa_de,
                   creado_por, creado_en)
asiento_lineas    (id, id_asiento FK, linea, cuenta FK plan_cuentas, debe, haber, id_tercero,
                   rubro_efectivo, CHECK((debe=0) <> (haber=0)))
movimientos_inventario (id, fecha, tipo, id_item, cantidad, costo_unitario, valor, id_documento)  -- kardex valorizado
activos_fijos     (id, descripcion, costo, vida_util_meses, fecha_alta, cuenta)
parametros_contables (clave, valor)   -- igv, tasa_ir, metodo_costo
```

Garantías en la base de datos: (a) trigger diferido que exige `SUM(debe)=SUM(haber)` por asiento; (b) trigger de solo-altas en `asientos` y `asiento_lineas` (reutiliza `public.pc4_bitacora_solo_altas()`); (c) trigger que rechaza asientos en un `periodo` CERRADO; (d) `UNIQUE(evento, id_documento)` para la idempotencia.

**Migración:** la tabla `asientos` actual (líneas en `jsonb`, de `sql/12`) pasa a líneas normalizadas en `asiento_lineas`, que serían la fuente de verdad (más fácil de consultar para mayor y estados). La función de migración convierte lo existente.

## 5. Cómo se genera automáticamente

```
 módulo (Almacén, Finanzas…) ──(misma transacción)──► eventos_contables [PENDIENTE]
                                                              │
                                      contabilizador (reglas)─┤
                                                              ▼
                                     asientos + asiento_lineas [CONTABILIZADO]
```

* Cada acción de un módulo que cambia la economía **emite un evento contable** en la misma transacción (patrón *outbox*): si la operación se revierte, el evento también.
* Un **contabilizador** (función pura) lee los eventos pendientes, busca la regla vigente, calcula los importes y registra el asiento. Corre **al terminar cada acción** (sin cron: el despliegue es serverless) y existe el botón «Contabilizar» como red de seguridad, idempotente.
* Un evento sin regla o con asiento que no cuadra queda en `SIN_REGLA`/`ERROR` con alerta para la Jefatura de Finanzas; **no bloquea** la operación.
* **Para no alterar los flujos de Mónica**, donde ya hay un documento persistido (facturas, cobros, cuentas por cobrar, OC, recepciones, facturas de proveedor, pagos) el contabilizador los **lee** como hoy; solo donde hoy no queda rastro (movimientos de Almacén y producción) se necesita un punto de emisión mínimo. **Fase 0** averigua qué deja persistido Almacén (`stock_lotes`, `plan_produccion`, preparaciones) antes de tocar nada.

## 6. Los cuatro estados y el flujo de caja

Todos son **funciones puras** sobre `asientos`/`asiento_lineas` (testeables sin base de datos), por periodo y acumulado.

1. **Estado de resultados**: ventas netas (70 − NC) − costo de ventas (69) = utilidad bruta; − gastos (63, 65, 68) = utilidad operativa; − IR (88) = utilidad neta. Margen por producto reutilizando `margenFactura`.
2. **Balance general**: Activo (10, 12, 2x, 33−39, crédito fiscal) = Pasivo (40, 42, anticipos) + Patrimonio (50, 59 + resultado del periodo). **Control obligatorio: activo = pasivo + patrimonio**; si no cuadra, no se puede cerrar.
3. **Estado de flujos de efectivo** (método directo): cada línea sobre la cuenta 10 lleva su `rubro_efectivo` — operación (cobros a clientes, pagos a proveedores, gastos, impuestos), inversión (compra de activos), financiamiento (aportes, préstamos). **Control: efectivo final = saldo de la cuenta 10 del balance.** Se puede añadir la conciliación por método indirecto.
4. **Estado de cambios en el patrimonio**: movimiento de 50 y 59 por columnas (capital, resultados acumulados, resultado del ejercicio): saldo inicial + aportes + utilidad neta − dividendos = saldo final.
5. **Flujo de caja proyectado**: parte del **saldo contable de la cuenta 10** (hoy es el del extracto) y proyecta cobros (CxC por vencimiento y promesa de pago), pagos (CxP, lotes), IGV e IR por pagar, depreciación excluida (no es caja) y gastos recurrentes configurables. Escenarios base/pesimista (cobros +15 días de retraso). Muestra **proyectado vs. real** al cerrar cada periodo.

## 7. Pantallas (sin tocar las de Mónica)

Nueva sección **«Contabilidad»** dentro de la pestaña ▤ Finanzas (Jefatura de Finanzas): plan de cuentas, libro diario con filtro por módulo/documento (clic en un asiento → documento de origen), mayor, balance de comprobación, los cuatro estados con sus controles en verde/rojo, eventos pendientes o sin regla, cierre de periodo (firma de la Jefatura) y flujo de caja proyectado. El Agente de Finanzas muestra sus asientos del día; Almacén, Transporte y los demás **no cambian de pantalla**.

## 8. Fases de construcción

| Fase | Entrega | Criterio de aceptación |
|---|---|---|
| 0 | Inventario de qué persiste Almacén/Producción y confirmación de D1–D4 | Lista de eventos con su origen de datos |
| 1 | `sql/13`: plan de cuentas, reglas, asientos normalizados, apertura, migración; ventas, cobros, NC, compras, pagos y gastos por reglas | Todo asiento cuadra; idempotencia; periodo cerrado rechaza |
| 2 | Inventarios: kardex valorizado, recepción de insumos, consumo, producto terminado, entrega, merma | Valor del kardex = saldo de 21/24/25 |
| 3 | Los 4 estados | Activo = Pasivo + Patrimonio; EFE final = caja; ECP cuadra con 59 |
| 4 | Flujo de caja proyectado y proyectado-vs-real | Saldo inicial = cuenta 10 |
| 5 | Pantallas de Contabilidad y cierre | Recorrido completo en el navegador |

Pruebas en cada fase: invariantes (balance cuadrado, A = P + Pat), idempotencia, reversas, periodo cerrado y un caso extremo a extremo (compra de envases → producción → venta → cobro → estados).

## 9. Fuera de alcance (por ahora)

Planilla y costos indirectos reales, libros electrónicos (PLE/SUNAT), activos fijos con revaluación, múltiples monedas y consolidación. Se pueden añadir sobre este mismo modelo.
