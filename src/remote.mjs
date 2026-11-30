import { quotes } from "./catalog.mjs";

const ratesUrl = "https://dolarapi.com/v1/dolares";
const ratesRequest = () => ({ cache: "no-store", signal: AbortSignal.timeout(12_000) });
const workbookType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const limit = 25 * 1024 * 1024;
const approved = host => host === "docs.google.com" || host === "drive.google.com" || host.endsWith(".googleusercontent.com");
export function spreadsheetUrl(raw) {
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Ingresá una URL pública HTTPS.");
  const google = url.hostname === "docs.google.com" && url.pathname.match(/^\/spreadsheets\/(?:u\/\d+\/)?d\/(?!e\/)([\w-]+)/);
  if (google) return { url: new URL("https://docs.google.com/spreadsheets/d/" + google[1] + "/export?format=xlsx"), viaServer: true };
  const drive = url.hostname === "drive.google.com" && (url.pathname.match(/^\/file\/d\/([\w-]+)/)?.[1] || url.searchParams.get("id"));
  if (drive && /^[\w-]+$/.test(drive)) return { url: new URL("https://drive.google.com/uc?export=download&id=" + drive), viaServer:true };
  return { url, viaServer:false };
}
async function pull(url, fetcher) {
  let next = url;
  for (let i = 0; i < 5; i++) {
    if (next.protocol !== "https:" || next.username || next.password || !approved(next.hostname)) throw new Error("Google redirigió la descarga a una página de acceso. Usá un vínculo público o descargá el Excel.");
    const response = await fetcher(next, { redirect:"manual", signal:AbortSignal.timeout(18_000) });
    if ([301,302,303,307,308].includes(response.status)) {
      next = new URL(response.headers.get("location"),next);
      continue;
    }
    if (!response.ok) throw new Error("Google no permitió descargar la planilla. Revisá el acceso o subí el .xlsx.");
    return validateWorkbook(response);
  }
  throw new Error("Google devolvió demasiadas redirecciones.");
}
export async function validateWorkbook(response) {
  if (Number(response.headers.get("content-length")) > limit) throw new Error("La planilla supera los 25 MB permitidos para descarga por URL.");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("La URL no devolvió una planilla.");
  const chunks = [];
  let size = 0;
  while (true) {
    const { done,value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { await reader.cancel(); throw new Error("La planilla supera los 25 MB permitidos para descarga por URL."); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk,offset); offset += chunk.length; }
  if (bytes[0] !== 80 || bytes[1] !== 75) throw new Error("La URL no devolvió un Excel .xlsx. Si es de Google, verificá los permisos del enlace.");
  return bytes;
}
export async function endpoint(request, fetcher = fetch) {
  const url = new URL(request.url);
  if (url.pathname === "/api/cotizaciones") {
    try {
      const response = await fetcher(ratesUrl, ratesRequest());
      if (!response.ok) throw new Error();
      return Response.json(await response.json(), { headers: { "Cache-Control": "no-store" } });
    } catch {
      return Response.json({ error: "DolarApi no respondió." }, {
        status: 502,
        headers: { "Cache-Control": "no-store" },
      });
    }
  }
  if (url.pathname !== "/api/planilla") return null;
  try {
    const result = spreadsheetUrl(url.searchParams.get("url"));
    if (!result.viaServer) throw new Error("Este enlace requiere descarga directa desde el navegador.");
    const data = await pull(result.url,fetcher);
    return new Response(data,{ headers: { "Content-Type":workbookType,"Cache-Control":"no-store" } });
  } catch (error) {
    return Response.json({ error:error.message }, { status:422 });
  }
}

export async function fetchRates(fetcher = fetch) {
  for (const url of ["/api/cotizaciones", ratesUrl]) {
    let data;
    try {
      const response = await fetcher(url, ratesRequest());
      if (response.ok) data = await response.json();
    } catch {
      continue;
    }
    if (!Array.isArray(data)) continue;

    const rates = {};
    for (const row of data) {
      const sale = Number(row?.venta);
      if (row && Object.hasOwn(quotes, row.casa) && Number.isFinite(sale) && sale > 0) {
        rates[row.casa] = { ...row, venta: sale };
      }
    }
    if (Object.keys(rates).length) return rates;
  }

  throw new Error("No pudimos consultar DolarApi. Podés volver a intentar o usar una cotización manual.");
}

export async function fetchWorkbook(raw) {
  const { url,viaServer } = spreadsheetUrl(raw);
  if (viaServer) {
    const response = await fetch("/api/planilla?url=" + encodeURIComponent(raw));
    if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || "No se pudo bajar la planilla de Google.");
    return response.arrayBuffer();
  }
  const response = await fetch(url, { signal:AbortSignal.timeout(18_000) }).catch(() => {
    throw new Error("El proveedor no permite descargar ese vínculo desde otra web. Descargá el Excel y subilo como archivo.");
  });
  if (!response.ok) throw new Error("El proveedor no devolvió el archivo. Verificá el enlace o subí el Excel.");
  return validateWorkbook(response);
}
