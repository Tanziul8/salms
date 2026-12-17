// AI provider wrapper (SRS 7.1). To use another AI service, add a provider here and set AI_PROVIDER.
// The API key stays on the server; it never reaches the browser.
const config = require("../../config");

class AIUnavailable extends Error {
  constructor(reason = "ai_unavailable") {
    super(reason);
    this.reason = reason;
  }
}

/** Parse the model's reply as a JSON object (tolerates ```json fences). */
function parseJson(text) {
  const cleaned = String(text).trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  const data = JSON.parse(cleaned);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("expected an object");
  return data;
}

class DisabledProvider {
  name = "none";
  async generateJson() {
    throw new AIUnavailable("ai_not_configured");
  }
}

class GeminiProvider {
  name = "gemini";
  constructor(apiKey, model, timeoutSeconds) {
    Object.assign(this, { apiKey, model, timeoutSeconds });
  }

  async generateJson(system, prompt) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent`;
    const body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.3, responseMimeType: "application/json", maxOutputTokens: 1200 },
    };
    let r;
    try {
      r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": this.apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutSeconds * 1000),
      });
    } catch {
      throw new AIUnavailable("ai_network_error");
    }
    if (r.status === 429) throw new AIUnavailable("rate_limited");
    if (r.status >= 400) throw new AIUnavailable(`ai_http_${r.status}`);
    try {
      const data = await r.json();
      return parseJson(data.candidates[0].content.parts[0].text);
    } catch {
      throw new AIUnavailable("ai_bad_response");
    }
  }
}

// Tests can replace the provider with a fake one.
let override = null;
const setProviderForTests = (p) => { override = p; };

function getProvider() {
  if (override) return override;
  if (config.AI_PROVIDER === "gemini" && config.GEMINI_API_KEY) return new GeminiProvider(config.GEMINI_API_KEY, config.GEMINI_MODEL, config.AI_TIMEOUT_SECONDS);
  return new DisabledProvider();
}

module.exports = { AIUnavailable, DisabledProvider, GeminiProvider, getProvider, setProviderForTests, parseJson };
