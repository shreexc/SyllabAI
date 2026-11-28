# SyllabAI Unified

One application built from the Django foundation in `SyllabAI-main`, the complete teacher/student UI in `SyllabAI_frontend/SyllabAI-frontend`, and the implemented AI/RAG workflows in `RAG`. The original projects remain separate and unchanged; this directory is the combined copy.

## Architecture

- `syllabai_backend/` is the Django REST Framework API, PostgreSQL data layer, cookie-JWT authentication, private resource storage, and Redis/Celery job processing.
- `syllabai_frontend/` is the Next.js App Router UI and its role-separated teacher/student workflows.
- AI credentials and calls stay in Django. The API supports OpenAI-compatible chat-completion and embedding endpoints; secrets are never exposed to browser code.
- Django remains the only identity, authorization, notes/resources, and persistence boundary. Supabase auth, storage, and RLS are not run as a second backend.

The RAG flow embeds extracted resource chunks when embedding credentials are configured, stores vectors with the existing private chunks, embeds each chat question, and ranks chunks by cosine similarity. If embeddings are not configured, chat uses a bounded lexical retrieval fallback. LLM answers, quizzes, and animation storyboards are validated against the source before persistence. Non-MCQ quiz selections continue to use the foundation's original generator.

## Requirements

- Python 3.12 or newer
- Node.js 20.9 or newer
- PostgreSQL 17 (or a compatible supported PostgreSQL version)
- Redis 7 or newer for Celery background jobs
- An OpenAI-compatible LLM and embedding provider for AI chat, semantic retrieval, and LLM-generated MCQ/animation content

## Local Setup

Start PostgreSQL and Redis. If Docker Compose is available:

```bash
cd syllabai_backend
docker compose up -d db redis
```

Create the backend environment file, install packages, migrate the database, and create an account:

```bash
cd syllabai_backend
cp .env.example .env
python -m venv .venv
.venv/bin/python -m pip install -r requirements/development.txt
.venv/bin/python manage.py migrate
.venv/bin/python manage.py createsuperuser
```

Set a unique local `SECRET_KEY` in `syllabai_backend/.env`. Configure `DATABASE_URL` if PostgreSQL is not available at the example host/port. In separate terminals, start the API and worker:

```bash
cd syllabai_backend
.venv/bin/python manage.py runserver
```

```bash
cd syllabai_backend
.venv/bin/celery -A config worker --loglevel=info
```

Configure the frontend and start Next.js:

```bash
cd syllabai_frontend
cp .env.local.example .env.local
npm ci
npm run dev
```

Open `http://localhost:3000`. The API is at `http://localhost:8000`; Swagger is at `http://localhost:8000/api/docs/`.

## Environment

`syllabai_backend/.env.example` contains the complete backend configuration. Set `LLM_API_BASE_URL`, `LLM_API_KEY`, and `LLM_MODEL` for chat and model-generated content. Set `EMBEDDING_API_BASE_URL`, `EMBEDDING_API_KEY`, and `EMBEDDING_MODEL` to enable semantic retrieval and embedding during resource processing. Provider URLs must implement OpenAI-compatible `/chat/completions` and `/embeddings` endpoints. Keep all provider keys in the backend `.env` only.

`syllabai_frontend/.env.local.example` contains `NEXT_PUBLIC_API_URL`. For a non-local deployment, configure matching Django CORS and CSRF trusted origins, secure cookies, HTTPS, allowed hosts, and a production malware scanner.

If the LLM is not configured, chat returns a clear service-unavailable response and AI preparation jobs use the foundation's existing source-extractive generators. Without embedding configuration, retrieval is lexical. Resources uploaded before embedding credentials are set are backfilled on their first assistant query.

## Features

- Role-specific registration, login, account recovery, verification, dashboards, classes, profiles, notes, images, quizzes, animations, and preparation history.
- Private PDF, DOCX, TXT, and image uploads with server-side validation, extraction, chunking, and role/owner-scoped access.
- Note-grounded assistant chat with cosine-ranked embeddings, cited excerpts, persistent conversation history, restore, and delete.
- Source-validated quizzes, interactive quiz attempts and scoring, flashcards, structured notes, images, and animated SVG storyboards.
- Standalone HTML animation export with scene controls and speech synthesis.

## API Highlights

- Teacher/student assistant: `POST /api/v1/learning/{teacher|student}/chat/`
- Conversation list: `GET /api/v1/learning/{teacher|student}/chat/history/`
- Conversation detail/delete: `GET|DELETE /api/v1/learning/{teacher|student}/chat/history/{id}/`
- Resource upload and preparation APIs retain the foundation's existing `/api/v1/learning/{role}/...` contracts.

Cookie-authenticated mutations require the existing CSRF token flow. The browser API client sends credentials and `X-CSRFToken`; it does not store bearer tokens in browser storage.

## Validation

Frontend commands from `syllabai_frontend/`:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Backend commands from `syllabai_backend/` after configuring PostgreSQL:

```bash
.venv/bin/python manage.py check
.venv/bin/python manage.py makemigrations --check --dry-run
.venv/bin/python manage.py test apps.accounts.tests apps.learning.tests
```

See [INTEGRATION_REPORT.md](INTEGRATION_REPORT.md) for what was verified in this environment and which checks still require PostgreSQL or provider credentials.

## Production Notes

Use `DJANGO_SETTINGS_MODULE=config.settings.production`, a managed PostgreSQL/Redis service, secure environment secrets, HTTPS, correct CORS/CSRF origins, and a configured malware scanner. The current semantic vector store is a JSON field on private chunks with application-side cosine ranking; a production-scale deployment should evaluate a vector index (for example, PostgreSQL pgvector) and migrate existing embeddings deliberately. Animations are browser-playable SVG/storyboards and standalone HTML, not MP4 video.
