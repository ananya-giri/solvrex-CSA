# Google Sheets setup (CSA Work Tracker)

The app can keep its **work data** (applications and resume versions) in a Google Sheet.
Accounts, password hashes, sessions, reset tokens and intern-client assignments remain in private
storage and are **never written to the sheet**. For MongoDB + Sheets together, set
`DATA_SOURCE=mongodb` and `WORK_DATA_SOURCE=sheets`: account/auth/assignment data stays in MongoDB,
while applications/resumes go to the Google Sheet. Alternatively, `DATA_SOURCE=sheets` keeps those
non-work records in the local store.

No credentials, sheet IDs or sample rows are shipped with this project. Google is only contacted
when `DATA_SOURCE=sheets` or `WORK_DATA_SOURCE=sheets` is explicitly selected.

## 1. Create the service account

1. In [Google Cloud Console](https://console.cloud.google.com/) create (or pick) a project.
2. **APIs & Services → Library → Google Sheets API → Enable.**
3. **IAM & Admin → Service Accounts → Create.** No project roles are needed.
4. Open the account → **Keys → Add key → JSON.** Store the downloaded file **outside** the repository.

## 2. Share the sheet

Open the CSA Work Tracker spreadsheet → **Share** → add the service account e-mail
(`…@…iam.gserviceaccount.com`) as **Editor** (the app must append rows and update cells).
Nothing else needs to be shared.

The spreadsheet ID is the long string in its URL: `https://docs.google.com/spreadsheets/d/<THIS PART>/edit`.

## 3. Required tabs and columns

Row 1 of each tab must contain the headers below. The app finds columns **by header name**, so order
does not matter and extra columns (notes, formulas, colours) are left untouched when the app updates a row.
Matching ignores case, spaces and hyphens, and common tracker spellings are accepted as aliases
(`Client Name`, `Company Name`, `Job Link`, `ATS`, `Source`, …). Columns marked *required* must exist
under one of their accepted names.

### Tab `Applications` (name configurable via `SHEET_TAB_APPLICATIONS`)

| Header | Required | Meaning |
|---|---|---|
| `id` | no | Unique id per row. Rows without one are still read, addressed by sheet row number; the app writes a UUID for rows it adds when this column exists. |
| `client_id` / `Client Name` | yes | Client user id, account e-mail, or exact account name. Unmatched values match no client login and can be reassigned by the Team Lead in the app. |
| `intern_id` / `Intern` | no | Intern user id, account e-mail, or exact account name. The currently assigned intern can see/edit the row regardless of who entered it. |
| `date` | yes | `YYYY-MM-DD` preferred; day-first `DD/MM/YYYY` and `6 Mar 2025` are also read. |
| `company` | no | Leave blank if unknown – the app never guesses. |
| `platform` | no | LinkedIn / Indeed / Jobright / Career portal. New entries in the app must use one of these four. |
| `job_link` | no | Full `http(s)://` URL. Blank shows “Link not available”. |
| `status` | yes | `ON IT`, `NEED DETAILS` or `IT'S DONE` (`In Progress`, `Details Needed`, `Done` are also read). Anything else (including blank) is hidden from clients. |
| `verified` | no | `TRUE` / `FALSE`. Missing column or blank means not verified. A row only counts as **done** for the client when `verified` is TRUE. |
| `verified_by` | no | Team Lead user id (written by the app). |
| `verified_at` | no | ISO timestamp (written by the app). |
| `ats_score` | no | Number 0–100. Blank = not recorded (never treated as 0). |
| `ats_recorded_at` | no | ISO timestamp (written by the app). |
| `submitted_at` | no | ISO timestamp written when an intern submits the row for verification; only submitted rows enter the Team Lead queue. |
| `created_at`, `updated_at`, `updated_by` | no | ISO timestamps / user id; `updated_at` drives the client’s “Last updated”, and Refresh also shows when data was last checked. |

### Tab `Resumes` (name configurable via `SHEET_TAB_RESUMES`)

| Header | Required | Meaning |
|---|---|---|
| `id` | no | Unique id per row; rows without one are read by sheet row number. |
| `client_id` / `Client Name` | yes | Client user id, account e-mail, or exact account name. |
| `version` / `Resume Version` | yes | Version name, e.g. `Resume v3`. |
| `date` | yes | `YYYY-MM-DD` preferred; day-first formats are also read. |
| `ats_score` | no | 0–100, blank if not recorded. |
| `created_at`, `updated_at` | no | ISO timestamps. |

> **If your existing tracker uses one tab per client**, combine it into the two tabs above first
> (add a `Client Name` column). Unknown columns are preserved but not interpreted; the accepted
> header aliases live in `server/db/sheetsStore.js` (`SHEET_SPECS`).

## 4. Environment variables

```
DATA_SOURCE=mongodb
WORK_DATA_SOURCE=sheets
GOOGLE_SHEET_ID=<spreadsheet id>
GOOGLE_SERVICE_ACCOUNT_FILE=/absolute/path/outside/repo/key.json
#   — or instead of the file —
GOOGLE_SERVICE_ACCOUNT_EMAIL=<service account e-mail>
GOOGLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n…\n-----END PRIVATE KEY-----\n"
SHEET_TAB_APPLICATIONS=Applications
SHEET_TAB_RESUMES=Resumes
```

Secrets are read only by the server process; nothing is sent to the browser.

## 5. Verify

```
npm run check-sheet
```

Read-only. Reports each tab, the headers found, missing required columns and rows without an `id`.

## Notes and limits

- Reads are cached for about 4 seconds, so hand edits in the sheet show up within a few seconds of pressing **Refresh**.
- Team Lead application/resume deletion deletes the sheet row. Interns edit rows in place.
- Edits made by hand in the sheet appear after a refresh. Avoid editing the same row at the same moment as the app (last write wins).
- Each page load reads the sheet (at most once per ~4 s per tab). Check Google's current Sheets API quotas if many people use the app at once.
- Security: unverified or unknown-status rows are never shown as done to clients, whatever the sheet contains.
