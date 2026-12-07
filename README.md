# ITTechGenie Employee Leave Management Portal

A static HTML, CSS, and vanilla JavaScript prototype for employee profiles, leave balances and requests, manager decisions, restricted holidays, and browser-local backup and restore.

## Prototype limitations and policy data

- The portal uses browser Local Storage. It does not synchronize between employees, browsers, or devices and is not production-grade authentication or secure multi-user storage. The Employee/Manager selector is a demonstration view switch, not an access-control boundary.
- Leave entitlements are explicitly labelled **demo** values in the UI and seed data. Replace them with approved company policy before relying on balances.
- The prototype counts weekdays and permits cancellation of pending requests. Cancellation of approved leave is disabled by default; only enable `allowApprovedCancellation` in the `itg_settings` data after the applicable company policy is approved. A permitted approved cancellation restores its recorded deduction exactly once.
- No company-approved restricted-holiday workbook was present when this application was updated. `app/data/restricted-holidays.json` is intentionally empty; no holiday names or dates have been fabricated.

## Run locally

The VM does not need Node.js or a backend. For local browser testing, serve the `app/` directory with any static-file server, for example:

```sh
python3 -m http.server 8000 --directory app
```

Open `http://localhost:8000`. The browser must use HTTP(S) for loading `data/restricted-holidays.json`; opening `index.html` directly as a `file://` URL will show a holiday-data loading warning.

The first run seeds two clearly identified sample employee records and demo entitlement amounts. Later runs use the existing Local Storage data. Corrupted storage is reported and is not silently replaced.

## Restricted holiday workbook

The converter expects an `.xlsx` workbook with these column headings (case and surrounding whitespace are ignored):

`Location`, `Holiday Name`, `Holiday Date`, `Day`, `Description`, `Year`

Supported locations are Chennai, Bangalore, Coimbatore, Mumbai, Noida, and Pune. Holiday dates must be real Excel dates or ISO `YYYY-MM-DD` dates; the day and year must agree with the date. Invalid locations, missing required values, and duplicate location/date/name rows stop conversion with a row-specific error.

Create a blank Excel workbook template (it contains column headings and instructions only):

```sh
python3 -m pip install -r scripts/requirements.txt
python3 scripts/restricted_holidays_to_json.py --create-template
```

When the approved workbook is supplied, convert it into the JSON file loaded by the portal:

```sh
python3 scripts/restricted_holidays_to_json.py /path/to/approved-restricted-holidays.xlsx
```

The default output is `app/data/restricted-holidays.json`. Commit the generated JSON with the application deployment. Existing browser holiday records are preserved and distinct workbook entries are merged into Local Storage.

## Automated tests

Tests use Jest and jsdom; Node.js is needed only for development/CI testing:

```sh
cd tests
npm install
npm test
```

The GitHub Actions workflow runs tests before deployment. It deploys the contents of `app/` to `/var/www/html/` using its existing SCP action, then reloads Apache and Nginx.

## Existing Azure VM deployment

No Terraform, Nginx, Apache, or deployment workflow changes are required. The existing path remains:

`Browser → Azure VM / Nginx :80 → Apache :8080 → /var/www/html`

The current GitHub Actions deployment runs on pushes to `main` after tests pass. Configure the repository's existing secrets (`AZURE_VM_IP`, `AZURE_VM_USER`, and `AZURE_SSH_KEY`) as before. To deploy through that workflow, commit and push the application files to `main`; the workflow copies `app/*` to `/var/www/html/` with the `app/` path component stripped, preserving nested `data/` paths. Do not copy the Terraform directory to the web root.

For manual deployment, copy the contents of `app/` (including `data/restricted-holidays.json`) to `/var/www/html/` while preserving the `data/` subdirectory, then reload the existing services if required:

```sh
sudo systemctl reload apache2
sudo systemctl reload nginx
```

## Data backup

Use **Export backup** to download a JSON backup containing employees, requests, balances, restricted holidays, and settings. Use **Import backup** to validate a previously exported backup; the portal asks for confirmation before replacing browser data. Keep backups securely; they contain employee information.

## Project reference

https://chatgpt.com/s/t_6b166aee91748191891000efc157333e
