/* Bayzon shared rates. Netlify runs this file; nobody opens it as a page.
   GET returns the rates to anyone with the link. Saving needs ADMIN_PIN,
   which is set in Netlify's environment variables and never sent to visitors. */
import { getStore } from "@netlify/blobs";

const FIELDS = ["cnyToTzs", "usdToTzs", "airUsdPerKg", "seaElectrical", "seaNonElectrical", "woodenCasingTzs", "vatPercent"];
const MAX_WRONG = 10;                 // wrong PINs before a pause
const PAUSE_MS = 15 * 60 * 1000;

const reply = (body, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

export default async (req) => {
  try {
    const store = getStore({ name: "bayzon", consistency: "strong" });
    if (req.method === "GET") return reply({ rates: (await store.get("rates", { type: "json" })) ?? null });
    if (req.method !== "POST" && req.method !== "PUT") return reply({ error: "Not allowed." }, 405);

    const pin = Netlify.env.get("ADMIN_PIN");
    if (!/^\d{4,8}$/.test(pin ?? "")) return reply({ error: "Set ADMIN_PIN (4 to 8 digits) in Netlify, then deploy again." }, 503);

    const lock = (await store.get("lock", { type: "json" })) ?? { wrong: 0, until: 0 };
    if (Date.now() < lock.until) return reply({ error: "Too many wrong PINs. Try again in 15 minutes." }, 429);
    if (req.headers.get("x-admin-pin") !== pin) {
      const wrong = lock.wrong + 1;
      await store.setJSON("lock", wrong >= MAX_WRONG ? { wrong: 0, until: Date.now() + PAUSE_MS } : { wrong, until: 0 });
      return reply({ error: "That PIN is not correct." }, 401);
    }
    if (lock.wrong) await store.setJSON("lock", { wrong: 0, until: 0 });
    if (req.method === "POST") return reply({ ok: true }); // PIN check only

    const body = await req.json().catch(() => null);
    const bad = FIELDS.find((key) => !(Number.isFinite(body?.[key]) && body[key] > 0));
    if (bad) return reply({ error: "Every rate must be a number above 0." }, 400);
    const rates = Object.fromEntries(FIELDS.map((key) => [key, body[key]]));
    await store.setJSON("rates", rates);
    return reply({ rates });
  } catch (error) {
    console.error(error);
    return reply({ error: "The online rates could not be reached." }, 500);
  }
};
