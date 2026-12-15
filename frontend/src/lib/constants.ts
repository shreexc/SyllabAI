export const ROUTES = {
  home: "/",
  teacher: {
    login: "/teacher/login",
    register: "/teacher/register",
    dashboard: "/teacher/dashboard",
    prepare: "/teacher/prepare",
    history: "/teacher/history",
  },
  student: {
    login: "/student/login",
    register: "/student/register",
    dashboard: "/student/dashboard",
    prepare: "/student/prepare",
    history: "/student/history",
  },
} as const;

const configuredApiUrl = process.env.NEXT_PUBLIC_API_URL;

if (!configuredApiUrl && process.env.NODE_ENV === "production") {
  throw new Error("Set NEXT_PUBLIC_API_URL to the deployed Django API URL before building the frontend.");
}

export const API_URL = (configuredApiUrl ?? "http://localhost:8000").replace(/\/$/, "");
