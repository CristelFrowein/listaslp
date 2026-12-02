import lpListasLogo from "./assets/lp-listas.svg";
import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  buildExport, calculateCatalogPrice, formatPriceAge, initialCatalog, key, locationKey,
  mergeCosts, money, noStock, quotes, removeCosts,
} from "./catalog.mjs";
import { downloadExport } from "./sheets.mjs";
import { connectFirebase, loadFirebaseSettings, localCatalog } from "./persistence.mjs";
import { fetchRates } from "./remote.mjs";
import Import from "./Import.jsx";
import ProductExport, { StoreBase } from "./ProductExport.jsx";
import {
  displayProducts, importProductSnapshot, loadProductDecisions, loadProducts,
  parseProductSnapshot, readProductWorkbook, saveProductDecisions,
} from "./productReference.mjs";
import LpNames from "./LpNames.jsx";
import { compareNames, loadReference, saveReference } from "./lpNames.mjs";
import "./style.css";

const paths = {
  layers:"M3 7l9-4 9 4-9 4-9-4zm0 5l9 4 9-4m-18 5l9 4 9-4",
  import:"M12 15V3m-4 4l4-4 4 4M4 14v6h16v-6",
  dollar:"M12 2v20m5-15H9a3 3 0 0 0 0 6h6a3 3 0 0 1 0 6H6",
  export:"M12 3v12m-4-4l4 4 4-4M4 14v6h16v-6",
  cloud:"M7 19h11a4 4 0 0 0 1-8 6 6 0 0 0-12-1 4.5 4.5 0 0 0 0 9z",
  search:"M20 20l-4-4M18 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0z",
  chevron:"M9 18l6-6-6-6",
  box:"M3 7l9 4 9-4m-9 4v10M3 7l9-4 9 4v10l-9 4-9-4V7z",
};

function Icon({ name, size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}

const menus = [
  ["catalog", "layers", "Catálogo"],
  ["import", "import", "Importar lista"],
  ["suppliers", "dollar", "Proveedores"],
  ["export", "export", "Exportar módulos"],
  ["product-export", "export", "Exportar otros productos"],
];

const dollars = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 4 });
const collate = (a, b) => a.localeCompare(b, "es", { numeric: true });
const brands = [
  "Samsung", "Motorola", "Xiaomi", "iPhone", "LG", "TCL", "ZTE",
  "Infinix", "Tecno", "Huawei", "Honor", "Alcatel", "Nokia", "Oppo",
  "Realme", "Sony", "Google", "Nubia", "OnePlus", "itel",
];
const brandOf = name =>
  brands.find(brand => key(name).startsWith("modulo " + key(brand) + " ")) || "Otras marcas";

function readDate(value, timeStyle = "short") {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toLocaleString("es-AR", {
    dateStyle: "short",
    timeStyle,
    timeZone: "America/Argentina/Buenos_Aires",
  }) : "—";
}

function displayError(error) {
  const known = {
    "auth/invalid-credential": "Correo o contraseña incorrectos.",
    "auth/unauthorized-domain": "Agregá el dominio de la app a los dominios autorizados de Firebase.",
    "permission-denied": "Firestore rechazó el acceso. Verificá las reglas del proyecto nuevo.",
    "auth/invalid-api-key": "Revisá la clave del proyecto nuevo.",
  };
  return known[error.code] || error.message || "No se pudo completar la operación.";
}

function Empty({ onImport }) {
  return (
    <div className="empty">
      <div className="emptyIcon"><Icon name="box" size={32} /></div>
      <h3>Tu catálogo empieza con una planilla</h3>
      <p>Importá la base de módulos de noviembre o un Excel de proveedor.</p>
      <button onClick={onImport}><Icon name="import" size={17} /> Importar Excel</button>
    </div>
  );
}

function Catalog({ catalog, rates, onImport, onExport, onSuppliers, onDelete, saving }) {
  const [search, setSearch] = useState("");
  const [provider, setProvider] = useState("");
  const [brand, setBrand] = useState("");
  const [page, setPage] = useState(1);
  const [mode, setMode] = useState("all");
  const [selection, setSelection] = useState(() => new Set());
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  const unique = new Set(catalog.costs.map(row => key(row.name))).size;
  const providers = [...new Set(catalog.costs.map(row => row.provider))].sort(collate);
  const availableBrands = [...new Set(catalog.costs.map(row => brandOf(row.name)))].sort(collate);
  const activeProvider = providers.includes(provider) ? provider : "";
  const activeBrand = availableBrands.includes(brand) ? brand : "";
  const unavailable = row => noStock(row.stock) || (row.usd ?? row.ars ?? 0) === 0;
  const pending = catalog.costs.filter(unavailable).length;
  const matches = catalog.costs.filter(row =>
    (!activeProvider || row.provider === activeProvider) &&
    (!activeBrand || brandOf(row.name) === activeBrand) &&
    (!search || key(row.name + " " + row.quality + " " + row.provider).includes(key(search))) &&
    (mode === "all" || unavailable(row))
  ).sort((a, b) => collate(a.name, b.name) || collate(a.provider, b.provider));

  const selectedRows = matches.filter(row => selection.has(row));
  const selectedCount = selectedRows.length.toLocaleString("es-AR");
  const allFilteredSelected = matches.length > 0 && selectedRows.length === matches.length;
  const perPage = 25;
  const total = Math.max(1, Math.ceil(matches.length / perPage));
  const active = Math.min(page, total);

  function changeFilter(setFilter, value) {
    setFilter(value);
    setPage(1);
    setSelection(new Set());
  }

  function toggleRow(row) {
    setSelection(previous => {
      const next = new Set(previous);
      if (next.has(row)) next.delete(row);
      else next.add(row);
      return next;
    });
  }

  async function deleteSelection() {
    if (saving || selectedRows.length === 0) return;

    const subject = selectedRows.length === 1 ? "1 fila" : `${selectedCount} filas`;
    if (!window.confirm(`¿Eliminar ${subject} del catálogo de costos?`)) return;

    if (await onDelete(selectedRows)) {
      setSelection(new Set());
      setPage(1);
    }
  }

  return (
    <div className="screen">
      <div className="page-title">
        <div>
          <span className="eyebrow">CATÁLOGO DE COSTOS</span>
          <h1>Catálogo</h1>
          <p>Revisá los costos por modelo, calidad y proveedor.</p>
        </div>
        <div className="toolbar">
          <button className="secondary" onClick={onExport}><Icon name="export" size={17} /> Exportar a LP</button>
          <button disabled={saving} onClick={onImport}><Icon name="import" size={17} /> Importar lista</button>
        </div>
      </div>

      <div className="metrics">
        {[[unique, "Productos", "layers"], [providers.length, "Proveedores", "dollar"], [pending, "Filas con costo 0", "box"]]
          .map(([count, label, icon]) => (
            <div className="metric" key={label}>
              <div className="metric-icon"><Icon name={icon} /></div>
              <div><span>{label}</span><strong>{count.toLocaleString("es-AR")}</strong></div>
            </div>
          ))}
      </div>

      <section className="card catalog-card">
        <div className="card-heading">
          <div><h2>Costos guardados</h2><p>Último guardado {readDate(catalog.updatedAt)}</p></div>
          <span className="pill">{catalog.costs.length.toLocaleString("es-AR")} filas</span>
        </div>
        {catalog.costs.length ? <>
          <div className="filters">
            <div className="search">
              <Icon name="search" size={17} />
              <input aria-label="Buscar nombre, calidad o proveedor" placeholder="Buscar nombre, calidad o proveedor"
                value={search} onChange={event => changeFilter(setSearch, event.target.value)} />
            </div>
            <select aria-label="Filtrar proveedor" value={activeProvider}
              onChange={event => changeFilter(setProvider, event.target.value)}>
              <option value="">Todos los proveedores</option>
              {providers.map(value => <option key={value}>{value}</option>)}
            </select>
            <select aria-label="Filtrar marca" value={activeBrand}
              onChange={event => changeFilter(setBrand, event.target.value)}>
              <option value="">Todas las marcas</option>
              {availableBrands.map(value => <option key={value}>{value}</option>)}
            </select>
            <select aria-label="Filtrar costos" value={mode}
              onChange={event => changeFilter(setMode, event.target.value)}>
              <option value="all">Todos los costos</option>
              <option value="zero">Con costo 0</option>
            </select>
          </div>

          <div className="bulk-actions">
            <button type="button" className="secondary" disabled={saving || matches.length === 0}
              onClick={() => setSelection(allFilteredSelected ? new Set() : new Set(matches))}>
              {allFilteredSelected ? "Quitar selección" : "Seleccionar todo lo filtrado"}
            </button>
            <span aria-live="polite">
              {selectedRows.length === 1 ? "1 fila seleccionada" : `${selectedCount} filas seleccionadas`}
            </span>
            <button type="button" className="danger" disabled={saving || selectedRows.length === 0}
              onClick={deleteSelection}>
              {saving ? "Guardando…" : "Eliminar selección"}
            </button>
          </div>

          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Elegir</th>
                  {["Nombre", "Calidad", "Proveedor", "Precio de costo", "Cálculo", "Precio +30%", "Stock"]
                    .map(heading => <th key={heading} scope="col">{heading}</th>)}
                </tr>
              </thead>
              <tbody>
                {matches.slice((active - 1) * perPage, active * perPage).map((row, index) => {
                  const { currency, value, rate, price } = calculateCatalogPrice(row, catalog.suppliers, rates);
                  const cost = currency === "USD" ? "USD " + dollars.format(value) : money.format(value);
                  const lastPriceChange = formatPriceAge(row.priceUpdatedAt, now);
                  const priceDate = lastPriceChange ? row.priceUpdatedAt : row.priceImportedAt;
                  const priceAge = lastPriceChange || formatPriceAge(priceDate, now);
                  const rateLabel = quotes[catalog.suppliers[key(row.provider)]?.type];
                  return (
                    <tr key={index}>
                      <td>
                        <input
                          type="checkbox"
                          className="catalog-check"
                          aria-label={["Seleccionar " + row.name, row.quality, row.provider, currency].filter(Boolean).join(", ")}
                          checked={selection.has(row)}
                          disabled={saving}
                          onChange={() => toggleRow(row)}
                        />
                      </td>
                      <td><strong>{row.name}</strong></td>
                      <td>{row.quality || "—"}</td>
                      <td>{row.provider}</td>
                      <td className="catalog-cost">
                        {cost}
                        {currency === "USD" && row.ars > 0 && <small>ARS {money.format(row.ars)}</small>}
                        <small>
                          {priceAge ? (
                            <time dateTime={priceDate} title={readDate(priceDate)}>
                              {lastPriceChange ? "Actualizado" : "Importado"} {priceAge}
                            </time>
                          ) : "Fecha sin registrar"}
                        </small>
                      </td>
                      <td className="catalog-cost">
                        {price === null ? (
                          <button type="button" className="bare" onClick={onSuppliers}>Falta cotización</button>
                        ) : (
                          <>{cost}{rate !== null && <> × {money.format(rate)}{rateLabel && <small>Dólar {rateLabel}</small>}</>} × 1,30</>
                        )}
                      </td>
                      <td className="catalog-cost"><strong>{price === null ? "—" : money.format(price)}</strong></td>
                      <td>{row.stock || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!matches.length && <p className="none">Sin resultados para esos filtros.</p>}
          </div>
          <div className="pagination">
            <span>{matches.length.toLocaleString("es-AR")} resultados</span>
            <div>
              <button className="secondary" disabled={active <= 1} onClick={() => setPage(active - 1)}>Anterior</button>
              <span>{active} de {total}</span>
              <button className="secondary" disabled={active >= total} onClick={() => setPage(active + 1)}>Siguiente</button>
            </div>
          </div>
        </> : <Empty onImport={onImport} />}
      </section>
    </div>
  );
}

function RateBanner({ rates, refresh, status }) {
  const best = ["oficial", "blue", "bolsa"].filter(type => rates[type]?.venta);

  return (
    <>
      <div className="ratebar">
        <div>
          <strong>Cotizaciones de venta</strong>
          <span>
            <a href="https://dolarapi.com/docs/argentina/operations/get-dolares" target="_blank" rel="noreferrer">DolarApi</a>
            <span role="status">{status.checkedAt ? " · Consultado " + readDate(status.checkedAt, "medium") : ""}</span>
          </span>
        </div>
        {best.map(type => (
          <div key={type}>
            <span>{quotes[type]}</span>
            <strong>{money.format(rates[type].venta)}</strong>
            <span>Publicado {readDate(rates[type].fechaActualizacion)}</span>
          </div>
        ))}
        <button className="secondary" onClick={refresh} disabled={status.loading}>
          {status.loading ? "Actualizando…" : "Actualizar dólar"}
        </button>
      </div>
      {status.error && (
        <p role="alert" className="notice bad">
          {status.error}
          {status.checkedAt && " Se muestran las últimas cotizaciones recibidas."}
        </p>
      )}
    </>
  );
}

function Suppliers({ catalog, onSave, rates, refresh, rateStatus, pending }) {
  const [settings, setSettings] = useState(catalog.suppliers);
  const distinct = new Map(catalog.costs.map(row => [key(row.provider), row.provider]));
  const providers = [...distinct].sort((a, b) => collate(a[1], b[1]));
  const edit = (id, field, value) => setSettings(previous => ({
    ...previous,
    [id]: { ...previous[id], [field]: value },
  }));

  return (
    <div className="screen">
      <div className="page-title">
        <div>
          <span className="eyebrow">CONVERSIÓN DE COSTOS</span>
          <h1>Proveedores</h1>
          <p>Elegí qué dólar usar para los costos en USD de cada proveedor.</p>
        </div>
        <button disabled={pending || !providers.length} onClick={() => onSave(settings)}>
          {pending ? "Guardando…" : "Guardar configuración"}
        </button>
      </div>
      <RateBanner rates={rates} refresh={refresh} status={rateStatus} />
      <section className="card stacked">
        <h2>Dólar por proveedor</h2>
        {providers.length ? (
          <div className="table-scroll">
            <table>
              <thead><tr><th>Proveedor</th><th>Cotización</th><th>Venta en ARS</th></tr></thead>
              <tbody>
                {providers.map(([id, label]) => {
                  const selected = settings[id] || {};
                  const usd = catalog.costs.some(row => key(row.provider) === id && row.usd > 0);
                  return (
                    <tr key={id}>
                      <td>
                        <strong>{label}</strong>
                        <small className="table-note">{usd ? "Tiene costos en USD" : "Sin costos positivos en USD"}</small>
                      </td>
                      <td>
                        <select aria-label={"Dólar de " + label} value={selected.type || ""}
                          onChange={event => edit(id, "type", event.target.value)}>
                          <option value="">Elegir dólar</option>
                          {Object.entries(quotes).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
                        </select>
                      </td>
                      <td>
                        {selected.type === "manual" ? (
                          <input type="number" min="0" step="any" placeholder="Ej. 1565"
                            aria-label={"Cotización manual de " + label} value={selected.manual ?? ""}
                            onChange={event => edit(id, "manual", event.target.value)} />
                        ) : rates[selected.type]?.venta ? money.format(rates[selected.type].venta) : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <p className="hint">Importá una lista para configurar sus proveedores.</p>}
      </section>
    </div>
  );
}

const moduleSubcategories = [
  ["samsung", "Samsung"],
  ["motorola", "Motorola"],
  ["xiaomi", "Xiaomi"],
  ["tcl", "TCL"],
  ["zte", "ZTE"],
  ["iphone", "Iphone"],
  ["infinix", "Infinix"],
  ["lg", "LG"],
  ["alcatel", "Alcatel"],
  ["oppo", "Oppo | Realme"],
  ["nokia", "Nokia"],
  ["tecno", "Tecno"],
  ["huawei", "Huawei"],
  ["sony", "Sony"],
  ["honor", "Honor"],
];

function moduleSubcategory(row) {
  const name = key(row.name).replace(/^modulos?\s+/, "");
  const brand = name.split(" ")[0];
  const code = brand === "realme" ? "oppo" : brand;
  if (moduleSubcategories.some(([value]) => value === code)) return code;
  if (brands.some(known => key(known) === brand)) return "";

  const saved = locationKey(row.subcategory);
  const savedCode = ["realme", "opporealme"].includes(saved) ? "oppo" : saved;
  return moduleSubcategories.some(([value]) => value === savedCode) ? savedCode : "";
}

function Export({ catalog, rates, refresh, rateStatus, onSuppliers, notify,
  products, readProductBase, loadingBase, uid }) {
  const [subcategory, setSubcategory] = useState("");
  const [busy, setBusy] = useState(false);
  const [reference, setReference] = useState(() => loadReference(uid));

  const category = "modulos";
  const moduleRows = catalog.costs.filter(row => locationKey(row.category) === category);
  const moduleProducts = products.filter(item => locationKey(item.categoria) === category);
  const publishedNames = new Set(moduleProducts.map(item => item.nombre));
  const effectiveReference = { ...reference, names: [...new Set([...reference.names, ...publishedNames])] };
  const matches = compareNames(moduleRows, effectiveReference);
  const publishedPrices = new Map(moduleProducts.map(item => [
    JSON.stringify([item.nombre, item.subcategoria]), item.precio,
  ]));
  const names = new Map(matches.map(entry => [entry.name, entry.canonical]));
  const groups = new Map(moduleSubcategories.map(([code]) => [code, []]));
  let skipped = 0;

  for (const row of moduleRows) {
    const renamed = { ...row, name: names.get(row.name) ?? row.name };
    const code = moduleSubcategory(renamed);

    if (code) {
      groups.get(code).push(renamed);
    } else {
      skipped += 1;
    }
  }

  const codes = subcategory ? [subcategory] : [...groups.keys()];
  const rows = [];
  const missing = new Set();

  for (const code of codes) {
    const result = buildExport(groups.get(code), catalog.suppliers, rates, {
      category,
      subcategory: code,
    });
    rows.push(...result.rows);
    for (const provider of result.missing) missing.add(provider);
  }

  function updateReference(next) {
    try {
      const manual = {
        ...next,
        names: next.names.filter(name => !publishedNames.has(name) || reference.names.includes(name)),
      };
      saveReference(manual, uid);
      setReference(manual);
    } catch {
      notify("No se pudo guardar la referencia de LP en este navegador.", true);
    }
  }

  async function exportFile() {
    setBusy(true);
    try {
      await downloadExport(rows);
      notify("Excel generado con " + rows.length.toLocaleString("es-AR") + " filas.");
    } catch (error) {
      notify(displayError(error), true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="screen">
      <div className="page-title">
        <div>
          <span className="eyebrow">IMPORTADOR DE LP COMPUTACIÓN</span>
          <h1>Exportar módulos</h1>
          <p>Elegí el destino y descargá el Excel con precios finales.</p>
        </div>
        <button disabled={loadingBase || busy || !rows.length || missing.size > 0} onClick={exportFile}>
          <Icon name="export" size={17} /> {busy ? "Generando…" : "Descargar Excel"}
        </button>
      </div>
      <RateBanner rates={rates} refresh={refresh} status={rateStatus} />
      <section className="card stacked">
        <h2>Destino en LP</h2>
        <div className="grid two">
          <label>Categoría<input value={category} readOnly /></label>
          <label>
            Subcategoría
            <select value={subcategory} onChange={event => setSubcategory(event.target.value)}>
              <option value="">Todos</option>
              {moduleSubcategories.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
          </label>
        </div>
        <p className="hint">
          Si se repite una calidad, se toma el mayor precio final. Por modelo se elige una sola
          calidad para conservar su precio, con prioridad OLED, Original, Alta Definición y Premium.
          Las demás se exportan con $0 para consultar por WhatsApp.
        </p>
      </section>

      <StoreBase products={products} readProductBase={readProductBase} loading={loadingBase} />

      <LpNames
        reference={effectiveReference}
        matches={matches}
        notify={notify}
        onChange={updateReference}
      />

      {skipped > 0 && (
        <p role="status" className="notice">
          {skipped.toLocaleString("es-AR")} filas de módulos quedan fuera porque no tienen una subcategoría válida en LP.
        </p>
      )}
      {missing.size > 0 && (
        <div role="alert" className="notice bad">
          <strong>Falta una cotización válida para {[...missing].sort(collate).join(", ")}.</strong>{" "}
          <button className="bare" onClick={onSuppliers}>Configurar proveedores</button>
        </div>
      )}
      <section className="card catalog-card">
        <div className="card-heading">
          <div><h2>Vista previa del Excel</h2><p>{rows.length.toLocaleString("es-AR")} filas exportables</p></div>
        </div>
        <div className="table-scroll">
          <table>
            <thead><tr>{["nombre", "categoria", "subcategoria", "precio", "img", "calidades", "Precio actual en LP"]
              .map(heading => <th key={heading}>{heading}</th>)}</tr></thead>
            <tbody>
              {rows.slice(0, 25).map((row, index) => (
                <tr key={index}>
                  <td><strong>{row.nombre}</strong></td>
                  <td>{row.categoria}</td>
                  <td>{row.subcategoria}</td>
                  <td>{money.format(row.precio)}</td>
                  <td className="truncate">{row.img || "—"}</td>
                  <td>{row.calidades || "—"}</td>
                  <td>{publishedPrices.get(JSON.stringify([row.nombre, row.subcategoria])) == null
                    ? "—" : money.format(publishedPrices.get(JSON.stringify([row.nombre, row.subcategoria])))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p className="none">No hay filas para exportar con este destino.</p>}
        </div>
      </section>
    </div>
  );
}

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};
const authConfig = Object.values(firebaseConfig).every(value => value?.trim())
  ? firebaseConfig
  : import.meta.env.DEV ? loadFirebaseSettings() : null;

function SignIn({ api }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function login(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setMessage("");
    setBusy(true);
    try {
      await api.login(form.get("email").trim(), form.get("password"));
    } catch (error) {
      setMessage(displayError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stacked" onSubmit={login}>
      <label>Correo<input name="email" type="email" required autoComplete="username" /></label>
      <label>Contraseña<input name="password" type="password" required autoComplete="current-password" /></label>
      {message && <p className="notice bad" role="alert">{message}</p>}
      <button disabled={busy}>{busy ? "Ingresando…" : "Iniciar sesión"}</button>
    </form>
  );
}

const themeKey = "lp-listas-theme";

function readTheme() {
  try {
    const saved = window.localStorage.getItem(themeKey);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // Si el navegador bloquea el almacenamiento, se usa su preferencia de color.
  }

  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function AccessScreen({ children, themeToggle }) {
  return (
    <main className="login-page">
      <section className="card login-card" aria-labelledby="access-title">
        <div className="card-heading">
          <img className="lp-listas-logo" src={lpListasLogo} alt="" width={40} height={40} style={{ flexShrink: 0, display: "block" }} />
          <h1 id="access-title">LP Listas</h1>
        </div>
        {themeToggle}
        {children}
      </section>
    </main>
  );
}

function App() {
  const [session, setSession] = useState(null);
  const [error, setError] = useState("");
  const [theme, setTheme] = useState(readTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try {
      window.localStorage.setItem(themeKey, next);
    } catch {
      // El tema se aplica durante la sesión aunque no se pueda guardar.
    }
  }

  const themeToggle = (
    <button type="button" className="secondary theme-toggle" onClick={toggleTheme}>
      {theme === "dark" ? "Modo claro" : "Modo nocturno"}
    </button>
  );

  useEffect(() => {
    if (!authConfig) return;
    let active = true;
    let unsubscribe;

    connectFirebase(authConfig).then(api => {
      if (active) {
        unsubscribe = api.subscribe(
          user => setSession({ api, user }),
          failure => setError(displayError(failure)),
        );
      }
    }).catch(failure => {
      if (active) setError(displayError(failure));
    });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  if (session?.user && !error) {
    return <Workspace key={session.user.uid} api={session.api} user={session.user} themeToggle={themeToggle} />;
  }

  return (
    <AccessScreen themeToggle={themeToggle}>
      {!authConfig ? (
        <p className="login-message" role="alert">Falta configurar Firebase para habilitar el inicio de sesión.</p>
      ) : error ? (
        <p className="login-message" role="alert">{error}</p>
      ) : session ? (
        <SignIn api={session.api} />
      ) : (
        <p className="login-message" role="status">Comprobando la sesión…</p>
      )}
    </AccessScreen>
  );
}

function Workspace({ api, user, themeToggle }) {
  const [screen, setScreen] = useState("catalog");
  const [catalog, setCatalog] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [legacy] = useState(() => localCatalog(null));
  const [pending, setPending] = useState(false);
  const [rates, setRates] = useState({});
  const [rateStatus, setRateStatus] = useState({ loading: false, checkedAt: null, error: "" });
  const [message, setMessage] = useState(null);
  const notify = (text, error = false) => setMessage({ text, error });
  const [productsMode, setProductsMode] = useState(false);
  const [productRecords, setProductRecords] = useState([]);
  const [loadingBase, setLoadingBase] = useState(true);
  const [productDecisions, setProductDecisions] = useState(() => loadProductDecisions(user.uid));
  const products = useMemo(() => displayProducts(productRecords), [productRecords]);

  useEffect(() => {
    let active = true;
    loadProducts(user.uid).then(records => {
      if (active) setProductRecords(records);
    }).catch(() => {
      if (active) setMessage({ text: "No se pudo leer la base local de LP Computación.", error: true });
    }).finally(() => {
      if (active) setLoadingBase(false);
    });
    return () => { active = false; };
  }, [user.uid]);

  async function readProductBase(file) {
    setLoadingBase(true);
    try {
      const snapshot = /\.json$/i.test(file.name)
        ? parseProductSnapshot(await file.text())
        : await readProductWorkbook(await file.arrayBuffer());
      setProductRecords(await importProductSnapshot(snapshot, user.uid));
      notify("Base de la tienda actualizada con " + snapshot.productos.length.toLocaleString("es-AR") + " productos del archivo.");
    } catch (error) {
      notify(error instanceof SyntaxError ? "El archivo tiene datos estructurados inválidos." : displayError(error), true);
    } finally {
      setLoadingBase(false);
    }
  }

  function chooseProduct(id, decision) {
    const decisions = { ...productDecisions, [id]: decision };
    setProductDecisions(decisions);
    try {
      saveProductDecisions(decisions, user.uid);
    } catch {
      notify("La decisión se aplicó para esta sesión. El navegador no pudo guardarla.", true);
    }
  }

  function openImport(general = false) {
    setProductsMode(general);
    setScreen("import");
  }

  async function refresh() {
    setRateStatus(previous => ({ ...previous, loading: true, error: "" }));
    try {
      setRates(await fetchRates());
      setRateStatus({ loading: false, checkedAt: Date.now(), error: "" });
    } catch (error) {
      setRateStatus(previous => ({ ...previous, loading: false, error: displayError(error) }));
    }
  }

  useEffect(() => { void refresh(); }, []);

  useEffect(() => {
    let active = true;
    api.load(user.uid).then(saved => {
      if (active) setCatalog(saved || initialCatalog);
    }).catch(error => {
      if (active) setLoadError(displayError(error));
    });
    return () => { active = false; };
  }, [api, user.uid, loadAttempt]);

  async function persist(next, costsChanged, successMessage) {
    if (pending || !catalog) return false;
    setPending(true);
    try {
      setCatalog(await api.save(user.uid, next, catalog.revision, costsChanged));
      notify(successMessage ?? (costsChanged ? "Costos guardados." : "Configuración guardada."));
      return true;
    } catch (error) {
      notify(displayError(error), true);
      return false;
    } finally {
      setPending(false);
    }
  }

  function deleteCosts(rows) {
    const costs = removeCosts(catalog.costs, rows);
    const removed = catalog.costs.length - costs.length;
    if (!removed) return false;

    const message = removed === 1
      ? "Se eliminó 1 fila del catálogo."
      : `Se eliminaron ${removed.toLocaleString("es-AR")} filas del catálogo.`;

    return persist({ ...catalog, costs }, true, message);
  }

  function reloadCatalog() {
    setCatalog(null);
    setLoadError("");
    setLoadAttempt(attempt => attempt + 1);
  }

  function logout() {
    api.logout().catch(error => notify(displayError(error), true));
  }

  if (!catalog) {
    return (
      <AccessScreen themeToggle={themeToggle}>
        <section className="stacked">
          {loadError ? (
            <><p role="alert">{loadError}</p><button onClick={reloadCatalog}>Reintentar</button></>
          ) : <p role="status">Cargando catálogo…</p>}
          <button className="secondary" onClick={logout}>Cerrar sesión</button>
          {message && <p role="alert">{message.text}</p>}
        </section>
      </AccessScreen>
    );
  }

  return (
    <div className="layout">
      <aside className="side">
        <button className="identity" onClick={() => setScreen("catalog")}>
          <img className="lp-listas-logo" src={lpListasLogo} alt="" width={40} height={40} style={{ flexShrink: 0, display: "block" }} />
          <span><strong>LP Listas</strong><small>LP Computación</small></span>
        </button>
        <nav aria-label="Menú principal">
          {menus.map(([id, icon, label]) => (
            <button key={id} className={screen === id ? "active" : ""}
              aria-current={screen === id ? "page" : undefined} onClick={() => id === "import" ? openImport() : setScreen(id)}>
              <Icon name={icon} />{label}{screen === id && <span className="nav-dot" />}
            </button>
          ))}
        </nav>
        <button className={"cloud-link " + (screen === "firebase" ? "active" : "")} onClick={() => setScreen("firebase")}>
          <Icon name="cloud" />
          <span>
            <strong>Mi cuenta</strong>
          </span>
          <Icon name="chevron" size={15} />
        </button>
      </aside>
      <main>
        <header className="topbar">
          <span>Área de trabajo <b>/</b> {menus.find(item => item[0] === screen)?.[2] || "Mi cuenta"}</span>
          {themeToggle}
          <span className="top-status"><i />Firebase conectado</span>
        </header>

        {screen === "catalog" && (
          <Catalog
            catalog={catalog}
            rates={rates}
            saving={pending}
            onImport={() => openImport()}
            onExport={() => setScreen("export")}
            onSuppliers={() => setScreen("suppliers")}
            onDelete={deleteCosts}
          />
        )}
        {screen === "import" && (
          <Import productsMode={productsMode} pending={pending} onSave={async rows => {
            const costs = mergeCosts(catalog.costs, rows);
            if (await persist({ ...catalog, costs }, true)) setScreen(productsMode ? "product-export" : "catalog");
          }} />
        )}
        {screen === "suppliers" && (
          <Suppliers key={catalog.revision || catalog.updatedAt || "local"}
            catalog={catalog} onSave={suppliers => persist({ ...catalog, suppliers }, false)}
            rates={rates} refresh={refresh} rateStatus={rateStatus} pending={pending} />
        )}
        {screen === "export" && (
          <Export catalog={catalog} rates={rates} refresh={refresh} rateStatus={rateStatus}
            onSuppliers={() => setScreen("suppliers")} notify={notify}
            products={products} readProductBase={readProductBase} loadingBase={loadingBase} uid={user.uid} />
        )}
        {screen === "product-export" && (
          <ProductExport catalog={catalog} rates={rates} products={products}
            readProductBase={readProductBase} loading={loadingBase}
            decisions={productDecisions} onChoose={chooseProduct}
            onImport={() => openImport(true)} onSuppliers={() => setScreen("suppliers")} notify={notify} />
        )}
        {screen === "firebase" && (
          <div className="screen">
            <div className="page-title"><h1>Mi cuenta</h1></div>
            <section className="card stacked">
              <p>{user.email}</p>
              <div className="toolbar">
                <button className="secondary" disabled={pending} onClick={reloadCatalog}>Recargar catálogo</button>
                <button className="secondary" disabled={pending} onClick={logout}>Cerrar sesión</button>
              </div>
              {!catalog.revision && legacy?.costs.length > 0 && (
                <button disabled={pending} onClick={() => persist(legacy, true)}>
                  Copiar los costos de este navegador a mi catálogo
                </button>
              )}
            </section>
          </div>
        )}
      </main>

      {message && (
        <div className={"toast " + (message.error ? "bad" : "")} role={message.error ? "alert" : "status"}>
          {message.text}
          <button aria-label="Cerrar aviso" onClick={() => setMessage(null)}>×</button>
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
