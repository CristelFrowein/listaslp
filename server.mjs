import { createServer } from "vite";
import { createServer as http } from "node:http";
import { endpoint } from "./src/remote.mjs";
const port = Number(process.env.PORT || process.argv[process.argv.indexOf("--port") + 1]) || 5173;
const vite = await createServer({ server:{ middlewareMode:true, allowedHosts:true }, appType:"spa" });
const server = http(async (request,response) => {
  try {
    const result = await endpoint(new Request(new URL(request.url,"http://localhost")));
    if (!result) { vite.middlewares(request,response); return; }
    response.writeHead(result.status,Object.fromEntries(result.headers));
    response.end(Buffer.from(await result.arrayBuffer()));
  } catch {
    response.writeHead(500).end("No se pudo responder.");
  }
});
server.listen(port,"0.0.0.0", () => console.log("LP Listas en http://localhost:" + port));
