// Prototype launcher: runs the app in development on Overwolf's ow-electron
// instead of plain Electron, so the game-events feed (offered augments) works.
//
//   npm run dev:ow
//   npm run dev:ow -- --owepm-package-channel=gep:dev
//
// Nothing here touches the normal `npm run dev` or the release build.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "..");

// ow-electron is a newer Electron than the app ships on, so better-sqlite3
// needs a binding built for its ABI. It is kept beside the normal one rather
// than over it, so `npm run dev` keeps working.
const owDir = path.dirname(require.resolve("@overwolf/ow-electron/package.json"));
const abi = readFileSync(path.join(owDir, "abi_version"), "utf8").replace(/[^0-9]/g, "");
const sqlite = require("better-sqlite3/package.json").version;
const nativeDir = path.join(root, ".ow-native", `better-sqlite3-${sqlite}-abi${abi}`);
const binding = path.join(nativeDir, "build", "Release", "better_sqlite3.node");

if (!existsSync(binding)) {
  const file = `better-sqlite3-v${sqlite}-electron-v${abi}-${process.platform}-${process.arch}.tar.gz`;
  const url = `https://github.com/WiseLibs/better-sqlite3/releases/download/v${sqlite}/${file}`;
  console.log(`Fetching the database binding for ow-electron: ${file}`);
  const res = await fetch(url);
  if (!res.ok) {
    console.error(`No prebuilt binding at ${url} (HTTP ${res.status}).`);
    process.exit(1);
  }
  mkdirSync(nativeDir, { recursive: true });
  const archive = path.join(nativeDir, file);
  writeFileSync(archive, Buffer.from(await res.arrayBuffer()));
  // tar ships with Windows 10 and later, as well as macOS and Linux
  const tar = spawnSync("tar", ["-xzf", file], { cwd: nativeDir, stdio: "inherit" });
  rmSync(archive);
  if (tar.status !== 0 || !existsSync(binding)) {
    console.error("Could not unpack the database binding.");
    process.exit(1);
  }
}

// Resolving the package downloads the ow-electron binary on first use
const electronPath = require("@overwolf/ow-electron");
console.log(`Starting on ow-electron (ABI ${abi})`);

const child = spawn(
  process.execPath,
  [
    path.join(root, "node_modules", "electron-vite", "bin", "electron-vite.js"),
    "dev",
    ...process.argv.slice(2),
  ],
  {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, ELECTRON_EXEC_PATH: electronPath, MAYHEM_OW_SQLITE: binding },
  },
);
child.on("exit", (code) => process.exit(code ?? 0));
