import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { buildExport, initialCatalog, key, locationKey, mergeCosts, money, quotes } from "./catalog.mjs";
import { downloadExport } from "./sheets.mjs";
import { connectFirebase, loadFirebaseSettings, localCatalog, saveFirebaseSettings, writeLocal } from "./persistence.mjs";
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

function Catalog({ catalog, onImport, onExport }) {
  const [search, setSearch] = useState("");
  const [provider, setProvider] = useState("");
  const [brand, setBrand] = useState("");
  const [page, setPage] = useState(1);
  const [mode, setMode] = useState("all");

  const unique = new Set(catalog.costs.map(row => key(row.name))).size;
  const providers = [...new Set(catalog.costs.map(row => row.provider))].sort(collate);
  const availableBrands = [...new Set(catalog.costs.map(row => brandOf(row.name)))].sort(collate);
  const pending = catalog.costs.filter(row => !(row.usd > 0 || row.ars > 0)).length;
  const matches = catalog.costs.filter(row =>
    (!provider || row.provider === provider) &&
    (!brand || brandOf(row.name) === brand) &&
    (!search || key(row.name + " " + row.quality + " " + row.provider).includes(key(search))) &&
    (mode === "all" || !(row.usd > 0 || row.ars > 0))
  ).sort((a, b) => collate(a.name, b.name) || collate(a.provider, b.provider));

  const perPage = 25;
  const total = Math.max(1, Math.ceil(matches.length / perPage));
  const active = Math.min(page, total);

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
          <button onClick={onImport}><Icon name="import" size={17} /> Importar lista</button>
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
              <input aria-label="Buscar nombre o calidad" placeholder="Buscar nombre, calidad o proveedor"
                value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} />
            </div>
            <select aria-label="Filtrar proveedor" value={provider}
              onChange={event => { setProvider(event.target.value); setPage(1); }}>
              <option value="">Todos los proveedores</option>
              {providers.map(value => <option key={value}>{value}</option>)}
            </select>
            <select aria-label="Filtrar marca" value={brand}
              onChange={event => { setBrand(event.target.value); setPage(1); }}>
              <option value="">Todas las marcas</option>
              {availableBrands.map(value => <option key={value}>{value}</option>)}
            </select>
            <select aria-label="Filtrar costos" value={mode}
              onChange={event => { setMode(event.target.value); setPage(1); }}>
              <option value="all">Todos los costos</option>
              <option value="zero">Con costo 0</option>
            </select>
          </div>
          <div className="table-scroll">
            <table>
              <thead><tr>{["Nombre", "Calidad", "Proveedor", "Costo ARS", "Costo USD", "Stock"]
                .map(heading => <th key={heading}>{heading}</th>)}</tr></thead>
              <tbody>
                {matches.slice((active - 1) * perPage, active * perPage).map((row, index) => (
                  <tr key={index}>
                    <td><strong>{row.name}</strong></td>
                    <td>{row.quality || "—"}</td>
                    <td>{row.provider}</td>
                    <td>{row.ars === null ? "—" : money.format(row.ars)}</td>
                    <td>{row.usd === null ? "—" : "USD " + dollars.format(row.usd)}</td>
                    <td>{row.stock || "—"}</td>
                  </tr>
                ))}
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
  products, readProductBase, loadingBase }) {
  const [subcategory, setSubcategory] = useState("");
  const [busy, setBusy] = useState(false);
  const [reference, setReference] = useState(loadReference);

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
      saveReference(manual);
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

function FirebasePanel({ config, api, user, ready, onConfig, onLoad, notify }) {
  const [raw, setRaw] = useState(JSON.stringify(config || {}, null, 2));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  async function login(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await api.login(email, password);
      setPassword("");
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
          <span className="eyebrow">ALMACENAMIENTO</span>
          <h1>Firebase</h1>
          <p>Conectá el proyecto nuevo de LP Listas.</p>
        </div>
      </div>
      {config && (
        <section className="card stacked">
          <h2>{config.projectId}</h2>
          {user ? (
            <div className="toolbar">
              <span>{user.email}</span>
              <button disabled={!ready} className="secondary" onClick={onLoad}>Recargar catálogo</button>
              <button className="secondary" onClick={() => api.logout().catch(error => notify(displayError(error), true))}>Cerrar sesión</button>
            </div>
          ) : api ? (
            <form className="grid two" onSubmit={login}>
              <label>Correo<input type="email" value={email} required autoComplete="username" onChange={event => setEmail(event.target.value)} /></label>
              <label>Contraseña<input type="password" value={password} required autoComplete="current-password" onChange={event => setPassword(event.target.value)} /></label>
              <button disabled={busy}>{busy ? "Ingresando…" : "Iniciar sesión"}</button>
            </form>
          ) : <p>Conectando con Firebase…</p>}
        </section>
      )}
      <section className="card stacked">
        <h2>Configuración del proyecto web</h2>
        <p className="hint">En Firebase creá un proyecto separado, habilitá Firestore y Authentication con correo y contraseña, y publicá las reglas del ZIP. Usá el objeto público de configuración de la app web. El catálogo local queda en este navegador. Si Firebase está vacío, podés importarlo allí desde el Excel.</p>
        <label>
          Configuración Firebase en JSON
          <textarea value={raw} onChange={event => setRaw(event.target.value)} rows={7}
            spellCheck={false} placeholder='{"apiKey":"…","authDomain":"…","projectId":"…","appId":"…"}' />
        </label>
        <div className="toolbar">
          <button onClick={() => onConfig(raw)}>Guardar y conectar</button>
          {config && <button className="secondary" onClick={() => onConfig("")}>Usar modo local</button>}
        </div>
      </section>
    </div>
  );
}

function App() {
  const [screen, setScreen] = useState("catalog");
  const [catalog, setCatalog] = useState(() => localCatalog(initialCatalog));
  const [config] = useState(loadFirebaseSettings);
  const [api, setApi] = useState(null);
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(!config);
  const [pending, setPending] = useState(false);
  const [rates, setRates] = useState({});
  const [rateStatus, setRateStatus] = useState({ loading: false, checkedAt: null, error: "" });
  const [message, setMessage] = useState(null);
  const notify = (text, error = false) => setMessage({ text, error });
  const [productsMode, setProductsMode] = useState(false);
  const [productRecords, setProductRecords] = useState([]);
  const [loadingBase, setLoadingBase] = useState(true);
  const [productDecisions, setProductDecisions] = useState(loadProductDecisions);
  const products = useMemo(() => displayProducts(productRecords), [productRecords]);

  useEffect(() => {
    let active = true;
    loadProducts().then(records => {
      if (active) setProductRecords(records);
    }).catch(() => {
      if (active) setMessage({ text: "No se pudo leer la base local de LP Computación.", error: true });
    }).finally(() => {
      if (active) setLoadingBase(false);
    });
    return () => { active = false; };
  }, []);

  async function readProductBase(file) {
    setLoadingBase(true);
    try {
      const snapshot = /\.json$/i.test(file.name)
        ? parseProductSnapshot(await file.text())
        : await readProductWorkbook(await file.arrayBuffer());
      setProductRecords(await importProductSnapshot(snapshot));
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
      saveProductDecisions(decisions);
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

  async function loadRemote(instance, uid) {
    setReady(false);
    try {
      setCatalog(await instance.load(uid) || initialCatalog);
      setReady(true);
    } catch (error) {
      notify(displayError(error), true);
    }
  }

  useEffect(() => {
    if (!config) return;

    let disposed = false;
    let unsubscribe;

    connectFirebase(config).then(instance => {
      if (disposed) return;

      setApi(instance);
      unsubscribe = instance.subscribe(current => {
        setUser(current);
        if (current) {
          void loadRemote(instance, current.uid);
        } else {
          setCatalog(localCatalog(initialCatalog));
          setReady(false);
        }
      });
    }).catch(error => notify(displayError(error), true));

    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, [config]);

  async function persist(next, costsChanged) {
    if (pending) return false;
    setPending(true);

    try {
      if (config) {
        if (!api || !user || !ready) throw new Error("Conectá Firebase e iniciá sesión antes de guardar.");
        setCatalog(await api.save(user.uid, next, catalog.revision, costsChanged));
      } else {
        const updated = { ...next, updatedAt: new Date().toISOString() };
        writeLocal(updated);
        setCatalog(updated);
      }

      notify(costsChanged ? "Costos guardados." : "Configuración guardada.");
      return true;
    } catch (error) {
      notify(displayError(error), true);
      return false;
    } finally {
      setPending(false);
    }
  }

  function onConfig(raw) {
    try {
      saveFirebaseSettings(raw);
      location.reload();
    } catch (error) {
      notify(displayError(error), true);
    }
  }

  return (
    <div className="layout">
      <aside className="side">
        <button className="identity" onClick={() => setScreen("catalog")}>
          <span className="logomark"><Icon name="layers" size={23} /></span>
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
            <strong>Firebase</strong>
            <small>{config ? user && ready ? "Conectado" : user ? "Sin catálogo cargado" : "Sesión pendiente" : "Modo local"}</small>
          </span>
          <Icon name="chevron" size={15} />
        </button>
      </aside>
      <main>
        <header className="topbar">
          <span>Área de trabajo <b>/</b> {menus.find(item => item[0] === screen)?.[2] || "Firebase"}</span>
          <span className="top-status"><i />{config ? user && ready ? "Firebase conectado" : "Firebase pendiente" : "Modo local"}</span>
        </header>

        {config && (!user || !ready) && screen !== "firebase" && (
          <div className="connection-banner">
            <button className="bare" onClick={() => setScreen("firebase")}>Abrir Firebase</button>{" "}
            para cargar y guardar el catálogo remoto.
          </div>
        )}

        {screen === "catalog" && (
          <Catalog catalog={catalog} onImport={() => openImport()} onExport={() => setScreen("export")} />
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
            products={products} readProductBase={readProductBase} loadingBase={loadingBase} />
        )}
        {screen === "product-export" && (
          <ProductExport catalog={catalog} rates={rates} products={products}
            readProductBase={readProductBase} loading={loadingBase}
            decisions={productDecisions} onChoose={chooseProduct}
            onImport={() => openImport(true)} onSuppliers={() => setScreen("suppliers")} notify={notify} />
        )}
        {screen === "firebase" && (
          <FirebasePanel config={config} api={api} user={user} ready={ready} notify={notify}
            onConfig={onConfig} onLoad={() => loadRemote(api, user.uid)} />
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
