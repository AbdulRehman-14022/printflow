# PrintFlow

PrintFlow turns custom-box and paper-bag inquiries into staff-approved quotations and trackable production orders for a single printing shop.

## Local demo

Use Node.js 24. Install dependencies with `npm ci`. Start `npm run api` and `npm run dev` in separate terminals, then open the Vite URL. Pick the customer or staff portal on the sign-in screen. Local demo accounts share an embedded PostgreSQL database stored in the ignored `.data` folder. These accounts are available only when the API runs in local demo mode and listens on the loopback interface.

1. Submit a customer request. Leave unfamiliar specifications blank for staff review.
2. Open the request and add a PNG, JPEG, or PDF under Artwork if needed.
3. Sign out and open the staff dashboard. Review the request, add an internal note if needed, enter confirmed specifications and terms, enter a PKR price and expiry, and send the quote.
4. Sign back in as the customer and accept the quote.
5. Advance the order from the staff dashboard, then refresh the customer portal to view the timeline.

Run `npm test` for the HTTP workflow check and `npm run build` for the production frontend build.

## Free cloud setup for the course demo

1. Push this repository to GitHub. Use a personal Vercel Hobby project for the non-commercial demo and select the Vite preset.
2. Create a Supabase Free project. Apply `server/schema.sql` with the SQL editor and create a private bucket called `artwork`. Use the Supabase dashboard to create a confirmed staff user and set their trusted Auth app metadata to `{"printflow_role":"staff"}` through the Auth Admin API or SQL editor. Ordinary accounts default to customer. For classroom testing, provision confirmed test accounts in the Auth dashboard if email delivery is unavailable.
3. Deploy a free Render Web Service from the GitHub repo. Use `npm ci` to build and `npm start` to launch. Set `NODE_ENV=production`, `DATABASE_URL` (the Supabase session pooler connection string), `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_STORAGE_KEY` (server-side Supabase secret key), and `WEB_ORIGIN` (the exact Vercel origin). Render uses `/api/health` for its health check. The demo login is disabled in production.
4. Set Vercel's `VITE_API_URL`, `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`, then redeploy. Only the publishable key belongs in the frontend variables.
5. For multilingual AI intake, use a Gemini API project on the free tier with billing disabled and set `GEMINI_API_KEY` on Render. Set `GEMINI_MODEL` if using a different eligible model. Use fictional order descriptions for the class demo. The API sends the description to Gemini and the free tier may use it to improve Google's products. The manual form remains available when AI is disabled or unavailable.

Render Free services wake on demand after inactivity. Supabase Free projects may pause after inactivity. Store secrets in platform environment settings and share the GitHub link and deployed frontend URL for submission.
