# Windows setup and verification (PowerShell)

These steps refresh the existing `C:\Users\acer\Desktop\csa-dashboard` folder. The project ZIP omits `.env`, `.git`, `node_modules`, `data`, and `client/dist`; extracting it over the current folder keeps private settings, Git history, and stored data in place.

## 1. Back up and extract the project

Download `CSA-Dashboard-MongoDB.zip` to Downloads. Then run:

```powershell
$Project = Join-Path $env:USERPROFILE 'Desktop\csa-dashboard'
$Zip = Join-Path $env:USERPROFILE 'Downloads\CSA-Dashboard-MongoDB.zip'
$Stamp = Get-Date -Format 'yyyyMMdd-HHmmss'

Set-Location $Project
if (-not (Test-Path -LiteralPath $Zip)) { throw "ZIP not found: $Zip" }
if (Test-Path -LiteralPath '.\.env') {
  Copy-Item -LiteralPath '.\.env' -Destination ".\.env.backup-$Stamp"
} else {
  throw 'Existing .env was not found. Stop and configure it before replacing project files.'
}
if (Test-Path -LiteralPath '.\data\store.json') {
  Copy-Item -LiteralPath '.\data\store.json' -Destination ".\data\store.json.$Stamp.bak"
}

$NodeVersion = [version](node -p "process.versions.node")
if ($NodeVersion -lt [version]'20.19.0') { throw 'Install Node.js 20.19 or newer, then reopen PowerShell.' }

Expand-Archive -LiteralPath $Zip -DestinationPath $Project -Force
npm run install:all
npm test
npm run build
```

The ZIP does not contain `.env`, `.git`, or data files. PowerShell extraction therefore leaves those local files untouched. The React build step creates `client\dist`, which `npm start` serves.

## 2. Confirm the MongoDB settings

Open `.env` privately:

```powershell
notepad .env
```

For MongoDB mode, confirm these values are configured. Keep the real URI in `.env` only; do not paste it into chat or commit it:

```dotenv
DATA_SOURCE=mongodb
MONGODB_URI=mongodb+srv://YOUR_PRIVATE_ATLAS_URI
MONGODB_DB=csa_dashboard
MONGODB_SERVER_SELECTION_TIMEOUT_MS=10000
APP_TIMEZONE=Asia/Kolkata
```

Do not rerun migration if `DATA_SOURCE=mongodb` is already active and the data is visible in MongoDB Compass. For a first move from Local or Sheets mode, use the migration section in the README before switching the source.

### Optional: MongoDB accounts with Google Sheets work rows

To keep users, passwords, sessions, resets, and assignments in MongoDB while applications and resumes stay in the live Google Sheet, add these settings to `.env`:

```dotenv
WORK_DATA_SOURCE=sheets
GOOGLE_SHEET_ID=your-private-spreadsheet-id
GOOGLE_SERVICE_ACCOUNT_EMAIL=your-service-account@your-project.iam.gserviceaccount.com
GOOGLE_SERVICE_ACCOUNT_FILE=C:\\private\\path\\service-account.json
SHEET_TAB_APPLICATIONS=Applications
SHEET_TAB_RESUMES=Resumes
```

Share the spreadsheet with the service account as Editor, then run `npm run check-sheet`. The app recognizes common CSA headers and resolves Client/Intern names or e-mails to MongoDB account IDs. Keep the service-account JSON outside the project and ZIP. See `docs/GOOGLE_SHEETS_SETUP.md` for accepted headers and tracker requirements.

In this dual mode, `npm run check-mongodb` reports account/session/assignment collections; application and resume rows remain in Google Sheets. The existing MongoDB application/resume collections are not deleted or modified.

## 3. Verify MongoDB and start the dashboard

```powershell
npm run check-mongodb
npm start
```

Leave that PowerShell window open while the server runs. In a **second** PowerShell window, check health:

```powershell
Invoke-RestMethod -Uri 'http://127.0.0.1:3000/api/health'
```

Expected:

```text
ok     status
--     ------
True   healthy
```

Open `http://127.0.0.1:3000/` in the browser. `npm run check-mongodb` prints collection counts without showing stored records or the connection URI.

## Production mail settings

Production requires an HTTPS `APP_BASE_URL` and real reset email delivery (`MAIL_MODE=resend` with `RESEND_API_KEY` and a verified `MAIL_FROM`, or `MAIL_MODE=webhook` with `MAIL_WEBHOOK_URL`). Production startup fails if those settings are incomplete. Use `APP_TIMEZONE=Asia/Kolkata` for India date and weekly charts.
