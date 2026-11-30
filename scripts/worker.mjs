import { readdir, readFile, mkdir, copyFile, writeFile } from "node:fs/promises";
import { resolve, relative } from "node:path";
const root = resolve("dist");
const assets = {};
async function collect(dir) {
  for (const item of await readdir(dir,{withFileTypes:true})) {
    const path = resolve(dir,item.name);
    if (item.isDirectory()) await collect(path);
    else assets["/" + relative(root,path)] = (await readFile(path)).toString("base64");
  }
}
await collect(root);
const remote = await readFile("src/remote.mjs","utf8");
const worker = remote + "\nconst assets = " + JSON.stringify(assets) + `;\n
const types = { js:"text/javascript; charset=utf-8",css:"text/css; charset=utf-8",html:"text/html; charset=utf-8",svg:"image/svg+xml" };
export default { async fetch(request) {
  const response = await endpoint(request);
  if (response) return response;
  const path = new URL(request.url).pathname;
  const file = path === "/" ? "/index.html" : path;
  if (!Object.hasOwn(assets,file)) return new Response("No encontrado",{status:404});
  return new Response(Uint8Array.from(atob(assets[file]), char => char.charCodeAt(0)), {
    headers: { "Content-Type": types[file.split(".").at(-1)] || "application/octet-stream",
      "Cache-Control": file.endsWith(".html") ? "no-cache" : "public, max-age=31536000, immutable" }
  });
} };
`;
await mkdir("dist/server",{recursive:true});
await mkdir("dist/.openai",{recursive:true});
await copyFile(".openai/hosting.json","dist/.openai/hosting.json");
await writeFile("dist/server/index.js",worker);
