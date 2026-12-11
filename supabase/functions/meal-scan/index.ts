// ============================================================
// ARISE · Edge Function "meal-scan"
// Foto einer Mahlzeit → Claude Haiku 5.5 schätzt Lebensmittel, Gramm, kcal und Makros.
// Der API-Schlüssel liegt nur hier als Secret ANTHROPIC_API_KEY (nie in der App).
// Nur angemeldete Spieler; Tageslimit über public.meal_scan_take().
// ============================================================
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2";

const DAILY_LIMIT = 15;
// öffentlicher (publishable) Schlüssel der App – nur als Rückfall, falls SUPABASE_ANON_KEY fehlt
const PUBLISHABLE_KEY = "sb_publishable_USZg0jiCPQRbXQY1OkgDEQ_H3z2Tbys";
const MAX_IMAGE_BYTES = 3_000_000; // Base64-Länge; die App schickt ~150–400 KB

const CORS = {
  // Nur die echte App darf die Funktion aus dem Browser aufrufen (statt "*")
  "Access-Control-Allow-Origin": "https://halvasascha-ascend.github.io",
  "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const SYSTEM = `Du bist der Ernährungs-Scanner der Fitness-App ARISE.
Du bekommst ein Foto einer Mahlzeit, eines Getränks oder eines verpackten Lebensmittels.
Erkenne jedes sichtbare Lebensmittel einzeln und schätze die Portion auf dem Foto realistisch:
- name: kurzer deutscher Name (z. B. "Hähnchenbrust, gebraten", "Reis, gekocht", "Brokkoli")
- grams: geschätzte Menge in Gramm (Getränke: ml ≈ g)
- kcal, protein, carbs, fat: Werte für GENAU diese Menge (nicht pro 100 g)
- confidence: "hoch", "mittel" oder "niedrig"
Nutze Teller-, Besteck- und Verpackungsgrößen als Maßstab. Öl, Butter und Soßen, die man sieht, als eigene Position aufführen.
Ist eine Nährwerttabelle lesbar, nutze ihre Werte.
Ist kein Essen zu erkennen oder das Foto zu unscharf: ok = false, items leer und in message kurz den Grund nennen.
message: ein kurzer deutscher Satz zur Mahlzeit (z. B. "Proteinreiche Mahlzeit – gut für dein Ziel.").`;

const SCHEMA = {
  type: "object",
  properties: {
    ok: { type: "boolean" },
    message: { type: "string" },
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          grams: { type: "number" },
          kcal: { type: "number" },
          protein: { type: "number" },
          carbs: { type: "number" },
          fat: { type: "number" },
          confidence: { type: "string", enum: ["hoch", "mittel", "niedrig"] },
        },
        required: ["name", "grams", "kcal", "protein", "carbs", "fat", "confidence"],
        additionalProperties: false,
      },
    },
  },
  required: ["ok", "message", "items"],
  additionalProperties: false,
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Nur POST" }, 405);

  // 1. Spieler prüfen (Login aus der App)
  const auth = req.headers.get("Authorization") ?? "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY") || PUBLISHABLE_KEY, {
    global: { headers: { Authorization: auth } },
  });
  const { data: u } = await sb.auth.getUser();
  if (!u?.user) return json({ error: "Bitte zuerst anmelden." }, 401);

  // 2. Foto prüfen
  let body: { image?: string; mediaType?: string };
  try { body = await req.json(); } catch { return json({ error: "Ungültige Anfrage." }, 400); }
  const image = (body.image ?? "").replace(/^data:[^,]+,/, "");
  const mediaType = body.mediaType === "image/png" ? "image/png" : body.mediaType === "image/webp" ? "image/webp" : "image/jpeg";
  if (!image || image.length > MAX_IMAGE_BYTES || !/^[A-Za-z0-9+/=]+$/.test(image)) {
    return json({ error: "Das Foto ist zu groß oder beschädigt." }, 400);
  }

  if (!Deno.env.get("ANTHROPIC_API_KEY")) return json({ error: "Die KI ist noch nicht eingerichtet (API-Schlüssel fehlt)." }, 503);

  // 3. Tageslimit
  const lim = await sb.rpc("meal_scan_take", { p_limit: DAILY_LIMIT });
  if (lim.error) return json({ error: "Limit konnte nicht geprüft werden." }, 500);
  if (!lim.data?.ok) return json({ error: `Tageslimit erreicht (${DAILY_LIMIT} Fotos). Morgen geht's weiter.`, limit: true }, 429);

  // 4. KI-Auswertung
  const client = new Anthropic();
  try {
    const response = await client.messages.create({
      model: "claude-haiku-5-5",
      max_tokens: 4000,
      system: SYSTEM,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: mediaType, data: image } },
          { type: "text", text: "Analysiere diese Mahlzeit." },
        ],
      }],
    } as Anthropic.MessageCreateParamsNonStreaming);

    if (response.stop_reason === "refusal") return json({ error: "Dieses Foto kann nicht ausgewertet werden." }, 422);
    if (response.stop_reason === "max_tokens") return json({ error: "Zu viele Lebensmittel auf einmal – bitte enger fotografieren." }, 422);
    const text = response.content.find((b) => b.type === "text");
    if (!text || text.type !== "text") return json({ error: "Keine Antwort von der KI." }, 502);
    const result = JSON.parse(text.text);
    return json({ ...result, used: lim.data.used, limit: lim.data.limit });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: "Die KI ist gerade ausgelastet – bitte gleich nochmal." }, 429);
    if (e instanceof Anthropic.AuthenticationError) return json({ error: "Der API-Schlüssel der KI ist ungültig." }, 503);
    if (e instanceof Anthropic.APIError) return json({ error: "Die KI ist gerade nicht erreichbar." }, 502);
    return json({ error: "Auswertung fehlgeschlagen." }, 500);
  }
});
