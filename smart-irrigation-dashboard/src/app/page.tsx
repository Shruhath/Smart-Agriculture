"use client";

import { useMemo, useState } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  ReferenceDot,
} from "recharts";

type SensorKind = "temperature" | "moisture" | "ph" | "light";

function parseValues(input: string): number[] {
  return input
    .split(",")
    .map((v) => v.trim())
    .filter((v) => v.length > 0)
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v));
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  const sum = values.reduce((acc, n) => acc + n, 0);
  return sum / values.length;
}

function SensorCard({
  title,
  icon,
  kind,
  value,
  onChange,
  averageValue,
  statusColor,
  disableInputs,
}: {
  title: string;
  icon: string;
  kind: SensorKind;
  value: string;
  onChange: (v: string) => void;
  averageValue: number | null;
  statusColor: "green" | "red" | "yellow" | "gray";
  disableInputs?: boolean;
}) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white shadow-sm p-6 dark:bg-gray-900 dark:border-gray-800">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100 flex items-center gap-2">
          <span>{icon}</span>
          {title}
        </h2>
        <span
          className={
            statusColor === "red"
              ? "text-red-600"
              : statusColor === "green"
              ? "text-emerald-600"
              : statusColor === "yellow"
              ? "text-amber-600"
              : "text-gray-500"
          }
        >
          {averageValue != null ? averageValue.toFixed(2) : "—"}
        </span>
      </div>
      <label className="block text-sm text-gray-600 dark:text-gray-300 mb-2">
        Enter 10 comma-separated values
      </label>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="e.g. 22, 23, 21, 24, ..."
        disabled={disableInputs}
        className="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:bg-gray-100 disabled:dark:bg-gray-800/50 disabled:cursor-not-allowed"
      />
    </div>
  );
}

export default function Home() {
  const [mode, setMode] = useState<"manual" | "random">("manual");
  const [tempInput, setTempInput] = useState("");
  const [moistInput, setMoistInput] = useState("");
  const [phInput, setPhInput] = useState("");
  const [lightInput, setLightInput] = useState("");
  const [tempAvg, setTempAvg] = useState<number | null>(null);
  const [moistAvg, setMoistAvg] = useState<number | null>(null);
  const [phAvg, setPhAvg] = useState<number | null>(null);
  const [lightAvg, setLightAvg] = useState<number | null>(null);
  const [pumpStatus, setPumpStatus] = useState<string | null>(null);
  const [fanStatus, setFanStatus] = useState<string | null>(null);
  const [buzzerStatus, setBuzzerStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [logs, setLogs] = useState<Array<{ timestamp: string; avgTemp: number; avgMoist: number; avgPh: number; avgLight: number; pumpStatus: string; fanStatus: string; buzzerStatus: string }>>([]);

  const handleCalc = async () => {
    setError(null);
    setLoading(true);
    try {
      let body: any;
      if (mode === "random") {
        body = { mode: "random" };
      } else {
        const tempArr = parseValues(tempInput).slice(0, 10);
        const moistArr = parseValues(moistInput).slice(0, 10);
        const phArr = parseValues(phInput).slice(0, 10);
        const lightArr = parseValues(lightInput).slice(0, 10);
        if ([tempArr, moistArr, phArr, lightArr].some((a) => a.length !== 10)) {
          throw new Error("Please provide exactly 10 values for each sensor.");
        }
        body = { mode: "manual", temperature: tempArr, moisture: moistArr, ph: phArr, light: lightArr };
      }
      const res = await fetch("/api/process-readings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to process readings");
      const t = Number(data.avgTemp);
      const m = Number(data.avgMoist);
      const p = Number(data.avgPh);
      const l = Number(data.avgLight);
      setTempAvg(Number.isFinite(t) ? t : null);
      setMoistAvg(Number.isFinite(m) ? m : null);
      setPhAvg(Number.isFinite(p) ? p : null);
      setLightAvg(Number.isFinite(l) ? l : null);
      setPumpStatus(typeof data.pumpStatus === "string" ? data.pumpStatus : null);
      setFanStatus(typeof data.fanStatus === "string" ? data.fanStatus : null);
      setBuzzerStatus(typeof data.buzzerStatus === "string" ? data.buzzerStatus : null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  async function handleGenerateReport() {
    setReportError(null);
    setReportLoading(true);
    try {
      const res = await fetch("/api/logs");
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to load logs");
      setLogs(Array.isArray(data) ? data : []);
    } catch (e) {
      setLogs([]);
      setReportError((e as Error).message);
    } finally {
      setReportLoading(false);
    }
  }

  const nowLabel = useMemo(() => new Date().toLocaleTimeString(), []);

  const chartData = useMemo(() => {
    // Placeholder: build small dataset with current averages replicated
    const points = 8;
    const times = Array.from({ length: points }, (_, i) => i);
    const temp = times.map((i) => (tempAvg ?? 0) + Math.sin(i / 2) * 0.5);
    const moist = times.map((i) => (moistAvg ?? 0) + Math.cos(i / 2) * 0.5);
    return { times, temp, moist };
  }, [tempAvg, moistAvg]);

  const width = 640;
  const height = 220;
  const padding = 32;
  const xScale = (i: number) =>
    padding + (i * (width - padding * 2)) / Math.max(1, chartData.times.length - 1);
  const valueRange = (values: number[]) => {
    const v = values.length ? values : [0];
    return [Math.min(...v), Math.max(...v)] as const;
  };
  const [tMin, tMax] = valueRange(chartData.temp);
  const [mMin, mMax] = valueRange(chartData.moist);
  const yMin = Math.min(tMin, mMin);
  const yMax = Math.max(tMax, mMax);
  const yScale = (v: number) =>
    height - padding - ((v - yMin) * (height - padding * 2)) / Math.max(1e-6, yMax - yMin || 1);

  const linePath = (arr: number[]) =>
    arr
      .map((v, i) => `${i === 0 ? "M" : "L"}${xScale(i)},${yScale(v)}`)
      .join(" ");

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:py-10">
        <header className="mb-6 sm:mb-8">
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100">Smart Irrigation Dashboard</h1>
          <div className="mt-3 flex flex-col sm:flex-row items-start sm:items-center gap-3">
            <p className="text-sm text-gray-600 dark:text-gray-400">Prototype • {nowLabel}</p>
            <div className="flex items-center gap-2">
              <label className="text-sm text-gray-700 dark:text-gray-300">Mode</label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as any)}
                className="rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm px-2 py-1 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="manual">Manual</option>
                <option value="random">Random</option>
              </select>
            </div>
          </div>
        </header>

        {/* Sensor Cards Grid + Inputs */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <SensorCard
            title="Temperature"
            icon="🌡️"
            kind="temperature"
            value={tempInput}
            onChange={setTempInput}
            averageValue={tempAvg}
            statusColor={tempAvg != null && tempAvg > 35 ? "red" : tempAvg != null ? "green" : "gray"}
            disableInputs={mode === "random"}
          />
          <SensorCard
            title="Soil Moisture"
            icon="💧"
            kind="moisture"
            value={moistInput}
            onChange={setMoistInput}
            averageValue={moistAvg}
            statusColor={moistAvg != null && moistAvg < 30 ? "red" : moistAvg != null ? "green" : "gray"}
            disableInputs={mode === "random"}
          />
          <SensorCard
            title="pH"
            icon="🧪"
            kind="ph"
            value={phInput}
            onChange={setPhInput}
            averageValue={phAvg}
            statusColor={phAvg != null && (phAvg < 6 || phAvg > 7.5) ? "red" : phAvg != null ? "green" : "gray"}
            disableInputs={mode === "random"}
          />
          <SensorCard
            title="Light"
            icon="💡"
            kind="light"
            value={lightInput}
            onChange={setLightInput}
            averageValue={lightAvg}
            statusColor={lightAvg != null && lightAvg < 20 ? "red" : lightAvg != null ? "green" : "gray"}
            disableInputs={mode === "random"}
          />
        </section>

        {/* Actions and Outputs */}
        <section className="mt-6 flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={handleCalc}
              disabled={loading}
              className="inline-flex items-center rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-sm disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {loading ? "Calculating..." : mode === "random" ? "Calculate (Random)" : "Calculate"}
            </button>
            {error ? <span className="text-sm text-red-600 dark:text-red-400">{error}</span> : null}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className={`rounded-lg p-4 border ${pumpStatus === "ON" ? "border-red-300 bg-red-50 dark:bg-red-950/30" : "border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30"}`}>
              <div className="text-sm text-gray-600 dark:text-gray-300">💧 Pump</div>
              <div className={`mt-1 text-xl font-semibold ${pumpStatus === "ON" ? "text-red-600" : "text-emerald-600"}`}>{pumpStatus ?? "—"}</div>
            </div>
            <div className={`rounded-lg p-4 border ${fanStatus === "ON" ? "border-red-300 bg-red-50 dark:bg-red-950/30" : "border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30"}`}>
              <div className="text-sm text-gray-600 dark:text-gray-300">🌬 Fan</div>
              <div className={`mt-1 text-xl font-semibold ${fanStatus === "ON" ? "text-red-600" : "text-emerald-600"}`}>{fanStatus ?? "—"}</div>
            </div>
            <div className={`rounded-lg p-4 border ${buzzerStatus === "ON" ? "border-red-300 bg-red-50 dark:bg-red-950/30" : "border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30"}`}>
              <div className="text-sm text-gray-600 dark:text-gray-300">🚨 Buzzer</div>
              <div className={`mt-1 text-xl font-semibold ${buzzerStatus === "ON" ? "text-red-600" : "text-emerald-600"}`}>{buzzerStatus ?? "—"}</div>
            </div>
          </div>
        </section>

        {/* Report Section (Table + Chart) */}
        <section className="mt-8 sm:mt-10 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-sm">
          <div className="p-6 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Report</h3>
              <p className="text-sm text-gray-600 dark:text-gray-400">Generated summaries of recent readings</p>
            </div>
            <button
              onClick={handleGenerateReport}
              disabled={reportLoading}
              className="inline-flex items-center rounded-lg bg-emerald-600 px-4 py-2 text-white hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 shadow-sm disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {reportLoading ? "Loading..." : "Generate Report"}
            </button>
          </div>
          <div className="p-6">
            {reportError ? (
              <div className="text-sm text-red-600 dark:text-red-400">{reportError}</div>
            ) : logs.length === 0 ? (
              <div className="text-sm text-gray-600 dark:text-gray-400">No data available</div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="overflow-x-auto">
                  <table className="min-w-full text-left text-sm">
                    <thead>
                      <tr className="text-gray-600 dark:text-gray-400">
                        <th className="py-2 pr-4 font-medium">Time</th>
                        <th className="py-2 pr-4 font-medium">Avg Temp</th>
                        <th className="py-2 pr-4 font-medium">Avg Moist</th>
                        <th className="py-2 pr-4 font-medium">Avg pH</th>
                        <th className="py-2 pr-4 font-medium">Avg Light</th>
                        <th className="py-2 pr-4 font-medium">Pump</th>
                        <th className="py-2 pr-4 font-medium">Fan</th>
                        <th className="py-2 pr-4 font-medium">Buzzer</th>
                      </tr>
                    </thead>
                    <tbody className="text-gray-900 dark:text-gray-100">
                      {logs.map((r, i) => (
                        <tr key={i} className="border-t border-gray-100 dark:border-gray-800">
                          <td className="py-3 pr-4">{r.timestamp}</td>
                          <td className="py-3 pr-4">{r.avgTemp.toFixed(2)}</td>
                          <td className="py-3 pr-4">{r.avgMoist.toFixed(2)}</td>
                          <td className="py-3 pr-4">{r.avgPh.toFixed(2)}</td>
                          <td className="py-3 pr-4">{r.avgLight.toFixed(2)}</td>
                          <td className="py-3 pr-4"><span className={r.pumpStatus === "ON" ? "text-red-600 font-semibold" : "text-emerald-600 font-semibold"}>{r.pumpStatus}</span></td>
                          <td className="py-3 pr-4"><span className={r.fanStatus === "ON" ? "text-red-600 font-semibold" : "text-emerald-600 font-semibold"}>{r.fanStatus}</span></td>
                          <td className="py-3 pr-4"><span className={r.buzzerStatus === "ON" ? "text-red-600 font-semibold" : "text-emerald-600 font-semibold"}>{r.buzzerStatus}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="w-full" style={{ height: 360 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={logs} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="timestamp" minTickGap={32} />
                      <YAxis />
                      <Tooltip
                        content={({ active, payload, label }) => {
                          if (!active || !payload || !payload.length) return null as any;
                          const row: any = logs.find((d) => d.timestamp === label) || {};
                          return (
                            <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-3 text-xs">
                              <div className="font-medium mb-1">{label}</div>
                              <div className="space-y-0.5">
                                <div className="text-blue-600">Temp: {row.avgTemp?.toFixed?.(2)}</div>
                                <div className="text-emerald-600">Moist: {row.avgMoist?.toFixed?.(2)}</div>
                                <div className="text-purple-600">pH: {row.avgPh?.toFixed?.(2)}</div>
                                <div className="text-amber-600">Light: {row.avgLight?.toFixed?.(2)}</div>
                                <div>
                                  <span className={row.pumpStatus === "ON" ? "text-red-600" : "text-emerald-600"}>💧 {row.pumpStatus || "—"}</span>{" "}
                                  <span className={row.fanStatus === "ON" ? "text-cyan-600" : "text-emerald-600"}>• 🌬 {row.fanStatus || "—"}</span>{" "}
                                  <span className={row.buzzerStatus === "ON" ? "text-rose-600" : "text-emerald-600"}>• 🚨 {row.buzzerStatus || "—"}</span>
                                </div>
                              </div>
                            </div>
                          );
                        }}
                      />
                      <Legend />
                      <Line type="monotone" dataKey="avgTemp" stroke="#2563eb" dot={false} name="Temp" />
                      <Line type="monotone" dataKey="avgMoist" stroke="#059669" dot={false} name="Moisture" />
                      <Line type="monotone" dataKey="avgPh" stroke="#7c3aed" dot={false} name="pH" />
                      <Line type="monotone" dataKey="avgLight" stroke="#d97706" dot={false} name="Light" />
                      {logs.map((d, idx) =>
                        d.pumpStatus === "ON" ? (
                          <ReferenceDot key={`pump-${idx}`} x={d.timestamp} y={Math.max(d.avgTemp, d.avgMoist, d.avgPh, d.avgLight)} r={4} fill="#dc2626" stroke="none" />
                        ) : null
                      )}
                      {logs.map((d, idx) =>
                        d.fanStatus === "ON" ? (
                          <ReferenceDot key={`fan-${idx}`} x={d.timestamp} y={Math.max(d.avgTemp, d.avgMoist, d.avgPh, d.avgLight)} r={4} fill="#06b6d4" stroke="none" />
                        ) : null
                      )}
                      {logs.map((d, idx) =>
                        d.buzzerStatus === "ON" ? (
                          <ReferenceDot key={`buzzer-${idx}`} x={d.timestamp} y={Math.max(d.avgTemp, d.avgMoist, d.avgPh, d.avgLight)} r={4} fill="#f43f5e" stroke="none" />
                        ) : null
                      )}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
