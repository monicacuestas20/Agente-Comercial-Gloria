import test from 'node:test';
import assert from 'node:assert/strict';
import {
  corteSimulacionPC3, fechasEscenarioPC3, sqlAjusteFechasPC3,
  ejecutarEnEscenarioPC3, fechaCortePC3
} from '../lib/escenario.js';

const ESQUEMA='demo_0123456789abcdef0123456789abcdef';

test('Mantiene exactamente las fechas sintéticas originales del caso PC3 (noviembre 2026)',()=>{
  const f=fechasEscenarioPC3('2026-11-13');
  assert.equal(f.primera,'2026-11-16');
  assert.equal(f.segunda,'2026-11-17');
  assert.equal(f.frescaVence,'2026-12-01');
  assert.equal(f.uhtVence,'2027-05-12');
  assert.equal(f.evaporadaVence,'2027-08-10');
});

test('Para la demo creada en diciembre 2026 todos los lotes se ajustan a enero 2027',()=>{
  const corte=corteSimulacionPC3('2026-12-08');
  assert.equal(corte,'2027-01-15');
  const f=fechasEscenarioPC3(corte);
  assert.equal(f.primera,'2027-01-18');
  assert.equal(f.segunda,'2027-01-19');
  for(const fecha of [f.uhtVence,f.evaporadaVence,f.frescaVence]){
    assert.ok(fecha>f.segunda,`Vencimiento ${fecha} debe ser posterior a las dos entregas`);
  }
  const sql=sqlAjusteFechasPC3(ESQUEMA,corte);
  for(const lote of ['LOT-FRE-01','LOT-UHT-01','LOT-UHT-02','LOT-EVA-01'])
    assert.ok(sql.includes(`WHEN '${lote}' THEN DATE`),`Debe ajustar ${lote}`);
  assert.ok(sql.includes(`DATE '${f.uhtVence}'`));
  assert.ok(sql.includes(`DATE '${f.evaporadaVence}'`));
  assert.ok(sql.includes(`DATE '${f.frescaVence}'`));
});

test('Solo afecta al esquema aislado de la sesión y conserva el marcador de ajuste único',()=>{
  const sql=sqlAjusteFechasPC3(ESQUEMA,'2027-01-15');
  assert.ok(sql.includes(`"${ESQUEMA}".stock_lotes`));
  assert.ok(sql.includes(`"${ESQUEMA}".pc3_mantenimiento`));
  assert.ok(!sql.includes('UPDATE public.'));
  assert.ok(sql.includes("pc3_mantenimiento WHERE fecha=DATE '2026-11-13'"));
  assert.throws(()=>sqlAjusteFechasPC3('public','2027-01-15'),/Parámetros de ajuste inválidos/);
});

test('No mezcla el reloj de una sesión con otra',async()=>{
  assert.equal(fechaCortePC3(),'2026-11-13');
  await ejecutarEnEscenarioPC3(true,async()=>{
    assert.equal(fechaCortePC3(),'2027-01-15');
  },'2027-01-15');
  assert.equal(fechaCortePC3(),'2026-11-13');
});
