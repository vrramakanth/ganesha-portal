# Releasing the backend

The website (Vercel) updates itself when `main` changes. The backend (Apps Script) used to be pasted by hand per festival, which let festivals fall out of step ("Unknown action"). This replaces the pasting.

## How a release works

1. A pull request runs CI: backend tests, website type-check, website tests and a build. Tests include a check that **every action the website calls exists in the backend**.
2. When it merges to `main` and touches `backend/`, the **Deploy backend** workflow runs the tests again, then for each festival in `tenants.json`: pushes the files, publishes a new version on the *same* web app deployment (the `/exec` link never changes), and checks the live link reports the new version.
3. In the app: **More → System status** shows the website and backend versions and warns when the backend is missing something the website needs. The dashboard shows an amber note when that happens.

If `tenants.json` is empty or the secret is missing, the workflow only does a dry run, so nothing live is touched.

## One-time setup

1. **Turn on the Apps Script API** for the Google account that owns the scripts: https://script.google.com/home/usersettings
2. On a computer: `cd backend && npm ci && npx clasp login`. This writes `~/.clasprc.json`.
3. In GitHub: Settings → Secrets and variables → Actions → New repository secret named `CLASP_CREDENTIALS`, value = the whole contents of `~/.clasprc.json`.
4. Add each festival to `backend/tenants.json` (see below).

The account behind the login must be able to edit every script. If a script is owned by someone else, ask them to share it with that account as Editor.

## Adding a festival to `tenants.json`

```json
[
  {
    "name": "Rajyotsava 2026",
    "scriptId": "from Apps Script: Project Settings → Script ID",
    "deploymentId": "from Deploy → Manage deployments → the web app → Deployment ID",
    "execUrl": "https://script.google.com/macros/s/<deployment id>/exec"
  }
]
```

None of these are secrets. The login in `CLASP_CREDENTIALS` is.

## Version stamp

`Version.js` says `"unstamped"` in the repository. The deploy replaces it with the short commit id in a temporary copy. A backend that shows **pasted by hand (no version stamp)** was updated manually. After a pasted update, paste every backend file, not just one, then Deploy → Manage deployments → Edit → New version.

## Rolling back

Revert the pull request on GitHub. The merge to `main` redeploys the previous code to every festival.

## Not covered yet

- Sheet column changes still happen when the code first needs them (as today); there is no separate migration step.
- The deploy has not been run against real Google accounts by whoever wrote it; run the workflow manually (Actions → Deploy backend → Run workflow) with one festival in `tenants.json` first.
