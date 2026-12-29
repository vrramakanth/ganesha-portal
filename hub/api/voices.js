// Collects the feedback that volunteers have marked Published on each festival
// portal and returns it for the home page. This runs on the server because the
// portals' public API does not allow reads from another site's browser.
// Only the message, the name the resident chose to give, the festival and the
// date leave this function. Mobile numbers and anything else are dropped.
const config = require("../festivals.json");

const TIMEOUT_MS = 6000;
const MAX_MESSAGE = 400;

async function fetchPublished(source) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${source.url}/api/public?action=feedback.listPublished`, { signal: ctrl.signal });
    if (!res.ok) return [];
    const body = await res.json();
    if (!body || !body.ok || !Array.isArray(body.data)) return [];
    return body.data
      .filter((f) => f && typeof f.message === "string" && f.message.trim())
      .map((f) => ({
        message: f.message.trim().slice(0, MAX_MESSAGE),
        name: typeof f.reporter_name === "string" ? f.reporter_name.trim().slice(0, 80) : "",
        festival: source.label,
        date: f.reviewed_at || f.created_at || "",
      }));
  } catch (e) {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async function handler(req, res) {
  const voices = config.voices || {};
  const sources = Array.isArray(voices.sources) ? voices.sources : [];
  const limit = Math.min(Number(voices.limit) || 6, 20);
  const lists = await Promise.all(sources.map(fetchPublished));
  const items = lists
    .flat()
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, limit);
  res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600");
  res.status(200).json({ ok: true, voices: items });
};
