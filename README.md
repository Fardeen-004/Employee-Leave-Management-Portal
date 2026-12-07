# ITTechGenie Employee Leave Management Portal

A static HTML, CSS, and vanilla JavaScript prototype for employee profiles, leave balances and requests, manager decisions with employee-visible feedback, restricted holidays, and browser-local backup and restore.

## Application structure

```text
app/
├── index.html
├── styles.css
├── js/
│   ├── storage.js
│   ├── leave-management.js
│   ├── manager.js
│   └── holidays.js
└── data/
    └── restricted-holidays.json
data-source/
└── restricted-holidays.xlsx
scripts/
├── excel-to-json.js
└── restricted_holidays_to_json.py
tests/
└── app.test.js
```

## Prototype limitations and policy data

- The portal seeds five fictional `example.com` employee profiles on a new browser. The Employee/Manager selector is a demonstration view switch, not an access-control boundary.
- The portal uses browser Local Storage. It does not synchronize between employees, browsers, or devices and is not production-grade authentication or secure multi-user storage.
- Leave entitlements are explicitly labelled **demo** values in the UI and seed data. Replace them with approved company policy before relying on balances.
- The prototype counts weekdays and permits cancellation of pending requests. Cancellation of approved leave is disabled by default; only enable `allowApprovedCancellation` in the `itg_settings` data after the applicable company policy is approved. A permitted approved cancellation restores its recorded deduction exactly once.
- The supplied 36-row holiday list is kept in `data-source/restricted-holidays.xlsx` and converted to `app/data/restricted-holidays.json`. Excel serial dates are converted to ISO dates. As specified in the supplied rows, each source says “Sample record — simulated HR approval; not an actual source or approval.” These are simulated calendar examples, not company-approved holidays. The UI displays that warning; HR must confirm dates and sources before operational use.
- Both approval and rejection require manager feedback. Feedback, manager ID, and decision time are visible in request history. Rejection feedback is also stored as the rejection reason.

## Run locally

The VM does not need Node.js or a backend. For local browser testing, serve the `app/` directory with any static-file server, for example:

```sh
python3 -m http.server 8000 --directory app
```

Open `http://localhost:8000`. The browser must use HTTP(S) for loading `data/restricted-holidays.json`; opening `index.html` directly as a `file://` URL will show a holiday-data loading warning.

The first run seeds five fictional sample employee records and demo entitlement amounts. Later runs use the existing Local Storage data. Corrupted storage is reported and is not silently replaced.

## Restricted holiday workbook

The converter expects an `.xlsx` workbook with these column headings (case and surrounding whitespace are ignored):

`Location`, `Year`, `Holiday Name`, `Holiday Date (YYYY-MM-DD)`, `Holiday Description`, `Applicable (Yes/No)`, `Source / HR Approval`, `Status`

Supported locations are Chennai, Bangalore, Coimbatore, Mumbai, Noida, and Pune. Holiday dates may be real Excel dates, ISO `YYYY-MM-DD` dates, or Excel serial dates; the year must agree with the date. Day of week is calculated by the converter. Invalid locations, missing required values, invalid applicability, and duplicate location/date/name rows stop conversion with a row-specific error.

Convert the supplied source workbook:

```sh
python3 -m pip install -r scripts/requirements.txt
node scripts/excel-to-json.js data-source/restricted-holidays.xlsx
```

The Node wrapper invokes the Python/openpyxl converter. It writes the JSON file loaded by the portal. The command above creates `data-source/restricted-holidays-template.xlsx`, a blank template instead of example rows:

```sh
python3 scripts/restricted_holidays_to_json.py --create-template
```

The default output is `app/data/restricted-holidays.json`. Commit the generated JSON with the application deployment. Existing browser holiday records are preserved and distinct workbook entries are merged into Local Storage. In Manager view, **Upload holiday CSV** accepts an Excel sheet saved as CSV UTF-8 with the same headings. Import validates entries and asks before merging; conflicting records are not overwritten. Calendar display is limited to entries marked applicable `Yes` and status `Published`, and simulated records are visibly marked.

## Manager feedback and exports

The manager must enter feedback before either approving or rejecting a request. The employee sees the note, manager ID, and decision timestamp in leave history. Rejection feedback is additionally stored as `rejectionReason`.

- **Export backup** downloads the complete application data as validated JSON; this is the full restore format.
- In Manager view, **Export manager data for Excel (CSV)** downloads employee profiles, balances, requests, decision feedback, and holiday records in one Excel-openable CSV. CSV is a report format and is not a full application backup.
- In Manager view, **Upload holiday CSV** imports calendar rows; save an Excel workbook as CSV UTF-8 first. Full app backup restore accepts JSON.

## Automated tests

Tests use Jest and jsdom; Node.js 20 (as used in CI) is needed only for development/CI testing:

```sh
cd tests
npm install
npm test
```

The GitHub Actions workflow runs tests before deployment. It deploys the contents of `app/` to `/var/www/html/` using its existing SCP action, then reloads Apache and Nginx.

## Existing Azure VM deployment

No Terraform, Nginx, Apache, or deployment workflow changes are required. The existing path remains:

`Browser → Azure VM / Nginx :80 → Apache :8080 → /var/www/html`

The current GitHub Actions deployment runs on pushes to `main` after tests pass. Configure the repository's existing secrets (`AZURE_VM_IP`, `AZURE_VM_USER`, and `AZURE_SSH_KEY`) as before. To deploy through that workflow, commit and push the application files to `main`; the workflow copies `app/*` to `/var/www/html/` with the `app/` path component stripped, preserving nested `data/` and `js/` paths. Do not copy the Terraform directory to the web root.

For manual deployment, copy the contents of `app/` (including `data/restricted-holidays.json`) to `/var/www/html/` while preserving the `data/` subdirectory, then reload the existing services if required:

```sh
sudo systemctl reload apache2
sudo systemctl reload nginx
```

## Data backup

Use **Export backup** to download a JSON backup containing employees, requests, balances, restricted holidays, and settings. Use **Import backup** to validate a previously exported backup; the portal asks for confirmation before replacing browser data. Keep backups securely; they contain employee information.

## Project reference

https://chatgpt.com/s/t_6b166aee91748191891000efc157333e
