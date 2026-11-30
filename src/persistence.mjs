import { normalizeCosts } from "./catalog.mjs";

const firebaseKey = "lp-listas-firebase";
const localKey = "lp-listas-catalog-v1";

export function loadFirebaseSettings() {
  try {
    return JSON.parse(localStorage.getItem(firebaseKey)) || null;
  } catch {
    return null;
  }
}

export function saveFirebaseSettings(raw) {
  if (!raw.trim()) {
    localStorage.removeItem(firebaseKey);
    return;
  }

  const { apiKey, projectId, appId, authDomain } = JSON.parse(raw);
  const fields = [apiKey, projectId, appId, authDomain];

  if (!fields.every(item => typeof item === "string" && item.trim())) {
    throw new Error(
      "Pegá el objeto JSON con apiKey, projectId, appId y authDomain del nuevo proyecto."
    );
  }

  localStorage.setItem(
    firebaseKey,
    JSON.stringify({ apiKey, projectId, appId, authDomain })
  );
}

export function localCatalog(fallback) {
  try {
    const stored = JSON.parse(localStorage.getItem(localKey));
    return stored ? { ...stored, costs: normalizeCosts(stored.costs) } : fallback;
  } catch {
    return fallback;
  }
}

export function writeLocal(catalog) {
  localStorage.setItem(localKey, JSON.stringify(catalog));
}

export async function connectFirebase(config) {
  const [{ initializeApp }, authModule, fs] = await Promise.all([
    import("firebase/app"),
    import("firebase/auth"),
    import("firebase/firestore"),
  ]);

  const app = initializeApp(config);
  const auth = authModule.getAuth(app);
  const db = fs.getFirestore(app);

  const head = uid => fs.doc(db, "lpListas", uid);
  const chunk = (uid, id) => fs.doc(db, "lpListas", uid, "costos", id);

  return {
    subscribe: callback => authModule.onAuthStateChanged(auth, callback),
    login: (email, password) =>
      authModule.signInWithEmailAndPassword(auth, email, password),
    logout: () => authModule.signOut(auth),

    async load(uid) {
      const snapshot = await fs.getDocFromServer(head(uid));
      if (!snapshot.exists()) return null;

      const data = snapshot.data();
      const chunks = await Promise.all(
        (data.chunks || []).map(id => fs.getDocFromServer(chunk(uid, id)))
      );

      if (chunks.some(doc => !doc.exists())) {
        throw new Error("El catálogo cambió mientras se cargaba. Volvé a cargarlo.");
      }

      return {
        ...data,
        costs: normalizeCosts(chunks.flatMap(doc => doc.data().rows)),
      };
    },

    async save(uid, catalog, revision, changes) {
      const { costs, suppliers } = catalog;
      const updatedAt = new Date().toISOString();
      const token = crypto.randomUUID();
      const encoder = new TextEncoder();
      const chunks = [];

      if (changes) {
        let size = 0;
        let rows = [];

        for (const row of costs) {
          const bytes = encoder.encode(JSON.stringify(row)).length + 300;

          if (size + bytes > 350_000 && rows.length) {
            chunks.push(rows);
            rows = [];
            size = 0;
          }

          rows.push(row);
          size += bytes;
        }

        if (rows.length) chunks.push(rows);
      }

      if (chunks.length > 100) {
        throw new Error("La base es demasiado grande para guardarla de una vez.");
      }

      return fs.runTransaction(db, async transaction => {
        const current = (await transaction.get(head(uid))).data();

        if ((current?.revision ?? null) !== (revision ?? null)) {
          throw new Error(
            "Alguien guardó cambios antes. Recargá el catálogo e intentá de nuevo."
          );
        }

        const ids = changes
          ? chunks.map((_, index) => token + "_" + index)
          : current?.chunks || [];

        if (changes) {
          chunks.forEach((rows, index) => {
            transaction.set(chunk(uid, ids[index]), { rows });
          });

          for (const id of current?.chunks || []) {
            transaction.delete(chunk(uid, id));
          }
        }

        transaction.set(head(uid), {
          chunks: ids,
          suppliers,
          revision: token,
          updatedAt,
        });

        return { costs, suppliers, revision: token, updatedAt };
      });
    },
  };
}