# SyllabAI

SyllabAI is a teacher/student learning application with a Next.js frontend and Django REST API.

## Project layout

- `backend/` — Django API, PostgreSQL models, authentication, and private learning-resource processing.
- `frontend/` — Next.js App Router web application.
- `DEPLOYMENT.md` — step-by-step Vercel and Render deployment guide.

See the [backend README](backend/README.md) and [frontend README](frontend/README.md) for component-specific details.

## Requirements

- Python 3.12 or newer
- Node.js 20.9 or newer
- PostgreSQL
- Redis for local background preparation jobs

## Local development

Start the local database and Redis from `backend/`:

```bash
cd backend
docker compose up -d db redis
[ -f .env ] || cp .env.example .env
python -m venv .venv
.venv/bin/python -m pip install -r requirements/development.txt
.venv/bin/python manage.py migrate
```

Set a unique local `SECRET_KEY` in `backend/.env`. In a second terminal, from the repository root, configure the frontend and start both development servers:

```bash
cd frontend
[ -f .env.local ] || cp .env.local.example .env.local
npm ci
cd ..
npm run dev
```

The web app runs at `http://localhost:3000`; the API runs at `http://localhost:8000`. The root `npm run dev` command starts both.

## Environment safety

Keep actual `.env` and `.env.local` files out of Git. The committed example files are templates only. Production secrets—including Django's `SECRET_KEY`, database credentials, SMTP passwords, and optional AI-provider keys—belong in the backend hosting provider's secret environment, never in `NEXT_PUBLIC_*` variables.
