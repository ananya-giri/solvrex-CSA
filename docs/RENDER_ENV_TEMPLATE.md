# CSA Dashboard — Render Production Environment Template
# Copy each variable into Render Dashboard -> your service -> Environment.
# NEVER commit real secret values to GitHub.

NODE_ENV=production
APP_BASE_URL=https://YOUR-SERVICE.onrender.com
APP_TIMEZONE=Asia/Kolkata
SESSION_HOURS=12
TRUST_PROXY=true
COOKIE_SECURE=true

# Accounts / sessions / assignments / resume PDFs
DATA_SOURCE=mongodb
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/?retryWrites=true&w=majority
MONGODB_DB=csa_dashboard
MONGODB_SERVER_SELECTION_TIMEOUT_MS=10000

# Application work rows in Google Sheets (company-owned sheet + service account)
WORK_DATA_SOURCE=sheets
GOOGLE_SHEET_ID=<new-company-sheet-id>
GOOGLE_SERVICE_ACCOUNT_EMAIL=<new-service-account>@<company-project>.iam.gserviceaccount.com
GOOGLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n<paste-key-with-\n-for-newlines>\n-----END PRIVATE KEY-----\n"
SHEET_TAB_APPLICATIONS=Applications
SHEET_TAB_RESUMES=Resumes

# Password-reset e-mail (choose ONE mode)
MAIL_MODE=resend
RESEND_API_KEY=<resend-api-key>
MAIL_FROM=CSA Dashboard <no-reply@your-domain.com>
# OR webhook mode:
# MAIL_MODE=webhook
# MAIL_WEBHOOK_URL=https://your-mail-webhook.example.com/send
# MAIL_WEBHOOK_SECRET=<webhook-secret>

# Render sets PORT automatically. Do not set PORT or HOST.
# Do not set GOOGLE_SERVICE_ACCOUNT_FILE on Render (no local key file there);
# use GOOGLE_PRIVATE_KEY instead.
