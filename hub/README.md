# Namma Habba hub

Static landing page listing every festival deployment. Edit `festivals.json`; no build step.

`status` is `live`, `soon` or `past`. A festival with an empty `url` renders as a non-clickable card.

## Deploy (own Vercel project)
1. Vercel -> Add New Project -> import this repo, set **Root Directory** to `hub`, framework preset **Other**.
2. Deploy. It is served at `<project>.vercel.app`.
3. Domain is `nammahabba.in` (registered at GoDaddy). Vercel -> Project -> Settings -> Domains -> add `nammahabba.in` and `www.nammahabba.in`.
4. GoDaddy -> My Products -> nammahabba.in -> DNS. Delete the default "Parked" A record for `@` and any `www` CNAME, then add the records Vercel shows (typically A `@` -> `76.76.21.21`, CNAME `www` -> `cname.vercel-dns.com`).
5. Vercel issues the HTTPS certificate automatically once DNS resolves.
6. Each festival gets its own subdomain, e.g. `ganesha.nammahabba.in` (CNAME -> `cname.vercel-dns.com`, added under that festival's Vercel project). Add each one to the Google OAuth client's Authorized JavaScript origins.

When a new festival launches, flip its `status` to `live` and fill in `url`; when it ends, set `past`.

## Numbers and facts
`festivals.json` also holds `thanks` (the note at the top), `stats` (the "in numbers" panel: `heading`, `items` of `value` and `label`, `note`) and, per festival, `facts` (short chips such as "15 events"). All optional; the page leaves out what is missing. Update them when the figures change.

The optional `feedback` block (`title`, `blurb`, `label`, `url`) adds a feedback card under the numbers. `url` is the standard feedback page of a festival portal (`/feedback`); feedback lands in that festival's sheet, so point it at the most recent festival.

## Community voices
The home page shows the feedback that volunteers have marked **Published** on any festival portal. `api/voices.js` (a small Vercel function) reads each portal's published feedback on the server, because the portals' public API cannot be read from another site's browser, and returns only the message, the name the resident gave (or none), the festival and the date. Mobile numbers are never passed on. The list of portals and how many comments to show are in `festivals.json` under `voices` (`sources`, `limit`). The section stays hidden if nothing is published or a portal is down. Results are cached for five minutes.

Publish or decline feedback in each portal's volunteer console, under Resident Feedback.
