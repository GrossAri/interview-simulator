# AI Interview Simulator

MCON 368 team project (Ari Gross, Avi Maltz). Practice a behavioral interview by voice, then get a feedback report.
Spec: [spec.md](spec.md) · Design and decisions: [ARCHITECTURE.md](ARCHITECTURE.md) · Acceptance checks: [TESTING.md](TESTING.md)

## Run locally
1. `npm install`
2. Copy `.env.example` to `.env.local` and fill in the values (never commit it).
3. `npm run dev` and open http://localhost:3000

## One-time setup (done by a person, in dashboards)
1. **Supabase:** create a project. Copy the Project URL and anon/publishable key into `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and the service role key into `SUPABASE_SERVICE_ROLE_KEY`.
2. **Google sign-in:** in Google Cloud Console create an OAuth client (Web). Authorized redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`. Paste the client ID and secret into Supabase > Authentication > Providers > Google.
3. **Supabase redirect URLs:** Authentication > URL Configuration. Site URL = the Vercel production URL. Add `http://localhost:3000/**` and `https://<vercel-url>/**` to Redirect URLs.
4. **Database:** in Supabase > SQL Editor, run each file in `supabase/migrations/` once, in order. Then run `supabase/rls_check.sql`: "Success. No rows returned" means Row Level Security works (it keeps nothing).
5. **Vercel:** import the GitHub repo, add the same env vars as `.env.local` (plus `OPENAI_API_KEY`, `TEAM_EMAILS`, optional `INSTRUCTOR_EMAILS`), deploy. Vercel serves HTTPS only (P5).

Live site: https://interview-simulator-ruddy.vercel.app/

For deployment commit: Includes Avi's stacked PRs
