import { NextRequest } from "next/server";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync } from "node:fs";
import { promises as fs } from "node:fs";
import path from "node:path";

const execFileAsync = promisify(execFile);

type Mode = "random" | "manual";

type Payload = {
  mode: Mode;
  temperature?: number[];
  moisture?: number[];
  ph?: number[];
  light?: number[];
};

function generateRandomArray(length: number, min: number, max: number): number[] {
  return Array.from({ length }, () => Number((min + Math.random() * (max - min)).toFixed(2)));
}

function validateManualArrays(temp?: number[], moist?: number[], ph?: number[], light?: number[]) {
  const errors: string[] = [];
  if (!Array.isArray(temp)) errors.push("temperature must be an array");
  if (!Array.isArray(moist)) errors.push("moisture must be an array");
  if (!Array.isArray(ph)) errors.push("ph must be an array");
  if (!Array.isArray(light)) errors.push("light must be an array");
  if (Array.isArray(temp) && temp.length !== 10) errors.push("temperature must have exactly 10 values");
  if (Array.isArray(moist) && moist.length !== 10) errors.push("moisture must have exactly 10 values");
  if (Array.isArray(ph) && ph.length !== 10) errors.push("ph must have exactly 10 values");
  if (Array.isArray(light) && light.length !== 10) errors.push("light must have exactly 10 values");
  const isNumericArray = (arr?: number[]) => Array.isArray(arr) && arr.every((v) => Number.isFinite(v));
  if (Array.isArray(temp) && !isNumericArray(temp)) errors.push("temperature must contain only numbers");
  if (Array.isArray(moist) && !isNumericArray(moist)) errors.push("moisture must contain only numbers");
  if (Array.isArray(ph) && !isNumericArray(ph)) errors.push("ph must contain only numbers");
  if (Array.isArray(light) && !isNumericArray(light)) errors.push("light must contain only numbers");
  // range checks
  const inRange = (v: number, min: number, max: number) => v >= min && v <= max;
  if (Array.isArray(temp) && !temp.every((v) => inRange(v, 20, 40))) errors.push("temperature values must be in [20,40]");
  if (Array.isArray(moist) && !moist.every((v) => inRange(v, 10, 60))) errors.push("moisture values must be in [10,60]");
  if (Array.isArray(ph) && !ph.every((v) => inRange(v, 6, 8))) errors.push("ph values must be in [6,8]");
  if (Array.isArray(light) && !light.every((v) => inRange(v, 0, 100))) errors.push("light values must be in [0,100]");
  return errors;
}

async function resolveExecutable() {
  const projectRoot = process.cwd();
  const binDir = path.join(projectRoot, "bin");
  const candidates = process.platform === "win32"
    ? ["smart_irrigation.exe", "agriculture_sim.exe"]
    : ["smart_irrigation", "agriculture_sim"];
  const exePath = candidates
    .map((name) => path.join(binDir, name))
    .find((p) => existsSync(p));
  return exePath;
}

async function appendCsvFallback(row: {
  timestamp: string;
  avgTemp: number;
  avgMoist: number;
  avgPh: number;
  avgLight: number;
  pumpStatus: string;
  fanStatus: string;
  buzzerStatus: string;
}) {
  try {
    const projectRoot = process.cwd();
    const binDir = path.join(projectRoot, "bin");
    const csvPath = existsSync(binDir) ? path.join(binDir, "logs.csv") : path.join(projectRoot, "logs.csv");
    let writeHeader = false;
    try {
      await fs.access(csvPath);
    } catch {
      writeHeader = true;
    }
    const header = "Timestamp,AvgTemp,AvgMoist,AvgPh,AvgLight,PumpStatus,FanStatus,BuzzerStatus\n";
    const line = `${row.timestamp},${row.avgTemp.toFixed(2)},${row.avgMoist.toFixed(2)},${row.avgPh.toFixed(2)},${row.avgLight.toFixed(2)},${row.pumpStatus},${row.fanStatus},${row.buzzerStatus}\n`;
    await fs.appendFile(csvPath, (writeHeader ? header : "") + line, "utf8");
  } catch {
    // best-effort only
  }
}

function currentTimestamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const yyyy = d.getFullYear();
  const MM = pad(d.getMonth() + 1);
  const dd = pad(d.getDate());
  const hh = pad(d.getHours());
  const mm = pad(d.getMinutes());
  const ss = pad(d.getSeconds());
  return `${yyyy}-${MM}-${dd} ${hh}:${mm}:${ss}`;
}

async function runCProgramWithArgs(exePath: string, temperature: number[], moisture: number[], ph: number[], light: number[]) {
  const tempsCsv = temperature.join(",");
  const moistCsv = moisture.join(",");
  const phCsv = ph.join(",");
  const lightCsv = light.join(",");
  const args = [tempsCsv, moistCsv, phCsv, lightCsv];
  try {
    const { stdout } = await execFileAsync(exePath, args, {
      timeout: 10_000,
      windowsHide: true,
      cwd: path.dirname(exePath), // ensure logs.csv is written next to the executable
    });
    const parsed = safeJsonParse(stdout);
    if (!parsed) throw new Error("Invalid JSON from C program");
    return { fallback: false, output: parsed } as const;
  } catch (err) {
    return {
      fallback: true,
      output: {
        avgTemp: average(temperature),
        avgMoist: average(moisture),
        avgPh: average(ph),
        avgLight: average(light),
        pumpStatus: "OFF",
        fanStatus: "OFF",
        buzzerStatus: "OFF",
      },
      error: (err as Error).message,
    } as const;
  }
}

async function runCProgramNoArgs(exePath: string) {
  try {
    const { stdout } = await execFileAsync(exePath, [], {
      timeout: 10_000,
      windowsHide: true,
      cwd: path.dirname(exePath),
    });
    const parsed = safeJsonParse(stdout);
    if (!parsed) throw new Error("Invalid JSON from C program");
    return { fallback: false, output: parsed } as const;
  } catch (err) {
    return {
      fallback: true,
      output: { avgTemp: 0, avgMoist: 0, avgPh: 0, avgLight: 0, pumpStatus: "OFF", fanStatus: "OFF", buzzerStatus: "OFF" },
      error: (err as Error).message,
    } as const;
  }
}

function safeJsonParse(s: string): any | null {
  try {
    return JSON.parse(s.trim());
  } catch {
    return null;
  }
}

function average(values: number[]): number {
  if (!values.length) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Payload;
    const mode = body.mode;
    if (mode !== "random" && mode !== "manual") {
      return Response.json({ error: "mode must be 'random' or 'manual'" }, { status: 400 });
    }

    let temperature: number[];
    let moisture: number[];
    let ph: number[];
    let light: number[];

    if (mode === "random") {
      // Prefer the C program's internal random generation (biased) to match CLI behavior
      const exePath = await resolveExecutable();
      if (exePath) {
        const result = await runCProgramNoArgs(exePath);
        const responsePayload = {
          avgTemp: Number(result.output.avgTemp),
          avgMoist: Number(result.output.avgMoist),
          avgPh: Number(result.output.avgPh),
          avgLight: Number(result.output.avgLight),
          pumpStatus: String(result.output.pumpStatus || "UNKNOWN"),
          fanStatus: String(result.output.fanStatus || "UNKNOWN"),
          buzzerStatus: String(result.output.buzzerStatus || "UNKNOWN"),
          _fallback: result.fallback === true,
        };
        // Ensure logs.csv is appended even on fallback JSON-only success
        if (result.fallback === true) {
          // only append when Node is doing fallback (C program failed or missing)
          await appendCsvFallback({
            timestamp: currentTimestamp(),
            avgTemp: responsePayload.avgTemp,
            avgMoist: responsePayload.avgMoist,
            avgPh: responsePayload.avgPh,
            avgLight: responsePayload.avgLight,
            pumpStatus: responsePayload.pumpStatus,
            fanStatus: responsePayload.fanStatus,
            buzzerStatus: responsePayload.buzzerStatus,
          });
        }
        
        return Response.json(responsePayload, { status: 200 });
      }
      // Fallback to server-side randoms if no executable present
      temperature = generateRandomArray(10, 20, 40);
      moisture = generateRandomArray(10, 10, 60);
      ph = generateRandomArray(10, 6, 8);
      light = generateRandomArray(10, 0, 100);
    } else {
      const errors = validateManualArrays(body.temperature, body.moisture, body.ph, body.light);
      if (errors.length) {
        return Response.json({ error: errors.join(", ") }, { status: 400 });
      }
      temperature = body.temperature as number[];
      moisture = body.moisture as number[];
      ph = body.ph as number[];
      light = body.light as number[];
    }

    const exePath = await resolveExecutable();
    const result = exePath
      ? await runCProgramWithArgs(exePath, temperature, moisture, ph, light)
      : ({
          fallback: true,
          output: {
            avgTemp: average(temperature),
            avgMoist: average(moisture),
            avgPh: average(ph),
            avgLight: average(light),
            pumpStatus: "OFF",
            fanStatus: "OFF",
            buzzerStatus: "OFF",
          },
        } as const);
    const responsePayload = {
      avgTemp: Number(result.output.avgTemp),
      avgMoist: Number(result.output.avgMoist),
      avgPh: Number(result.output.avgPh),
      avgLight: Number(result.output.avgLight),
      pumpStatus: String(result.output.pumpStatus || "UNKNOWN"),
      fanStatus: String(result.output.fanStatus || "UNKNOWN"),
      buzzerStatus: String(result.output.buzzerStatus || "UNKNOWN"),
      _fallback: result.fallback === true,
    };
    if (result.fallback === true) {
      // only append when Node is doing fallback (C program failed or missing)
      await appendCsvFallback({
        timestamp: currentTimestamp(),
        avgTemp: responsePayload.avgTemp,
        avgMoist: responsePayload.avgMoist,
        avgPh: responsePayload.avgPh,
        avgLight: responsePayload.avgLight,
        pumpStatus: responsePayload.pumpStatus,
        fanStatus: responsePayload.fanStatus,
        buzzerStatus: responsePayload.buzzerStatus,
      });
    }
    
    return Response.json(responsePayload, { status: 200 });
  } catch (error) {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }
}


