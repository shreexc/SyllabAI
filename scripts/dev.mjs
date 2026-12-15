import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { request } from "node:http";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const frontendDir = join(rootDir, "frontend");
const backendDir = join(rootDir, "backend");
const localPython = join(
  backendDir,
  ".venv",
  process.platform === "win32" ? "Scripts" : "bin",
  process.platform === "win32" ? "python.exe" : "python",
);
const python = process.env.PYTHON || (existsSync(localPython) ? localPython : "python3");
const children = [];
let stopping = false;
let backendReady = false;
let backendStartupPoll;
let backendStartupTimeout;

function stop(exitCode, signal = "SIGTERM") {
  if (stopping) return;
  stopping = true;
  clearInterval(backendStartupPoll);
  clearTimeout(backendStartupTimeout);
  process.exitCode = exitCode;
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill(signal);
  }
}

function start(name, command, args, cwd) {
  const child = spawn(command, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32" && command.endsWith(".cmd"),
  });
  children.push(child);
  child.on("error", (error) => {
    console.error(`[${name}] failed to start: ${error.message}`);
    stop(1);
  });
  child.on("exit", (code, signal) => {
    if (!stopping) {
      console.error(`[${name}] exited unexpectedly (${signal ?? code ?? "unknown"})`);
      stop(code ?? 1);
    }
  });
}

function checkBackendReady() {
  if (stopping || backendReady) return;
  const probe = request({
    hostname: "127.0.0.1",
    port: 8000,
    path: "/api/v1/auth/csrf/",
    method: "GET",
  }, (response) => {
    response.resume();
    if (response.statusCode === 200) {
      backendReady = true;
      clearInterval(backendStartupPoll);
      clearTimeout(backendStartupTimeout);
      console.log("[backend] API ready at http://127.0.0.1:8000");
    }
  });
  probe.setTimeout(1000, () => probe.destroy());
  probe.on("error", () => {});
  probe.end();
}

process.on("SIGINT", () => stop(130, "SIGINT"));
process.on("SIGTERM", () => stop(143, "SIGTERM"));

start(
  "frontend",
  process.platform === "win32" ? "npm.cmd" : "npm",
  ["run", "dev", "--prefix", frontendDir],
  rootDir,
);
start("backend", python, ["manage.py", "runserver", "127.0.0.1:8000"], backendDir);
backendStartupPoll = setInterval(checkBackendReady, 500);
backendStartupTimeout = setTimeout(() => {
  if (!backendReady) {
    console.error("[backend] API did not become ready; check PostgreSQL availability and DATABASE_URL.");
    stop(1);
  }
}, 30000);
checkBackendReady();
