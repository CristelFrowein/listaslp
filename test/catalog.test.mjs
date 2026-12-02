import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { calculate, calculateCatalogPrice, buildExport, formatPriceAge, mergeCosts, normalizeCosts, qualityName } from "../src/catalog.mjs";
import { createExport, lpHeaders, readWorkbook, parseSheets } from "../src/sheets.mjs";
import { endpoint, spreadsheetUrl } from "../src/remote.mjs";

const base = { provider:"Lista", name:"Módulo Samsung A03", quality:"OLED sin marco", ars:null, usd:null, stock:"", category:"modulos", subcategory:"", img:"" };
const settings = { lista:{ type:"manual",manual:1565 } };
const priced = (input,modules=true) => calculate({ ...base,...input },settings,{},modules).price;

test("la fecha del precio se conserva al reimportar el mismo costo", () => {
  const first = "2026-11-18T12:00:00.000Z";
  const second = "2026-12-02T12:00:00.000Z";
  const row = { ...base, ars: 20000 };
  const saved = mergeCosts([], [row], first);
  const reimported = { ...row, name: "Samsung A03", quality: "S/M OLED", img: "nueva.webp" };

  assert.equal(saved[0].priceUpdatedAt, first);
  assert.equal(mergeCosts(saved, [reimported], second)[0].priceUpdatedAt, first);
  assert.equal(mergeCosts([row], [reimported], second)[0].priceUpdatedAt, null);
  assert.equal(mergeCosts(saved, [{ ...row, ars: 21000 }], second)[0].priceUpdatedAt, second);
  assert.equal(mergeCosts(saved, [{ ...row, stock: "Sin stock" }], second)[0].priceUpdatedAt, second);
  assert.equal(mergeCosts(saved, [{ ...row, usd: 20000 }], second)[0].priceUpdatedAt, second);

  const twoCurrencies = mergeCosts([], [row, { ...row, usd: 10 }], first);
  const updated = mergeCosts(twoCurrencies, [{ ...row, usd: 10 }], second);
  assert.equal(updated[0].priceUpdatedAt, first);
});

test("una lista importada registra la fecha aun cuando el costo anterior no tenía historial", () => {
  const first = "2026-11-30T12:00:00.000Z";
  const second = "2026-12-01T12:00:00.000Z";
  const row = { ...base, provider: "Mundo Cell", usd: 10, ars: 15000 };
  const other = { ...row, provider: "Otro" };
  const imported = mergeCosts([row, other], [row], first);
  const reloaded = normalizeCosts(JSON.parse(JSON.stringify(imported)));
  const confirmed = reloaded.find(item => item.provider === "Mundo Cell");
  assert.equal(confirmed.priceUpdatedAt, null);
  assert.equal(confirmed.priceImportedAt, first);
  assert.equal(reloaded.find(item => item.provider === "Otro").priceImportedAt, undefined);

  const sheet = { name: "Samsung", header: 0, rows: [
    ["Nombre", "Calidad", "Costo USD", "Costo ARS"],
    [row.name, row.quality, row.usd, 16000],
  ] };
  const { costs } = parseSheets([sheet], {
    selected: [sheet.name], headers: {}, maps: {}, provider: "Mundo Cell", category: "modulos",
  });
  const updated = mergeCosts(reloaded, costs, second).find(item => item.provider === "Mundo Cell");
  assert.equal(updated.usd, 10);
  assert.equal(updated.ars, 16000);
  assert.equal(updated.priceUpdatedAt, second);
});

test("el catálogo expresa la antigüedad del precio en español", () => {
  const date = "2026-11-18T12:00:00.000Z";
  const minute = 60_000;
  const day = 24 * 60;
  const age = minutes => formatPriceAge(date, Date.parse(date) + minutes * minute);

  assert.equal(formatPriceAge(null), null);
  assert.equal(age(0), "recién");
  assert.equal(age(15), "hace 15 min");
  assert.equal(age(60), "hace una hora");
  assert.equal(age(2 * day), "hace 2 días");
  assert.equal(age(7 * day), "hace una semana");
  assert.equal(age(14 * day), "hace 2 semanas");
  assert.equal(age(30 * day), "hace un mes");
});

test("costos, límite ARS, preferencia USD y stock",()=>{
  assert.equal(priced({ ars:0 }),0);
  assert.equal(priced({ ars:9999 }),12000);
  assert.equal(priced({ ars:10000 }),13000);
  assert.equal(priced({ ars:6000 },false),7800);
  assert.equal(priced({ ars:42000,usd:5 }),10175);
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
  assert.equal(parsed.costs.find(row=>row.ars===0).quality,"UNIVERSAL MECÁNICO");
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

test("normaliza abreviaturas tanto en la calidad como dentro del nombre",()=>{
  for (const alias of ["ORI","or","ori","OR.","ORIG.","Original"]) {
    assert.equal(qualityName(alias + " / s/m"),"ORIGINAL SIN MARCO");
  }
  assert.equal(qualityName("c/m alta definicion"),"ALTA DEFINICIÓN CON MARCO");
  assert.equal(qualityName("definicion"),"DEFINICIÓN");
  assert.equal(qualityName("COR 123"),"123 COR");
  const sheet={name:"Samsung",header:0,rows:[
    ["Nombre","Calidad","Costo ARS","Stock"],
    ["Samsung A03 OR. S/M","",18000,""],
    ["Samsung A03","(sin marco ori)",16000,""],
    ["Samsung A03 orig. S/M","",70000,"Sin stock"],
    ["Samsung A03","or / c/m",17000,""],
  ]};
  const parsed=parseSheets([sheet],{selected:[sheet.name],headers:{},maps:{},provider:"Lista",category:"modulos",currency:"ARS",split:true});
  assert.deepEqual(parsed.costs.map(row=>[row.name,row.quality,row.ars]),[
    ["Módulo Samsung A03","ORIGINAL SIN MARCO",18000],
    ["Módulo Samsung A03","ORIGINAL CON MARCO",17000],
  ]);
  assert.equal(mergeCosts(parsed.costs,[{...base,quality:"ORI S/M",ars:14000}]).find(row=>row.quality==="ORIGINAL SIN MARCO").ars,14000);
});

test("para calidades equivalentes conserva el mayor precio de exportación",()=>{
  const rows=[
    {...base, ars:9000},
    {...base, provider:"Otro", usd:7, quality:"(sin marco OLED)"},
  ];
  const result=buildExport(rows,{otro:{type:"manual",manual:1300}},{},{category:"modulos",subcategory:"samsung"});
  assert.equal(result.rows.length,1);
  assert.equal(result.rows[0].costARS,9000);
  assert.equal(result.rows[0].precio,12000);
});

test("el catálogo calcula el 30% para cada calidad y el Excel deja un solo precio activo", () => {
  const rows = [
    { ...base, ars:8000, quality:"OLED" },
    { ...base, ars:18000, quality:"ORIGINAL" },
    { ...base, usd:20, quality:"PREMIUM" },
  ];
  assert.deepEqual(rows.map(row => calculateCatalogPrice(row, settings, {}).price), [10400, 23400, 40690]);
  assert.equal(calculateCatalogPrice(rows[2], settings, {}).rate, 1565);
  assert.equal(calculateCatalogPrice(rows[2], { lista:{ type:"blue" } }, { blue:{ venta:1600 } }).price, 41600);
  assert.equal(calculateCatalogPrice(rows[2], {}, {}).price, null);
  assert.deepEqual(
    buildExport(rows, settings, {}, { category:"modulos", subcategory:"samsung" }).rows.map(row => [row.calidades, row.precio]),
    [["OLED", 12000], ["ORIGINAL", 0], ["PREMIUM", 0]],
  );
});
