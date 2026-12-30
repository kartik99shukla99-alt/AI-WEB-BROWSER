import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const port = Number(process.env.SAHAYAK_PRACTICE_PORT || 4173);
const fixtureUrl = new URL("../practice/safety.html", import.meta.url);
const fixture = await readFile(fixtureUrl);

const server = createServer((request, response) => {
  const pathname = new URL(request.url || "/", `http://${request.headers.host || "127.0.0.1"}`).pathname;
  if (request.method !== "GET" || !["/", "/safety.html"].includes(pathname)) {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }
  if (pathname === "/") {
    response.writeHead(302, { location: "/safety.html" });
    response.end();
    return;
  }
  response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  response.end(fixture);
});

server.listen(port, "127.0.0.1", () => {
  process.stdout.write(`Sahayak safety fixture: http://127.0.0.1:${port}/safety.html\nPress Ctrl+C to stop.\n`);
});

server.on("error", (error) => {
  process.stderr.write(`Practice server failed: ${error.message}\n`);
  process.exitCode = 1;
});
