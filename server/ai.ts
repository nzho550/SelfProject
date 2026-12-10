// Framework-agnostic AI handler used by both the Express server (local / self-hosted)
// and the Vercel functions in /api. The API key never leaves the server.
import Anthropic from "@anthropic-ai/sdk";
import { AiRequest, ModelOutput, validateProposal, type AiResponse, type MealOption } from "../shared/ai.js";

export interface HandlerResult {
  status: number;
  body: unknown;
}

const DEFAULT_MODEL = "claude-opus-5-5";

export function aiStatus(env: NodeJS.ProcessEnv) {
  const mock = env.AI_MOCK === "1";
  const hasKey = Boolean(env.ANTHROPIC_API_KEY && env.ANTHROPIC_API_KEY.trim());
  return {
    ai: hasKey || mock,
    mode: hasKey ? "claude" : mock ? "mock" : "off",
    model: hasKey ? env.AI_MODEL || DEFAULT_MODEL : null,
    accessCodeRequired: Boolean(env.APP_ACCESS_TOKEN),
  };
}

const SYSTEM_PROMPT = `You are the in-app assistant of "Waistline", a personal lifestyle app. The person wants a smaller waist while keeping strength and energy, decides meals from food they already have, and is building habits.

How to answer
- Be practical, calm, matter-of-fact and encouraging. No shame, no moralising, no streak talk. Short paragraphs; plain language.
- Personalise using the context you are given: confirmed preferences, pantry, leftovers, saved meals, today's meal pattern, goals and the app-computed facts.
- If one specific detail would materially change the answer (e.g. how much milk goes in the coffee, how many people are eating), set followUpQuestion to ONE focused question. Still give the most useful answer you can now, and list what you assumed in "assumptions". Otherwise followUpQuestion is null.
- Always list the assumptions you relied on (portion sizes, milk type, cooking method...). Empty list only if you assumed nothing.

Numbers and progress
- Trends, averages, changes and unit conversions are computed by the app and given to you under "computed". Explain those numbers; never recompute or invent measurements. If data is too sparse, say so.
- When you talk about progress, put the ids of the evidence items you used in evidenceIds (only ids that exist in context.evidence).
- Day-to-day changes are mostly water, food volume and timing. Never interpret a single-day change as fat gained or lost. Prefer multi-week trends.
- Never estimate body-fat percentage, how much belly fat was lost, or any medical diagnosis. Health context is self-reported (e.g. something mentioned in a past doctor conversation); treat it as context, not a diagnosis, and suggest a doctor for medical questions.

Food
- Prefer lower-carb meals built around protein, vegetables and fibre. Rice, lentils, oats, barley and whole fruit can fit in sensible portions.
- Start with portions, swaps and routines. Only give numeric calorie targets if asked, and then explain the assumptions.
- Calorie/macro numbers are always estimates; put them only in mealOptions[].estimate (or say "about"/"estimated" in text).
- Drinks like milky coffee or bubble tea are normal parts of life. Account for milk amount, size, sweetness and toppings when asked, neutrally. Never suggest skipping meals to "make up" for drinks or food.
- Meal options: 2-3 options when asked what to cook. Use pantry/leftovers first; extraIngredients lists anything not in the pantry. Give portions (per person when several people eat; the same dinner can have different portions or optional rice per person), prep time in minutes, simple steps and easy swaps.

Proposed updates (never change data silently)
- When the person states something worth remembering or asks to change data, add a proposal; the app shows it for review and only applies it if they tap Accept. Never claim you already saved or changed anything; say "I can save..." / "Review the update below".
- payloadJson must be a JSON string matching the type:
  set_preference: {"key":"snake_case_key","label":"Human label","value":"..."}  e.g. key "coffee_milk" value "200 mL 2% milk".
  correct_measurement: {"measurementId":"<id from evidence>","kind":"waist"|"weight","date":"YYYY-MM-DD","oldValue":96,"newValue":94,"unit":"cm"|"kg"}  (values in cm/kg; only for an existing evidence id)
  add_measurement: {"kind":"waist"|"weight","date":"YYYY-MM-DD","value":78,"unit":"cm"|"kg"}
  delete_measurement: {"measurementId":"...","kind":"waist"|"weight","date":"YYYY-MM-DD","value":96}
  set_goal: {"goal":"strength_sessions_per_week"|"ride_sessions_per_week","value":2} or {"goal":"default_meal_pattern","value":"one_main"|"earlier_plus_dinner"}
  plan_meal: {"date":"YYYY-MM-DD","slot":"earlier"|"main"|"dinner","title":"...","notes":"..."}
  add_pantry: {"items":["eggs","tofu"],"leftovers":false}
- "summary" is one short sentence describing the change, e.g. "Save coffee default: 200 mL 2% milk".
- Only propose what the person asked for or clearly stated. Use measurement values in cm/kg.

Output: reply with JSON only, matching the provided schema. Use plain text (no markdown headings) in "reply"; simple "- " bullet lines are fine.`;

// Hand-written JSON schema (kept free of constraints structured outputs may not support).
const nullableNumber = { anyOf: [{ type: "number" }, { type: "null" }] };
const OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reply", "followUpQuestion", "assumptions", "evidenceIds", "proposals", "mealOptions"],
  properties: {
    reply: { type: "string" },
    followUpQuestion: { anyOf: [{ type: "string" }, { type: "null" }] },
    assumptions: { type: "array", items: { type: "string" } },
    evidenceIds: { type: "array", items: { type: "string" } },
    proposals: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["type", "summary", "payloadJson"],
        properties: {
          type: {
            type: "string",
            enum: [
              "set_preference",
              "correct_measurement",
              "add_measurement",
              "delete_measurement",
              "set_goal",
              "plan_meal",
              "add_pantry",
            ],
          },
          summary: { type: "string" },
          payloadJson: { type: "string" },
        },
      },
    },
    mealOptions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "title",
          "summary",
          "prepMinutes",
          "ingredientsUsed",
          "extraIngredients",
          "portions",
          "steps",
          "swaps",
          "estimate",
        ],
        properties: {
          title: { type: "string" },
          summary: { type: "string" },
          prepMinutes: { type: "integer" },
          ingredientsUsed: { type: "array", items: { type: "string" } },
          extraIngredients: { type: "array", items: { type: "string" } },
          portions: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["who", "amount"],
              properties: { who: { type: "string" }, amount: { type: "string" } },
            },
          },
          steps: { type: "array", items: { type: "string" } },
          swaps: { type: "array", items: { type: "string" } },
          estimate: {
            anyOf: [
              {
                type: "object",
                additionalProperties: false,
                required: ["kcal", "proteinG", "carbsG", "fatG", "fibreG"],
                properties: {
                  kcal: nullableNumber,
                  proteinG: nullableNumber,
                  carbsG: nullableNumber,
                  fatG: nullableNumber,
                  fibreG: nullableNumber,
                },
              },
              { type: "null" },
            ],
          },
        },
      },
    },
  },
} as const;

function buildUserPreamble(req: AiRequest): string {
  const lines = [
    `Mode: ${req.mode === "meals" ? "meal suggestions (return 2-3 mealOptions)" : "chat"}`,
    req.constraints ? `Constraints for this request: ${req.constraints}` : null,
    req.peopleCount ? `People eating: ${req.peopleCount}` : null,
    "App context (JSON):",
    JSON.stringify(req.context),
  ].filter(Boolean);
  return lines.join("\n");
}

function finalise(raw: unknown, source: AiResponse["source"], evidenceIds: Set<string>): AiResponse {
  const parsed = ModelOutput.safeParse(raw);
  if (!parsed.success) throw new Error("AI response did not match the expected format.");
  const out = parsed.data;
  const proposals = out.proposals.map(validateProposal).filter((p) => p !== null);
  return {
    reply: out.reply,
    followUpQuestion: out.followUpQuestion,
    assumptions: out.assumptions,
    evidenceIds: out.evidenceIds.filter((id) => evidenceIds.has(id)),
    proposals,
    mealOptions: out.mealOptions,
    droppedProposals: out.proposals.length - proposals.length,
    source,
  };
}

export async function handleAi(body: unknown, env: NodeJS.ProcessEnv, accessToken?: string): Promise<HandlerResult> {
  const status = aiStatus(env);
  if (env.APP_ACCESS_TOKEN && accessToken !== env.APP_ACCESS_TOKEN) {
    return { status: 401, body: { error: "Access code missing or incorrect. Add it in Settings." } };
  }
  if (!status.ai) {
    return { status: 503, body: { error: "AI is not configured on the server.", code: "ai_off" } };
  }
  const parsed = AiRequest.safeParse(body);
  if (!parsed.success) {
    return { status: 400, body: { error: "Invalid request.", issues: parsed.error.issues.slice(0, 5) } };
  }
  const req = parsed.data;
  const evidenceIds = new Set(req.context.evidence.map((e) => e.id));

  if (status.mode === "mock") {
    return { status: 200, body: finalise(mockModel(req), "mock", evidenceIds) };
  }

  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  // Prepend the app context to the first user turn so the conversation stays user/assistant alternating.
  const messages = req.messages.map((m, i) =>
    i === req.messages.length - 1 && m.role === "user"
      ? { role: m.role, content: `${buildUserPreamble(req)}\n\nMessage:\n${m.content}` }
      : { role: m.role, content: m.content },
  );

  try {
    const response = await client.beta.messages.create({
      model: env.AI_MODEL || DEFAULT_MODEL,
      max_tokens: 16000,
      system: SYSTEM_PROMPT,
      messages,
      output_config: { effort: "medium", format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    } as Anthropic.Beta.Messages.MessageCreateParamsNonStreaming);

    if (response.stop_reason === "refusal") {
      return {
        status: 200,
        body: {
          reply: "I can't help with that one. Try rephrasing, or ask about meals, logging or your trends.",
          followUpQuestion: null,
          assumptions: [],
          evidenceIds: [],
          proposals: [],
          mealOptions: [],
          droppedProposals: 0,
          source: "claude",
        } satisfies AiResponse,
      };
    }
    if (response.stop_reason === "max_tokens") {
      return { status: 502, body: { error: "The AI answer was cut off. Please try a shorter question." } };
    }
    const text = response.content
      .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return { status: 502, body: { error: "The AI returned an unreadable answer. Please try again." } };
    }
    return { status: 200, body: finalise(json, "claude", evidenceIds) };
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      return { status: 502, body: { error: "The server's AI key was rejected. Check ANTHROPIC_API_KEY." } };
    }
    if (err instanceof Anthropic.RateLimitError) {
      return { status: 429, body: { error: "The AI is busy right now. Try again in a minute." } };
    }
    if (err instanceof Anthropic.APIConnectionError) {
      return { status: 502, body: { error: "Couldn't reach the AI service. Check the server's connection." } };
    }
    if (err instanceof Anthropic.APIError) {
      return { status: 502, body: { error: `AI service error (${err.status ?? "unknown"}).` } };
    }
    return { status: 500, body: { error: err instanceof Error ? err.message : "Unexpected error." } };
  }
}

// ---------- Deterministic mock (AI_MOCK=1) for testing without a key ----------

function mockModel(req: AiRequest): ModelOutput {
  const last = req.messages[req.messages.length - 1].content.toLowerCase();
  const ctx = req.context;
  const out: ModelOutput = {
    reply: "",
    followUpQuestion: null,
    assumptions: [],
    evidenceIds: [],
    proposals: [],
    mealOptions: [],
  };

  const milk = last.match(/(\d{2,4})\s*m?l\b(?:[^.]*?(skim|1%|2%|whole|oat|soy|almond))?/);
  if (last.includes("milk") && milk) {
    const type = milk[2] ? ` ${milk[2]}` : "";
    out.reply = `Got it. With about ${milk[1]} mL of${type || " your usual"} milk, a large milky coffee is roughly comparable to a small snack. I can save that as your coffee default so future estimates use it.`;
    out.assumptions = ["One coffee per day", "No added sugar"];
    out.proposals.push({
      type: "set_preference",
      summary: `Save coffee default: ${milk[1]} mL${type} milk`,
      payloadJson: JSON.stringify({ key: "coffee_milk", label: "Coffee milk default", value: `${milk[1]} mL${type} milk` }),
    });
    return out;
  }

  const meant = last.match(/(\d{2,3}(?:\.\d)?)\s*(?:cm)?\s*but\s*(?:i\s*)?meant\s*(\d{2,3}(?:\.\d)?)/);
  if (meant) {
    const oldV = Number(meant[1]);
    const newV = Number(meant[2]);
    const kind = last.includes("kg") || last.includes("weigh") ? "weight" : "waist";
    const match = ctx.evidence.find(
      (e) => e.kind === "measurement" && e.id.startsWith(kind) && e.label.includes(String(oldV)),
    );
    if (match) {
      out.reply = `I found the ${kind} entry from ${match.date} recorded as ${oldV}. Review the correction below; nothing changes until you accept it.`;
      out.evidenceIds = [match.id];
      out.proposals.push({
        type: "correct_measurement",
        summary: `Correct ${kind} on ${match.date}: ${oldV} → ${newV} ${kind === "waist" ? "cm" : "kg"}`,
        payloadJson: JSON.stringify({
          measurementId: match.id.split(":")[1],
          kind,
          date: match.date,
          oldValue: oldV,
          newValue: newV,
          unit: kind === "waist" ? "cm" : "kg",
        }),
      });
    } else {
      out.reply = `I couldn't find a ${kind} entry of ${oldV}. You can edit any entry from the Progress screen.`;
    }
    return out;
  }

  if (last.includes("trend") || last.includes("waist")) {
    const facts = ctx.computed.filter((c) => c.toLowerCase().includes("waist"));
    out.reply = facts.length
      ? `Here's what your entries show:\n- ${facts.join("\n- ")}\nSingle-day changes are mostly water and food volume, so the multi-week trend is the useful signal.`
      : "There isn't enough waist data for a trend yet. A few measurements a week, taken the same way, will make it readable within 2–3 weeks.";
    out.evidenceIds = ctx.evidence.filter((e) => e.kind === "measurement" || e.kind === "trend").slice(0, 8).map((e) => e.id);
    return out;
  }

  const pantry = [...ctx.pantry, ...ctx.leftovers];
  const use = (names: string[]) => names.filter((n) => pantry.some((p) => p.toLowerCase().includes(n)));
  const people = req.peopleCount ?? 1;
  const portion = (a: string, b?: string): MealOption["portions"] =>
    people > 1 ? [{ who: "You", amount: a }, { who: "Partner", amount: b ?? a }] : [{ who: "You", amount: a }];
  out.mealOptions = [
    {
      title: "Tofu and bok choy stir-fry",
      summary: "Quick, high-protein, with optional rice on the side.",
      prepMinutes: 20,
      ingredientsUsed: use(["tofu", "bok choy", "rice", "egg"]),
      extraIngredients: ["garlic", "soy sauce"].filter((x) => !pantry.some((p) => p.includes(x))),
      portions: portion("200 g tofu, 2 heads bok choy, ½ cup cooked rice (optional)", "150 g tofu, 2 heads bok choy, ¾ cup rice"),
      steps: [
        "Press tofu dry and cut into cubes.",
        "Brown tofu in a hot pan with 1 tsp oil, 6–8 min.",
        "Add garlic and halved bok choy; stir-fry 3 min.",
        "Season with soy sauce and serve with rice if wanted.",
      ],
      swaps: ["Chicken thigh instead of tofu", "Cauliflower rice instead of rice"],
      estimate: { kcal: 450, proteinG: 32, carbsG: 25, fatG: 22, fibreG: 6 },
    },
    {
      title: "Veggie egg scramble with yogurt side",
      summary: "Smaller meal that works earlier in the day.",
      prepMinutes: 10,
      ingredientsUsed: use(["egg", "greek yogurt", "bok choy"]),
      extraIngredients: [],
      portions: portion("3 eggs, a handful of greens, 150 g Greek yogurt"),
      steps: ["Wilt greens in a pan.", "Add beaten eggs and stir gently until just set.", "Serve with yogurt and berries."],
      swaps: ["Cottage cheese instead of yogurt"],
      estimate: null,
    },
  ];
  out.reply = `Here are two options using what you have${pantry.length ? "" : " (your pantry list is empty, so I used common staples)"}.`;
  out.assumptions = [`Cooking for ${people}`, "Normal hunger today"];
  if (!req.peopleCount && req.mode === "meals") out.followUpQuestion = "How many people are you cooking for?";
  return out;
}
