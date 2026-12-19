import { api, type Envelope } from "@/lib/api/client";
import type { MyProfile } from "./types";
import type { SelfProfileInput } from "./schema";

export function fetchMyProfile() {
  return api.get<Envelope<MyProfile>>("/api/profile");
}

export function updateMyProfileApi(input: SelfProfileInput) {
  return api.put<Envelope<MyProfile>>("/api/profile", input);
}

export function generateLineLinkCode() {
  return api.post<Envelope<{ code: string; expiresAt: string; chatUrl: string | null }>>("/api/profile/line/link-code");
}

export function unlinkLine() {
  return api.del<Envelope<{ ok: true }>>("/api/profile/line");
}

export function fetchLineStatus() {
  return api.get<Envelope<{ loginEnabled: boolean }>>("/api/profile/line");
}

export function confirmLineLink() {
  return api.post<Envelope<{ ok: true }>>("/api/profile/line/confirm", { consent: true });
}
