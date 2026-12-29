/// <reference lib="webworker" />
// Runs the Sentence-BERT model (all-MiniLM-L6-v2, 384 dimensions) inside the browser.
// Free: no API key, the model (~23 MB) is downloaded once and cached by the browser.
import { pipeline, env, type FeatureExtractionPipeline } from "@huggingface/transformers";

env.allowLocalModels = false;

export const MODEL_ID = "Xenova/all-MiniLM-L6-v2";

let extractor: Promise<FeatureExtractionPipeline> | null = null;

function getExtractor() {
  if (!extractor) {
    extractor = pipeline("feature-extraction", MODEL_ID, {
      dtype: "q8",
      progress_callback: (p: unknown) => self.postMessage({ type: "progress", progress: p }),
    }) as Promise<FeatureExtractionPipeline>;
    extractor.catch(() => {
      extractor = null;
    });
  }
  return extractor;
}

self.onmessage = async (event: MessageEvent<{ id: number; texts: string[] }>) => {
  const { id, texts } = event.data;
  try {
    const model = await getExtractor();
    const output = await model(texts, { pooling: "mean", normalize: true });
    self.postMessage({ type: "result", id, vectors: output.tolist() as number[][] });
  } catch (err) {
    self.postMessage({ type: "error", id, message: err instanceof Error ? err.message : String(err) });
  }
};
