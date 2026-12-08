// Prints how many calls to Google each request makes, against an in-memory
// Sheet of realistic size, with the script cache empty ("cold") or full ("warm").
//   npm run profile            cold cache
//   npm run profile -- warm    warm cache
const { build, realisticSeed } = require("../tests/helpers/fakeSheets");
const world = build({ seed: realisticSeed });
const T = "tok";
const routes = [
  ["events.list", {}], ["festival.get", {}], ["blocks.list", {}], ["stats.public", {}], ["announcements.list", {}],
  ["events.flat.list", { eventId: "EVT-3" }], ["residents.lookup", { mobile: "9876543210" }],
  ["events.rsvp (write)", { action: "events.rsvp", eventId: "EVT-1", response: "YES" }],
  ["events.flat.set (new)", { action: "events.flat.set", eventId: "EVT-3", block: "A", flatNumber: "999", participating: "true", kids: 0 }],
  ["events.flat.set (update)", { action: "events.flat.set", eventId: "EVT-3", block: "A", flatNumber: "103", participating: "true", kids: 0 }],
  ["auth.check", { idToken: T }], ["volunteer.dashboard", { idToken: T }],
  ["volunteer.transactions", { idToken: T }], ["volunteer.events.registrations.all", { idToken: T }],
  ["volunteer.events.registrations.pending", { idToken: T }], ["volunteer.system.health", { idToken: T }],
];
const MODE = process.argv[2] || "cold";
for (const [label, p] of routes) {
  const params = { action: p.action || label.split(" ")[0], ...p };
  if (MODE === "warm") world.measure(params);
  const m = world.measure(params, { warm: MODE === "warm" });
  const c = m.counts;
  console.log(label.padEnd(36), (m.reply.ok ? "ok " : "ERR"), String(m.calls).padStart(3), "calls", `open${c.openById} sheet${c.getSheetByName} read${c.read} write${c.write} app${c.append} fetch${c.fetch} cache${c.cache} lock${c.lock} meta${c.meta}`, `cells ${m.cellsRead}`, `~${(m.estMs/1000).toFixed(1)}s`, m.reply.ok ? "" : m.reply.error);
}
