export const quotes = {
  oficial: "Oficial",
  blue: "Blue",
  bolsa: "MEP",
  contadoconliqui: "CCL",
  mayorista: "Mayorista",
  cripto: "Cripto",
  tarjeta: "Tarjeta",
  manual: "Manual",
};

export const initialCatalog = {
  costs: [],
  suppliers: { "comercial antartica": { type: "oficial", manual: "" } },
  updatedAt: null,
};

export const money = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  maximumFractionDigits: 2,
});

const relativeTime = new Intl.RelativeTimeFormat("es-AR");
const priceAgeUnits = [
  [365 * 24 * 60, "year", "un año"],
  [30 * 24 * 60, "month", "un mes"],
  [7 * 24 * 60, "week", "una semana"],
  [24 * 60, "day", "un día"],
  [60, "hour", "una hora"],
];

export function formatPriceAge(updatedAt, now = Date.now()) {
  const timestamp = Date.parse(updatedAt);
  if (!Number.isFinite(timestamp)) return null;

  const minutes = Math.floor((now - timestamp) / 60_000);
  if (minutes < 1) return "recién";

  for (const [unitMinutes, unit, singular] of priceAgeUnits) {
    if (minutes < unitMinutes) continue;
    const elapsed = Math.floor(minutes / unitMinutes);
    return elapsed === 1 ? `hace ${singular}` : relativeTime.format(-elapsed, unit);
  }

  return `hace ${minutes} min`;
}

export const plain = value => String(value ?? "")
  .trim()
  .normalize("NFD")
  .replace(/\p{M}/gu, "")
  .toLowerCase();

export const key = value => plain(value)
  .replace(/\+/g, " plus ")
  .replace(/[^a-z\d]+/g, " ")
  .trim();

export const productKey = value => plain(value)
  .replace(/\+/g, " plus ")
  .match(/\d+(?:[.,]\d+)?|[a-z]+/g)
  ?.map(part => part.replace(",", "."))
  .join(" ") ?? "";

const clean = value => String(value ?? "").trim().replace(/\s+/g, " ");

export const originalQuality = /\b(?:OR|ORI|ORIG|ORIGINAL)\b\.?/;
export const frameQuality = /\b[CS]\s*[/.\-]\s*M(?:ARCO)?\b\.?/;

export function qualityName(value) {
  const normalized = plain(value).toUpperCase()
    .replace(new RegExp(frameQuality.source, "g"), match =>
      match.startsWith("C") ? "CON MARCO" : "SIN MARCO"
    )
    .replace(/\bWF\b/g, "CON MARCO")
    .replace(/\bUNI(?:V)?\b/g, "UNIVERSAL")
    .replace(new RegExp(originalQuality.source, "g"), "ORIGINAL")
    .replace(/\bDEFINCION\b/g, "DEFINICION")
    .replace(/\b(?:SIN CALIDAD ESPECIFICADA|CALIDAD NO ESPECIFICADA)\b/g, "");

  const phrases = /\b(?:CON MARCO|SIN MARCO|CON HUELLA|SIN HUELLA|ALTA DEFINICION|SERVICE PACK|IC REMOVIBLE|PANTALLA (?:GRANDE|CHICA|COMPLETA))\b/g;
  const parts = normalized.match(phrases) ?? [];
  const words = normalized.replace(phrases, " ").match(/[A-Z0-9]+\+?/g) ?? [];
  const order = [
    "OLED", "AMOLED", "INCELL", "LCD", "UNIVERSAL", "ORIGINAL",
    "PREMIUM", "MECANICO", "SERVICE PACK", "ALTA DEFINICION",
  ];

  const rank = item => {
    if (item.endsWith(" MARCO")) return 100;
    const index = order.indexOf(item);
    return index === -1 ? 50 : index;
  };

  return [...new Set([...parts, ...words])]
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, "es"))
    .join(" ")
    .replace(/\bMECANICO\b/g, "MECÁNICO")
    .replace(/\bDEFINICION\b/g, "DEFINICIÓN");
}

export function amount(value, currency = "ARS") {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }

  let text = clean(value)
    .replace(/^(?:USD|U\$S|US\$|ARS|AR\$|\$)\s*\$?\s*/i, "")
    .replace(/\s/g, "");

  if (!text || !/^\d[\d.,]*$/.test(text)) return null;

  if (text.includes(",") && text.includes(".")) {
    text = text.lastIndexOf(",") > text.lastIndexOf(".")
      ? text.replaceAll(".", "").replace(",", ".")
      : text.replaceAll(",", "");
  } else if (currency === "ARS" && /^\d{1,3}(?:\.\d{3})+$/.test(text)) {
    text = text.replaceAll(".", "");
  } else {
    text = text.replace(",", ".");
  }

  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

export const noStock = stock =>
  /^(?:sin stock\b|no disponible\b|agotado\b|no hay\b|0$|no$|false$|[❌✖✕×])/
    .test(plain(stock));

function supplierCost(row) {
  const currency = row.usd != null ? "USD" : "ARS";
  const value = noStock(row.stock) ? 0 : (row.usd ?? row.ars ?? 0);
  return { currency, value };
}

export function calculateCatalogPrice(row, suppliers, rates) {
  const selected = supplierCost(row);
  if (selected.value === 0) {
    return { ...selected, costARS: 0, price: 0, rate: null };
  }

  let rate = null;
  if (selected.currency === "USD") {
    const provider = suppliers[key(row.provider)];
    rate = provider?.type === "manual"
      ? Number(provider.manual)
      : Number(rates[provider?.type]?.venta);

    if (!(rate > 0 && Number.isFinite(rate))) {
      return { ...selected, costARS: null, price: null, rate: null };
    }
  }

  const costARS = selected.value * (rate ?? 1);
  return { ...selected, costARS, rate, price: costARS * 1.3 };
}

export function calculate(row, suppliers, rates, modules = true) {
  const quote = calculateCatalogPrice(row, suppliers, rates);
  if (!quote.price) return quote;

  const price = modules && quote.currency === "ARS" && quote.costARS < 10000
    ? 12000
    : quote.price;
  const units = price / 5;
  const nearest = Math.round(units);
  // Evita que un error de precisión suba un precio que ya es múltiplo de 5.
  const tolerance = Math.abs(units) * Number.EPSILON * 4;
  const roundedUnits = Math.abs(units - nearest) <= tolerance
    ? nearest
    : Math.ceil(units);

  return { ...quote, price: roundedUnits * 5 };
}

export const locationKey = value => key(value).replaceAll(" ", "");

function offerKey(row) {
  return JSON.stringify([
    key(row.provider),
    productKey(row.name),
    qualityName(row.quality),
    locationKey(row.category),
    locationKey(row.subcategory),
  ]);
}

export function normalizeCosts(rows) {
  const winners = new Map();
  const positive = new Set();
  const zeros = new Map();

  for (const source of rows) {
    const row = key(source.provider) === "nella"
      ? { ...source, provider: "Nella" }
      : source;
    const quality = qualityName(row.quality);
    const { currency, value } = supplierCost(row);
    const offer = offerKey({ ...row, quality });

    if (!value) {
      if (!zeros.has(offer) || (!zeros.get(offer).img && row.img)) {
        zeros.set(offer, { ...row, quality });
      }
      continue;
    }

    positive.add(offer);
    const id = JSON.stringify([offer, currency]);
    const previous = winners.get(id);

    if (!previous || value > supplierCost(previous).value) {
      winners.set(id, { ...row, quality, img: row.img || previous?.img || "" });
    } else if (!previous.img && row.img) {
      previous.img = row.img;
    }
  }

  const zeroCosts = [...zeros]
    .filter(([offer]) => !positive.has(offer))
    .map(([, row]) => row);

  return [...winners.values(), ...zeroCosts];
}

function importModelId(row) {
  const category = locationKey(row.category);
  let model = productKey(row.name);

  if (category === "modulos") {
    model = model
      .replace(/^modulos?\s+/, "")
      .replace(/^moto\s+/, "motorola ")
      .replace(/^motorola\s+moto\s+/, "motorola ");
  }

  return JSON.stringify([category, model]);
}

const moduleColor = /\b(?:NEGRO|BLANCO|DORADO|PLATEADO|ROSA|AZUL|VERDE|GRIS|VIOLETA)\b/g;

function sameQualityWithMissingColor(saved, incoming) {
  const savedHasColor = Boolean(saved.match(moduleColor));
  const incomingHasColor = Boolean(incoming.match(moduleColor));

  return savedHasColor !== incomingHasColor &&
    clean(saved.replace(moduleColor, "")) === clean(incoming.replace(moduleColor, ""));
}

export function mergeCosts(current, incoming, priceImportedAt = new Date().toISOString()) {
  const models = new Map();
  const providerLabels = new Map();
  const images = new Map();

  for (const row of [...current, ...incoming]) {
    const id = key(row.provider);
    if (!providerLabels.has(id)) {
      providerLabels.set(id, id === "nella" ? "Nella" : clean(row.provider));
    }
  }

  for (const row of current) {
    const id = importModelId(row);
    if (!models.has(id)) models.set(id, []);
    models.get(id).push(row);
    if (row.img) images.set(offerKey(row), row.img);
  }

  const replaced = new Set();

  const updates = incoming.map(row => {
    const providerId = key(row.provider);
    const provider = providerLabels.get(providerId);
    const category = locationKey(row.category);
    const subcategory = locationKey(row.subcategory);
    const quality = qualityName(row.quality);
    const incomingOffer = offerKey(row);

    const candidates = (models.get(importModelId(row)) ?? []).filter(saved => {
      const savedSubcategory = locationKey(saved.subcategory);
      return !subcategory || !savedSubcategory || subcategory === savedSubcategory;
    });

    const supplierRows = candidates.filter(saved => key(saved.provider) === providerId);
    const exact = supplierRows.filter(saved => qualityName(saved.quality) === quality);
    const matches = exact.length || category !== "modulos"
      ? exact
      : supplierRows.filter(saved =>
          sameQualityWithMissingColor(qualityName(saved.quality), quality)
        );

    const matchingOffers = new Set(matches.map(saved => offerKey(saved)));
    const target = matchingOffers.size === 1
      ? matches[0]
      : exact.find(saved => offerKey(saved) === incomingOffer);

    replaced.add(incomingOffer);

    if (target) {
      const targetOffer = offerKey(target);
      replaced.add(targetOffer);
      const { currency, value } = supplierCost(row);
      const previous = matches.find(saved =>
        offerKey(saved) === targetOffer && supplierCost(saved).currency === currency
      );
      const samePrice = previous && supplierCost(previous).value === value &&
        (currency === "ARS" || (previous.ars || 0) === (row.ars || 0));

      return {
        ...row,
        provider,
        name: target.name,
        quality: target.quality,
        category: target.category,
        subcategory: target.subcategory || row.subcategory,
        img: row.img || images.get(targetOffer) || "",
        priceUpdatedAt: samePrice ? previous.priceUpdatedAt ?? null : priceImportedAt,
        priceImportedAt,
      };
    }

    const names = [...new Set(candidates.map(saved => saved.name))];
    return {
      ...row,
      provider,
      name: names.length === 1 ? names[0] : row.name,
      img: row.img || images.get(incomingOffer) || "",
      priceUpdatedAt: priceImportedAt,
      priceImportedAt,
    };
  });

  return normalizeCosts([
    ...current.filter(row => !replaced.has(offerKey(row))),
    ...updates,
  ]);
}

const modulePricePriority = [
  /\boled\b/,
  /\boriginal\b/,
  /\balta definicion\b/,
  /\bpremium\b/,
];

function modulePriceRank(quality) {
  if (!quality) return modulePricePriority.length + 1;
  const rank = modulePricePriority.findIndex(pattern => pattern.test(plain(quality)));
  return rank === -1 ? modulePricePriority.length : rank;
}

export function buildExport(rows, suppliers, rates, destination) {
  const modules = locationKey(destination.category) === "modulos";
  const winners = new Map();
  const missing = new Set();

  for (const row of rows) {
    const { price, costARS } = calculate(row, suppliers, rates, modules);
    if (price === null) {
      missing.add(row.provider);
      continue;
    }

    const quality = modules ? qualityName(row.quality) : "";
    const id = JSON.stringify([productKey(row.name), quality]);
    const previous = winners.get(id);

    const replacesPrevious = !previous || (modules
      ? price > previous.precio || (price === previous.precio && costARS > previous.costARS)
      : costARS > previous.costARS || (costARS === previous.costARS && price > previous.precio));

    if (replacesPrevious) {
      winners.set(id, {
        nombre: row.name,
        categoria: destination.category,
        subcategoria: destination.subcategory,
        precio: price,
        costARS,
        img: row.img || previous?.img || "",
        calidades: quality,
        provider: row.provider,
      });
    } else if (!previous.img && row.img) {
      previous.img = row.img;
    }
  }

  const compareRows = (a, b) =>
    a.nombre.localeCompare(b.nombre, "es", { numeric: true }) ||
    b.precio - a.precio ||
    a.calidades.localeCompare(b.calidades, "es");

  const sorted = [...winners.values()].sort(compareRows);
  const names = new Map();
  const pricedRows = new Map();
  for (const row of sorted) {
    const id = productKey(row.nombre);
    if (!names.has(id)) names.set(id, row.nombre);
    row.nombre = names.get(id);

    if (modules) {
      const rank = modulePriceRank(row.calidades);
      const selected = pricedRows.get(id);
      if (!selected || rank < selected.rank ||
          (rank === selected.rank && row.precio > selected.row.precio)) {
        pricedRows.set(id, { row, rank });
      }
    }
  }

  if (modules) {
    for (const row of sorted) {
      if (pricedRows.get(productKey(row.nombre)).row !== row) row.precio = 0;
    }
    sorted.sort(compareRows);
  }

  return { rows: sorted, missing: [...missing].sort(), discarded: rows.length - sorted.length };
}

export function removeCosts(current, selected) {
  const rowKey = row => JSON.stringify([
    offerKey(row),
    supplierCost(row).currency,
  ]);

  const selectedKeys = new Set(selected.map(rowKey));
  return current.filter(row => !selectedKeys.has(rowKey(row)));
}
