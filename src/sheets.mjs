import ExcelJS from "exceljs";
import JSZip from "jszip";
import { amount, buildExport, key, noStock, qualityName, normalizeCosts, originalQuality, frameQuality } from "./catalog.mjs";

const aliases = {
  name: ["nombre","producto","modelo","descripcion","articulo","detalle","nombre marca modelo calidad descripcion"],
  quality: ["calidad","calidades","tipo calidad"],
  ars: ["costo ars","precio ars","costo pesos","precio pesos","precio peso","ars","pesos"],
  usd: ["costo usd","precio usd","precio dolares","precio usd ofi","usd","dolares"],
  cost: ["costo","precio","importe","valor"],
  provider: ["proveedor","referencia de precio"],
  stock: ["stock","disponibilidad","estado de stock"],
  category: ["categoria"], subcategory: ["subcategoria"], img: ["img","imagen","url imagen"],
};
export const fields = { name:"Nombre", quality:"Calidad", ars:"Costo ARS", usd:"Costo USD", cost:"Costo sin moneda", provider:"Proveedor", stock:"Stock", category:"Categoría", subcategory:"Subcategoría", img:"Imagen" };
const brands = ["Samsung","Motorola","iPhone","Xiaomi","LG","TCL","ZTE","Infinix","Tecno","Huawei","Honor","Alcatel","Nokia","Oppo","Realme","Sony","Google","Nubia","OnePlus","itel"];
const brandMap = Object.fromEntries(brands.map(brand => [key(brand),brand]));
brandMap.apple = "iPhone";
brandMap["samsung gama alta"] = "Samsung";
const cell = value => {
  if (value && typeof value === "object") return value.result ?? value.hyperlink ?? value.text ?? value.richText?.map(run => run.text).join("") ?? "";
  return value ?? "";
};
const str = value => String(value ?? "").trim().replace(/\s+/g, " ");
function mapping(headers) {
  const labels = headers.map(key);
  return Object.fromEntries(Object.entries(aliases).map(([field, names]) => [field, labels.findIndex(label => names.includes(label))]));
}
function headerAt(rows) {
  return rows.findIndex(row => {
    const map = mapping(row);
    return map.name >= 0 && [map.ars,map.usd,map.cost].some(index => index >= 0);
  });
}
export async function readWorkbook(buffer) {
  let workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    // Some writers prefix SpreadsheetML elements. ExcelJS expects unprefixed tags.
    try {
      const zip = await JSZip.loadAsync(buffer);
      for (const entry of Object.values(zip.files)) {
        if (entry.dir || !entry.name.startsWith("xl/") || !entry.name.endsWith(".xml")) continue;
        const xml = await entry.async("string");
        const namespace = xml.match(/xmlns:([\w-]+)="http:\/\/schemas.openxmlformats.org\/spreadsheetml\/2006\/main"/);
        if (!namespace) continue;
        const prefix = namespace[1];
        zip.file(entry.name, xml.replace(new RegExp("(<\\/?)" + prefix + ":", "g"), "$1")
          .replace(namespace[0], namespace[0].replace("xmlns:" + prefix, "xmlns")));
      }
      workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(await zip.generateAsync({ type:"arraybuffer" }));
    } catch {
      throw new Error("El archivo no se pudo abrir como Excel .xlsx. Abrilo en Excel y guardalo con ese formato.");
    }
  }
  return workbook.worksheets.map(sheet => {
    const rows = [];
    sheet.eachRow(row => {
      const values = row.values.slice(1);
      rows.push(Array.from(values, cell));
    });
    const header = headerAt(rows);
    return { name: sheet.name, header, defaultMap: header >= 0 ? mapping(rows[header]) : {}, rows };
  });
}
const description = new RegExp(
  String.raw`(?<![\p{L}\d])(?:\(|·|OLED|AMOLED|INCELL|LCD|MEC[ÁA]NICO|PREMIUM|UNIVERSAL|UNI|SERVICE PACK|(?:ALTA )?DEFINI(?:CI|C)[ÓO]N|CON MARCO|SIN MARCO|NEGRO|BLANCO|` +
  originalQuality.source + "|" + frameQuality.source + String.raw`)(?![\p{L}\d])`, "iu"
);
function modelParts(name, quality, brand) {
  if (/^m[oó]dulo\s+/i.test(name) && !description.test(name) && !/[/|]/.test(name)) return [[name, quality]];
  const original = name.replace(/^m[oó]dulos?\s+/i, "").trim();
  const label = brands.find(value => key(original).startsWith(key(value) + " "));
  const selected = label || brand;
  const model = label ? original.replace(new RegExp("^" + label + "\\s+", "i"), "") : original;
  const match = description.exec(model);
  const base = match ? model.slice(0, match.index).trim() : model;
  const detail = qualityName([quality, match ? model.slice(match.index) : ""].filter(Boolean).join(" "));
  if (!base) return [[name, detail]];
  const family = /^(Redmi Note|Mi Note|Redmi|Mi|Note|Poco|Edge|Hot|Smart|Spark|Pova|Camon)\b/i.exec(base)?.[0];
  const parts = [];
  for (let part of base.split(/\s*[/|]\s*/)) {
    part = str(part);
    if (!part) continue;
    const previous = parts.at(-1);
    if (/^(4G|5G)$/i.test(part) && previous) {
      if (/\b(?:4G|5G)$/i.test(previous)) part = previous.replace(/(?:4G|5G)$/i, part.toUpperCase());
      else { parts[parts.length - 1] += " " + part; continue; }
    } else if (family && /^\d/i.test(part)) part = family + " " + part;
    parts.push(part);
  }
  return parts.map(part => {
    const explicitBrand = brands.some(value => key(part).startsWith(key(value) + " "));
    return ["Módulo " + (selected && !explicitBrand ? selected + " " : "") + part, detail];
  });
}
const isPresent = value => value !== "" && value !== undefined && value !== null;

export function parseSheets(sheets, options) {
  const costs = [];
  const warnings = [];
  for (const sheet of sheets.filter(sheet => options.selected.includes(sheet.name))) {
    const first = options.headers[sheet.name] ?? sheet.header;
    const headers = sheet.rows[first] ?? [];
    const map = { ...mapping(headers), ...options.maps[sheet.name] };
    if (first < 0 || !(map.name >= 0) || ![map.ars,map.usd,map.cost].some(index => index >= 0)) {
      warnings.push(sheet.name + ": elegí la fila de títulos y las columnas de nombre y costo.");
      continue;
    }
    let brand = brandMap[key(sheet.name)] || options.brand;
    for (const [index, row] of sheet.rows.slice(first + 1).entries()) {
      const get = field => row[map[field]];
      let name = str(get("name"));
      if (!name || key(name) === key(headers[map.name]) || key(name) === "nombre") continue;
      if (brandMap[key(name)] && ![get("ars"),get("usd"),get("cost")].some(isPresent)) { brand = brandMap[key(name)]; continue; }
      const provider = str(get("provider")) || options.provider;
      const stock = str(get("stock"));
      let ars = amount(get("ars"),"ARS");
      let usd = amount(get("usd"),"USD");
      let invalid = (isPresent(get("ars")) && ars === null) || (isPresent(get("usd")) && usd === null);
      if (isPresent(get("cost"))) {
        const raw = str(get("cost"));
        const currency = /^(?:USD|U\$S|US\$)/i.test(raw) ? "USD" : /^(?:ARS|AR\$)/i.test(raw) ? "ARS" : options.currency;
        const price = amount(get("cost"),currency);
        invalid ||= price === null;
        if (currency === "USD") usd ??= price;
        else ars ??= price === null ? null : price * (options.thousands && !raw.includes("$") ? 1000 : 1);
      }
      if (noStock(stock) || noStock(get("cost"))) { ars = 0; usd = 0; invalid = false; }
      if (invalid && ars === null && usd === null) {
        warnings.push(sheet.name + ": costo inválido para " + name + " (fila de datos " + (index + 1) + ").");
        continue;
      }
      if (invalid) warnings.push(sheet.name + ": revisá el costo secundario de " + name + ".");
      if (ars === null && usd === null) {
        if (provider && (stock || get("provider"))) warnings.push(sheet.name + ": " + name + " quedó pendiente porque no tiene costo ni figura sin stock.");
        continue;
      }
      if (!provider) { warnings.push(sheet.name + ": falta el proveedor de " + name + "."); continue; }
      const quality = qualityName(get("quality"));
      const category = str(get("category")) || options.category;
      const variants = key(category) === "modulos" && options.split ? modelParts(name,quality,brand) : [[name,quality]];
      for (const [name, quality] of variants) costs.push({ name, quality, provider, stock, ars, usd,
        category, subcategory: str(get("subcategory")) || options.subcategory || "", img: str(get("img")) });
    }
  }
  return { costs: normalizeCosts(costs), warnings };
}

export const lpHeaders = ["nombre","categoria","subcategoria","precio","img","calidades"];
export async function createExport(rows, { modules = true } = {}) {
  const headers = modules ? lpHeaders : lpHeaders.filter(name => name !== "calidades");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Productos", { views: [{ state:"frozen", ySplit:1 }] });
  sheet.columns = headers.map((name,index) => ({ header:name, key:name, width:[35,20,23,15,38,38][index] }));
  for (const row of rows) sheet.addRow(headers.map(header => row[header] ?? ""));
  sheet.getColumn(4).numFmt = "0.00";
  sheet.getRow(1).font = { bold:true, color:{ argb:"FFFFFFFF" } };
  sheet.getRow(1).fill = { type:"pattern", pattern:"solid", fgColor:{ argb:"FF293160" } };
  sheet.autoFilter = "A1:" + (modules ? "F" : "E") + (rows.length + 1);
  return workbook.xlsx.writeBuffer();
}
export async function downloadExport(rows, options = {}) {
  const buffer = await createExport(rows, options);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([buffer], { type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  link.download = "LP_" + (options.filenameCategory ?? rows[0].categoria).replace(/[^\w-]/g,"_") + "_" + new Date().toISOString().slice(0,10) + ".xlsx";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}
