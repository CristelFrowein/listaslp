import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { calculate, buildExport, mergeCosts, qualityName } from "../src/catalog.mjs";
import { createExport, lpHeaders, readWorkbook, parseSheets } from "../src/sheets.mjs";
import { endpoint, spreadsheetUrl } from "../src/remote.mjs";

const base = { provider:"Lista", name:"Módulo Samsung A03", quality:"OLED sin marco", ars:null, usd:null, stock:"", category:"modulos", subcategory:"", img:"" };
const settings = { lista:{ type:"manual",manual:1565 } };
const priced = (input,modules=true) => calculate({ ...base,...input },settings,{},modules).price;
test("costos, límite ARS, preferencia USD y stock",()=>{
  assert.equal(priced({ ars:0 }),0);
  assert.equal(priced({ ars:9999 }),12000);
  assert.equal(priced({ ars:10000 }),13000);
  assert.equal(priced({ ars:6000 },false),7800);
  assert.equal(priced({ ars:42000,usd:5 }),10172.5);
  assert.equal(priced({ ars:42000,usd:0 }),0);
  assert.equal(priced({ usd:40,stock:"SIN STOCK" }),0);
  assert.equal(calculate({...base,usd:5},{},{},true).price,null);
});

test("calidades equivalentes: toma el mayor precio y repite nombre para LP",async()=>{
  assert.equal(qualityName("(OLED SIN MARCO)"),qualityName("S/M OLED"));
  const rows = [
    { ...base, ars:20000 }, { ...base, provider:"Otro", quality:"Sin marco oled",ars:25000 },
    { ...base, quality:"OLED CON MARCO",ars:24000 }, { ...base, quality:"incell",stock:"Sin stock",ars:45000 },
  ];
  assert.equal(mergeCosts([],rows).length,4);
  const result=buildExport(rows,settings,{}, { category:"modulos",subcategory:"samsung" });
  assert.equal(result.rows.length,3);
  assert.equal(result.rows.find(r=>r.calidades==="OLED SIN MARCO").precio,32500);
  assert.equal(result.rows.find(r=>r.calidades==="INCELL").precio,0);
  const wb=new ExcelJS.Workbook();
  await wb.xlsx.load(await createExport(result.rows));
  assert.deepEqual(wb.worksheets[0].getRow(1).values.slice(1),lpHeaders);
});

test("respeta todas las pestañas, separa modelos y registra sin stock en cero",async()=>{
  const wb=new ExcelJS.Workbook();
  for (const brand of ["SAMSUNG","MOTOROLA"]) {
    const sheet=wb.addWorksheet(brand);
    sheet.addRows([["Producto","Precio","Stock"],[brand==="SAMSUNG"?"A02S/A03/A03S/A04E UNI MECANICO":"G13/G23 (OLED C/M)",15,brand==="SAMSUNG"?"❌":"✅"]]);
  }
  const sheets=await readWorkbook(await wb.xlsx.writeBuffer());
  const parsed=parseSheets(sheets,{ selected:sheets.map(s=>s.name),headers:{},maps:{},provider:"Lista",category:"modulos",currency:"ARS",thousands:true,split:true });
  assert.equal(parsed.costs.length,6);
  assert.equal(parsed.costs.filter(row=>row.ars===0).length,4);
  assert.equal(parsed.costs.filter(row=>row.ars===15000).length,2);
  assert.equal(parsed.costs[0].quality,"UNIVERSAL MECÁNICO");
});

test("el enlace de Sheets exporta todo el libro y el proxy rechaza otros hosts",async()=>{
  const link="https://docs.google.com/spreadsheets/d/abc-test/edit?gid=17#gid=17";
  assert.equal(spreadsheetUrl(link).url.href,"https://docs.google.com/spreadsheets/d/abc-test/export?format=xlsx");
  const response=await endpoint(new Request("https://local/api/planilla?url="+encodeURIComponent(link)), async url=>{
    assert.equal(url.hostname,"docs.google.com");
    return new Response(Uint8Array.of(80,75,3,4));
  });
  assert.equal(response.status,200);
  const denied=await endpoint(new Request("https://local/api/planilla?url=https://example.com/data.xlsx"),()=>assert.fail("No debe conectarse"));
  assert.equal(denied.status,422);
});
