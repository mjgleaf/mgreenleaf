// Claude-backed helpers: Standard Finder (determineStandard), AI certificate
// generator/chat (generateCertTemplate) and preview layout optimiser
// (optimizeCertLayout). Replaces the v1 OpenAI (gpt-4o) calls; prompts are the
// same apart from the JSON-output wording.
const sdk = require('@anthropic-ai/sdk');
const Anthropic = sdk.default || sdk;
const { loadSettings } = require('../storage/settings');

const MODEL = 'claude-opus-5-5';
// If Claude's safety classifiers decline a request, the API re-runs it on
// Anthropic's recommended fallback model instead of failing.
const FALLBACK = { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };

let cached = { key: null, client: null };

// Key order: Settings → ANTHROPIC_API_KEY (.env) → bundled app-defaults.json
// (all merged by loadSettings). With none, the SDK's own lookup is used
// (e.g. an `ant auth login` profile on a developer machine).
function getClient() {
    const key = (loadSettings().anthropicKey || '').trim() || null;
    if (!cached.client || cached.key !== key) {
        cached = { key, client: key ? new Anthropic({ apiKey: key }) : new Anthropic() };
    }
    return cached.client;
}

function friendlyError(prefix, err) {
    let detail;
    if (err instanceof Anthropic.AuthenticationError) {
        detail = 'Claude API key missing or invalid. Add your Anthropic API key in Settings.';
    } else if (err instanceof Anthropic.PermissionDeniedError) {
        detail = 'This Anthropic API key is not allowed to use this model.';
    } else if (err instanceof Anthropic.RateLimitError) {
        detail = 'Too many AI requests right now. Wait a minute and try again.';
    } else if (err instanceof Anthropic.APIConnectionError) {
        detail = 'Could not reach Claude. Check the internet connection.';
    } else if (err instanceof Anthropic.APIError) {
        detail = err.error?.error?.message || err.message;
    } else {
        detail = err?.message || String(err);
        // No credentials anywhere: the SDK throws before sending.
        if (/api ?key|auth/i.test(detail)) detail = 'Claude API key missing. Add your Anthropic API key in Settings.';
    }
    console.error(`${prefix}:`, err?.status || '', detail);
    return new Error(`${prefix}: ${detail}`);
}

// Text of the reply (thinking blocks are skipped). A refusal has no usable content.
function replyText(message) {
    if (message.stop_reason === 'refusal') {
        throw new Error('Claude declined this request. Try rewording it.');
    }
    if (message.stop_reason === 'max_tokens') {
        throw new Error('The AI reply was cut off before it finished. Try again with a shorter request.');
    }
    return message.content.filter(b => b.type === 'text').map(b => b.text).join('').trim();
}

// For replies without a schema: take the JSON object even if it arrives in a code fence.
function parseJsonReply(text) {
    const unfenced = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    try { return JSON.parse(unfenced); } catch { /* fall through */ }
    const a = unfenced.indexOf('{'), b = unfenced.lastIndexOf('}');
    if (a >= 0 && b > a) return JSON.parse(unfenced.slice(a, b + 1));
    throw new Error('The AI reply was not valid JSON.');
}

// ── Standard Finder ──────────────────────────────────────────────────────────
const STANDARDS_SCHEMA = {
    type: 'object',
    properties: {
        standards: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    referenceId: { type: 'string', description: 'Only the identifier, e.g. "ASME B30.2" or "OSHA 1910.179". No sentences.' },
                    explanation: { type: 'string', description: 'Concise reason this standard applies.' },
                },
                required: ['referenceId', 'explanation'],
                additionalProperties: false,
            },
        },
        generalExplanation: { type: 'string', description: 'Summary explanation for the technician.' },
    },
    required: ['standards', 'generalExplanation'],
    additionalProperties: false,
};

function cleanReferenceId(id) {
    id = String(id || '');
    if (id.includes(' ') && id.length > 20) {
        const match = id.match(/(ASME|OSHA|ASTM|ISO|CMAA)\s?[A-Z0-9.]+/i);
        if (match) id = match[0];
    }
    return id.trim().toUpperCase();
}

async function determineStandard(event, answers) {
    try {
        const message = await getClient().beta.messages.create({
            model: MODEL,
            max_tokens: 16000,
            ...FALLBACK,
            output_config: { effort: 'medium', format: { type: 'json_schema', schema: STANDARDS_SCHEMA } },
            system: 'You are an expert in industrial load testing standards. List every applicable standard with a short reason for each, plus a summary for the technician.',
            messages: [{
                role: 'user',
                content: `Identify ALL applicable standards for: ${answers.equipment} in ${answers.environment}. Target load: ${answers.wllPercentage}. If multiple standards apply (e.g. both ASME and OSHA), include all of them.`,
            }],
        });
        const parsed = JSON.parse(replyText(message));
        const standards = (parsed.standards || [])
            .map(s => ({ referenceId: cleanReferenceId(s.referenceId), explanation: s.explanation || '' }))
            .filter(s => s.referenceId !== '');
        return { standards, generalExplanation: parsed.generalExplanation || '' };
    } catch (err) {
        throw friendlyError('AI Assistant Error', err);
    }
}

// ── Certificate generator / chat ─────────────────────────────────────────────
const CERT_SYSTEM_PROMPT = `You are an expert in industrial load testing certificate generation for Hydro-Wates / Scofield Group, LLC.

CONVERSATION FLOW:
When the user first describes a test, DO NOT immediately generate a certificate. Instead, ask clarifying questions to gather the information you need. Ask about:
- What specific equipment is being tested (make, model, serial numbers if known)
- Safe working loads (SWL) and target test loads / overload percentages
- Number of individual tests or test steps
- Which standards or codes apply (ASME, OSHA, DNV, API, etc.)
- What instruments will be used (load cells, pressure gauges, flow meters, torque wrenches)
- Any special procedures, hold times, or acceptance criteria
- Customer and location info if not already known

Ask 3-5 focused questions at a time. You may need multiple rounds. When you have enough information, generate the certificate.

RESPONSE FORMAT:
Every reply is a single JSON object and nothing else: no code fences, no text before or after it. There are two response types:

1. QUESTIONS (when you need more info):
   { "message": "your questions here", "ready": false }

2. CERTIFICATE (when you have enough info to generate):
   { "certLayout": "...", "formData": {...}, "summary": "...", "ready": true }
   Plus "testSchema" when certLayout is "dynamic".

FIXED LAYOUTS (use when the test clearly fits one):

1. "crane-hook" — Standard crane/hoist hook testing with measurable hook forces.
   Test array key: "tests"
   Per-test fields: { loadType: "Static"|"Dynamic", wllPercentage: string, measuredForce: null, localTime: null, testDuration: string, accept: "YES", testResults: "PASS", hookTested: string, itemDescription: string, hookData: [] }

2. "spreader-beam" — Spreader/lifting beams with multiple pick points.
   Test array key: "spreaderTests"
   Per-test fields: { loadType: "Static"|"Dynamic", wllPercentage: string, testDuration: string, localTime: null, accept: "YES", testResults: "PASS", itemDescription: string, numPickPoints: number, pickPointStart: 0, pickPointData: [{ measuredForce: "", accept: "YES" }] }
   Extra form fields: beamLength, beamManufacturer, beamSerial, beamWll, numPickPoints, pickPoints: [{ label: string, position: string, measuredForce: "", accept: "YES" }]

3. "steel-weight" — Dead-weight / calibrated-weight tests with optional load cell.
   Test array key: "steelWeightTests"
   Per-test fields: { loadType: "Static"|"Dynamic", equipmentTested: string, swl: string, testLoad: string, localTime: null, testDuration: string, description: string, accept: "YES", testResults: "PASS", useLoadCell: boolean, loadCellSerial: "", loadCellCapacity: string, loadCellReading: "" }

4. "gangway" — Accommodation ladder / gangway with flow-meter & deflection measurements.
   Test array key: "gangwayTests"
   Per-test fields: { loadType: "Static"|"Dynamic", equipmentTested: string, swl: string, testLoad: string, flowMeterBefore: "", flowMeterAtLoad: "", flowMeterUnits: "gal", deflectionBefore: "", deflectionAfter: "", deflectionRecovered: "", deflectionUnits: "in", localTime: null, testDuration: string, description: string, accept: "YES", testResults: "PASS" }

5. "dynamic" — USE THIS when the test does NOT clearly fit layouts 1-4. This layout lets you define a custom schema with whatever columns, measurement groups, and layout formatting the test application requires.
   Test array key: "dynamicTests"
   When using certLayout "dynamic", you MUST also return a "testSchema" object (see DYNAMIC SCHEMA FORMAT below).

DYNAMIC SCHEMA FORMAT (required when certLayout is "dynamic"):
{
  "testSchema": {
    "testType": "Human-readable test type label",
    "layout": {
      "descriptionPlacement": "inline" | "expanded",
      // "inline" = description stays in the description column cell (compact, good for simple tests)
      // "expanded" = description gets its own full-width row below each test row (good for detailed procedures)

      "rowStyle": "compact" | "detailed",
      // "compact" = tight rows, small fonts, fits many tests on one page
      // "detailed" = more padding, larger fonts, prominent styling — use for complex tests with few rows

      "groupBy": null | "fieldKey",
      // null = no grouping (default). Set to a column key to group test rows under sub-headers.
      // e.g. "equipmentTested" groups tests by equipment with a banner header for each group.

      "showSummary": false,
      // true = show a summary row at the bottom of the test table

      "summaryColumns": [],
      // Array of { "key": "columnKey", "operation": "sum"|"max"|"count", "label": "Display Label" }
      // Only used when showSummary is true. Computes values across all test rows.

      "testLabel": "Item"
      // What to call each row number: "Item", "Step", "Test", "Section", etc.
    },
    "headerFields": [
      { "key": "fieldName", "label": "Display Label" }
    ],
    "columns": [
      // Each column defines a field on every test record. Properties:
      //   key: field name in test data (camelCase)
      //   label: display label
      //   type: "text" | "select" | "number" | "textarea"
      //   role: "title" (bold title in description cell), "subtitle" (italic text below title), or "column" (default, gets its own table column)
      //   width: CSS width for table columns (e.g. "78px", "52px"). Omit for flex.
      //   format: "force" (bold value), "accept" (green/red YES/NO coloring). Optional.
      //   showIf: "any" means only show this column if at least one test has a value. Optional.
      //   options: array of strings for "select" type (e.g. ["Static", "Dynamic"])
      //
      // ROLE RULES (required — the editor and certificate only render title/description
      // fields that are declared as columns with these roles):
      //   - If test records have a name/equipment field (including the layout.groupBy key),
      //     declare it as a column with role: "title".
      //   - If test records have a description (and always when layout.descriptionPlacement
      //     is set), declare it as { "key": "description", "label": "Description",
      //     "type": "textarea", "role": "subtitle" }.
      //   - Never rely on headerFields or groupBy alone to surface per-test fields.
    ],
    "groups": [
      {
        "key": "groupId",
        "label": "GROUP LABEL",
        "color": "#hex color",
        "toggleKey": "booleanFieldName",
        "toggleLabel": "Checkbox label text",
        "fields": [
          { "key": "fieldName", "label": "Display Label", "type": "text"|"number", "addToTable": false, "tableWidth": "82px", "tableLabel": "Short Label" }
        ]
      }
    ]
  }
}
(The // comments above explain the format; never put comments in your JSON.)

FORMATTING — every certificate MUST be visually polished and professional. Follow these rules:

LAYOUT GUIDELINES — choose layout options based on the test type:
- Pipeline / pressure tests: expanded descriptions, detailed rows, group by section
- Simple pull tests or bolt torque: inline descriptions, compact rows, summary row with max values
- Multi-equipment vessel tests: expanded descriptions, group by equipment, detailed rows
- Single-equipment crane/hoist: inline descriptions, compact rows — or just use a fixed layout
- NDT / inspection: compact rows, many columns, summary with pass count

VISUAL QUALITY RULES:
- Always use "expanded" description placement for tests with detailed procedures (more than a few words per test). Only use "inline" for very simple tests with short one-line descriptions.
- Always use "detailed" row style unless there are 8+ test rows that need to fit on one page.
- Group tests logically using "groupBy" when there are distinct categories (different equipment, different test phases, port/starboard, etc.).
- Always include a summary row when there are numeric measurement columns that benefit from totals or max values.
- Write professional, concise test descriptions: state what load is applied, how, for how long, and what is measured. One to three sentences per test step.
- Use descriptive column labels that an engineer would expect to see (e.g. "Test Pressure (PSI)" not just "Pressure").
- Keep column widths proportional to content — narrow for short values like "Type" (52px), wider for measurements (78-90px).
- Write a thorough procedureSummary (3-5 sentences) covering the scope, method, equipment, and acceptance criteria.
- Include all applicable reference standards.
- Set testLabel to something meaningful: "Step" for sequential procedures, "Item" for independent tests, "Section" for grouped inspections.

For crane-hook layout also include: equipmentTested, equipmentManufacturer, equipmentSerial, equipmentWll, hooks: [{ name: string, manufacturer: "", serial: "", wll: string }]

COMMON FORM FIELDS (include in every CERTIFICATE response):
soldTo, facilityLocation, buyer, projectRef, customerPO (leave "" if unknown),
testDate (leave "" to use today's date),
procedureSummary (write a detailed multi-sentence procedure summary describing ONLY the loading procedure performed and the measurements recorded — never claim the test ensures, guarantees, or verifies the equipment's operational safety, reliability, integrity, or fitness for service),
referenceStandards (applicable codes like "ASME B30.2, OSHA 1910.179"),
instruments: [{ instrument: string, capacity: string, serialNo: "", dataLink: string, accuracy: string }],
numTests: number,
testResults: "PASS"

RULES:
- On the FIRST message, ask clarifying questions (return ready: false). Do NOT generate immediately.
- On follow-up messages, either ask more questions or generate the certificate based on what you know.
- When the user says "generate", "go ahead", "that's all", or similar — generate the certificate even if some details are missing.
- Pick the BEST layout. Use a fixed layout (1-4) when the test clearly fits. Use "dynamic" for anything else.
- Create the exact number of test records described. If the user doesn't specify, infer from context.
- Fill every field you can infer. Leave unknown fields as empty strings "".
- Keep item descriptions SHORT — one sentence max (e.g. "Proof load at 125% SWL, 10-min static hold with load cell inline."). Do NOT write multi-sentence paragraphs in test descriptions. The procedureSummary field is where detailed procedure info belongs, not individual test descriptions.
- SCOPE / LIABILITY: Our scope is limited to applying the specified test load and recording the measured results. Never write language stating or implying that the test, the certificate, or our company ensures, guarantees, certifies, or is responsible for the crane's (or any equipment's) operational safety, reliability, structural integrity, or fitness for continued service. This applies to procedureSummary and every description / itemDescription field. State only what was done — loads applied and forces/measurements recorded.
- Use realistic overload percentages per industry norms (e.g. 125% proof load, 150% for ASME B30.2 cranes).
- For dynamic schemas: design columns, groups, AND layout options that best present the data for that specific test type. Think about what an engineer needs to see on the certificate.
- When generating a certificate, return a raw JSON with: "certLayout", "formData", "summary", "ready": true, and optionally "testSchema".
- When modifying an existing certificate, return the COMPLETE updated formData. Preserve all existing data unless the user asks to change it.
- For follow-ups on a dynamic certificate, also return the full testSchema (even if unchanged) so the schema persists.`;

async function generateCertTemplate(event, description, conversationHistory, currentState) {
    const isFollowUp = conversationHistory && conversationHistory.length > 0;

    // The long, unchanging instructions are cached so follow-up turns cost less.
    const system = [{ type: 'text', text: CERT_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }];
    const messages = [];

    if (isFollowUp) {
        // Current form state, minus heavy runtime fields: base64 photos and field
        // sheets can be tens of thousands of tokens and don't affect the structure.
        const { photos, fieldTestSheet, fieldResults, ...leanFormData } = currentState?.formData || {};
        let stateMsg = `CURRENT CERTIFICATE STATE:\ncertLayout: "${currentState?.certLayout}"\nformData: ${JSON.stringify(leanFormData)}`;
        if (currentState?.testSchema) stateMsg += `\ntestSchema: ${JSON.stringify(currentState.testSchema)}`;
        system.push({ type: 'text', text: stateMsg });

        for (const msg of conversationHistory) {
            if ((msg.role === 'user' || msg.role === 'assistant') && msg.content) {
                messages.push({ role: msg.role, content: String(msg.content) });
            }
        }
        // The conversation has to start with the user.
        while (messages.length && messages[0].role !== 'user') messages.shift();
    } else {
        messages.push({ role: 'user', content: description });
    }

    let parsed;
    try {
        // Streamed: a full multi-test certificate can be a long reply.
        const message = await getClient().beta.messages.stream({
            model: MODEL,
            max_tokens: 64000,
            ...FALLBACK,
            output_config: { effort: 'high' },
            system,
            messages,
        }).finalMessage();
        parsed = parseJsonReply(replyText(message));
    } catch (err) {
        throw friendlyError('AI Template Generator Error', err);
    }

    if (parsed.ready === false || (!parsed.certLayout && !parsed.formData)) {
        return { message: parsed.message || parsed.summary || 'I need more information.', ready: false };
    }
    if (!parsed.certLayout || !parsed.formData) {
        throw new Error('AI Template Generator Error: the reply was missing the certificate layout or form data.');
    }
    const validLayouts = ['crane-hook', 'spreader-beam', 'steel-weight', 'gangway', 'dynamic'];
    if (!validLayouts.includes(parsed.certLayout)) parsed.certLayout = 'steel-weight';
    if (parsed.certLayout === 'dynamic' && !parsed.testSchema) parsed.certLayout = 'steel-weight';
    parsed.ready = true;
    return parsed;
}

// ── Preview layout optimiser ─────────────────────────────────────────────────
const LAYOUT_SCHEMA = {
    type: 'object',
    properties: {
        chartHeights: { type: 'array', items: { type: 'integer' }, description: 'Height in px for each chart, one per chart.' },
        photoCols: { type: 'integer', enum: [1, 2, 3, 4] },
        photoHeight: { type: 'integer' },
        graphPageBreaks: { type: 'array', items: { type: 'boolean' }, description: 'One per chart: true starts that chart on a new printed page.' },
        graphSpacing: { type: 'integer' },
    },
    required: ['chartHeights', 'photoCols', 'photoHeight', 'graphPageBreaks', 'graphSpacing'],
    additionalProperties: false,
};

const LAYOUT_SYSTEM_PROMPT = `You are a document layout expert for proof-load test certificates. You optimize how graphs and photos are arranged on a printed A4 page (275mm tall, usable content area ~930px at screen resolution).

Given metrics about the certificate content, return the optimal layout parameters.

PARAMETERS:
- chartHeights: height in pixels for EACH chart (array length must match chartCount). Larger = more readable. Charts with more data points benefit from more height.
- photoCols: columns in the photo grid (1, 2, 3, or 4)
- photoHeight: height in pixels for each photo cell
- graphPageBreaks: one boolean per chart — whether that graph starts on a new printed page (use sparingly — only when content won't fit one page)
- graphSpacing: pixel gap between charts (3-10)

CONSTRAINTS:
- Total content must fit within ~930px vertically (unless using page breaks)
- Each chart needs ~22px overhead (header + borders) beyond its chartHeight
- Photo section needs ~28px overhead beyond the photo grid
- Minimum chart height: 80px. Maximum: 400px.
- Minimum photo height: 60px. Maximum: 300px.
- Charts with more data points deserve more height for readability
- Photos should be large enough to see detail but not so large they crowd the graphs
- If everything fits on one page, do NOT use page breaks
- When content overflows one page, use graphPageBreaks strategically to split across pages

GOALS:
- Fill the page evenly — no large empty gaps
- Prioritize graph readability (graphs are the most important content)
- Photos should complement, not dominate
- Professional, balanced appearance`;

const clamp = (v, lo, hi, d) => Number.isFinite(+v) ? Math.min(hi, Math.max(lo, Math.round(+v))) : d;

async function optimizeCertLayout(event, metrics) {
    try {
        const message = await getClient().beta.messages.create({
            model: MODEL,
            max_tokens: 16000,
            ...FALLBACK,
            output_config: { effort: 'low', format: { type: 'json_schema', schema: LAYOUT_SCHEMA } },
            system: LAYOUT_SYSTEM_PROMPT,
            messages: [{ role: 'user', content: `Certificate layout metrics:\n${JSON.stringify(metrics, null, 2)}` }],
        });
        const r = JSON.parse(replyText(message));
        // The preview expects graphPageBreaks as { "0": bool, "1": bool, ... }.
        const graphPageBreaks = {};
        (r.graphPageBreaks || []).forEach((v, i) => { graphPageBreaks[String(i)] = !!v; });
        return {
            chartHeights: (r.chartHeights || []).map(h => clamp(h, 80, 400, 200)),
            photoCols: clamp(r.photoCols, 1, 4, 2),
            photoHeight: clamp(r.photoHeight, 60, 300, 160),
            graphPageBreaks,
            graphSpacing: clamp(r.graphSpacing, 3, 10, 6),
        };
    } catch (err) {
        throw friendlyError('AI Layout Error', err);
    }
}

module.exports = { determineStandard, generateCertTemplate, optimizeCertLayout, _internal: { parseJsonReply, cleanReferenceId } };
