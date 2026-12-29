import { useEffect, useState } from "react";
import { z } from "zod";
import { apiFetch } from "../../shared/api/apiClient";
import { jobs } from "./sendHistoryData";

const progress = z.object({ pending: z.boolean(), processed: z.boolean() });
const running = new Map<string, Promise<void>>();

async function processBatch(id: string) {
  while (true) {
    const response = await apiFetch(`${jobs}/${id}/process`, {
      method: "POST",
    });
    const { pending, processed } = progress.parse(await response.json());
    if (!pending) return;
    await new Promise((resolve) =>
      window.setTimeout(resolve, processed ? 500 : 5000),
    );
  }
}

// A confirmed job continues when the dialog closes or the user opens its history.
function startBatch(id: string) {
  const existing = running.get(id);
  if (existing) return existing;
  const task = processBatch(id).finally(() => running.delete(id));
  running.set(id, task);
  return task;
}

export function BatchProgress({ id }: { id: string }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    let current = true;
    startBatch(id).catch(() => {
      if (current) setPaused(true);
    });
    return () => {
      current = false;
    };
  }, [id, paused]);
  return paused ? (
    <p role="alert">
      This tab stopped processing the batch. Check your connection and sign-in.{" "}
      <button className="text-button" onClick={() => setPaused(false)}>
        Resume batch
      </button>
    </p>
  ) : (
    <p className="muted">
      Keep this tab open until sending finishes. Reopen this batch to resume.
    </p>
  );
}
