/** Which build of the backend this deployment is running.
 *
 *  The release script (scripts/deploy-backend.mjs) replaces the text
 *  "unstamped" below with the short commit id of the build it pushes, in a
 *  temporary copy, so the repository itself never changes. A backend pasted in
 *  by hand stays "unstamped".
 *
 *  Two routes use it:
 *   - system.version          public, returns just the version. The release
 *                             script reads it after deploying to confirm the
 *                             new build is live.
 *   - volunteer.system.health signed-in organisers only, also returns the list
 *                             of actions this deployment knows. The Admin
 *                             "System status" page compares that list with the
 *                             actions the website calls, and says which are
 *                             missing, so an out-of-date backend is found
 *                             before a resident or volunteer hits an error. */
const BACKEND_VERSION = "unstamped";

function getBackendVersion() {
  return { version: BACKEND_VERSION };
}

function getBackendHealth() {
  return { version: BACKEND_VERSION, actions: Object.keys(ROUTES).sort() };
}
