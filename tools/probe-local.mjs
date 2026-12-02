// Derselbe Erreichbarkeitstest wie die Edge Function, aber vom eigenen PC aus.
// Aufruf: node tools/probe-local.mjs
import { probeAll } from "./probe.mjs";

const results = await probeAll();
console.log(JSON.stringify({ ranAt: new Date().toISOString(), from: "local", results }, null, 2));
