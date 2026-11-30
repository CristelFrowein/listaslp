import { calculate, locationKey, productKey } from "./catalog.mjs";
import { readWorkbook } from "./sheets.mjs";

const text = value => typeof value === "string" ? value : "";
const nameKey = value => text(value).normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("es");
// Usa los mismos alias que el importador Excel de LP Computación.
const importNameKey = name => productKey(String(name ?? "")
  .replace(/\b(?:usb[\s-]*)?type[\s-]*c\b|\busb[\s-]*c\b/gi, "tipo c")
  .replace(/\btipo[\s-]*c\b/gi, "tipo c")
  .replace(/\bmicro[\s-]*usb\b/gi, "micro usb")
  .replace(/\bcarg\.(?=\s|$)/gi, "cargador"));
const targetKey = (nombre, categoria, subcategoria) =>
  JSON.stringify([importNameKey(nombre), locationKey(categoria), locationKey(subcategoria)]);
const tokensOf = name => new Set(productKey(name).split(" ").filter(Boolean));

function inScope(product, scope) {
  const { categoria, subcategoria } = product.datos;
  return (scope.categoria === null || categoria === scope.categoria) &&
    (scope.subcategoria === null || subcategoria === scope.subcategoria);
}

const invalidBase = "Elegí un Excel generado con «Descargar Excel de productos» en LP Computación.";

export function parseProductSnapshot(raw) {
  return validateProductSnapshot(JSON.parse(raw));
}

function validateProductSnapshot(snapshot) {
  const scope = snapshot?.alcance;
  const validPart = value => value === null || (typeof value === "string" && Boolean(value.trim()));
  if (snapshot?.formato !== "lp-computacion-productos" || ![1, 2].includes(snapshot.version) ||
      !scope || !validPart(scope.categoria) || !validPart(scope.subcategoria) ||
      (scope.categoria === null && scope.subcategoria !== null) ||
      !Array.isArray(snapshot.productos)) {
    throw new Error(invalidBase);
  }
  const ids = new Set();
  for (const product of snapshot.productos) {
    const data = product?.datos;
    if (!text(product?.id).trim() || ids.has(product.id) ||
        !data || typeof data !== "object" || Array.isArray(data) || !inScope(product, scope)) {
      throw new Error("La base de LP tiene documentos inválidos, repetidos o fuera del alcance indicado.");
    }
    ids.add(product.id);
  }
  return snapshot;
}

function decodeWorkbookValue(meta, value) {
  switch (meta?.tipo) {
    case "nulo": return value === "" || value == null ? null : value;
    case "vacio": return value ?? "";
    case "numero-especial": return ["Infinity", "-Infinity", "NaN"].includes(value) ? Number(value) : value;
    case "json": return JSON.parse(value);
    case "json-largo":
    case "texto-largo": {
      const parts = [...meta.partes].sort(([a], [b]) => a - b);
      if (!parts.length || parts.some(([number], index) => number !== index + 1)) {
        throw new Error("Hay valores incompletos en la hoja Datos LP.");
      }
      const full = parts.map(([, part]) => part).join("");
      return meta.tipo === "json-largo" ? JSON.parse(full) : full;
    }
    default: return value === "" || value == null ? undefined : value;
  }
}

export async function readProductWorkbook(buffer) {
  const sheets = await readWorkbook(buffer);
  const products = sheets.find(sheet => sheet.name === "Productos");
  const base = sheets.find(sheet => sheet.name === "Base LP");
  if (!products || !base) throw new Error(invalidBase);
  const metadata = new Map(base.rows.slice(1).map(([name, value]) => [name, value]));
  const [idColumn, ...fields] = products.rows[0] ?? [];
  if (metadata.get("formato") !== "lp-computacion-productos" || metadata.get("version") !== 2 ||
      idColumn !== metadata.get("identificador") || !fields.includes("nombre") ||
      !fields.includes("categoria") || !fields.includes("precio") ||
      fields.some(field => typeof field !== "string" || !field) || new Set(fields).size !== fields.length) {
    throw new Error(invalidBase);
  }

  const encodings = new Map();
  const encoded = sheets.find(sheet => sheet.name === "Datos LP");
  for (const [id, campo, tipo, parte, valor] of encoded?.rows.slice(1) ?? []) {
    const key = JSON.stringify([id, campo]);
    const entry = encodings.get(key) ?? { tipo, partes: new Map() };
    if (entry.tipo !== tipo || (parte && entry.partes.has(parte))) throw new Error("Hay datos repetidos en la hoja Datos LP.");
    if (parte) entry.partes.set(parte, valor);
    encodings.set(key, entry);
  }

  const records = products.rows.slice(1).map(([id, ...values]) => ({
    id,
    datos: Object.fromEntries(fields.map((field, index) => [
      field, decodeWorkbookValue(encodings.get(JSON.stringify([id, field])), values[index]),
    ]).filter(([, value]) => value !== undefined)),
  }));
  const expected = metadata.get("cantidad");
  if (expected !== records.length) {
    throw new Error("La cantidad de productos cambió en el Excel. Volvé a descargar la base para actualizar ese alcance.");
  }
  return validateProductSnapshot({
    formato: metadata.get("formato"),
    version: 2,
    exportado: metadata.get("exportado"),
    alcance: { categoria: metadata.get("categoria") || null, subcategoria: metadata.get("subcategoria") || null },
    productos: records,
  });
}

export function mergeProductSnapshot(current, snapshot) {
  const products = new Map(
    current.filter(product => !inScope(product, snapshot.alcance)).map(product => [product.id, product])
  );
  for (const product of snapshot.productos) products.set(product.id, product);
  return [...products.values()];
}

function openReference() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("lp-listas-base-tienda", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("referencia");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function useReferenceStore(mode, operate) {
  const db = await openReference();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction("referencia", mode);
      const request = operate(transaction.objectStore("referencia"));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export async function loadProducts(uid) {
  return (await useReferenceStore("readonly", store => store.get(uid))) ?? [];
}

export async function importProductSnapshot(snapshot, uid) {
  let products;
  await useReferenceStore("readwrite", store => {
    const request = store.get(uid);
    request.onsuccess = () => {
      products = mergeProductSnapshot(request.result ?? [], snapshot);
      store.put(products, uid);
    };
    return request;
  });
  return products;
}

const decisionsKey = "lp-listas-coincidencias-productos-v1";

export function loadProductDecisions(uid) {
  try {
    const saved = JSON.parse(localStorage.getItem(decisionsKey + ":" + uid));
    if (saved && typeof saved === "object" && !Array.isArray(saved)) return saved;
  } catch {
    return {};
  }
  return {};
}

export function saveProductDecisions(decisions, uid) {
  localStorage.setItem(decisionsKey + ":" + uid, JSON.stringify(decisions));
}

export function displayProducts(reference) {
  return reference.map(({ id, datos }) => ({
    id,
    nombre: text(datos.nombre),
    categoria: text(datos.categoria),
    subcategoria: text(datos.subcategoria),
    precio: typeof datos.precio === "number" && Number.isFinite(datos.precio) ? datos.precio : null,
    img: text(datos.img),
  })).filter(product => product.nombre.trim() && product.categoria.trim());
}

function suggestions(name, products) {
  const source = tokensOf(name);
  return products.map(({ product, tokens: target }) => {
    const common = [...source].filter(token => target.has(token)).length;
    return { product, score: 2 * common / (source.size + target.size || 1), common };
  }).filter(candidate => candidate.common >= 2 && candidate.score >= 0.55)
    .sort((a, b) => b.score - a.score || a.product.nombre.localeCompare(b.product.nombre, "es"))
    .slice(0, 6).map(candidate => candidate.product);
}

export function compareGeneral(costs, products, decisions, category, subcategory) {
  const available = products.filter(product => locationKey(product.categoria) === locationKey(category));
  const searchIndex = available.map(product => ({ product, tokens: tokensOf(product.nombre) }));
  const groups = new Map();
  for (const row of costs) {
    if (locationKey(row.category) !== locationKey(category) ||
        (subcategory && locationKey(row.subcategory) !== locationKey(subcategory))) continue;
    const id = JSON.stringify([nameKey(row.name), locationKey(row.category), locationKey(row.subcategory)]);
    const group = groups.get(id) ?? { id, name: row.name, category, subcategory: row.subcategory || "", costs: [] };
    group.costs.push(row);
    groups.set(id, group);
  }
  return [...groups.values()].map(group => {
    const scoped = group.subcategory
      ? available.filter(product => locationKey(product.subcategoria) === locationKey(group.subcategory))
      : available;
    const name = importNameKey(group.name);
    const exact = scoped.filter(product => importNameKey(product.nombre) === name);
    const byName = available.filter(product => importNameKey(product.nombre) === name);
    const decision = decisions[group.id];
    const manual = available.find(product => product.id === decision);
    const product = manual || (decision == null && exact.length === 1 ? exact[0] : null);
    const ambiguous = product && available.filter(candidate =>
      targetKey(candidate.nombre, candidate.categoria, candidate.subcategoria) ===
      targetKey(product.nombre, product.categoria, product.subcategoria)
    ).length > 1;
    const newConflict = decision === "" && scoped.some(candidate =>
      locationKey(candidate.subcategoria) === locationKey(group.subcategory) &&
      importNameKey(candidate.nombre) === name
    );
    const status = ambiguous || newConflict || (!product && exact.length > 1 && decision !== "") ? "duplicado" : product ? "existente" : decision === "" ? "nuevo" : "revisar";
    const candidates = [...new Map(
      [...exact, ...byName, ...(!product ? suggestions(group.name, searchIndex) : [])].map(candidate => [candidate.id, candidate])
    ).values()];
    return { ...group, product, status, candidates };
  });
}

export function generalExport(matches, suppliers, rates) {
  const rows = new Map();
  const missing = new Set();
  for (const entry of matches) {
    if (entry.status !== "existente" && entry.status !== "nuevo") continue;
    const product = entry.product;
    const nombre = product?.nombre ?? entry.name;
    const categoria = product?.categoria ?? entry.category;
    const subcategoria = product?.subcategoria ?? entry.subcategory;
    const id = targetKey(nombre, categoria, subcategoria);
    for (const offer of entry.costs) {
      const { price, costARS } = calculate(offer, suppliers, rates, false);
      if (price === null) {
        missing.add(offer.provider);
        continue;
      }
      const previous = rows.get(id);
      if (!previous || costARS > previous.costARS) {
        rows.set(id, {
          nombre, categoria, subcategoria, precio: price, costARS,
          img: product?.img ?? (offer.img || previous?.img || ""),
          provider: offer.provider,
        });
      }
    }
  }
  return { rows: [...rows.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es")), missing };
}
