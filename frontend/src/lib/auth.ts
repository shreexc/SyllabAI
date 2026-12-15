import { api } from "@/lib/api";
import type { ApiEnvelope, User } from "@/types/auth";

export interface Credentials {
  email: string;
  password: string;
}

export interface Registration extends Credentials {
  first_name: string;
  last_name: string;
}

let cachedUser: User | null = null;
let cachedUserAt = 0;
let currentUserRequest: Promise<User> | null = null;

export async function currentUser(force = false): Promise<User> {
  const now = Date.now();
  if (!force && cachedUser && now - cachedUserAt < 30_000) return cachedUser;
  if (!force && currentUserRequest) return currentUserRequest;

  currentUserRequest = api
    .get<{ user: User }>("/api/v1/auth/me/")
    .then((data) => {
      cachedUser = data.user;
      cachedUserAt = Date.now();
      return data.user;
    })
    .finally(() => {
      currentUserRequest = null;
    });
  return currentUserRequest;
}

export async function logout(): Promise<void> {
  await api.post<ApiEnvelope<unknown>>("/api/v1/auth/logout/");
  cachedUser = null;
  cachedUserAt = 0;
}
