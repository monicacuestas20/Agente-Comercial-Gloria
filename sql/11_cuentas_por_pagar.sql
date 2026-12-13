-- CUENTAS POR PAGAR Y PROVEEDORES: proveedor → catálogo → orden de compra → recepción de Almacén → factura del proveedor →
-- cotejo a tres vías → cuenta por pagar → lote de pago → pago. Lo que excede la facultad del agente lo decide la Jefatura de Finanzas.
-- Ejecutar DESPUÉS de 01 a 10. Solo crea una función en public; cada simulación crea sus tablas en SU esquema demo_<uuid> la primera
-- vez que se usa (idempotente, nunca reinicia lo registrado). No toca ninguna tabla existente (ni compras_insumos de 10). Datos sintéticos.

CREATE OR REPLACE FUNCTION public.demo_cxp_configurar(p_id uuid)
RETURNS void LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE
  v_sc text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('cxp-' || p_id::text, 0));
  SELECT esquema INTO v_sc FROM public.demo_sesiones WHERE id_sesion=p_id;
  IF v_sc IS NULL OR v_sc <> 'demo_' || replace(p_id::text,'-','') THEN
    RAISE EXCEPTION 'La sesión de demostración no está inicializada';
  END IF;
  -- Marcador de instalación completa: la última tabla creada.
  IF to_regclass(format('%I.bitacora_compras',v_sc)) IS NOT NULL THEN RETURN; END IF;

  -- Topes que fija la Jefatura de Finanzas (se superponen a los valores por defecto del código).
  EXECUTE format($q$CREATE TABLE IF NOT EXISTS %I.parametros_finanzas (
    clave text PRIMARY KEY, valor jsonb NOT NULL, actualizado_por text, actualizado_en timestamptz NOT NULL DEFAULT now())$q$,v_sc);
  -- Casos que el agente escala a la Jefatura de Finanzas (o que resuelve él mismo).
  EXECUTE format($q$CREATE TABLE IF NOT EXISTS %I.casos_finanzas (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), id_pedido uuid, id_documento text,
    tipo text NOT NULL, motivo text NOT NULL,
    estado text NOT NULL DEFAULT 'ABIERTA' CHECK (estado IN ('ABIERTA','EN_REVISION','RESUELTA')),
    responsable text NOT NULL, nivel text, ruta jsonb, evidencia jsonb NOT NULL DEFAULT '{}'::jsonb, expediente jsonb, decision jsonb,
    escalado_por text, decidido_por text, creado_en timestamptz NOT NULL DEFAULT now(), resuelto_en timestamptz)$q$,v_sc);
  EXECUTE format('CREATE INDEX IF NOT EXISTS ix_casos_responsable ON %I.casos_finanzas (responsable,estado)',v_sc);
  -- Proveedores: los registra Finanzas. Un proveedor nuevo o con cuenta bancaria sin verificar exige a la Jefatura en su primer pago.
  EXECUTE format($q$CREATE TABLE IF NOT EXISTS %I.proveedores (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ruc text NOT NULL UNIQUE, razon_social text NOT NULL,
    cuenta_bancaria text NOT NULL, cuenta_verificada boolean NOT NULL DEFAULT false,
    estado text NOT NULL DEFAULT 'ACTIVO' CHECK (estado IN ('ACTIVO','BLOQUEADO')),
    creado_en timestamptz NOT NULL DEFAULT now())$q$,v_sc);
  -- Catálogo: lo que ofrece cada proveedor y a qué precio (sin IGV). El precio de la orden y de la factura sale de aquí.
  EXECUTE format($q$CREATE TABLE IF NOT EXISTS %I.catalogo_proveedor (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), id_proveedor uuid NOT NULL REFERENCES %I.proveedores(id),
    producto text NOT NULL, precio_unitario numeric(12,2) NOT NULL CHECK (precio_unitario>0),
    creado_en timestamptz NOT NULL DEFAULT now())$q$,v_sc,v_sc);
  -- Órdenes de compra (Planeamiento o Mantenimiento): primera vía del cotejo.
  EXECUTE format($q$CREATE TABLE IF NOT EXISTS %I.ordenes_compra (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), numero text NOT NULL UNIQUE, id_proveedor uuid NOT NULL,
    origen text NOT NULL CHECK (origen IN ('PLANEAMIENTO','MANTENIMIENTO')), descripcion text NOT NULL,
    cantidad numeric(12,2) NOT NULL CHECK (cantidad>0), precio_unitario numeric(14,4) NOT NULL CHECK (precio_unitario>0),
    subtotal numeric(14,2) NOT NULL, estado text NOT NULL DEFAULT 'EMITIDA' CHECK (estado IN ('EMITIDA','CERRADA','CANCELADA')),
    solicitado_por text NOT NULL, fecha date NOT NULL, creado_en timestamptz NOT NULL DEFAULT now())$q$,v_sc);
  -- Recepciones aceptadas por Almacén: segunda vía del cotejo (admite recepciones parciales).
  EXECUTE format($q$CREATE TABLE IF NOT EXISTS %I.recepciones_compra (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), numero text NOT NULL UNIQUE, id_oc uuid NOT NULL,
    cantidad numeric(12,2) NOT NULL CHECK (cantidad>0), fecha date NOT NULL, recibido_por text NOT NULL,
    creado_en timestamptz NOT NULL DEFAULT now())$q$,v_sc);
  -- Facturas que envía el proveedor y resultado del cotejo. Nunca se borran: una corrección reemplaza a la anterior.
  EXECUTE format($q$CREATE TABLE IF NOT EXISTS %I.facturas_proveedor (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), numero text NOT NULL, id_proveedor uuid NOT NULL, id_oc uuid NOT NULL, reemplaza uuid,
    cantidad numeric(12,2) NOT NULL CHECK (cantidad>0), precio_unitario numeric(14,4) NOT NULL CHECK (precio_unitario>0),
    subtotal numeric(14,2) NOT NULL, igv numeric(14,2) NOT NULL, total numeric(14,2) NOT NULL,
    fecha date NOT NULL, vencimiento date NOT NULL,
    estado text NOT NULL DEFAULT 'REGISTRADA' CHECK (estado IN ('REGISTRADA','APROBADA','INCIDENCIA','REEMPLAZADA','ANULADA')),
    cotejo jsonb, creado_en timestamptz NOT NULL DEFAULT now(), UNIQUE (id_proveedor,numero))$q$,v_sc);
  EXECUTE format($q$CREATE TABLE IF NOT EXISTS %I.cuentas_por_pagar (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), id_factura_prov uuid NOT NULL UNIQUE, id_proveedor uuid NOT NULL, numero text NOT NULL,
    monto numeric(14,2) NOT NULL CHECK (monto>0), saldo numeric(14,2) NOT NULL CHECK (saldo>=0), vencimiento date NOT NULL,
    estado text NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE','PARCIAL','PAGADA')),
    creado_en timestamptz NOT NULL DEFAULT now())$q$,v_sc);
  -- Lotes de pago (propuesta, autorización dentro del tope y ejecución) y pagos aplicados.
  EXECUTE format($q$CREATE TABLE IF NOT EXISTS %I.lotes_pago (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), numero text NOT NULL UNIQUE, fecha date NOT NULL, total numeric(14,2) NOT NULL,
    estado text NOT NULL DEFAULT 'AUTORIZADO' CHECK (estado IN ('AUTORIZADO','EJECUTADO','ANULADO')),
    items jsonb NOT NULL, autorizado_por text NOT NULL, regla text, creado_en timestamptz NOT NULL DEFAULT now())$q$,v_sc);
  EXECUTE format($q$CREATE TABLE IF NOT EXISTS %I.pagos_proveedor (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), numero text NOT NULL UNIQUE, id_lote uuid NOT NULL, id_cxp uuid NOT NULL, id_proveedor uuid NOT NULL,
    monto numeric(14,2) NOT NULL CHECK (monto>0), fecha date NOT NULL, referencia_banco text,
    creado_en timestamptz NOT NULL DEFAULT now())$q$,v_sc);
  EXECUTE format('CREATE INDEX IF NOT EXISTS ix_oc_proveedor ON %I.ordenes_compra (id_proveedor)',v_sc);
  EXECUTE format('CREATE INDEX IF NOT EXISTS ix_fp_oc ON %I.facturas_proveedor (id_oc)',v_sc);
  EXECUTE format('CREATE INDEX IF NOT EXISTS ix_cxp_venc ON %I.cuentas_por_pagar (vencimiento)',v_sc);
  -- Bitácora propia de compras y pagos: solo altas (reutiliza la función de solo lectura de sql/06).
  EXECUTE format($q$CREATE TABLE IF NOT EXISTS %I.bitacora_compras (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), evento text NOT NULL, id_documento text, agente text NOT NULL, rol text NOT NULL, actor text NOT NULL,
    accion text NOT NULL, regla text, nivel text, detalle jsonb NOT NULL DEFAULT '{}'::jsonb, fecha_sim date, creado_en timestamptz NOT NULL DEFAULT clock_timestamp())$q$,v_sc);
  EXECUTE format('DROP TRIGGER IF EXISTS cxp_bitacora_inmutable ON %I.bitacora_compras',v_sc);
  EXECUTE format('CREATE TRIGGER cxp_bitacora_inmutable BEFORE UPDATE OR DELETE ON %I.bitacora_compras FOR EACH ROW EXECUTE FUNCTION public.pc4_bitacora_solo_altas()',v_sc);
END;
$$;
REVOKE ALL ON FUNCTION public.demo_cxp_configurar(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.demo_cxp_configurar(uuid) TO postgres;

SELECT 'Cuentas por pagar y proveedores instalados: public.demo_cxp_configurar(uuid)' AS estado;
