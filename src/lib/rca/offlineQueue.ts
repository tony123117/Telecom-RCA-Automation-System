// Offline queue — saves failed Supabase writes and retries when back online
import { supabase } from "@/integrations/supabase/client";
import { useEffect, useState } from "react";

const QUEUE_KEY = "rca:offline_queue";

type QueuedWrite = {
  id: string;
  table: string;
  operation: "upsert" | "insert" | "delete";
  data: object;
  key?: string;
  savedAt: number;
};

export function getQueue(): QueuedWrite[] {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]");
  } catch {
    return [];
  }
}

function saveQueue(q: QueuedWrite[]) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
  } catch { console.warn("[OfflineQueue] Failed to save queue"); }
}

export function queueWrite(
  table: string,
  operation: "upsert" | "insert" | "delete",
  data: object,
  key?: string,
) {
  const q = getQueue();
  q.push({ id: crypto.randomUUID(), table, operation, data, key, savedAt: Date.now() });
  saveQueue(q);
}

export async function flushQueue(): Promise<void> {
  const q = getQueue();
  if (!q.length) return;
  const failed: QueuedWrite[] = [];
  for (const item of q) {
    try {
      if (item.operation === "upsert") {
        const { error } = await (supabase.from(item.table as any) as any).upsert(item.data);
        if (error) throw error;
      } else if (item.operation === "insert") {
        const { error } = await (supabase.from(item.table as any) as any).insert(item.data);
        if (error) throw error;
      } else if (item.operation === "delete" && item.key) {
        const { error } = await (supabase.from(item.table as any) as any).delete().eq("keyword", item.key);
        if (error) throw error;
      }
    } catch {
      failed.push(item);
    }
  }
  saveQueue(failed);
  if (failed.length === 0) console.log("[OfflineQueue] All writes flushed successfully");
}

export function useOnlineStatus(): { isOnline: boolean; queueSize: number } {
  // ✓ ¦ Fixed: start with SSR-safe defaults (no navigator/localStorage on server)
  const [isOnline, setIsOnline] = useState(true);
  const [queueSize, setQueueSize] = useState(0);

  useEffect(() => {
    // Now safe — this only runs on the client after hydration
    setIsOnline(navigator.onLine);
    setQueueSize(getQueue().length);

    function handleOnline() {
      setIsOnline(true);
      flushQueue().then(() => setQueueSize(getQueue().length));
    }
    function handleOffline() {
      setIsOnline(false);
    }

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    const timer = setInterval(() => setQueueSize(getQueue().length), 5000);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      clearInterval(timer);
    };
  }, []);

  return { isOnline, queueSize };
}
