import React, { useMemo, useRef, useState } from "react";
import { fields, parseSheets, readWorkbook } from "./sheets.mjs";
import { fetchWorkbook } from "./remote.mjs";
import { key } from "./catalog.mjs";

const optionsStart = { selected:[], headers:{}, maps:{}, provider:"", category:"modulos", subcategory:"", brand:"", currency:"ARS", thousands:false, split:true };
export default function Import({ onSave, pending, productsMode = false }) {
  const fileRef = useRef();
  const [sheets,setSheets] = useState([]);
  const [options,setOptions] = useState(() => productsMode ? { ...optionsStart, category: "", split: false } : optionsStart);
  const [current,setCurrent] = useState("");
  const [file,setFile] = useState("");
  const [url,setUrl] = useState("");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [drag,setDrag] = useState(false);
  const [details,setDetails] = useState(false);
  const [mode,setMode] = useState("update");
  const set = (name,value) => setOptions(old => ({ ...old,[name]:value }));
  const selected = sheets.find(sheet => sheet.name === current);
  const parsed = useMemo(() => parseSheets(sheets,options),[sheets,options]);
  const header = options.headers[current] ?? selected?.header ?? -1;
  const wrongDestination = productsMode && parsed.costs.some(row => !key(row.category) || key(row.category) === "modulos");
  const providerCount = new Set(parsed.costs.map(row => key(row.provider))).size;
  async function load(input,label) {
    setBusy(true); setError(""); setSheets([]); setFile("");
    try {
      const data = await readWorkbook(await input());
      const detected = data.filter(sheet => sheet.header >= 0);
      const preferred = !productsMode && detected.find(sheet => key(sheet.name) === "modulos" || key(sheet.name) === "modulos por marca");
      const active = preferred ? [preferred] : detected.length ? detected : data.slice(0,1);
      if (!active.length) throw new Error("El archivo no contiene hojas.");
      setFile(label); setSheets(data); setCurrent(active[0].name); setMode(key(active[0].name) === "modulos por marca" ? "base" : "update");
      setOptions(old => ({ ...old, selected:active.map(sheet => sheet.name),headers:{},maps:{} }));
      setDetails(!detected.length);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  function choose(files) {
    const item = files?.[0];
    if (item) void load(() => item.arrayBuffer(),item.name);
  }
  return <div className="screen">
    <div className="page-title"><div><span className="eyebrow">COSTOS DE PROVEEDORES</span><h1>Importar lista</h1><p>Cargá la planilla base o una lista nueva y revisá los costos antes de guardarlos.</p></div></div>
    <div className="grid two">
      <section className="card import-source"><h2>Desde tu equipo</h2>
        <div className={"drop "+(drag?"drag":"")} onDragOver={event=>{event.preventDefault();setDrag(true);}} onDragLeave={()=>setDrag(false)}
          onDrop={event=>{event.preventDefault();setDrag(false);if(!busy)choose(event.dataTransfer.files);}}>
          <span className="drop-icon">↑</span><strong>Arrastrá un Excel acá</strong><span>Archivos .xlsx</span>
          <button disabled={busy} onClick={()=>fileRef.current.click()}>Elegir archivo</button>
          <input type="file" accept=".xlsx" ref={fileRef} hidden onChange={event=>{choose(event.target.files);event.target.value="";}} />
        </div>
      </section>
      <section className="card import-source"><h2>Desde un enlace</h2>
        <form onSubmit={event=>{event.preventDefault();void load(()=>fetchWorkbook(url.trim()),url.trim());}}>
          <label>URL de Google Sheets o del Excel<input type="url" required placeholder="https://docs.google.com/spreadsheets/…" value={url} onChange={event=>setUrl(event.target.value)} /></label>
          <p className="hint">Google Sheets importa todas las pestañas disponibles en el enlace público. Para un Excel directo, el sitio de origen tiene que permitir la descarga.</p>
          <button className="secondary" disabled={busy||!url.trim()}>Leer enlace</button>
        </form>
      </section>
    </div>
    {busy && <p role="status" className="notice">Leyendo la planilla…</p>}
    {error && <p role="alert" className="notice bad">{error}</p>}
    {!!sheets.length && <section className="card stacked">
      <div className="card-heading"><div><h2>Revisar importación</h2><p className="filename">{file}</p></div><span className="pill">{parsed.costs.length.toLocaleString("es-AR")} filas</span></div>
      <div className="grid three">
        <label>Tipo de carga<select value={mode} onChange={e=>setMode(e.target.value)}><option value="base">Planilla base</option><option value="update">Actualizar costos de proveedor</option></select></label>
        <label>Proveedor <small>si la hoja no lo indica</small><input value={options.provider} placeholder="Ej. Mundo Cell" onChange={e=>set("provider",e.target.value)} /></label>
        <label>Categoría LP <small>si la hoja no lo indica</small><input value={options.category} onChange={e=>set("category",e.target.value)} /></label>
        <label>Subcategoría LP <small>opcional</small><input value={options.subcategory} onChange={e=>set("subcategory",e.target.value)} /></label>
        <label>Moneda del costo genérico<select value={options.currency} onChange={e=>set("currency",e.target.value)}><option value="ARS">Pesos (ARS)</option><option value="USD">Dólares (USD)</option></select></label>
        <label>Marca <small>si la hoja no la indica</small><input value={options.brand} placeholder="Ej. Samsung" onChange={e=>set("brand",e.target.value)} /></label>
      </div>
      <div className="checks"><label><input type="checkbox" checked={options.split} onChange={e=>set("split",e.target.checked)} /> Separar modelos compatibles</label>
      <label><input type="checkbox" disabled={options.currency!=="ARS"} checked={options.thousands} onChange={e=>set("thousands",e.target.checked)} /> Costo genérico en miles de pesos</label></div>
      <button className="bare" onClick={()=>setDetails(!details)}>{details ? "Ocultar" : "Revisar"} pestañas y columnas ({options.selected.length}/{sheets.length})</button>
      {details && <div className="mapping">
        <div className="checks">{sheets.map(sheet=><label key={sheet.name}><input type="checkbox" checked={options.selected.includes(sheet.name)} onChange={event=>set("selected",event.target.checked ? [...options.selected,sheet.name] : options.selected.filter(name=>name!==sheet.name))}/>{sheet.name}</label>)}</div>
        <div className="grid three">
          <label>Editar pestaña<select value={current} onChange={e=>setCurrent(e.target.value)}>{sheets.map(sheet=><option key={sheet.name}>{sheet.name}</option>)}</select></label>
          <label>Fila de títulos<select value={header} onChange={e=>{set("headers",{ ...options.headers,[current]:Number(e.target.value) });set("maps",{ ...options.maps,[current]:{} });}}>
            <option value={-1}>Elegir fila</option>{selected?.rows.slice(0,50).map((row,index)=><option value={index} key={index}>{index+1} · {row.filter(Boolean).slice(0,4).join(" / ").slice(0,105)}</option>)}
          </select></label>
        </div>
        {header>=0 && <div className="grid three">{Object.entries(fields).map(([field,label])=><label key={field}>{label}<select value={options.maps[current]?.[field] ?? (header===selected.header ? selected.defaultMap[field] : -1)} onChange={e=>set("maps",{...options.maps,[current]:{...options.maps[current],[field]:Number(e.target.value)}})}>
          <option value={-1}>Automática / sin asignar</option>{selected.rows[header].map((name,i)=><option key={i} value={i}>{name||"Columna "+(i+1)}</option>)}
        </select></label>)}</div>}
      </div>}
      {!!parsed.warnings.length && <details className="notice"><summary>{parsed.warnings.length} avisos de lectura</summary><ul>{parsed.warnings.slice(0,80).map((warning,i)=><li key={i}>{warning}</li>)}</ul></details>}
      {!!parsed.costs.length && <div className="table-scroll"><table><thead><tr>{["Nombre","Calidad","Proveedor","Costo ARS","Costo USD","Stock"].map(name=><th key={name}>{name}</th>)}</tr></thead>
        <tbody>{parsed.costs.slice(0,8).map((row,i)=><tr key={i}><td>{row.name}</td><td>{row.quality||"—"}</td><td>{row.provider}</td><td>{row.ars??"—"}</td><td>{row.usd??"—"}</td><td>{row.stock||"—"}</td></tr>)}</tbody></table></div>}
      {wrongDestination && <p className="notice bad" role="alert">Completá la categoría de cada producto. Usá «Importar lista» para los módulos.</p>}
      <div className="actions"><p className="hint">{providerCount} proveedores. {mode==="base" ? "Agrega o actualiza las filas de la planilla base." : "Reemplaza los costos que coinciden por proveedor, nombre, calidad y destino."}</p>
        <button disabled={pending||!parsed.costs.length||wrongDestination} onClick={()=>onSave(parsed.costs)}>{pending?"Guardando…":"Guardar costos"}</button></div>
    </section>}
  </div>;
}
