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

// Browser API calls are same-origin (/api/...) and proxied to Django by
// next.config.ts. This keeps auth cookies first-party on the Vercel domain.
export const API_URL = "";
