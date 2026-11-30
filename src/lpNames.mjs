import { key, productKey } from "./catalog.mjs";

export const lpModulesUrl = "https://www.lpcomputacion.com/#/modulos";

const moduleName = /^m[oó]dulos?\s+\S/i;
const storageKey = "lp-listas-nombres-publicados-v1";

export function referenceNames(text) {
  const names = text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => moduleName.test(line) && line.length <= 180);

  return [...new Set(names)];
}

export function loadReference(uid) {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey + ":" + uid));

    if (Array.isArray(stored?.names)) {
      return {
        names: stored.names,
        decisions: stored.decisions ?? {},
      };
    }
  } catch {
    // El catálogo puede abrirse aunque el navegador bloquee el almacenamiento.
  }

  return { names: [], decisions: {} };
}

export function saveReference(reference, uid) {
  localStorage.setItem(storageKey + ":" + uid, JSON.stringify(reference));
}

function identity(name) {
  return key(name)
    .replace(/^modulos?\s+/, "")
    .replace(/\bmoto\b/g, "motorola")
    .replace(/\b(motorola|samsung|xiaomi)\s+\1\b/g, "$1")
    .replace(/\b([a-z])\s+(?=\d)/g, "$1");
}

export function compareNames(costs, reference) {
  const index = new Map();
  const names = new Set(reference.names);

  for (const name of names) {
    const id = identity(name);

    if (!index.has(id)) index.set(id, []);
    index.get(id).push(name);
  }

  const matches = new Map();

  for (const { name } of costs) {
    if (matches.has(name)) continue;

    const candidates = index.get(identity(name)) ?? [];
    const decision = reference.decisions[name];
    let canonical = name;
    let status = "unmatched";

    if (decision === "") {
      status = "kept";
    } else if (names.has(decision)) {
      canonical = decision;
      status = "matched";
    } else if (candidates.includes(name)) {
      status = "matched";
    } else if (candidates.length === 1) {
      canonical = candidates[0];
      status = "matched";
    } else if (candidates.length > 1) {
      status = "review";
    }

    matches.set(name, { name, canonical, candidates, status });
  }

  return [...matches.values()];
}

export function comparisonCandidates(entry, names) {
  if (entry.candidates.length) return entry.candidates;

  const original = productKey(entry.name).replace(/^modulo /, "").split(" ");
  const brand = original[0] === "moto" ? "motorola" : original[0];
  const modelNumbers = original.filter(token => /^\d/.test(token));

  if (!modelNumbers.length) return [];

  return names.filter(name => {
    const candidate = productKey(name).replace(/^modulo /, "").split(" ");
    const candidateNumbers = candidate.filter(token => /^\d/.test(token));

    return candidate[0] === brand && candidateNumbers.join() === modelNumbers.join();
  }).slice(0, 12);
}