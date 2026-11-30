import React, { useId, useMemo, useState } from "react";
import { key, locationKey, money } from "./catalog.mjs";
import { compareGeneral, generalExport } from "./productReference.mjs";
import { downloadExport } from "./sheets.mjs";

const collate = (a, b) => a.localeCompare(b, "es-AR", { numeric: true });
const currency = value => value == null ? "—" : money.format(value);
const pageSize = 25;
const statusLabels = {
  existente: "Existente",
  nuevo: "Nuevo confirmado",
  revisar: "Para revisar",
  duplicado: "Duplicado en LP",
};

export function StoreBase({ products, readProductBase, loading }) {
  const totalModules = products.filter(item => locationKey(item.categoria) === "modulos").length;
  return (
    <section className="card stacked">
      <h2>Base de LP Computación</h2>
      <p className="hint">
        {products.length.toLocaleString("es-AR")} productos de referencia · {totalModules.toLocaleString("es-AR")} módulos.
        Importá el Excel del Admin para actualizar el catálogo completo, una categoría o una subcategoría.
      </p>
      <label>
        Excel de la tienda (.xlsx)
        <input type="file" accept=".xlsx,.json" disabled={loading} onChange={event => {
          const file = event.target.files[0];
          event.target.value = "";
          if (file) void readProductBase(file);
        }} />
      </label>
      {loading && <p role="status">Cargando base de la tienda…</p>}
    </section>
  );
}

function ProductMatch({ entry, available, onChoose, disabled }) {
  const optionId = useId();
  const [find, setFind] = useState("");
  const [manual, setManual] = useState(false);
  const term = key(find);
  const offered = manual && term
    ? available.filter(item => key(item.nombre).includes(term)).slice(0, 40)
    : entry.candidates;
  const options = [...new Map(
    [...(entry.product ? [entry.product] : []), ...offered].map(item => [item.id, item])
  ).values()];
  return (
    <div className="stacked">
      <label htmlFor={optionId} className="hint">Destino para {entry.name}</label>
      <select id={optionId} value={entry.status === "nuevo" ? "__new__" : entry.product?.id ?? ""}
        disabled={disabled} onChange={event => {
          const value = event.target.value;
          onChoose(entry.id, value === "__new__" ? "" : value || null);
        }}>
        <option value="">Revisar coincidencia</option>
        {options.map(item => (
          <option key={item.id} value={item.id}>
            {item.nombre} · {item.subcategoria || "Sin subcategoría"} · {currency(item.precio)}
          </option>
        ))}
        <option value="__new__">Es un producto nuevo</option>
      </select>
      <button className="bare" type="button" onClick={() => setManual(!manual)}>
        {manual ? "Ocultar búsqueda" : "Buscar en la base"}
      </button>
      {manual && (
        <input aria-label={"Buscar coincidencia para " + entry.name} value={find}
          placeholder="Escribí parte del nombre de LP" onChange={event => setFind(event.target.value)} />
      )}
      {entry.status === "existente" && (
        <button className="bare" type="button" disabled={disabled} onClick={() => onChoose(entry.id, false)}>
          Dejar pendiente
        </button>
      )}
    </div>
  );
}

export default function ProductExport({
  catalog, rates, products, readProductBase, loading, onImport, onSuppliers,
  decisions, onChoose, notify,
}) {
  const [category, setCategory] = useState("");
  const [subcategory, setSubcategory] = useState("");
  const [filter, setFilter] = useState("");
  const [pendingOnly, setPendingOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [downloading, setDownloading] = useState(false);
  const categories = useMemo(() => {
    const values = [...products.map(item => item.categoria), ...catalog.costs.map(item => item.category)];
    return [...new Map(values.filter(value => value && locationKey(value) !== "modulos")
      .reverse().map(value => [locationKey(value), value])).values()].sort(collate);
  }, [catalog.costs, products]);
  const subcategories = [...new Set(catalog.costs
    .filter(item => locationKey(item.category) === locationKey(category))
    .map(item => item.subcategory).filter(Boolean))].sort(collate);
  const available = useMemo(() => products.filter(item => locationKey(item.categoria) === locationKey(category)),
    [products, category]);
  const matches = useMemo(() => category ? compareGeneral(catalog.costs, available, decisions, category, subcategory) : [],
    [catalog.costs, available, decisions, category, subcategory]);
  const { rows, missing } = useMemo(() => generalExport(matches, catalog.suppliers, rates),
    [matches, catalog.suppliers, rates]);
  const pending = matches.filter(entry => entry.status === "revisar" || entry.status === "duplicado").length;
  const visible = matches.filter(entry =>
    (!pendingOnly || entry.status === "revisar" || entry.status === "duplicado") &&
    key(entry.name + " " + (entry.product?.nombre || "")).includes(key(filter))
  );
  const pageCount = Math.max(1, Math.ceil(visible.length / pageSize));
  const activePage = Math.min(page, pageCount);

  async function exportFile() {
    setDownloading(true);
    try {
      await downloadExport(rows, { filenameCategory: category, modules: false });
      notify("Excel generado con " + rows.length.toLocaleString("es-AR") + " productos.");
    } catch (error) {
      notify(error.message || "No se pudo generar el Excel.", true);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="screen">
      <div className="page-title">
        <div><h1>Exportar otros productos</h1><p>Compará los costos de proveedor con el catálogo de la tienda.</p></div>
        <div className="toolbar">
          <button className="secondary" onClick={onImport}>Importar costos</button>
          <button disabled={loading || downloading || !rows.length || missing.size > 0} onClick={exportFile}>
            {downloading ? "Generando…" : "Descargar Excel"}
          </button>
        </div>
      </div>
      <StoreBase products={products} readProductBase={readProductBase} loading={loading} />
      <section className="card stacked">
        <h2>Comparar productos</h2>
        <div className="grid two">
          <label>Categoría
            <select value={category} onChange={event => { setCategory(event.target.value); setSubcategory(""); setPage(1); }}>
              <option value="">Elegí una categoría</option>
              {categories.map(item => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label>Subcategoría
            <select value={subcategory} disabled={!category} onChange={event => { setSubcategory(event.target.value); setPage(1); }}>
              <option value="">Todas</option>
              {subcategories.map(item => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
        </div>
        {category && (
          <p className="hint" role="status">
            {available.length} en la base de esta categoría · {rows.length} exportables · {pending} pendientes.
            El Excel incluye las coincidencias y los nuevos confirmados.
          </p>
        )}
        {missing.size > 0 && (
          <p className="notice bad" role="alert">
            Falta cotización para {[...missing].sort(collate).join(", ")}.{" "}
            <button className="bare" onClick={onSuppliers}>Configurar proveedores</button>
          </p>
        )}
        {category && !matches.length && <p className="hint">Cargá costos de proveedor para este destino.</p>}
        {!!matches.length && (
          <>
            <div className="toolbar">
              <input aria-label="Buscar producto" placeholder="Buscar producto" value={filter}
                onChange={event => { setFilter(event.target.value); setPage(1); }} />
              <label><input type="checkbox" checked={pendingOnly}
                onChange={event => { setPendingOnly(event.target.checked); setPage(1); }} /> Solo pendientes</label>
            </div>
            <div className="table-scroll">
              <table>
                <thead><tr><th>Nombre de proveedor</th><th>Precio en LP</th><th>Precio nuevo</th><th>Estado</th><th>Destino</th></tr></thead>
                <tbody>
                  {visible.slice((activePage - 1) * pageSize, activePage * pageSize).map(entry => {
                    const single = generalExport(
                      [{ ...entry, status: "nuevo" }], catalog.suppliers, rates
                    ).rows[0];
                    return (
                      <tr key={entry.id}>
                        <td><strong>{entry.name}</strong><br />{entry.subcategory || "Sin subcategoría"}</td>
                        <td>{currency(entry.product?.precio)}</td>
                        <td>{currency(single?.precio)}</td>
                        <td>{statusLabels[entry.status]}</td>
                        <td><ProductMatch entry={entry} available={available} onChoose={onChoose} disabled={loading} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!visible.length && <p className="none">No hay productos para este filtro.</p>}
            </div>
            {pageCount > 1 && (
              <div className="toolbar">
                <button className="secondary" disabled={activePage === 1} onClick={() => setPage(activePage - 1)}>Anterior</button>
                <span>Página {activePage} de {pageCount}</span>
                <button className="secondary" disabled={activePage === pageCount} onClick={() => setPage(activePage + 1)}>Siguiente</button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
