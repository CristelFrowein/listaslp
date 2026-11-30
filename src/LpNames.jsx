import React, { useState } from "react";
import { key } from "./catalog.mjs";
import { comparisonCandidates, lpModulesUrl, referenceNames } from "./lpNames.mjs";

function copyPublicNames() {
  if (
    !/^https:\/\/(www\.)?lpcomputacion\.com$/.test(location.origin) ||
    !/^#\/modulos(?:[/?]|$)/.test(location.hash)
  ) {
    alert("Abrí la sección Módulos de LP Computación y volvé a usar el marcador.");
    return;
  }

  function getNames() {
    const names = [...document.querySelectorAll("h3")]
      .map(node => node.textContent.trim())
      .filter(name => /^m[oó]dulos?\s+\S/i.test(name));

    return [...new Set(names)];
  }

  const visibleNames = getNames();

  if (!visibleNames.length) {
    alert("Esperá a que carguen los módulos y volvé a usar el marcador.");
    return;
  }

  const route = location.href;
  const panel = document.createElement("dialog");
  const title = document.createElement("p");
  const field = document.createElement("textarea");
  const copy = document.createElement("button");
  const load = document.createElement("button");
  const close = document.createElement("button");

  title.setAttribute("role", "status");
  field.rows = 12;
  field.cols = 52;
  field.readOnly = true;
  copy.textContent = "Copiar nombres";
  load.textContent = "Cargar más tandas";
  close.textContent = "Cerrar";

  function showNames(names, note) {
    field.value = names.join("\n");
    title.textContent = names.length + " nombres de LP. " + note;
  }

  function moreButton() {
    return [...document.querySelectorAll("button")]
      .find(button => button.textContent.trim() === "Cargar más");
  }

  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(field.value);
      copy.textContent = "Copiado";
    } catch {
      field.select();
      copy.textContent = "Usá Ctrl+C";
    }
  };

  load.hidden = !moreButton();
  load.onclick = async () => {
    load.disabled = true;
    copy.disabled = true;

    try {
      for (let batch = 0; batch < 100 && panel.open && location.href === route; batch++) {
        const more = moreButton();

        if (!more || more.disabled) break;

        const before = getNames().length;
        more.click();
        const until = Date.now() + 8000;

        while (
          panel.open &&
          location.href === route &&
          getNames().length === before &&
          Date.now() < until
        ) {
          await new Promise(resolve => setTimeout(resolve, 200));
        }

        const names = getNames();
        showNames(names, "Cargando…");

        if (names.length === before) break;
      }
    } finally {
      if (panel.open && location.href === route) {
        const hasMore = Boolean(moreButton());
        showNames(
          getNames(),
          hasMore ? "Todavía hay tandas disponibles." : "Copialos y pegalos en LP Listas."
        );
        load.hidden = !hasMore;
      }

      load.disabled = false;
      copy.disabled = false;
    }
  };

  close.onclick = () => panel.close();
  panel.addEventListener("close", () => panel.remove());

  showNames(visibleNames, "Copialos y pegalos en LP Listas.");
  panel.append(title, field, document.createElement("br"), copy, load, close);
  document.body.append(panel);
  panel.showModal();
  field.select();
}

const bookmark = "javascript:" + encodeURIComponent("(" + copyPublicNames.toString() + ")()");

const isPending = entry => entry.status === "review" || entry.status === "unmatched";

export default function LpNames({ reference, matches, onChange, notify }) {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [reviewOnly, setReviewOnly] = useState(true);

  const visible = matches.filter(entry =>
    (!reviewOnly || isPending(entry)) &&
    key(entry.name + " " + entry.canonical).includes(key(query))
  );

  const pageSize = 15;
  const pageCount = Math.max(1, Math.ceil(visible.length / pageSize));
  const currentPage = Math.min(pageCount, page);
  const changed = matches.filter(entry => entry.canonical !== entry.name).length;
  const pending = reference.names.length ? matches.filter(isPending).length : 0;

  function importNames(event) {
    event.preventDefault();
    const names = referenceNames(text);

    if (!names.length) {
      notify("Pegá el listado con un nombre de módulo de LP por línea.", true);
      return;
    }

    onChange({
      ...reference,
      names: [...new Set([...reference.names, ...names])],
    });
    setText("");
    setPage(1);
  }

  async function copyBookmark() {
    try {
      await navigator.clipboard.writeText(bookmark);
      notify("Código del marcador copiado.");
    } catch {
      notify("No se pudo copiar el marcador. Podés pegar los nombres de LP uno por línea.", true);
    }
  }

  return (
    <section className="card stacked">
      <h2>Comparar nombres con LP</h2>
      <p className="hint">
        {reference.names.length.toLocaleString("es-AR")} nombres de LP · {changed} ajustados · {pending} para revisar.
        Los ajustes se aplican al Excel exportado.
      </p>

      <details open={!reference.names.length}>
        <summary>Agregar nombres de LP</summary>
        <p className="hint">
          Abrí <a href={lpModulesUrl} target="_blank" rel="noreferrer">Módulos de LP</a> con
          «Todos» seleccionado y sin búsqueda. Podés copiar los nombres con el marcador
          o pegarlos uno por línea.
        </p>

        <details>
          <summary>Configurar el marcador de copia</summary>
          <p className="hint">
            En Chrome creá un marcador llamado «Copiar módulos LP», editá su campo URL
            y pegá el código copiado con este botón. Usá el marcador desde la página de módulos de LP.
          </p>
          <button className="secondary" type="button" onClick={copyBookmark}>
            Copiar código del marcador
          </button>
        </details>

        <form className="stacked" onSubmit={importNames}>
          <label>
            Nombres publicados
            <textarea
              rows={4}
              value={text}
              placeholder="Módulo Samsung A20S"
              onChange={event => setText(event.target.value)}
            />
          </label>
          <div><button disabled={!text.trim()}>Agregar a la referencia</button></div>
        </form>
      </details>

      {reference.names.length > 0 && (
        <details>
          <summary>Revisar coincidencias</summary>
          <div className="toolbar">
            <input
              aria-label="Buscar un modelo para comparar"
              placeholder="Buscar modelo"
              value={query}
              onChange={event => {
                setQuery(event.target.value);
                setPage(1);
              }}
            />
            <label>
              <input
                type="checkbox"
                checked={reviewOnly}
                onChange={event => {
                  setReviewOnly(event.target.checked);
                  setPage(1);
                }}
              />
              Solo pendientes
            </label>
          </div>

          <datalist id="lp-reference-models">
            {reference.names.map(name => <option key={name} value={name} />)}
          </datalist>

          <div className="table-scroll">
            <table>
              <thead>
                <tr><th>Nombre en LP Listas</th><th>Nombre publicado en LP</th></tr>
              </thead>
              <tbody>
                {visible.slice((currentPage - 1) * pageSize, currentPage * pageSize).map(entry => (
                  <MatchRow
                    key={entry.name}
                    entry={entry}
                    names={reference.names}
                    notify={notify}
                    onChoose={name => onChange({
                      ...reference,
                      decisions: { ...reference.decisions, [entry.name]: name },
                    })}
                  />
                ))}
              </tbody>
            </table>
          </div>

          {!visible.length && <p className="none">No hay modelos para revisar con este filtro.</p>}
          {pageCount > 1 && (
            <div className="pagination">
              <span>{currentPage} de {pageCount}</span>
              <div>
                <button
                  className="secondary"
                  disabled={currentPage === 1}
                  onClick={() => setPage(currentPage - 1)}
                >Anterior</button>
                <button
                  className="secondary"
                  disabled={currentPage === pageCount}
                  onClick={() => setPage(currentPage + 1)}
                >Siguiente</button>
              </div>
            </div>
          )}
        </details>
      )}
    </section>
  );
}

function MatchRow({ entry, names, onChoose, notify }) {
  const [draft, setDraft] = useState(null);
  const value = draft ?? (entry.status === "matched" ? entry.canonical : "");
  const suggestions = comparisonCandidates(entry, names);

  function confirmName(event) {
    event.preventDefault();

    if (!names.includes(value.trim())) {
      notify("Elegí un nombre publicado de la lista.", true);
      return;
    }

    onChoose(value.trim());
    setDraft(null);
  }

  return (
    <tr>
      <td>
        {entry.name}
        {entry.status === "kept" && <small className="table-note">Nombre original</small>}
      </td>
      <td>
        <form className="toolbar" onSubmit={confirmName}>
          <input
            aria-label={"Nombre LP para " + entry.name}
            list="lp-reference-models"
            value={value}
            placeholder="Buscar en los nombres de LP"
            onChange={event => setDraft(event.target.value)}
          />
          {suggestions.length > 0 && (
            <select
              aria-label={"Sugerencias para " + entry.name}
              value=""
              onChange={event => setDraft(event.target.value)}
            >
              <option value="">Ver sugerencias</option>
              {suggestions.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          )}
          <button className="secondary" disabled={!value.trim()}>Usar nombre</button>
          <button
            className="bare"
            type="button"
            onClick={() => {
              onChoose("");
              setDraft(null);
            }}
          >Conservar original</button>
        </form>
      </td>
    </tr>
  );
}