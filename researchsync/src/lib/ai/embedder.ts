"use client";

type Pending = { resolve: (v: number[][]) => void; reject: (e: Error) => void };
type ProgressListener = (loadedPct: number | null, ready: boolean) => void;

let worker: Worker | null = null;
let nextId = 1;
let ready = false;
const pending = new Map<number, Pending>();
const listeners = new Set<ProgressListener>();
const fileProgress = new Map<string, { loaded: number; total: number }>();

function emit(pct: number | null) {
  listeners.forEach((l) => l(pct, ready));
}

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("./embed.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent) => {
    const msg = e.data;
    if (msg.type === "progress") {
      const p = msg.progress as { status: string; file?: string; loaded?: number; total?: number };
      if (p.status === "progress" && p.file && p.total) {
        fileProgress.set(p.file, { loaded: p.loaded ?? 0, total: p.total });
        let loaded = 0;
        let total = 0;
        fileProgress.forEach((f) => {
          loaded += f.loaded;
          total += f.total;
        });
        emit(total ? Math.round((loaded / total) * 100) : null);
      } else if (p.status === "ready") {
        ready = true;
        emit(100);
      }
      return;
    }
    const job = pending.get(msg.id);
    if (!job) return;
    pending.delete(msg.id);
    if (msg.type === "result") {
      ready = true;
      emit(100);
      job.resolve(msg.vectors);
    } else job.reject(new Error(msg.message));
  };
  return worker;
}

/** Turn texts into 384-number Sentence-BERT vectors (normalized). */
export function embed(texts: string[]): Promise<number[][]> {
  const w = getWorker();
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ id, texts });
  });
}

/** Start downloading the model early so the first check feels fast. */
export function warmUp() {
  embed(["warm up"]).catch(() => {});
}

export function onModelProgress(listener: ProgressListener) {
  listeners.add(listener);
  listener(ready ? 100 : null, ready);
  return () => {
    listeners.delete(listener);
  };
}

/** pgvector text format */
export function toPgVector(v: number[]) {
  return `[${v.map((x) => x.toFixed(6)).join(",")}]`;
}
