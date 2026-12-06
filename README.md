# PrintFlow

PrintFlow manages quoting and production for a single custom packaging shop. Customers can start from a manual brief or chat with the AI assistant. The shop reviews the brief, prepares a quotation, and sends proofs for approval before production.

## Workflow

1. A customer describes a custom-box or paper-bag job and reviews the editable brief. Upload original PNG, JPEG or PDF artwork from the submitted request.
2. Staff review the original intake or continue in the private job conversation. Staff can ask the AI reviewer for a summary, checks and a suggested reply.
3. Staff set product base rates under Shop pricing. The application calculates an estimate in PKR. Staff approve the final price and terms, then optionally send a quote email.
4. The customer accepts the current quote. Staff upload a proof. The customer approves the latest version or requests changes. Production requires approval of the latest proof.
5. Staff advance the job to In production, Ready and Completed. The customer can view the status history.

The WhatsApp inbox receives inbound text messages and supports manual replies in the customer service window. It is a separate staff workspace. Incoming contacts are not automatically linked to portal accounts or jobs.

## Development

Use Node.js 24. Run `npm ci`, then `npm run api` and `npm run dev` in separate terminals. Local development uses embedded PostgreSQL in the ignored `.data` directory and loopback-only test accounts. Run `npm test` for the workflow test and `npm run build` for the production frontend. The workflow test simulates Gemini responses and signs synthetic WhatsApp events.

## Production configuration

1. Use a business-appropriate deployment plan. The same Vercel project serves the Vite frontend and Express API. The Vercel Hobby plan is for non-commercial use.
2. Apply `server/schema.sql` in Supabase before deploying. It is safe to re-run on the existing project. Create a private Storage bucket named `artwork`. Use Auth to provision staff accounts with trusted app metadata `{"printflow_role":"staff"}`. Ordinary accounts are customers.
3. Set `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_STORAGE_KEY` and `WEB_ORIGIN` in the server environment. Use the TLS session pooler and an exact origin. The frontend requires only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Keep credentials in the host’s Secrets settings.
4. Set the Supabase Auth Site URL to the production website and configure the shop’s signup email delivery. Use a verified sender and test a full confirmation email before onboarding customers.
5. Configure Gemini with `GEMINI_API_KEY` and a valid `GEMINI_MODEL`. Choose the plan and data handling terms appropriate for client information. Verify real English, Urdu and Roman Urdu conversations before enabling for customers.
6. Configure a verified Brevo sender and set `BREVO_API_KEY`, `BREVO_SENDER_EMAIL` and optionally `BREVO_SENDER_NAME`. A staff user sends a quotation email explicitly from the quotation. A provider acknowledgement means accepted for sending.
7. For WhatsApp, use Meta Cloud API. Set `META_APP_SECRET`, `META_WEBHOOK_TOKEN`, `META_PHONE_NUMBER_ID`, `META_ACCESS_TOKEN` and a supported `META_GRAPH_VERSION`. Verify and subscribe the `/api/webhooks/whatsapp` endpoint to messages. Use Meta's test number to verify real inbound and outbound text before connecting a shop number.

Check `/api/health` after deployment. Confirm customer roles, private storage access, quote revisions, proof approval, and notification behavior with separate customer and staff accounts. Before taking client work, confirm key rotation, database backups and restore, and runtime monitoring.
