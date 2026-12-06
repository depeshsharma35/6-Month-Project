import "dotenv/config";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import path from "node:path";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import express, { type Express } from "express";
import { authenticateRequest } from "./core/auth";
import { createContext } from "./core/context";
import { ENV } from "./core/env";
import { checkDatabase } from "./db";
import { appRouter } from "./routers";

function resolvePythonBin(serverRoot: string): string {
  if (ENV.pythonBin) return ENV.pythonBin;
  const venvPython =
    process.platform === "win32"
      ? path.join(serverRoot, ".venv", "Scripts", "python.exe")
      : path.join(serverRoot, ".venv", "bin", "python");
  if (fs.existsSync(venvPython)) return venvPython;
  return process.platform === "win32" ? "python" : "python3";
}

function serveClientBuild(app: Express, clientDistPath: string) {
  if (!fs.existsSync(clientDistPath)) {
    console.warn(`Client build not found at ${clientDistPath}; run build in client/ for production serving.`);
    return;
  }
  app.use(express.static(clientDistPath));
  app.get("/404", (_req, res) => {
    res.status(404).sendFile(path.resolve(clientDistPath, "index.html"));
  });
  app.use("*", (_req, res) => {
    res.sendFile(path.resolve(clientDistPath, "index.html"));
  });
}

async function startServer() {
  const app = express();
  const server = createServer(app);
  const serverRoot = path.resolve(import.meta.dirname, "..");
  const pythonPort = ENV.demandPythonPort;
  const pythonBin = resolvePythonBin(serverRoot);

  const python = spawn(
    pythonBin,
    ["-m", "uvicorn", "src.ml.main:app", "--host", "127.0.0.1", "--port", String(pythonPort)],
    { cwd: serverRoot, stdio: ["ignore", "inherit", "inherit"] },
  );
  python.on("error", error => console.error("DemandIQ Python service failed to start:", error.message));
  python.on("exit", code => {
    if (code !== null && code !== 0) console.error(`DemandIQ Python service exited (${code})`);
  });
  process.once("exit", () => python.kill("SIGTERM"));

  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));

  app.get("/api/health", async (_req, res) => {
    const database = await checkDatabase();
    res.json({ status: "ok", database: database.ok ? "connected" : "unavailable", databaseMessage: database.message });
  });
  app.get("/api/demand/health", (_req, res) => res.json({ status: "ok", service: "demandiq-python" }));

  app.use("/api/demand", async (req, res) => {
    try {
      await authenticateRequest(req);
    } catch {
      res.status(401).json({ detail: "Sign in to analyze a dataset." });
      return;
    }

    const upstream = httpRequest(
      {
        hostname: "127.0.0.1",
        port: pythonPort,
        path: `/demand${req.url}`,
        method: req.method,
        headers: { ...req.headers, host: `127.0.0.1:${pythonPort}` },
      },
      response => {
        res.status(response.statusCode || 502);
        for (const [key, value] of Object.entries(response.headers)) {
          if (value !== undefined) res.setHeader(key, value);
        }
        response.pipe(res);
      },
    );

    upstream.on("error", error => {
      console.error("DemandIQ Python proxy error:", error.message);
      if (!res.headersSent) {
        res.status(503).json({ detail: "Python demand service is starting or unavailable. Please retry shortly." });
      }
    });

    req.pipe(upstream);
    res.on("close", () => upstream.destroy());
  });

  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
      onError({ path, error }) {
        if (error.code === "INTERNAL_SERVER_ERROR") {
          console.error(`[tRPC] ${path ?? "<unknown>"} failed:`, error.cause ?? error);
        }
      },
    }),
  );

  if (ENV.isProduction) {
    const clientDistPath = path.resolve(serverRoot, "../client/dist");
    serveClientBuild(app, clientDistPath);
  }

  const port = ENV.port;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");
  server.on("error", error => {
    console.error("Server failed:", error.message);
    process.exit(1);
  });
  server.listen(port, "0.0.0.0", () => {
    console.log(`Server listening on port ${port}`);
    void checkDatabase().then(result => {
      if (result.ok) console.log(`[Database] ${result.message}`);
      else console.error(`[Database] NOT READY: ${result.message}`);
    });
  });
}

startServer().catch(error => {
  console.error(error);
  process.exit(1);
});
