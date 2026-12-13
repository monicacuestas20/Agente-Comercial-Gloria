-- FINANZAS AMPLIADA: cobranza y mora (FIN-05), notas de crédito (FIN-09), banco (FIN-07), caja (FIN-12), gastos (FIN-15),
-- asientos y cierre (FIN-13). Ejecutar DESPUÉS de 11_cuentas_por_pagar.sql.
-- Solo LEE facturas, cuentas_por_cobrar y cobros del recorrido post-pedido: nunca las modifica. Todo lo nuevo (promesas, prórrogas,
-- notas de crédito, extractos, asientos…) vive en tablas propias de cada simulación. Idempotente; datos sintéticos.

CREATE OR REPLACE FUNCTION public.demo_fin_configurar(p_id uuid)
RETURNS void LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE
  v_sc text;
BEGIN
  PERFORM public.demo_cxp_configurar(p_id);
  PERFORM pg_advisory_xact_lock(hashtextextended('fin-' || p_id::text, 0));
  SELECT esquema INTO v_sc FROM public.demo_sesiones WHERE id_sesion=p_id;
  IF v_sc IS NULL OR v_sc <> 'demo_' || replace(p_id::text,'-','') THEN
    RAISE EXCEPTION 'La sesión de demostración no está inicializada';
  END IF;
  IF to_regclass(format('%I.cierres_periodo',v_sc)) IS NOT NULL THEN RETURN; END IF;

  EXECUTE format($q$CREATE TABLE IF NOT EXISTS %I.promesas_pago (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), id_pedido uuid NOT NULL, id_cxc uuid NOT NULL,
    fecha_promesa date NOT NULL, monto numeric(12,2) NOT NULL CHECK (monto>0), registrada_por text NOT NULL,
    creado_en timestamptz NOT NULL DEFAULT now())$q$,v_sc);
  -- La prórroga NO cambia cuentas_por_cobrar: el vencimiento efectivo es el de la última prórroga.
  EXECUTE format($q$CREATE TABLE IF NOT EXISTS %I.prorrogas (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), id_pedido uuid NOT NULL, id_cxc uuid NOT NULL,
    dias integer NOT NULL CHECK (dias>0), vencimiento_anterior date NOT NULL, vencimiento_nuevo date NOT NULL,
    autorizado_por text NOT NULL, creado_en timestamptz NOT NULL DEFAULT now())$q$,v_sc);
  -- La suspensión por mora se registra y se avisa; no bloquea el flujo comercial.
  EXECUTE format($q$CREATE TABLE IF NOT EXISTS %I.suspensiones_credito (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), id_cliente text NOT NULL, activa boolean NOT NULL, motivo text,
    creado_en timestamptz NOT NULL DEFAULT now())$q$,v_sc);
  -- La nota de crédito NO cambia cuentas_por_cobrar: el saldo neto = saldo del recorrido − reduce_cxc.
  EXECUTE format($q$CREATE TABLE IF NOT EXISTS %I.notas_credito (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), id_pedido uuid NOT NULL, id_factura uuid NOT NULL, id_cxc uuid,
    numero text NOT NULL UNIQUE, fecha date NOT NULL, motivo text NOT NULL, monto numeric(12,2) NOT NULL CHECK (monto>0),
    reduce_cxc numeric(12,2) NOT NULL DEFAULT 0, saldo_a_favor numeric(12,2) NOT NULL DEFAULT 0,
    estado text NOT NULL DEFAULT 'EMITIDA' CHECK (estado IN ('EMITIDA','ANULADA')), autorizado_por text NOT NULL,
    creado_en timestamptz NOT NULL DEFAULT now())$q$,v_sc);
  EXECUTE format($q$CREATE TABLE IF NOT EXISTS %I.extractos_bancarios (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), referencia text NOT NULL, fecha_desde date NOT NULL, fecha_hasta date NOT NULL,
    saldo_inicial numeric(14,2), saldo_final numeric(14,2), lineas jsonb NOT NULL, resultado jsonb NOT NULL,
    cargado_por text NOT NULL, creado_en timestamptz NOT NULL DEFAULT now())$q$,v_sc);
  EXECUTE format($q$CREATE TABLE IF NOT EXISTS %I.proyecciones_caja (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), fecha date NOT NULL, saldo_inicial numeric(14,2) NOT NULL,
    movimientos jsonb NOT NULL, resultado jsonb NOT NULL, creado_en timestamptz NOT NULL DEFAULT now())$q$,v_sc);
  EXECUTE format($q$CREATE TABLE IF NOT EXISTS %I.solicitudes_gasto (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), solicitante text NOT NULL, concepto text NOT NULL,
    monto numeric(12,2) NOT NULL CHECK (monto>0), id_proveedor uuid NOT NULL,
    estado text NOT NULL CHECK (estado IN ('APROBADA','ESCALADA','RECHAZADA')), id_oc uuid, regla text, nivel text,
    decidido_por text, creado_en timestamptz NOT NULL DEFAULT now())$q$,v_sc);
  EXECUTE format($q$CREATE TABLE IF NOT EXISTS %I.asientos (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tipo text NOT NULL, id_documento text NOT NULL, fecha date NOT NULL,
    periodo text NOT NULL, glosa text NOT NULL, lineas jsonb NOT NULL, creado_en timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tipo,id_documento))$q$,v_sc);
  EXECUTE format($q$CREATE TABLE IF NOT EXISTS %I.cierres_periodo (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), periodo text NOT NULL, estado text NOT NULL CHECK (estado IN ('PREPARADO','CERRADO')),
    resultado jsonb NOT NULL, preparado_por text NOT NULL, firmado_por text, firmado_en timestamptz,
    creado_en timestamptz NOT NULL DEFAULT now())$q$,v_sc);
  EXECUTE format('CREATE UNIQUE INDEX IF NOT EXISTS ux_cierre_cerrado ON %I.cierres_periodo (periodo) WHERE estado=%L',v_sc,'CERRADO');
END;
$$;
REVOKE ALL ON FUNCTION public.demo_fin_configurar(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.demo_fin_configurar(uuid) TO postgres;

SELECT 'Finanzas ampliada instalada: public.demo_fin_configurar(uuid)' AS estado;
