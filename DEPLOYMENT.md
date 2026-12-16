# Deploy SyllabAI (Vercel + Render)

The Next.js frontend is deployed to Vercel. Django, PostgreSQL, private uploaded files, and ClamAV run on Render. Secrets belong only in the Render dashboard; the frontend receives only the public API URL.

## Before you start

- Push this repository to a GitHub repository you control.
- Create accounts on [Render](https://render.com) and [Vercel](https://vercel.com).
- This setup uses paid Render services: Django and ClamAV need running instances, PostgreSQL needs durable storage, and uploaded files need a persistent disk. Confirm current pricing before deploying.
- For reliable cookie-based login across browsers, use a domain you own, with the frontend and API on subdomains of the same domain (for example, `app.example.com` and `api.example.com`). Vercel and Render's default domains are different sites, and browser third-party-cookie restrictions can interfere with login.

## 1. Deploy the backend on Render

1. In Render, choose **New → Blueprint** and connect the GitHub repository containing this file.
2. Use the root-level `render.yaml` Blueprint. Review the resources and costs before applying it. It creates:
   - `syllabai-api`: Django web service, with a persistent disk for private user uploads.
   - `syllabai-clamav`: private ClamAV scanner service.
   - `syllabai-db`: managed PostgreSQL database.
3. Apply the blueprint and wait for the services to finish their initial deployment. The first ClamAV deployment downloads its virus definitions and may take several minutes.
4. Open the Render dashboard for `syllabai-api` and copy its public HTTPS URL (for example, `https://syllabai-api.onrender.com`). Do not put database credentials, Django's secret key, SMTP passwords, or AI provider keys in Vercel.
5. In **Environment** for `syllabai-api`, set both `CORS_ALLOWED_ORIGINS` and `CSRF_TRUSTED_ORIGINS` to the exact frontend origin, including `https://` and without a trailing slash. You can set a temporary Vercel deployment origin now and replace it with your production custom domain later. These settings are public origins, not secrets.
6. If using a custom domain, add `api.example.com` to the Render service and complete Render's DNS/verification instructions. Add `api.example.com` to the Render `ALLOWED_HOSTS` environment variable (for example, `localhost,api.example.com`); Render's built-in hostname is added automatically.
7. (Optional) Configure email delivery on the Render service by setting `SMTP_HOST`, `SMTP_PORT`, `SMTP_USE_TLS`, `SMTP_USERNAME`, `SMTP_PASSWORD`, and `DEFAULT_FROM_EMAIL`. Enter passwords directly in Render's environment editor. Account verification and password recovery email need working SMTP credentials.
8. (Optional) Add LLM provider keys on the Render service only (`LLM_API_KEY`, `GEMINI_API_KEY`, or `GROQ_API_KEY`, as applicable). Do not use a `NEXT_PUBLIC_` prefix for any key. Without a provider key, configured deterministic features continue to work; provider-backed features may not.

The Render service uses `config.settings.production`, applies database migrations before deployment, serves Django static/admin assets through WhiteNoise, and stores private uploads on its persistent disk. Background preparation runs inline on the web service in this baseline deployment; this avoids a separate worker that could not access the web service's private disk.

## 2. Deploy the frontend on Vercel

1. In Vercel, choose **Add New → Project**, import the same GitHub repository, and set **Root Directory** to `frontend`.
2. Use the Next.js framework preset and default install/build settings (`npm install` / `npm run build`). Do not set a static output directory.
3. In the Vercel project's **Settings → Environment Variables**, add:
   - Name: `NEXT_PUBLIC_API_URL`
   - Value: the Render API HTTPS URL from step 1 (no trailing slash), or `https://api.example.com` if using a custom API domain.
   - Enable it for **Production**. Add it to Preview only if you have also allowed the preview site's exact origin in Render.
4. Deploy the project and copy its production URL. If you have a custom domain, add it to Vercel and finish the DNS/verification steps there.
5. Return to Render and set `CORS_ALLOWED_ORIGINS` and `CSRF_TRUSTED_ORIGINS` to the exact production frontend origin (for example, `https://app.example.com`). Save the changes and redeploy/restart the API if Render requests it.
6. If you changed either production domain, confirm Vercel's `NEXT_PUBLIC_API_URL` matches the API's final HTTPS URL and trigger a new Vercel deployment. `NEXT_PUBLIC_*` values are inserted into browser-visible frontend code; the API URL is okay to expose, but secrets are not.

## 3. Verify the deployment

1. Open the Render API root URL. It should return JSON with `"status":"ok"`.
2. Open `https://<your-api-host>/api/docs/`; the API documentation should load over HTTPS.
3. Open the Vercel website, register a test account, and sign in. Check Render logs if the browser reports a CORS, CSRF, email, or database error.
4. If using a custom domain, test login and logout in a private browser window. The frontend and API should be HTTPS subdomains of the same registered domain.
5. Test a small supported file upload and preparation. Uploaded files are private and stored on Render's persistent disk; keep backups of data you cannot afford to lose.
6. To verify cross-origin browser login, request `/api/v1/auth/csrf/` from the deployed API and confirm the `csrftoken` response cookie includes `Secure; SameSite=None`. If it instead has `SameSite=Lax` or lacks `Secure`, the deployed service is not running production settings; redeploy the current Blueprint configuration.

## Keeping environment values private

- Set `SECRET_KEY`, `DATABASE_URL`, `SMTP_PASSWORD`, and any model-provider keys only in Render's service environment. The Blueprint generates a Django `SECRET_KEY`; do not replace it with a committed value.
- Only `NEXT_PUBLIC_API_URL` belongs in Vercel. `NEXT_PUBLIC_` values are public by design.
- Keep local `.env`, `.env.local`, and credentials out of Git. The repository ignores environment files; the committed `.env.example` files contain placeholders, not deploy secrets.
- Rotate any credential that has ever been committed, pasted into a public issue, or exposed in a client-side bundle.

## Updating the site

Push changes to the connected GitHub branch. Render redeploys its Blueprint-managed services and Vercel rebuilds the frontend. Changes to Vercel environment variables require a new frontend deployment; changes to Render environment variables require a backend restart or deploy.
