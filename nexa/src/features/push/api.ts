import { api, type Envelope } from "@/lib/api/client";
import type { PushGroup } from "./groups";

export type PushStatus = { configured: boolean; publicKey: string | null; subscribed: boolean; mutedGroups: PushGroup[] };

export function fetchPushStatus(endpoint?: string) {
  const q = endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : "";
  return api.get<Envelope<PushStatus>>(`/api/push${q}`);
}

export function savePushSubscription(subscription: PushSubscriptionJSON) {
  return api.post<Envelope<{ ok: true }>>("/api/push/subscription", { subscription });
}

export function deletePushSubscription(endpoint: string) {
  return api.del<Envelope<{ ok: true }>>(`/api/push/subscription?endpoint=${encodeURIComponent(endpoint)}`);
}

export function savePushMuted(endpoint: string, mutedGroups: PushGroup[]) {
  return api.patch<Envelope<{ mutedGroups: PushGroup[] }>>("/api/push/subscription", { endpoint, mutedGroups });
}
