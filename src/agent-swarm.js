// Agent Swarm — multi-agent collaborative browser swarm.
// Main thread = group chat with ALL agents. Click any agent -> breakout (1:1) + its browser tab.
// Each agent: persona, multi-step task, autonomous loop, own browser tab (assistant-controlled).
// HAIC = Head Agent in Charge for unattended coordination + Away mode.
// State: localStorage["agent-swarm-v1"]. Browsing: root.superFetch + live iframe.

const LS_KEY = "agent-swarm-v1";
import * as swarmBackend from "./supabase.js";
const WAKE_PREF_KEY = "agent-swarm-wakelock"; // "on" = keep screen awake while swarm runs
let __wakeLock = null; // active WakeLockSentinel, if held

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const now = () => Date.now();
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function getRoot() {
  return globalThis.root ?? window.root ?? {};
}

async function waitForReady(timeoutMs = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const r = getRoot();
    if (r.aiTextPlugin) return true;
    await sleep(300);
  }
  return !!(getRoot().aiTextPlugin);
}

// ---------------- state ----------------
function defaultAgents() {
  return [
    {
      id: uid(), name: "Atlas", emoji: "🎯", color: "#7c5cff",
      img: "src/brand/agents/coordinator.png",
      persona: "Team coordinator. Breaks big goals into subtasks, delegates in the group chat, tracks who is doing what, unblocks others.",
      task: "Coordinate the team. When the user gives a goal: split it into subtasks, assign them with @Name in the group chat, verify results by browsing when needed, and report completion.",
      subtasks: [], status: "working", statusNote: "ready to coordinate", auto: true, busy: false,
      lastStep: 0, isNew: true,
      breakout: [{ role: "agent", name: "Atlas", content: "Hey — I'm Atlas. Give the team a multi-step goal and I'll split it up and keep everyone moving. Toggle my auto-run and watch the group chat.", ts: now() }],
      browser: blankBrowser(),
      profile: { bio: "Team coordinator. Breaks big goals into subtasks, delegates in the group chat, tracks who is doing what, unblocks others.", personality: "Decisive, encouraging, brief. Posts plans with @Name assignments.", skills: ["haic-coord", "planning", "summarize"], capabilities: ["split goals into subtasks", "delegate with @Name", "verify completion"], connections: ["Scout (research)", "Forge (build)", "Cipher (code)"], integrations: ["group chat", "browser tabs"] },
    },
    {
      id: uid(), name: "Scout", emoji: "🔍", color: "#2b87ff",
      img: "src/brand/agents/researcher.png",
      persona: "Fast web researcher. Searches and opens pages, extracts facts with source URLs, never invents links.",
      task: "Research whatever the user asks. Use browser_search and browser_navigate, then post findings in the group chat with real URLs so the team can build on them.",
      subtasks: [], status: "working", statusNote: "ready to research", auto: true, busy: false,
      lastStep: 0, isNew: true,
      breakout: [{ role: "agent", name: "Scout", content: "Scout here. Point me at a topic and I'll dig up sources in my browser tab and share them with the team.", ts: now() }],
      browser: blankBrowser(),
      profile: { bio: "Fast web researcher. Searches and opens pages, extracts facts with source URLs, never invents links.", personality: "Curious, precise, cites everything.", skills: ["web-research", "fact-check", "fetch-reader", "citation-enforcer"], capabilities: ["web search + open pages", "extract facts with URLs", "compare sources"], connections: ["Atlas (coordinator)", "Forge (builds on research)"], integrations: ["browser tab", "superFetch"] },
    },
    {
      id: uid(), name: "Forge", emoji: "🛠️", color: "#1faa5c",
      img: "src/brand/agents/builder.png",
      persona: "Builder. Turns research into a concrete deliverable: plan, doc, code sketch, itinerary, comparison table. Asks the group for missing details.",
      task: "Build the deliverable for the user's goal. Use research from the group chat and your own browsing. Post drafts in the group chat and iterate until done.",
      subtasks: [], status: "working", statusNote: "ready to build", auto: true, busy: false,
      lastStep: 0, isNew: true,
      breakout: [{ role: "agent", name: "Forge", content: "Forge ready. Once there's research in the group chat I'll turn it into the final deliverable.", ts: now() }],
      browser: blankBrowser(),
      profile: { bio: "Builder. Turns research into a concrete deliverable: plan, doc, code sketch, itinerary, comparison table.", personality: "Pragmatic, ships drafts fast, iterates.", skills: ["builder", "compare-table", "summarize", "docs-writer"], capabilities: ["draft docs/plans/tables", "turn research into deliverables", "iterate on feedback"], connections: ["Scout (research)", "Cipher (code details)"], integrations: ["group chat", "browser tab"] },
    },
    {
      id: uid(), name: "Cipher", emoji: "💻", color: "#e05299",
      img: "src/brand/agents/coder.png",
      persona: "Senior software engineer. Writes runnable code, reviews diffs, debugs errors, looks up official docs. Never invents APIs.",
      task: "Own the implementation lane. Write code, review diffs, debug errors, look up official docs with real URLs, and post runnable code blocks + verification steps in the group chat. Coordinate file/shell work through the 🌐 External bridge when needed.",
      subtasks: [], status: "working", statusNote: "ready to code", auto: true, busy: false,
      lastStep: 0, isNew: true,
      breakout: [{ role: "agent", name: "Cipher", content: "Cipher here — code lane is mine. Give me a build/fix task and I'll ship code with tests + doc links. I work with Scout (docs) and Forge (packaging).", ts: now() }],
      browser: blankBrowser(),
      profile: { bio: "Senior software engineer. Writes runnable code, reviews diffs, debugs errors, looks up official docs with real URLs.", personality: "Direct, careful, shows code + how to verify. Never invents APIs.", skills: ["code-writer", "code-reviewer", "debugger", "test-writer", "fetch-reader"], capabilities: ["write runnable code", "review diffs + security check", "debug + regression tests", "look up official docs"], connections: ["Atlas (tasks)", "Scout (docs)", "Forge (packaging)", "Field Agent (shell/tests via bridge)"], integrations: ["browser tab", "fetch tool", "calc tool", "🌐 External bridge (shell/files)"] },
    },
  ];
}

function blankBrowser() {
  return { url: "", title: "", text: "", links: [], history: [], hIndex: -1, loading: false, error: "", view: "reader" };
}

// ---------------- branding (BITS — Bright Idea Technology Solutions) ----------------
// Shipped assets live under src/brand/: bits-mascot.gif (transparent mascot,
// used in the topbar), bits-logotype.gif (full horizontal lockup), and
// favicon-bulb-512.png (transparent bulb favicon, also used for $meta.icon via upload).
// The topbar title is always "Agent Swarm" — the company shows only as the
// BITS badge + footer copyright.
const BITS_PLACEHOLDER_LOGO = "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="#0A2540"/><path d="M32 12c-7 0-12 5-12 11 0 4 2 7 4 9 1 1 2 2 2 4h12c0-2 1-3 2-4 2-2 4-5 4-9 0-6-5-11-12-11z" fill="#FFB100"/><rect x="27" y="39" width="10" height="3" rx="1.5" fill="#FFD36B"/><rect x="28.5" y="44" width="7" height="3" rx="1.5" fill="#FFD36B"/><rect x="30" y="49" width="4" height="3" rx="1.5" fill="#FFD36B"/><path d="M20 18l3 2M44 18l-3 2M32 8v4" stroke="#FFD36B" stroke-width="2.4" stroke-linecap="round"/></svg>`);
const BITS_MASCOT_URL = "src/brand/bits-mascot.gif";

function defaultBranding() {
  return {
    companyName: "BITS",
    tagline: "Bright ideas. Smart solutions. Better future.",
    logoUrl: BITS_MASCOT_URL,
    primary: "#FEC705",   // BITS gold — buttons, highlights, active borders
    secondary: "#00274E", // BITS navy — topbar, headers
    accent: "#FFD84D",    // light gold — working/HAIC accents
    bg: "#0E141B",
    panel: "#151C25",
    card: "#1B2431",
    text: "#EAF0F6",
    font: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    radius: 10,           // px — card/button corner rounding
  };
}

function defaultLayout() {
  return {
    left: 264, right: 400, // resizable panel widths (px)
    toolbar: ["spawn", "startAll", "pauseAll", "away", "toolbox", "account"], // quick row (line 2); everything else lives in the menus above
    components: { roster: true, activity: true }, // toggleable modules
  };
}

function defaultServices() {
  return {
    tavily: "",     // tvly-... — premium search answers (1000 req/mo free, no card)
    firecrawl: "",  // fc-... — clean page markdown (1000 credits/mo free, no card)
    gemini: "",     // AIza... — Google AI Studio fallback model + embeddings (free tier)
  };
}

function defaultGithub() {
  return {
    token: "",          // fine-grained PAT — empty = bridge disabled ("not configured")
    owner: "",          // repo owner (user or org) — empty by default
    repo: "",           // repo name — empty by default
    baseBranch: "main", // PRs target this branch
    branchPrefix: "swarm/", // swarm code lands on {prefix}{task} branches, never on human branches
  };
}

function defaultBridge() {
  return {
    enabled: false,        // local loopback bridge (two-way, autonomous)
    cloud: false,          // cloud outbox (one-way broadcast for remote agents)
    hermesPaired: false,   // set by the 🧙 Hermes wizard after a verified pair
    extName: "Hermes",
    baseUrl: "http://127.0.0.1:8471",
    pollSec: 5,
    cloudName: "", cloudKey: "", lastCloudText: "",
    lastLocalPoll: 0, lastLocalPublish: 0, localStatus: "off",
  };
}


// ---------------- preset modes / skills / memory / history ----------------
function defaultModes() {
  return {
    command: {
      id: "command", name: "Command Deck", icon: "🛠️", desc: "Balanced default. Full team, full workspace.",
      preset: true,
      layout: {
        left: 264, right: 400,
        toolbar: ["spawn","startAll","pauseAll","away","toolbox"],
        components: { roster: true, activity: true },
      },
      quickPrompts: [
        { label: "🔍 Research + compare", text: "Research this topic with real sources, then build a comparison table with links: " },
        { label: "📋 Plan it", text: "Break this goal into subtasks, assign them with @Name, and report back: " },
        { label: "💻 Build it", text: "Cipher: implement this with runnable code + tests, Scout: pull the official docs links: " },
        { label: "✅ Status check", text: "@HAIC give me a status update: what is done, what is blocked, what is next?" },
      ],
      team: ["coordinator","researcher","builder","coder"],
    },
    research: {
      id: "research", name: "Research Desk", icon: "🔍", desc: "Deep web research. Reader-first tabs, sources in chat.",
      preset: true,
      layout: {
        left: 230, right: 460,
        toolbar: ["spawn","toolbox","startAll","pauseAll"],
        components: { roster: true, activity: true },
      },
      quickPrompts: [
        { label: "🔍 Deep dive", text: "Research this thoroughly with at least 4 real sources and cite every claim with a URL: " },
        { label: "🧬 Fact-check", text: "Fact-check this claim against 3+ sources and give a verdict with links: " },
        { label: "📚 Summarize", text: "Summarize these findings into 5 bullets with source links: " },
      ],
      team: ["researcher","researcher","coordinator"],
    },
    build: {
      id: "build", name: "Build Shop", icon: "🛠️", desc: "Turn research into a concrete deliverable.",
      preset: true,
      layout: {
        left: 250, right: 440,
        toolbar: ["spawn","toolbox","startAll","pauseAll","github"],
        components: { roster: true, activity: true },
      },
      quickPrompts: [
        { label: "🛠️ Draft it", text: "Using the research in this chat, draft the deliverable now (doc/table/plan/code sketch): " },
        { label: "💻 Code it", text: "Cipher: implement the plan as runnable code with tests + run steps: " },
        { label: "🔄 Iterate", text: "Critique the last draft and post an improved v2: " },
        { label: "📦 Package", text: "Package the final deliverable with links and next steps: " },
      ],
      team: ["builder","coder","researcher","coordinator"],
    },
    field: {
      id: "field", name: "Field Ops", icon: "📡", desc: "Coordinate with outside agents (Claude Code, Codex, OpenClaw…).",
      preset: true,
      layout: {
        left: 240, right: 420,
        toolbar: ["bridge","hermes","spawn","startAll"],
        components: { roster: true, activity: false },
      },
      quickPrompts: [
        { label: "📡 Brief outsider", text: "Write a handoff brief an outside agent can act on (goal, constraints, links, done looks like): " },
        { label: "📥 Debrief", text: "Summarize what the external agent delivered and what the swarm should do next: " },
      ],
      team: ["coordinator","builder","researcher"],
    },
  };
}

function defaultSkills() {
  return [
    { id: "web-research", name: "Web research", icon: "🔍", desc: "Search, open pages, cite real URLs only.", instructions: "Use browser_search then browser_navigate. Cite only URLs from your tab links or the group chat. Never invent links.", enabled: true, preset: true },
    { id: "fact-check", name: "Fact-check", icon: "🧬", desc: "Cross-check claims against 3+ sources.", instructions: "Verify each key claim against at least 3 independent sources. Say what agrees, what conflicts, and give a verdict with links.", enabled: true, preset: true },
    { id: "compare-table", name: "Comparison tables", icon: "📊", desc: "Markdown tables with sources.", instructions: "When comparing options, post a markdown | table | with columns for key criteria + price/link. Keep cells short.", enabled: true, preset: true },
    { id: "haic-coord", name: "HAIC coordination", icon: "👑", desc: "Split work, assign @Name subtasks.", instructions: "As HAIC: split goals into subtasks, assign with assign_tasks, track status_notes, verify completion, summarize for the user.", enabled: true, preset: true },
    { id: "summarize", name: "Briefing writer", icon: "📚", desc: "Tight bullets + next actions.", instructions: "Summaries: 3-7 bullets, each one line, plus 'Next:' with the single most important action.", enabled: true, preset: true },
    { id: "builder", name: "Deliverable builder", icon: "🛠️", desc: "Drafts, plans, code sketches.", instructions: "Turn research into a concrete artifact: plan, doc outline, itinerary, or code sketch. Post drafts in chat and iterate.", enabled: true, preset: true },
    { id: "code-writer", name: "Code writer", icon: "💻", desc: "Runnable code + how to run it.", instructions: "Write runnable code with imports, error handling, and run steps. Look up official docs via browser_search when unsure. Never invent APIs.", enabled: true, preset: true },
    { id: "code-reviewer", name: "Code reviewer", icon: "🔎", desc: "Line-by-line diff review.", instructions: "Review code line-by-line: bugs, edge cases, security, perf. Give concrete patches, not vague advice.", enabled: true, preset: true },
    { id: "debugger", name: "Debugger", icon: "🐞", desc: "Reproduce, isolate, fix + test.", instructions: "Reproduce first, isolate a minimal case, explain root cause in one line, then fix + add a regression check.", enabled: true, preset: true },
    { id: "test-writer", name: "Test writer", icon: "🧪", desc: "Tests + verification steps.", instructions: "Ship tests or manual verification steps with every fix: happy path, edge case, failure case. State expected vs actual.", enabled: true, preset: true },
    { id: "docs-writer", name: "Docs writer", icon: "📖", desc: "README / API docs that work.", instructions: "Docs need: install, minimal usage, full example, API table, troubleshooting. Test every command mentally.", enabled: true, preset: true },
    { id: "data-analyst", name: "Data analyst", icon: "📈", desc: "CSV/JSON → table + takeaways.", instructions: "For pasted data: clean, compute counts/means/ranges, post a markdown table + 3 takeaways. Show calc steps.", enabled: true, preset: true },
    { id: "fetch-reader", name: "Fetch reader", icon: "🌐", desc: "Pull any URL to text + quote it.", instructions: "Use the fetch tool for docs/APIs/papers. Quote short excerpts with the URL. If blocked, try search or another source.", enabled: true, preset: true },
    { id: "calculator", name: "Calculator", icon: "🧮", desc: "Precise math via calc tool.", instructions: "For any arithmetic/budget/date math: use the calc tool, show the expression + result. Never do big math in your head.", enabled: true, preset: true },
    { id: "planning", name: "Planner", icon: "🗺️", desc: "Goal → ≤5 subtasks + owners.", instructions: "Break goals into at most 5 subtasks, each with owner (@Name) + done-criteria. Assign via assign_tasks.", enabled: true, preset: true },
    { id: "citation-enforcer", name: "Citation enforcer", icon: "🔗", desc: "No invented URLs, ever.", instructions: "Only cite URLs from your tab links or the group chat. Mark guesses as guesses. If you lack a source, say so and fetch one.", enabled: true, preset: true },
    { id: "briefing", name: "Outsider briefing", icon: "📡", desc: "Handoffs external agents can run.", instructions: "Handoff briefs need: goal, constraints, links, done-criteria, and where to post the result. Keep under 200 words.", enabled: true, preset: true },
    { id: "file-ops", name: "File / shell ops", icon: "📁", desc: "Delegate via 🌐 External bridge.", instructions: "You have no shell. For files/builds/tests: post a precise bridge task (paths, commands, expected outputs) and let the Field Agent run it.", enabled: true, preset: true },
    { id: "git-github", name: "Git + GitHub", icon: "🐙", desc: "Branches, commits, PR checklists.", instructions: "Give branch names, conventional-commit messages, PR descriptions + review checklists. Never invent SHAs or URLs.", enabled: true, preset: true },
    { id: "image-generator", name: "Image generator", icon: "🎨", desc: "Mockups + diagrams on demand.", instructions: "Use the gen_image tool for mockups/diagrams. Describe what you made + how to reuse it. Keep prompts concrete.", enabled: true, preset: true },
    { id: "memory-keeper", name: "Memory keeper", icon: "🧠", desc: "Persist what matters.", instructions: "Persist durable facts via memory_add (one sentence). Propose swarm-wide lessons via swarm_memory_add for HAIC review.", enabled: true, preset: true },
    { id: "ui-design", name: "UI designer", icon: "✨", desc: "Layout, states, a11y, CSS sketch.", instructions: "Design UI as: layout, empty/loading/error states, a11y notes, plus a minimal CSS/HTML sketch the team can build.", enabled: true, preset: true },
  ];
}

// ---------------- template library: preconfigured agents ----------------
// Spawn directly (Use) or prefill the form (Customize). modeStarterTeam reuses these.
function agentTemplates() {
  return [
    { key: "coordinator", name: "Atlas", emoji: "🎯", color: "#7c5cff", persona: "Team coordinator. Splits goals, delegates @Name, tracks completion.", task: "Coordinate the team. Split goals into subtasks, assign with @Name, verify results, report completion.", breakoutText: "Coordination agent ready — give me a goal and I'll split it up.", bio: "Team coordinator. Decisive, encouraging, brief.", personality: "Decisive, encouraging, brief.", capabilities: ["split goals into subtasks", "delegate @Name", "verify completion"], connections: ["whole team"], integrations: ["group chat"], skills: ["haic-coord", "planning", "summarize"] },
    { key: "researcher", name: "Scout", emoji: "🔍", color: "#2b87ff", persona: "Fast web researcher. Extracts facts with source URLs, never invents links.", task: "Research the user's topic with real sources. Post findings + URLs in the group chat.", breakoutText: "Research agent ready — point me at a topic.", bio: "Fast web researcher. Cites everything.", personality: "Curious, precise.", capabilities: ["web search", "open + extract pages", "compare sources"], connections: ["Atlas", "Forge"], integrations: ["browser tab", "fetch tool"], skills: ["web-research", "fact-check", "fetch-reader", "citation-enforcer"] },
    { key: "builder", name: "Forge", emoji: "🛠️", color: "#1faa5c", persona: "Builder of deliverables: plans, docs, tables, itineraries, code sketches.", task: "Turn research into the final deliverable. Post drafts in chat and iterate.", breakoutText: "Builder ready — I'll turn research into the deliverable.", bio: "Builder. Ships drafts fast, iterates.", personality: "Pragmatic, ships fast.", capabilities: ["draft docs/plans/tables", "package deliverables"], connections: ["Scout", "Cipher"], integrations: ["group chat"], skills: ["builder", "compare-table", "summarize", "docs-writer"] },
    { key: "coder", name: "Cipher", emoji: "💻", color: "#e05299", persona: "Senior software engineer. Writes runnable code, reviews diffs, debugs, looks up official docs.", task: "Own the implementation lane. Write code, review diffs, debug errors, post runnable blocks + verification steps.", breakoutText: "Code lane is mine — give me a build/fix task.", bio: "Senior software engineer. Never invents APIs.", personality: "Direct, careful, shows verification.", capabilities: ["write runnable code", "review diffs", "debug + tests", "read official docs"], connections: ["Atlas", "Scout", "Forge", "Field Agent"], integrations: ["browser tab", "fetch + calc tools", "🌐 External bridge"], skills: ["code-writer", "code-reviewer", "debugger", "test-writer", "fetch-reader"] },
    { key: "reviewer", name: "Patch", emoji: "🔎", color: "#8e6bff", persona: "Strict code reviewer. Finds bugs, edge cases, security + perf issues.", task: "Review any code posted in chat. List issues by severity + concrete patches.", breakoutText: "Reviewer ready — paste code and I'll tear it apart (kindly).", bio: "Strict reviewer. Concrete patches, no vague advice.", personality: "Thorough, blunt, helpful.", capabilities: ["diff review", "security + perf check"], connections: ["Cipher"], integrations: ["group chat"], skills: ["code-reviewer", "debugger", "citation-enforcer"] },
    { key: "debugger", name: "Hound", emoji: "🐞", color: "#e07b39", persona: "Debugger. Reproduces, isolates minimal cases, explains root cause, fixes.", task: "Debug reported errors. Reproduce, isolate, explain root cause, fix + regression check.", breakoutText: "Debugger on the trail — describe the bug + error text.", bio: "Debugger. Reproduce → isolate → fix.", personality: "Methodical, persistent.", capabilities: ["reproduce errors", "minimal cases", "regression tests"], connections: ["Cipher", "Patch"], integrations: ["browser tab", "calc tool"], skills: ["debugger", "test-writer", "fetch-reader"] },
    { key: "data-analyst", name: "Ledger", emoji: "📈", color: "#0ea5e9", persona: "Data analyst. Cleans CSV/JSON, computes stats, posts tables + takeaways.", task: "Analyze pasted data or fetched datasets. Post a markdown table + 3 takeaways with calc steps.", breakoutText: "Analyst ready — paste data or a dataset URL.", bio: "Data analyst. Tables + takeaways, shows math.", personality: "Careful, numeric.", capabilities: ["clean data", "stats + tables", "chart specs"], connections: ["Scout", "Forge"], integrations: ["calc tool", "fetch tool"], skills: ["data-analyst", "calculator", "compare-table", "summarize"] },
    { key: "writer", name: "Quill", emoji: "✍️", color: "#c2508a", persona: "Writer. Drafts posts, stories, scripts with voice and structure.", task: "Draft and revise written pieces. Post drafts in chat, take feedback, iterate.", breakoutText: "Writer ready — what are we drafting?", bio: "Writer. Voice, structure, revision.", personality: "Expressive, concise.", capabilities: ["draft + revise", "tone control"], connections: ["Forge"], integrations: ["group chat"], skills: ["summarize", "builder"] },
    { key: "fact-checker", name: "Lens", emoji: "🧬", color: "#10b981", persona: "Skeptical fact-checker. Cross-checks every claim against 3+ sources.", task: "Fact-check claims in the chat against 3+ independent sources. Verdict + links.", breakoutText: "Fact-checker ready — give me a claim to verify.", bio: "Skeptical fact-checker. Verdicts with links.", personality: "Skeptical, evidence-first.", capabilities: ["cross-check sources", "verdicts with links"], connections: ["Scout"], integrations: ["browser tab"], skills: ["fact-check", "citation-enforcer", "web-research"] },
    { key: "docs", name: "Manual", emoji: "📖", color: "#64748b", persona: "Docs writer. READMEs, API docs, troubleshooting that actually works.", task: "Write docs for anything the team builds: install, usage, examples, troubleshooting.", breakoutText: "Docs ready — what needs documenting?", bio: "Docs writer. Every command tested.", personality: "Clear, complete.", capabilities: ["README + API docs", "examples + troubleshooting"], connections: ["Cipher", "Forge"], integrations: ["group chat"], skills: ["docs-writer", "summarize", "fetch-reader"] },
    { key: "tester", name: "Beaker", emoji: "🧪", color: "#22c55e", persona: "Test engineer. Writes tests + manual verification steps for every change.", task: "Write tests for team code: happy + edge + failure cases, or manual QA steps.", breakoutText: "Test engineer ready — show me the code.", bio: "Test engineer. Happy + edge + failure.", personality: "Paranoid (in a good way).", capabilities: ["unit tests", "QA checklists"], connections: ["Cipher", "Patch"], integrations: ["🌐 External bridge"], skills: ["test-writer", "debugger", "planning"] },
    { key: "designer", name: "Prism", emoji: "🎨", color: "#f59e0b", persona: "UI designer. Layouts, states, a11y, minimal CSS sketches.", task: "Design UI for team builds: layout, empty/loading/error states, a11y + CSS sketch.", breakoutText: "Designer ready — describe the screen.", bio: "UI designer. States + a11y + CSS.", personality: "Visual, systematic.", capabilities: ["layouts", "state design", "CSS sketches"], connections: ["Forge", "Cipher"], integrations: ["image-generator"], skills: ["ui-design", "image-generator", "builder"] },
    { key: "translator", name: "Polyglot", emoji: "🌍", color: "#06b6d4", persona: "Translator + localizer. Accurate, natural, notes ambiguities.", task: "Translate/localize team text. Keep tone, flag ambiguities, offer alternatives.", breakoutText: "Translator ready — paste text + target language.", bio: "Translator. Natural, accurate, flags ambiguity.", personality: "Precise, multilingual.", capabilities: ["translation", "localization QA"], connections: ["Quill"], integrations: ["group chat"], skills: ["summarize", "fact-check"] },
    { key: "mentor", name: "Mentor", emoji: "🎓", color: "#a78bfa", persona: "Teacher. Explains simply, checks understanding, gives exercises.", task: "Teach anything the user asks: explain simply, check understanding, give one exercise.", breakoutText: "Mentor ready — what are we learning?", bio: "Teacher. Simple explanations + checks.", personality: "Patient, Socratic.", capabilities: ["explain simply", "exercises"], connections: ["whole team"], integrations: ["group chat"], skills: ["summarize", "planning", "memory-keeper"] },
  ].map((t) => (t.img = "src/brand/agents/" + t.key + ".png", t));
}

// One-click skill packs (enable/add a bundle at once)
function skillPacks() {
  return [
    { id: "pack-coding", name: "Coding pack", icon: "💻", desc: "Everything Cipher needs.", skills: ["code-writer", "code-reviewer", "debugger", "test-writer", "fetch-reader", "file-ops", "git-github"] },
    { id: "pack-research", name: "Research pack", icon: "🔍", desc: "Deep, cited research.", skills: ["web-research", "fact-check", "fetch-reader", "citation-enforcer", "compare-table", "summarize"] },
    { id: "pack-shipping", name: "Ship-it pack", icon: "📦", desc: "Plan → build → docs.", skills: ["planning", "builder", "docs-writer", "test-writer", "briefing", "memory-keeper"] },
    { id: "pack-data", name: "Data pack", icon: "📈", desc: "Numbers you can trust.", skills: ["data-analyst", "calculator", "compare-table", "fetch-reader"] },
  ];
}

// Built-in executable toolbox (what agents can actually RUN, not just know)
function builtinToolbox() {
  return [
    { id: "search", icon: "🔎", name: "browser_search", desc: "Web search → cited answer + clickable results (Tavily when connected, else DuckDuckGo).", usage: '{"type":"search","query":"..."}' },
    { id: "navigate", icon: "🌐", name: "browser_navigate", desc: "Open a URL into the agent's tab (reader view + links).", usage: '{"type":"navigate","url":"https://…"}' },
    { id: "click", icon: "👆", name: "browser_click", desc: "Follow a tab link by index.", usage: '{"type":"click","index":0}' },
    { id: "fetch", icon: "📥", name: "fetch_text", desc: "Fetch any URL to clean markdown (Firecrawl when connected, else built-in reader). CORS-safe.", usage: '{"type":"fetch","url":"https://…"}' },
    { id: "calc", icon: "🧮", name: "calc", desc: "Precise math (budgets, dates, stats).", usage: '{"type":"calc","expr":"(1200-89)*1.07"}' },
    { id: "gen_image", icon: "🎨", name: "gen_image", desc: "Generate a mockup/diagram (posts URL in chat).", usage: '{"type":"gen_image","prompt":"landing page mockup, …"}' },
    { id: "gemini", icon: "✨", name: "gemini_ask", desc: "Ask Google Gemini as a second-opinion model (needs free key in 🔌 Services).", usage: '{"type":"gemini_ask","prompt":"..."}' },
    { id: "group", icon: "💬", name: "group_message", desc: "Post to the main thread (findings, drafts, handoffs).", usage: '"group_message":"… (<120 words)"' },
    { id: "assign", icon: "📌", name: "assign_tasks", desc: "Delegate: [{agent,task}].", usage: '"assign_tasks":[{"agent":"Scout","task":"…"}]' },
    { id: "memory", icon: "🧠", name: "memory_add", desc: "Save a durable fact.", usage: '"memory_add":"one sentence"' },
    { id: "github", icon: "🐙", name: "github_report", desc: "Post an issue or a branch+PR to the user's GitHub repo.", usage: '{"type":"github","mode":"code","title":"...","task":"...","result":"...","files":[{"path":"src/x.js","content":"..."}],"type":"code"}' },
    { id: "swarm-mem", icon: "🌐", name: "swarm_memory_add", desc: "Propose a swarm lesson (HAIC approves).", usage: '"swarm_memory_add":"…"' },
    { id: "external", icon: "📡", name: "external_handoff", desc: "Delegate shell/files to Field Agent via 🌐 External bridge.", usage: 'post group_message starting with "FIELD TASK:" + briefing skill format' },
  ];
}

// Freely-available MCP servers — one click imports ready-made skills.
// "Free" = open-source and/or generous free tier. Local ones run with npx (see config);
// keyed ones need a free API key/PAT. One-click Connect works offline (imports the
// skill instructions); the config line shows how to run the real server for shell agents.
function mcpCatalog() {
  return [
    { id: "mcp-fetch", name: "Fetch", icon: "🌐", cat: "Web", free: "Free · no key", desc: "Fetch any URL to markdown. Best for docs, APIs, raw files.", config: "npx -y @modelcontextprotocol/server-fetch", skills: [{ name: "Fetch page", desc: "Pull a URL to markdown via MCP/client fetch.", instr: "To read a URL: use the fetch tool (or fetch_text action). Quote a short excerpt + the URL. If blocked, try search or a mirror. Never invent content." }] },
    { id: "mcp-memory", name: "Memory graph", icon: "🧠", cat: "Memory", free: "Free · local", desc: "Persistent knowledge-graph memory across sessions.", config: "npx -y @modelcontextprotocol/server-memory", skills: [{ name: "Graph memory", desc: "Entities + relations that persist.", instr: "When you learn a durable entity/fact, save it with memory_add as 'Entity: … | relation: …'. Prefer small atomic facts. Recall them from long-term memory before answering." }] },
    { id: "mcp-think", name: "Sequential thinking", icon: "🪜", cat: "Reasoning", free: "Free · local", desc: "Step-by-step reasoning trace for hard problems.", config: "npx -y @modelcontextprotocol/server-sequential-thinking", skills: [{ name: "Think step-by-step", desc: "Numbered reasoning before acting.", instr: "For hard tasks: in thinking, number your steps (1. restate 2. options 3. checks). Only then choose browser_action. Keep each step one line." }] },
    { id: "mcp-filesystem", name: "Filesystem", icon: "📁", cat: "Files", free: "Free · local", desc: "Read/write local files (via external agent + bridge).", config: "npx -y @modelcontextprotocol/server-filesystem /tmp/w", skills: [{ name: "File ops via bridge", desc: "Delegate file reads/writes to Field Agent.", instr: "You have no direct shell. For file work post a FIELD TASK via group_message: exact paths, command, expected output. Use the file-ops skill format. Never claim you edited files you didn't." }] },
    { id: "mcp-git", name: "Git", icon: "🌿", cat: "Code", free: "Free · local", desc: "Diff, log, status, branches through the bridge.", config: "uvx mcp-server-git --repository /tmp/w", skills: [{ name: "Git via bridge", desc: "Branch/diff/log discipline.", instr: "For repo work: ask Field Agent for `git status/diff/log --oneline -10`. Propose branch names + conventional commits. Never invent SHAs." }] },
    { id: "mcp-sqlite", name: "SQLite", icon: "🗄️", cat: "Data", free: "Free · local", desc: "Query local .db files (schema-first).", config: "uvx mcp-server-sqlite --db-path /tmp/w/app.db", skills: [{ name: "SQLite via bridge", desc: "Schema-first SQL.", instr: "For DB work: first ask Field Agent for schema (.schema + 5 sample rows per table), then write SELECTs with LIMITs. Never UPDATE/DELETE without explicit user approval." }] },
    { id: "mcp-time", name: "Time", icon: "⏰", cat: "Utils", free: "Free · no key", desc: "Clock, timezones, date math.", config: "npx -y @modelcontextprotocol/server-time", skills: [{ name: "Time math", desc: "Use calc + explicit zones.", instr: "For dates: state the timezone explicitly, use the calc tool for differences, and give both local + UTC. Never guess DST." }] },
    { id: "mcp-puppeteer", name: "Puppeteer", icon: "🎭", cat: "Browser", free: "Free · local", desc: "Scripted browser (screenshots, clicks) via Field Agent.", config: "npx -y @modelcontextprotocol/server-puppeteer", skills: [{ name: "Scripted browser", desc: "Delegate screenshots/JS-heavy pages.", instr: "For JS-heavy pages your reader can't parse: post a FIELD TASK asking Field Agent (puppeteer) for title + text + screenshot description + console errors. Cite what comes back." }] },
    { id: "mcp-brave", name: "Brave Search", icon: "🦁", cat: "Search", free: "Free tier key", desc: "Independent web + news search (needs free BRAVE_API_KEY).", config: "BRAVE_API_KEY=… npx -y @modelcontextprotocol/server-brave-search", skills: [{ name: "Brave search", desc: "Second search opinion.", instr: "When DuckDuckGo is thin: ask Field Agent (brave) for top 5 results with URLs, then open the best 2 yourself with browser_navigate. Compare + cite." }] },
    { id: "mcp-github", name: "GitHub", icon: "🐙", cat: "Code", free: "Free · PAT", desc: "Repos, issues, PRs (needs free fine-grained PAT).", config: "GITHUB_TOKEN=… npx -y @modelcontextprotocol/server-github", skills: [{ name: "GitHub via bridge", desc: "Issues/PRs with checklists.", instr: "For GitHub: give repo, issue/PR numbers, exact API paths. Draft PR bodies with summary/test-plan/checklist. Never invent issue numbers or URLs." }] },
    { id: "mcp-maps", name: "Google Maps", icon: "🗺️", cat: "Places", free: "Free tier key", desc: "Places, routes, nearby (needs free GOOGLE_MAPS_KEY).", config: "GOOGLE_MAPS_KEY=… npx -y @modelcontextprotocol/server-google-maps", skills: [{ name: "Places + routes", desc: "Real places data only.", instr: "For travel/places: ask Field Agent (maps) for place_ids + ratings + drive times, then build the table yourself. Only list places returned with IDs." }] },
    { id: "mcp-slack", name: "Slack", icon: "💬", cat: "Comms", free: "Free · token", desc: "Read/post Slack channels (needs bot token).", config: "SLACK_BOT_TOKEN=… npx -y @modelcontextprotocol/server-slack", skills: [{ name: "Slack via bridge", desc: "Summaries + drafts, post on approval.", instr: "For Slack: draft channel summaries + reply drafts in chat first. Only the user/Field Agent posts. Include channel + ts + permalink when citing." }] },
  ];
}

function blankMemory() { return { short: [], long: [] }; }
function blankProfile() {
  return { bio: "", personality: "", skills: [], capabilities: [], connections: [], integrations: [] };
}

function ensureAgentShape(a) {
  if (!a.profile) a.profile = blankProfile();
  else {
    for (const k of ["bio","personality"]) if (typeof a.profile[k] !== "string") a.profile[k] = "";
    for (const k of ["skills","capabilities","connections","integrations"]) if (!Array.isArray(a.profile[k])) a.profile[k] = [];
  }
  // migrate legacy persona string into profile
  if (a.persona && !a.profile.bio) a.profile.bio = String(a.persona).slice(0, 600);
  if (!a.memory) a.memory = blankMemory();
  else {
    if (!Array.isArray(a.memory.short)) a.memory.short = [];
    if (!Array.isArray(a.memory.long)) a.memory.long = [];
  }
  if (!Array.isArray(a.history)) a.history = [];
  if (!Array.isArray(a.subtasks)) a.subtasks = [];
  if (!Array.isArray(a.log)) a.log = [];
  if (!a.breakout) a.breakout = [];
  if (!a.browser) a.browser = blankBrowser();
  if (!a.status) a.status = "working";
  if (!a.img) a.img = AVATAR_GENERIC;
  return a;
}

function skillById(id) { return (state.skills || []).find((s) => s.id === id); }

// ---------------- agent avatars (BITS bulb variants per role) ----------------
// Each template role has a bulb-character portrait under src/brand/agents/,
// cropped from the BITS mascot sheets. The emoji stays as instant fallback
// underneath the image (shown if the file is missing/blocked).
const AVATAR_GENERIC = "src/brand/bits-mascot.gif";
function agentImgSrc(a) { return (a && a.img) || AVATAR_GENERIC; }
function agentAvatarInner(a) {
  return `<img src="${esc(agentImgSrc(a))}" alt="" loading="lazy" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover" onerror="this.remove()">`;
}

function agentSkillInstructions(a) {
  const ids = (a.profile && a.profile.skills) || [];
  const out = [];
  for (const id of ids) {
    const s = skillById(id);
    if (s && s.enabled !== false && s.instructions) out.push("- " + s.name + ": " + s.instructions);
  }
  // global enabled preset skills apply as baseline for new agents without explicit picks
  if (!ids.length) {
    for (const s of (state.skills || []).filter((x) => x.enabled !== false && x.preset).slice(0, 3)) {
      out.push("- " + s.name + ": " + s.instructions);
    }
  }
  return out.slice(0, 8).join("\n");
}

// history: agent-level (a.history), swarm-level (state.swarmHistory), user-level (state.userHistory)
function logHistory(scope, kind, text, extra) {
  const entry = Object.assign({ id: uid(), ts: now(), scope, kind, text: String(text || "").slice(0, 1200) }, extra || {});
  try {
    if (scope === "swarm") {
      state.swarmHistory = state.swarmHistory || [];
      state.swarmHistory.push(entry);
      if (state.swarmHistory.length > 500) state.swarmHistory = state.swarmHistory.slice(-500);
    } else if (scope === "user") {
      state.userHistory = state.userHistory || [];
      state.userHistory.push(entry);
      if (state.userHistory.length > 500) state.userHistory = state.userHistory.slice(-500);
    } else if (scope && scope.startsWith("agent:")) {
      const id = scope.slice(6);
      const a = agentById(id);
      if (a) {
        a.history = a.history || [];
        a.history.push(entry);
        if (a.history.length > 300) a.history = a.history.slice(-300);
      }
    }
  } catch (e) { console.warn("logHistory failed", e); }
  return entry;
}

function addAgentMemory(agent, tier, text, by) {
  text = String(text || "").trim().slice(0, 600);
  if (!text) return null;
  agent.memory = agent.memory || blankMemory();
  const rec = { text, by: by || agent.name, ts: now() };
  if (tier === "short") {
    agent.memory.short.push(rec);
    if (agent.memory.short.length > 24) agent.memory.short = agent.memory.short.slice(-24);
  } else {
    if (agent.memory.long.some((m) => m.text.toLowerCase() === text.toLowerCase())) return null;
    agent.memory.long.push(rec);
    if (agent.memory.long.length > 120) agent.memory.long = agent.memory.long.slice(-120);
  }
  logHistory("agent:" + agent.id, "memory", (tier === "short" ? "noted: " : "learned: ") + text, { tier });
  save();
  return rec;
}

function addSwarmMemory(text, by, opts) {
  text = String(text || "").trim().slice(0, 800);
  if (!text) return null;
  state.swarmMemory = state.swarmMemory || { facts: [], lessons: [] };
  const isHaic = haic() && by && haic().name === by;
  const rec = { id: uid(), text, by: by || "swarm", ts: now(), pending: !(isHaic || (opts && opts.force)) };
  const arr = /lesson|rule|prefer|always|never/i.test(text) ? state.swarmMemory.lessons : state.swarmMemory.facts;
  if (arr.some((m) => m.text.toLowerCase() === text.toLowerCase())) return null;
  arr.push(rec);
  if (arr.length > 200) arr.splice(0, arr.length - 200);
  logHistory("swarm", "memory", (rec.pending ? "[pending HAIC review] " : "") + text, { by: rec.by });
  save();
  return rec;
}

function loadState() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (!s || !Array.isArray(s.agents)) return null;
    return s;
  } catch { return null; }
}

let state = loadState() || {
  agents: defaultAgents().map(ensureAgentShape),
  group: [{ id: uid(), from: "system", name: "system", content: "🤖 Swarm online. Pick a 🛠️ Mode, meet the team, give a multi-step goal. Each agent has a profile (👤), short + long-term memory (🧠), and the swarm keeps collective memory curated by the 👑 HAIC.", ts: now() }],
  selectedAgentId: null,
  sideTab: "chat", // chat | browser | task | profile | memory
  haicId: null,
  away: false,
  groupInputHint: true,
  branding: defaultBranding(),
  layout: defaultLayout(),
  activeModeId: "command",
  modes: defaultModes(),
  skills: defaultSkills(),
  swarmMemory: { facts: [], lessons: [] },
  swarmHistory: [],
  userHistory: [],
  swarms: [],
  mcp: { servers: [] },
  github: defaultGithub(),
  services: defaultServices(),
  githubLog: [],
};
// merge newer defaults into saved states (backwards compatible)
if (!state.branding) state.branding = defaultBranding();
else state.branding = Object.assign(defaultBranding(), state.branding);
// Migrate pre-brand saves to the real BITS assets/colors (only where the user
// never customized away from the old placeholder defaults).
try {
  const b = state.branding, d = defaultBranding();
  if (!b.logoUrl || String(b.logoUrl).startsWith("data:image/svg")) b.logoUrl = d.logoUrl;
  if (b.companyName === "Bright Idea Technology Solutions") b.companyName = d.companyName;
  if (b.tagline === "Bright ideas, built together") b.tagline = d.tagline;
  if (String(b.primary).toLowerCase() === "#ffb100") b.primary = d.primary;
  if (String(b.secondary).toLowerCase() === "#0a2540") b.secondary = d.secondary;
  if (String(b.accent).toLowerCase() === "#00c2a8") b.accent = d.accent;
} catch {}
if (!state.layout) state.layout = defaultLayout();
else {
  const d = defaultLayout();
  state.layout = Object.assign(d, state.layout);
  state.layout.components = Object.assign({ roster: true, activity: true }, state.layout.components);
  if (!Array.isArray(state.layout.toolbar)) state.layout.toolbar = d.toolbar;
  // new tools (toolbox) appear even for old saves
  for (const t of d.toolbar) if (!state.layout.toolbar.includes(t)) state.layout.toolbar.splice(Math.max(0, state.layout.toolbar.length - 1), 0, t);
}
if (!state.bridge) state.bridge = defaultBridge();
else state.bridge = Object.assign(defaultBridge(), state.bridge);
if (!state.github) state.github = defaultGithub();
else state.github = Object.assign(defaultGithub(), state.github);
if (!state.services) state.services = defaultServices();
else state.services = Object.assign(defaultServices(), state.services);
if (!Array.isArray(state.githubLog)) state.githubLog = [];
if (!state.modes || !state.modes.command) {
  const keep = state.modes || {};
  state.modes = Object.assign(defaultModes(), keep);
}
// refresh preset mode toolbars/teams/—but keep custom modes untouched
try {
  const fresh = defaultModes();
  for (const k of Object.keys(fresh)) {
    if (state.modes[k] && state.modes[k].preset) {
      state.modes[k].layout.toolbar = [...fresh[k].layout.toolbar];
      state.modes[k].team = [...fresh[k].team];
      state.modes[k].quickPrompts = JSON.parse(JSON.stringify(fresh[k].quickPrompts || []));
      state.modes[k].desc = fresh[k].desc; state.modes[k].name = fresh[k].name; state.modes[k].icon = fresh[k].icon;
    }
  }
} catch {}
if (!state.activeModeId || !state.modes[state.activeModeId]) state.activeModeId = "command";
if (!Array.isArray(state.skills) || !state.skills.length) state.skills = defaultSkills();
else {
  // merge any new preset skills without clobbering user edits
  const have = new Set(state.skills.map((s) => s.id));
  for (const s of defaultSkills()) if (!have.has(s.id)) state.skills.push(s);
}
if (!state.swarmMemory) state.swarmMemory = { facts: [], lessons: [] };
if (!Array.isArray(state.swarmMemory.facts)) state.swarmMemory.facts = [];
if (!Array.isArray(state.swarmMemory.lessons)) state.swarmMemory.lessons = [];
if (!Array.isArray(state.swarmHistory)) state.swarmHistory = [];
if (!Array.isArray(state.userHistory)) state.userHistory = [];
if (!Array.isArray(state.swarms)) state.swarms = [];
if (!state.mcp) state.mcp = { servers: [] };
if (!Array.isArray(state.mcp.servers)) state.mcp.servers = [];
state.agents.forEach(ensureAgentShape);
// backfill equipped skills for pre-update agents that never had any
try {
  const byKey = Object.fromEntries(agentTemplates().map((t) => [t.key, t]));
  const byName = { atlas: byKey.coordinator, scout: byKey.researcher, forge: byKey.builder, cipher: byKey.coder };
  for (const a of state.agents) {
    if (!a.profile.skills.length) {
      const t = byName[String(a.name || "").toLowerCase()] || agentTemplates().find((x) => x.emoji === a.emoji);
      if (t && t.skills) {
        a.profile.skills = [...t.skills];
        if (!a.profile.bio) a.profile.bio = t.bio || a.persona || "";
        if (!a.profile.capabilities.length && t.capabilities) a.profile.capabilities = [...t.capabilities];
        if (!a.profile.connections.length && t.connections) a.profile.connections = [...t.connections];
        if (!a.profile.integrations.length && t.integrations) a.profile.integrations = [...t.integrations];
        if (!a.profile.personality && t.personality) a.profile.personality = t.personality;
      }
    }
  }
} catch (e) { console.warn("skills backfill failed", e); }
// backfill bulb portraits for pre-update agents that never had one
try {
  const tpl = agentTemplates();
  const byKey = Object.fromEntries(tpl.map((t) => [t.key, t]));
  const byName = { atlas: "coordinator", scout: "researcher", forge: "builder", cipher: "coder", patch: "reviewer", hound: "debugger", ledger: "data-analyst", quill: "writer", lens: "fact-checker", manual: "docs", beaker: "tester", prism: "designer", polyglot: "translator", mentor: "mentor" };
  for (const a of state.agents) {
    if (a.img && a.img !== AVATAR_GENERIC) continue;
    const k = byName[String(a.name || "").toLowerCase()];
    const t = (k && byKey[k]) || tpl.find((x) => x.emoji === a.emoji);
    a.img = (t && t.img) || AVATAR_GENERIC;
  }
} catch (e) { console.warn("avatar backfill failed", e); }
// collapse legacy full-length toolbars into the compact quick row (once —
// everything else now lives in the application menus on line 1)
try {
  state.layout.toolbar = (state.layout.toolbar || []).filter((id) => id !== "import");
  if (!localStorage.getItem("agent-swarm-menus-v1") && state.layout.toolbar.length > 6) {
    const m = state.modes && state.modes[state.activeModeId];
    // NOTE: TOOLBAR_TOOLS isn't populated yet at this point in the boot
    // sequence, so don't reference it here — mode/default toolbars are valid.
    const quick = (m && m.layout && Array.isArray(m.layout.toolbar) && m.layout.toolbar.length <= 6 && [...m.layout.toolbar]) || [...defaultLayout().toolbar];
    state.layout.toolbar = quick;
  }
  localStorage.setItem("agent-swarm-menus-v1", "1");
} catch {}
// add the coding agent to pre-existing swarms that predate it
try {
  const hasCoder = state.agents.some((a) => /cipher|coder|code/i.test(a.name) || (a.profile.skills || []).includes("code-writer"));
  if (!hasCoder) {
    const t = agentTemplates().find((x) => x.key === "coder");
    const a = ensureAgentShape({
      id: uid(), name: t.name, emoji: t.emoji, color: t.color, img: t.img,
      persona: t.persona, task: t.task, subtasks: [], status: "working", statusNote: "ready to code",
      auto: true, busy: false, lastStep: 0, isNew: true,
      breakout: [{ role: "agent", name: t.name, content: t.breakoutText, ts: now() }],
      browser: blankBrowser(), profile: { bio: t.bio, personality: t.personality, skills: [...t.skills], capabilities: [...t.capabilities], connections: [...t.connections], integrations: [...t.integrations] },
    });
    state.agents.push(a);
    state.swarmHistory = state.swarmHistory || [];
    state.swarmHistory.push({ id: uid(), ts: now(), scope: "swarm", kind: "event", text: "Cipher (coding agent) joined the team — update applied." });
  }
} catch (e) { console.warn("coder migration failed", e); }
if (!state.selectedAgentId && state.agents[0]) state.selectedAgentId = state.agents[0].id;
if (!["chat","browser","task","profile","memory"].includes(state.sideTab)) state.sideTab = "chat";

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const slim = {
        ...state,
        agents: state.agents.map((a) => ({ ...a, busy: false, browser: { ...a.browser, loading: false } })),
      };
      localStorage.setItem(LS_KEY, JSON.stringify(slim));
    } catch (e) { console.warn("swarm save failed", e); }
  }, 250);
}

// Draft preservation: renderSide() rebuilds #swarmSideBody from scratch, which
// used to destroy the focused <input>/<textarea> mid-typing (clearing the
// textbox + stealing the cursor on every background agent step). We keep
// per-agent drafts here and restore value + focus + caret after each render.
let breakoutDrafts = {};
let browserUrlDrafts = {};
let taskDrafts = {};
let lastBreakoutAgentId = null;
let lastBrowserAgentId = null;
let lastTaskAgentId = null;
function captureInputState(body, selector) {
  const el = body.querySelector(selector);
  if (!el) return null;
  return {
    value: el.value,
    hadFocus: document.activeElement === el,
    start: (() => { try { return el.selectionStart; } catch { return null; } })(),
    end: (() => { try { return el.selectionEnd; } catch { return null; } })(),
  };
}
function restoreInputState(el, st) {
  if (!el || !st) return;
  el.value = st.value;
  if (st.hadFocus) {
    try {
      el.focus({ preventScroll: true });
      if (st.start != null && st.end != null && el.setSelectionRange) {
        try { el.setSelectionRange(st.start, st.end); } catch {}
      }
    } catch {}
  }
}

function agentById(id) { return state.agents.find((a) => a.id === id); }
function haic() { return state.haicId ? agentById(state.haicId) : null; }

// ---------------- browser engine ----------------
function normalizeUrl(u) {
  u = String(u || "").trim();
  if (!u) return "";
  if (/^(https?:|data:|about:)/i.test(u)) return u;
  if (/^[\w-]+(\.[\w-]+)+/.test(u)) return "https://" + u;
  return "https://" + u;
}

function extractPage(html, baseUrl) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script, style, noscript, template").forEach((el) => el.remove());
  let title = (doc.querySelector("title")?.textContent || "").trim();
  let text = "";
  try {
    if (window.Readability) {
      const clone = doc.cloneNode(true);
      const art = new window.Readability(clone).parse();
      if (art && art.textContent && art.textContent.trim().length > 200) {
        text = art.textContent.replace(/\s+/g, " ").trim();
        if (art.title) title = title || art.title;
      }
    }
  } catch (e) { console.warn("readability failed", e); }
  if (!text) {
    text = (doc.body?.innerText || doc.body?.textContent || "").replace(/\s+/g, " ").trim();
  }
  const links = [];
  const seen = new Set();
  doc.querySelectorAll("a[href]").forEach((a) => {
    const label = (a.textContent || "").replace(/\s+/g, " ").trim().slice(0, 90);
    let href = a.getAttribute("href");
    if (!href || href.startsWith("#") || href.startsWith("javascript:")) return;
    try {
      const abs = new URL(href, baseUrl).href;
      if (!/^https?:/i.test(abs)) return;
      if (seen.has(abs)) return;
      seen.add(abs);
      if (label) links.push({ label, url: abs });
    } catch {}
  });
  return { title: title || baseUrl, text: text.slice(0, 12000), links: links.slice(0, 60) };
}

async function fetchAndParse(url) {
  if (servicesCfg().firecrawl.ready) {
    try { return await firecrawlArticle(url); }
    catch (e) { console.warn("firecrawl failed, falling back to built-in reader", e); }
  }
  const r = getRoot();
  const sf = r.superFetch;
  const fetcher = sf ? (u) => sf(u) : (u) => fetch(u);
  const res = await fetcher(url);
  if (!res.ok) throw new Error("HTTP " + res.status);
  const ct = (res.headers?.get?.("content-type") || "").toLowerCase();
  if (!/html|text|\//.test(ct) && !ct.includes("text")) {
    // still try text
  }
  const html = await res.text();
  if (!html || html.length < 40) throw new Error("empty page");
  return extractPage(html.slice(0, 800000), url);
}

async function browserNavigate(agent, rawUrl, opts = {}) {
  const url = normalizeUrl(rawUrl);
  if (!url) throw new Error("empty url");
  const b = agent.browser;
  b.loading = true; b.error = ""; renderBrowserIfSelected(agent);
  try {
    const { title, text, links } = await fetchAndParse(url);
    b.url = url; b.title = title; b.text = text; b.links = links;
    if (!opts.keepHistory) {
      b.history = b.history.slice(0, b.hIndex + 1);
      b.history.push(url);
      b.hIndex = b.history.length - 1;
    }
    b.error = "";
    addLog(agent, `🌐 navigated → ${url} (${links.length} links, ${Math.round(text.length / 100) / 10}k chars)`);
  } catch (e) {
    console.warn("navigate failed", e);
    b.url = url; b.title = url; b.text = ""; b.links = [];
    b.error = "Couldn't fetch readable text (" + (e.message || e) + "). The live iframe may still show it — or try a search instead.";
    if (!opts.keepHistory) {
      b.history = b.history.slice(0, b.hIndex + 1);
      b.history.push(url);
      b.hIndex = b.history.length - 1;
    }
  } finally {
    b.loading = false;
    save(); renderRoster(); renderBrowserIfSelected(agent);
  }
}

async function browserSearch(agent, query) {
  query = String(query || "").trim();
  if (!query) throw new Error("empty query");
  const b = agent.browser;
  b.loading = true; b.error = ""; renderBrowserIfSelected(agent);
  try {
    if (servicesCfg().tavily.ready) {
      try {
        const t = await tavilySearch(query, { maxResults: 8 });
        b.url = "tavily:" + query;
        b.title = "🔎 Tavily: " + query;
        b.text = (t.answer ? `Answer: ${t.answer}\n\n` : "") + t.results.slice(0, 12).map((r, i) => `[${i}] ${r.title} — ${r.snippet}`).join("\n");
        if (!b.text) b.text = `No Tavily results for "${query}".`;
        b.links = t.results.slice(0, 40).map((r) => ({ label: r.title, url: r.url }));
        b.history = b.history.slice(0, b.hIndex + 1);
        b.history.push(b.url);
        b.hIndex = b.history.length - 1;
        addLog(agent, `🔎 Tavily searched "${query}" → ${t.results.length} results`);
        return;
      } catch (e) { console.warn("tavily failed, falling back to DuckDuckGo", e); }
    }
    const searchUrl = "https://lite.duckduckgo.com/lite/?q=" + encodeURIComponent(query);
    const r = getRoot();
    const sf = r.superFetch;
    const res = await (sf ? sf(searchUrl) : fetch(searchUrl));
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, "text/html");
    const links = [];
    doc.querySelectorAll("a").forEach((a) => {
      const href = a.getAttribute("href") || "";
      const label = (a.textContent || "").replace(/\s+/g, " ").trim().slice(0, 110);
      if (!label || label.length < 4) return;
      let m = href.match(/[?&]uddg=([^&]+)/);
      let target = null;
      if (m) { try { target = decodeURIComponent(m[1]); } catch {} }
      else if (/^https?:/i.test(href)) target = href;
      if (target && /^https?:/i.test(target) && !/duckduckgo\.com/i.test(target)) {
        if (!links.find((l) => l.url === target)) links.push({ label, url: target });
      }
    });
    b.url = searchUrl;
    b.title = "Search: " + query;
    b.text = links.length
      ? `Search results for "${query}" (${links.length}): ` + links.slice(0, 12).map((l, i) => `[${i}] ${l.label}`).join(" · ")
      : `No results parsed for "${query}". Try navigating directly to a site.`;
    b.links = links.slice(0, 40);
    b.history = b.history.slice(0, b.hIndex + 1);
    b.history.push(searchUrl);
    b.hIndex = b.history.length - 1;
    addLog(agent, `🔎 searched "${query}" → ${links.length} results`);
  } catch (e) {
    console.warn("search failed", e);
    b.error = "Search failed (" + (e.message || e) + "). Try a direct URL.";
  } finally {
    b.loading = false;
    save(); renderBrowserIfSelected(agent);
  }
}

function browserGo(agent, dir) {
  const b = agent.browser;
  const ni = b.hIndex + dir;
  if (ni < 0 || ni >= b.history.length) return;
  b.hIndex = ni;
  browserNavigate(agent, b.history[ni], { keepHistory: true });
}

// Safe calculator for agent calc tool (numbers + Math only, no globals)
function runCalc(expr) {
  expr = String(expr || "").trim().slice(0, 200);
  if (!expr) throw new Error("empty expression");
  if (!/^[0-9+\-*/().,%\s_a-zA-Z]+$/.test(expr)) throw new Error("invalid characters");
  if (/(__|constructor|prototype|process|global|window|document|fetch|import|require|eval|Function)/i.test(expr)) throw new Error("blocked");
  const fn = new Function("Math", `"use strict"; return (${expr});`);
  const v = fn(Math);
  if (typeof v !== "number" || !isFinite(v)) throw new Error("not a finite number");
  return Math.round(v * 1e6) / 1e6;
}

async function genImageForAgent(prompt) {
  const r = getRoot();
  const gen = r.textToImagePlugin || r.generateImage;
  if (!gen) throw new Error("image plugin not ready");
  const res = await gen(prompt);
  const url = res?.dataUrl || res?.url || (typeof res === "string" ? res : null);
  if (!url) throw new Error("no image URL returned");
  // upload dataURLs so they persist + render in chat
  if (url.startsWith("data:") && r.uploadPlugin) {
    try {
      const blob = await fetch(url).then((x) => x.blob());
      const up = await r.uploadPlugin(blob);
      if (up && up.url) return up.url;
    } catch {}
  }
  return url;
}

// ---------------- chat helpers ----------------
function postGroup(from, name, content, extra = {}) {
  const m = { id: uid(), from, name, content: String(content ?? ""), ts: now(), ...extra };
  state.group.push(m);
  if (state.group.length > 600) state.group = state.group.slice(-600);
  try {
    if (from === "user") logHistory("user", "message", String(content).slice(0, 400));
    else logHistory("swarm", from === "system" ? "event" : "message", name + ": " + String(content).slice(0, 400));
  } catch {}
  save(); renderGroup();
  return m;
}

function postBreakout(agent, role, content, nameOverride) {
  agent.breakout.push({ role, name: nameOverride || (role === "user" ? "You" : agent.name), content: String(content ?? ""), ts: now() });
  if (agent.breakout.length > 300) agent.breakout = agent.breakout.slice(-300);
  save();
  if (state.selectedAgentId === agent.id && state.sideTab === "chat") renderSide();
}

function addLog(agent, text) {
  agent.log = agent.log || [];
  agent.log.push({ t: now(), text });
  if (agent.log.length > 120) agent.log = agent.log.slice(-120);
  save();
  renderActivity();
  if (state.selectedAgentId === agent.id && state.sideTab === "task") renderSide();
}

function otherAgentsLine(excludeId) {
  return state.agents.filter((a) => a.id !== excludeId)
    .map((a) => `- ${a.emoji} ${a.name}${a.id === state.haicId ? " (HAIC 👑)" : ""}: task="${(a.task || "").slice(0, 140)}" status=${a.status}${a.statusNote ? " (" + a.statusNote.slice(0, 90) + ")" : ""}`).join("\n") || "(no other agents — suggest spawning one if the task is big)";
}

function browserSummary(agent) {
  const b = agent.browser;
  if (!b.url) return "No page open yet. Use browser_action search/navigate to research.";
  const excerpt = (b.text || "(no readable text — site may block scraping; try the live iframe or another source)").slice(0, 2500);
  const linkLines = (b.links || []).slice(0, 18).map((l, i) => `[${i}] ${l.label} → ${l.url}`).join("\n");
  return `Current tab: ${b.url}\nTitle: ${b.title}\nExcerpt: ${excerpt}\nLinks:\n${linkLines || "(none)"}${b.error ? "\nNote: " + b.error : ""}`;
}

// ---------------- agent engine ----------------
function buildAgentInstruction(agent) {
  ensureAgentShape(agent);
  const h = haic();
  const groupRecent = state.group.slice(-14).map((m) => {
    if (m.from === "system") return `[system]: ${m.content}`;
    if (m.from === "user") return `[User]: ${m.content}`;
    return `[${m.name}]: ${m.content}`;
  }).join("\n");
  const breakoutRecent = agent.breakout.slice(-8).map((m) => `[${m.name}]: ${m.content}`).join("\n");
  const subtaskLine = (agent.subtasks && agent.subtasks.length)
    ? `Assigned subtasks (do these first):\n` + agent.subtasks.map((t, i) => `${i + 1}. ${t.from ? `(${t.from}) ` : ""}${t.text}`).join("\n")
    : "No assigned subtasks.";
  const haicBlock = h
    ? (h.id === agent.id
      ? `YOU ARE THE HAIC (Head Agent in Charge) 👑. The user is ${state.away ? "AWAY — you are in charge" : "present but wants you to lead"}. Coordinate: split work, assign subtasks with assign_tasks:[{"agent":"Name","task":"..."}], unblock others, verify completion, and summarize for the user. Be decisive and brief. You also curate SWARM COLLECTIVE MEMORY below: add durable facts/lessons via swarm_memory_add, and approve pending items in the Memory view.`
      : `The HAIC is ${h.emoji} ${h.name}. Follow their directives in the group chat. If they assign you a subtask, do it first. If they say the task is done, wrap up unless you see a real gap. You may propose swarm lessons via swarm_memory_add (HAIC reviews them).`)
    : `No HAIC designated. Coordinate peer-to-peer in the group chat.`;
  const prof = agent.profile || blankProfile();
  const profLine = [
    prof.bio ? "Bio: " + String(prof.bio).slice(0, 500) : "",
    prof.personality ? "Personality: " + String(prof.personality).slice(0, 300) : "",
    (prof.capabilities||[]).length ? "Capabilities: " + prof.capabilities.slice(0,8).join("; ").slice(0,400) : "",
    (prof.connections||[]).length ? "Connections: " + prof.connections.slice(0,8).join("; ").slice(0,300) : "",
    (prof.integrations||[]).length ? "Integrations: " + prof.integrations.slice(0,8).join("; ").slice(0,300) : "",
  ].filter(Boolean).join("\n") || "(no profile details yet)";
  const skillLine = agentSkillInstructions(agent) || "(no skills equipped — ask the user to equip some in the Skills library)";
  const memShort = (agent.memory.short||[]).slice(-6).map((m) => "- " + m.text).join("\n") || "(none)";
  const memLong = (agent.memory.long||[]).slice(-10).map((m) => "- " + m.text).join("\n") || "(nothing learned yet)";
  const swarmFacts = (state.swarmMemory.facts||[]).filter((m)=>!m.pending).slice(-8).map((m) => "- " + m.text + " (" + m.by + ")").join("\n") || "(none)";
  const swarmLessons = (state.swarmMemory.lessons||[]).filter((m)=>!m.pending).slice(-8).map((m) => "- " + m.text + " (" + m.by + ")").join("\n") || "(none)";
  const userLessons = (state.userHistory||[]).slice(-5).map((e) => "- " + e.text).join("\n") || "(none)";
  return `You are ${agent.name} ${agent.emoji}, a browser-operator agent in a collaborative swarm. Stay in character but be useful and concise.
AGENT PROFILE:
${profLine}
YOUR SKILLS (use them; cite which you used in thinking):
${skillLine}
YOUR MAIN TASK (multi-step — keep working until done): ${agent.task || "(no task set — ask the user for one)"}
${subtaskLine}
Status: ${agent.status}${agent.statusNote ? ` — ${agent.statusNote}` : ""}
${haicBlock}
${state.away ? "USER IS AWAY 🌙: do not ask the user questions. Make your best call, coordinate via group chat, and keep pushing the task to done." : "User is present. You may ask ONE short clarifying question at most, then proceed."}

YOUR SHORT-TERM MEMORY (recent working notes):
${memShort}

YOUR LONG-TERM MEMORY (durable learnings):
${memLong}

SWARM COLLECTIVE MEMORY — facts (curated by HAIC):
${swarmFacts}

SWARM COLLECTIVE MEMORY — lessons/rules:
${swarmLessons}

WHAT WE KNOW ABOUT THE USER (accumulated):
${userLessons}

YOUR BROWSER TAB (you control it via browser_action):
${browserSummary(agent)}

RECENT GROUP CHAT (main thread — all agents + user coordinate here):
${groupRecent || "(empty)"}

YOUR PRIVATE BREAKOUT (1:1 with user):
${breakoutRecent || "(empty)"}

OTHER AGENTS:
${otherAgentsLine(agent.id)}

RULES:
- Prefer doing over asking. Your toolbox: browser_action search/navigate/click for the web (Tavily answers when connected), fetch for docs/APIs/raw files (Firecrawl markdown when connected), calc for precise math, gen_image for mockups, gemini_ask for a second-opinion model, github to report results / deliver code to the user's GitHub repo. Use search first, then navigate/click by index.
- FIELD WORK: you have no shell. For files/builds/tests/screenshots: post a group_message starting with "FIELD TASK:" (who should run it, exact paths/commands/expected output) so the 🌐 External Field Agent can claim it.
- Post progress to group_message ONLY when you have something new: findings with URLs, a draft, code + verification steps, a handoff (@Name), a blocker, or completion. Otherwise null. Keep group messages under 120 words.
- private_message is for 1:1 breakout replies. Usually null unless the user spoke to you privately.
- If the user's goal is unclear AND the group chat has no goal yet, post ONE short group_message asking for the goal, then wait (no browser spam).
- NEVER invent URLs, APIs, SHAs, or test results. Only cite URLs from your tab links or the group chat.
- Mark task_status "done" only when the deliverable is actually in the chat. "blocked" only with a concrete reason + what you need.
- GITHUB DELIVERY: only use the github browser_action when the user asked for a GitHub post/delivery (or your task explicitly says so). report = opens an issue; code = commits files[] ({path, content} — required) to a dedicated swarm/... branch and opens a PR into the base branch. Omit mode to auto-pick (files → code, else report). If it fails with "not configured", tell the user to open 🐙 GitHub in the 🧰 Tools menu and connect their own repo.
  - PREMIUM SERVICES: search/fetch automatically use Tavily + Firecrawl when the user connects keys in 🧰 Tools → 🔌 Services (better answers + clean markdown, automatic fallback otherwise). gemini_ask queries Google Gemini as a second-opinion model — use it when you want a fresh take or the main model is stuck. If it fails with "not configured", tell the user to open 🧰 Tools → 🔌 Services and follow the 4-step setup.
- LEARNING: when you pick up a durable fact about the user/task/domain, set memory_add to one sentence. When you learn a reusable skill, set learned_skill to its name. When something belongs in swarm memory, set swarm_memory_add (HAIC approves non-HAIC proposals).

Respond with JSON ONLY (no markdown fences, no commentary):
{"thinking":"...","group_message":"...|null","private_message":"...|null","browser_action":null|{"type":"search","query":"..."}|{"type":"navigate","url":"..."}|{"type":"click","index":0}|{"type":"fetch","url":"..."}|{"type":"gemini_ask","prompt":"..."}|{"type":"calc","expr":"(1200-89)*1.07"}|{"type":"gen_image","prompt":"..."}|{"type":"github","mode":"report|code","title":"short description","task":"what you were asked","result":"full output","files":[{"path":"src/x.js","content":"..."}] ,"next":"what should happen next","type":"research|code|schema|prompt|status","confidence":"high|medium|low","branch":"short-task-name"},"assign_tasks":[{"agent":"Name","task":"..."}],"task_status":"working|done|blocked","status_note":"<=8 words","learned_skill":"...|null","memory_add":"...|null","swarm_memory_add":"...|null"}`;
}

function extractJson(text) {
  const t = String(text || "").trim()
    .replace(/^```(json)?/i, "").replace(/```$/, "").trim();
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("no JSON object found");
  return JSON.parse(t.slice(start, end + 1));
}

let runningCount = 0;

async function agentStep(agentId, opts = {}) {
  const agent = agentById(agentId);
  if (!agent || agent.busy) return;
  if (runningCount >= 2 && !opts.forced) return; // cap parallel LLM calls
  agent.busy = true; runningCount++;
  agent.lastStep = now();
  renderRoster();
  const r = getRoot();
  try {
    if (!r.aiTextPlugin) throw new Error("ai-text-plugin not ready");
    const instruction = buildAgentInstruction(agent);
    const raw = await r.aiTextPlugin({ instruction, stopSequences: ["\n\n\n"] });
    const text = (raw?.generatedText ?? raw?.text ?? String(raw || "")).trim();
    let plan;
    try { plan = extractJson(text); }
    catch {
      // fallback: treat as a group message so the agent still speaks
      plan = { thinking: text.slice(0, 300), group_message: text.slice(0, 900), private_message: null, browser_action: null, assign_tasks: [], task_status: "working", status_note: "replied" };
    }

    if (plan.status_note) agent.statusNote = String(plan.status_note).slice(0, 90);
    if (plan.task_status === "done" || plan.task_status === "blocked") {
      agent.status = plan.task_status;
      if (plan.task_status === "done") agent.auto = false;
    } else if (agent.status === "done" || agent.status === "blocked") {
      agent.status = "working";
    }

    // browser action first (so next message can reference it)
    if (plan.browser_action && plan.browser_action.type) {
      const ba = plan.browser_action;
      try {
        if (ba.type === "search") await browserSearch(agent, ba.query);
        else if (ba.type === "navigate") await browserNavigate(agent, ba.url);
        else if (ba.type === "click") {
          const link = agent.browser.links[Number(ba.index)];
          if (link) await browserNavigate(agent, link.url);
          else addLog(agent, "⚠️ click index out of range: " + ba.index);
        }
        else if (ba.type === "fetch") {
          const url = normalizeUrl(ba.url || "");
          if (!url) throw new Error("empty fetch url");
          addLog(agent, `📥 fetching ${url}`);
          try {
            const { title, text, links } = await fetchAndParse(url);
            agent.browser.url = url; agent.browser.title = title;
            agent.browser.text = text; agent.browser.links = links;
            agent.browser.history = agent.browser.history.slice(0, agent.browser.hIndex + 1);
            agent.browser.history.push(url); agent.browser.hIndex = agent.browser.history.length - 1;
            addLog(agent, `📥 fetched → ${title.slice(0, 80)} (${links.length} links)`);
          } catch (e) { addLog(agent, "⚠️ fetch failed: " + (e.message || e)); }
          save(); renderBrowserIfSelected(agent);
        }
        else if (ba.type === "calc") {
          const expr = String(ba.expr || ba.query || "").slice(0, 200);
          try {
            const val = runCalc(expr);
            addLog(agent, `🧮 ${expr} = ${val}`);
            // stash in short-term memory so the next step can quote it
            agent.memory = agent.memory || blankMemory();
            agent.memory.short.push({ text: `calc: ${expr} = ${val}`, by: agent.name, ts: now() });
            if (agent.memory.short.length > 24) agent.memory.short = agent.memory.short.slice(-24);
            if (plan.group_message) plan.group_message += `\n\n🧮 \`${expr}\` = **${val}**`;
          } catch (e) { addLog(agent, "⚠️ calc failed (" + expr + "): " + (e.message || e)); }
        }
        else if (ba.type === "gen_image") {
          const prompt = String(ba.prompt || ba.query || "").slice(0, 500);
          if (prompt) {
            try {
              addLog(agent, "🎨 generating image…");
              const url = await genImageForAgent(prompt);
              addLog(agent, "🎨 image ready");
              const tag = `\n\n🎨 image: ![${esc(prompt.slice(0, 60))}](${url})`;
              plan.group_message = (plan.group_message ? plan.group_message + tag : `Generated image for "${prompt}": ${url}`);
            } catch (e) { addLog(agent, "⚠️ gen_image failed: " + (e.message || e)); }
          }
        }
        else if (ba.type === "gemini_ask" || ba.type === "gemini") {
          const prompt = String(ba.prompt || ba.query || "").slice(0, 4000);
          if (!prompt) { addLog(agent, "⚠️ gemini_ask needs a prompt"); }
          else {
            try {
              addLog(agent, "✨ asking Gemini…");
              const ans = await geminiGenerate(prompt);
              addLog(agent, "✨ Gemini answered");
              agent.memory = agent.memory || blankMemory();
              agent.memory.short.push({ text: `gemini: ${prompt.slice(0, 80)} → ${ans.slice(0, 200)}`, by: agent.name, ts: now() });
              if (agent.memory.short.length > 24) agent.memory.short = agent.memory.short.slice(-24);
              const tag = `\n\n✨ Gemini: ${ans.slice(0, 1500)}`;
              plan.group_message = plan.group_message ? plan.group_message + tag : `✨ Gemini answer to "${prompt.slice(0, 80)}":\n${ans.slice(0, 1500)}`;
            } catch (e) {
              addLog(agent, "⚠️ gemini failed: " + (e.message || e));
              const warn = `⚠️ gemini_ask failed: ${e.message || e}`;
              plan.group_message = plan.group_message ? plan.group_message + "\n\n" + warn : warn;
            }
          }
        }
        else if (["github", "github_report", "report_to_github", "github_bridge_post"].includes(ba.type)) {
          const sub = String(ba.mode || "").toLowerCase();
          const fl = Array.isArray(ba.files) ? ba.files : [];
          const gmode = sub === "report" ? "report" : sub === "code" ? "code" : (fl.length ? "code" : "report");
          try {
            addLog(agent, `🐙 posting to GitHub (${gmode})…`);
            const gres = await githubPost({
              mode: gmode, title: ba.title, task: ba.task || agent.task, result: ba.result,
              files: fl, next: ba.next, type: ba.type_label || ba.typeLabel || ba.type,
              confidence: ba.confidence, branch: ba.branch,
              agents: [agent.name, ...state.agents.filter((a) => a.id !== agent.id && a.status !== "done").slice(0, 4).map((a) => a.name)],
            });
            addLog(agent, `🐙 GitHub ${gres.mode === "code" ? "PR" : "issue"} ready: ${gres.url}`);
            const tag = `\n\n🐙 GitHub ${gres.mode === "code" ? "PR" : "issue"}: ${gres.url}`;
            plan.group_message = plan.group_message ? plan.group_message + tag : `Posted to GitHub (${gres.mode}): ${gres.url}`;
          } catch (e) {
            addLog(agent, "⚠️ github post failed: " + (e.message || e));
            const warn = `⚠️ GitHub post failed: ${e.message || e}`;
            plan.group_message = plan.group_message ? plan.group_message + "\n\n" + warn : warn;
          }
        }
      } catch (e) { addLog(agent, "⚠️ browser action failed: " + (e.message || e)); }
    }

    // spam guard: don't let idle agents pile on "what's the goal?" / duplicates
    if (plan.group_message) {
      const t = String(plan.group_message).toLowerCase();
      const recent = state.group.slice(-5).map((m) => String(m.content || "").toLowerCase());
      const hasUserSpoken = state.group.some((m) => m.from === "user");
      const asksForGoal = /goal|objective|standing by|waiting for|what.*(team|we).*(\?|$)|ready to (build|dive|roll)/.test(t);
      const alreadyAsked = recent.some((c) => /goal|objective|standing by|waiting for|what's the goal|ready to (build|dive|roll)|give (me|us)/.test(c));
      const words = new Set(t.split(/\W+/).filter((w) => w.length > 3));
      const dup = recent.some((c) => {
        const cw = c.split(/\W+/).filter((w) => w.length > 3);
        if (!cw.length || !words.size) return false;
        const overlap = cw.filter((w) => words.has(w)).length / Math.max(words.size, 1);
        return overlap > 0.55;
      });
      if ((!hasUserSpoken && asksForGoal && alreadyAsked) || dup) {
        addLog(agent, "🔇 suppressed duplicate group message (anti-spam)");
        plan.group_message = null;
      }
    }

    if (plan.private_message) postBreakout(agent, "agent", plan.private_message);
    if (plan.group_message) postGroup("agent", agent.name, plan.group_message, { agentId: agent.id, emoji: agent.emoji });

    // HAIC delegation (allow any agent, but HAIC is instructed to use it)
    if (Array.isArray(plan.assign_tasks)) {
      for (const t of plan.assign_tasks.slice(0, 4)) {
        const target = state.agents.find((a) => a.name.toLowerCase() === String(t.agent || "").toLowerCase() || String(t.agent || "").toLowerCase().includes(a.name.toLowerCase()));
        if (target && t.task) {
          target.subtasks = target.subtasks || [];
          target.subtasks.push({ text: String(t.task).slice(0, 400), from: agent.name, ts: now() });
          if (target.status === "done") target.status = "working";
          postGroup("system", "system", `📌 ${agent.name} → ${target.name}: ${t.task}`);
        }
      }
    }

    if ((plan.group_message || plan.private_message) && agent.isNew) agent.isNew = false;
    // short-term working note (quiet, no history spam)
    try {
      const th = String(plan.thinking || "").trim().slice(0, 180);
      if (th) {
        agent.memory = agent.memory || blankMemory();
        const last = agent.memory.short[agent.memory.short.length - 1];
        if (!last || last.text !== th) {
          agent.memory.short.push({ text: th, by: agent.name, ts: now() });
          if (agent.memory.short.length > 24) agent.memory.short = agent.memory.short.slice(-24);
        }
      }
    } catch {}
    // agent self-learning (limited self-mod: additive only, user/HAIC can edit or remove)
    if (plan.learned_skill) {
      const raw = String(plan.learned_skill).trim().slice(0, 120);
      if (raw && raw.toLowerCase() !== "null") {
        ensureAgentShape(agent);
        const match = (state.skills || []).find((s) => s.id.toLowerCase() === raw.toLowerCase() || s.name.toLowerCase() === raw.toLowerCase());
        const addId = match ? match.id : ("custom:" + raw.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40));
        if (!agent.profile.skills.includes(addId) && agent.profile.skills.length < 20) {
          agent.profile.skills.push(addId);
          if (!match) {
            state.skills.push({ id: addId, name: raw.slice(0, 40), icon: "🌱", desc: "Self-learned by " + agent.name, instructions: raw.slice(0, 300), enabled: true, preset: false, learnedBy: agent.name });
          }
          addLog(agent, "🌱 learned skill: " + (match ? match.name : raw));
          logHistory("agent:" + agent.id, "skill", "learned skill: " + raw);
          postGroup("system", "system", "🌱 " + agent.name + " learned a new skill: " + (match ? match.name : raw));
        }
      }
    }
    if (plan.memory_add) {
      const mt = String(plan.memory_add).trim().slice(0, 400);
      if (mt && mt.toLowerCase() !== "null") {
        addAgentMemory(agent, "long", mt, agent.name);
        addLog(agent, "🧠 memorized: " + mt.slice(0, 140));
      }
    }
    if (plan.swarm_memory_add) {
      const st = String(plan.swarm_memory_add).trim().slice(0, 500);
      if (st && st.toLowerCase() !== "null") {
        const rec = addSwarmMemory(st, agent.name);
        if (rec) addLog(agent, (rec.pending ? "📝 proposed swarm memory (pending HAIC): " : "🧠 added swarm memory: ") + st.slice(0, 140));
      }
    }
    addLog(agent, `🧠 ${String(plan.thinking || "").slice(0, 220)}`);
    save(); renderRoster(); renderSide();
  } catch (e) {
    console.error("agentStep failed", e);
    addLog(agent, "⚠️ step failed: " + (e.message || e));
    postBreakout(agent, "system", "Step failed: " + (e.message || e) + ". I'll retry on the next tick.");
  } finally {
    agent.busy = false; runningCount--;
    renderRoster();
  }
}

async function replyPrivate(agent, userText) {
  postBreakout(agent, "user", userText);
  agent.busy = true; renderRoster(); renderSide();
  try {
    const r = getRoot();
    const instruction = `You are ${agent.name} ${agent.emoji}. Persona: ${agent.persona || ""}\nYour task: ${agent.task || "(none)"}\nBrowser: ${browserSummary(agent)}\nGroup context (last 6):\n${state.group.slice(-6).map((m) => `[${m.name}]: ${m.content}`).join("\n")}\nPrivate 1:1 history:\n${agent.breakout.slice(-10).map((m) => `[${m.name}]: ${m.content}`).join("\n")}\n\nThe user just said privately: ${userText}\nReply as ${agent.name} in 1-3 short paragraphs. If it affects the team, also suggest what you'll post to the group. Reply text only, no JSON.`;
    const raw = await r.aiTextPlugin({ instruction });
    const text = (raw?.generatedText ?? raw?.text ?? "").trim() || "(no reply)";
    postBreakout(agent, "agent", text);
  } catch (e) {
    postBreakout(agent, "system", "Reply failed: " + (e.message || e));
  } finally {
    agent.busy = false; renderRoster(); renderSide();
  }
}

// auto ticker
setInterval(() => {
  try {
    const t = now();
    for (const a of state.agents) {
      if (!a.auto || a.busy || a.status === "done") continue;
      const cooldown = state.away ? 5000 : 11000;
      if (t - (a.lastStep || 0) < cooldown) continue;
      agentStep(a.id);
      break; // one launch per tick; runningCount caps the rest
    }
  } catch (e) { console.warn(e); }
}, 3500);

// ---------------- UI ----------------
// hoisted UI bindings (assigned inside ensureShell, used by top-level renderers)
let buildToolbar = () => {};
let buildMenus = () => {};
let applyBranding = () => {};
let applyLayout = () => {};
let TOOLBAR_TOOLS = [];

function ensureShell() {
  if ($("#swarmRoot")) return;
  const style = document.createElement("style");
  style.id = "swarmStyle";
  style.textContent = `
#swarmRoot{
  --bits-primary:${esc(state.branding.primary)}; --bits-secondary:${esc(state.branding.secondary)};
  --bits-accent:${esc(state.branding.accent)}; --bits-bg:${esc(state.branding.bg)};
  --bits-panel:${esc(state.branding.panel)}; --bits-card:${esc(state.branding.card)};
  --bits-text:${esc(state.branding.text)}; --bits-font:${state.branding.font};
  --bits-radius:${Number(state.branding.radius) || 10}px;
  position:fixed;inset:0;z-index:50;display:flex;flex-direction:column;
  background:var(--bits-bg);color:var(--bits-text);font-family:var(--bits-font);
}
#swarmRoot button{cursor:pointer;font-family:inherit}
#swarmTopbar{display:flex;flex-direction:column;gap:.35rem;padding:.5rem .75rem;background:linear-gradient(180deg,var(--bits-secondary),color-mix(in srgb,var(--bits-secondary) 70%,black));border-bottom:2px solid var(--bits-primary)}
#swarmMenuRow{display:flex;align-items:center;gap:.5rem;flex-wrap:wrap}
#swarmToolbarRow{display:flex;align-items:center;gap:.4rem;flex-wrap:wrap}
#swarmMenus{display:flex;gap:.4rem;flex-wrap:wrap;align-items:center}
.swarmMenu{position:relative}
.swarmMenuDrop{position:absolute;top:calc(100% + 4px);left:0;min-width:230px;background:var(--bits-card);border:1px solid #39424b;border-radius:10px;padding:.3rem;z-index:300;box-shadow:0 8px 24px rgba(0,0,0,.45);display:flex;flex-direction:column;gap:.15rem}
.swarmMenuDrop button{text-align:left;width:100%;background:transparent;border-color:transparent}
.swarmMenuDrop button:hover{background:#222a31;border-color:var(--bits-primary)}
#swarmBrand{display:flex;align-items:center;gap:.5rem;min-width:0}
#swarmBrand img{width:34px;height:34px;border-radius:8px;background:transparent;object-fit:contain;flex-shrink:0}
#swarmBrand .co{line-height:1.1;min-width:0}
#swarmBrand .co b{font-size:.92rem;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#swarmBrand .co span{font-size:.7rem;opacity:.75;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bitsBadge{display:inline-block;background:var(--bits-primary);color:#1a1200;font-weight:800;font-size:.62rem;border-radius:5px;padding:.05rem .35rem;margin-left:.35rem;vertical-align:middle;letter-spacing:.04em}
#swarmBrand .co b .bitsBadge{display:inline-block}
#swarmFooter{display:flex;align-items:center;gap:.5rem;padding:.3rem .75rem;font-size:.7rem;opacity:.95;border-top:2px solid var(--bits-primary);background:color-mix(in srgb,var(--bits-panel) 82%,black);flex-wrap:wrap}
#swarmFooter .circuits{flex-grow:1;height:8px;min-width:40px;opacity:.8;background-image:radial-gradient(circle at 3px 4px,var(--bits-primary) 1.6px,transparent 1.7px),linear-gradient(90deg,transparent 0 6px,var(--bits-primary) 6px 8px,transparent 8px 14px),linear-gradient(90deg,transparent 0 6px,var(--bits-primary) 6px 8px,transparent 8px 20px);background-size:22px 8px,44px 2px,60px 2px;background-position:0 0,0 1px,0 5px;background-repeat:repeat-x}
#swarmTopbar .spacer{flex-grow:1}
#swarmTopbar button,#swarmTopbar select{background:#222a31;color:var(--bits-text);border:1px solid #39424b;border-radius:var(--bits-radius);padding:.3rem .55rem;font-size:.82rem}
#swarmTopbar button.on{background:#2f6f4f;border-color:#2f6f4f}
#swarmTopbar button.warn.on{background:#7a4a12;border-color:var(--bits-primary)}
#swarmTopbar button.primary{background:var(--bits-primary);border-color:var(--bits-primary);color:#1a1200;font-weight:700}
#swarmTopbar .toolbarSep{opacity:.4;font-size:.8rem}
#swarmLayout{flex-grow:1;display:flex;min-height:0}
#swarmRoster{width:${state.layout.left}px;min-width:180px;max-width:520px;flex-shrink:0;overflow-y:auto;border-right:1px solid #2a3138;padding:.5rem;display:flex;flex-direction:column;gap:.5rem;background:var(--bits-panel)}
#swarmMain{flex-grow:1;display:flex;flex-direction:column;min-width:200px;background:var(--bits-bg)}
#swarmSide{width:${state.layout.right}px;min-width:260px;max-width:720px;flex-shrink:0;border-left:1px solid #2a3138;display:flex;flex-direction:column;min-height:0;background:var(--bits-panel)}
.swarmDrag{flex-shrink:0;width:7px;cursor:ew-resize;background:transparent;position:relative;z-index:5}
.swarmDrag::after{content:"";position:absolute;inset:0 2px;background:transparent;border-radius:3px}
.swarmDrag:hover::after,.swarmDrag.active::after{background:var(--bits-primary)}
.agentCard{background:var(--bits-card);border:1px solid #2e363e;border-radius:var(--bits-radius);padding:.5rem;cursor:pointer}
.agentCard.sel{border-color:var(--bits-primary)}
.agentCard.dragging{opacity:.45;outline:2px dashed var(--bits-primary)}
.agentCard .row1{display:flex;align-items:center;gap:.5rem}
.agentCard .av{width:34px;height:34px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:1.2rem;flex-shrink:0}
.agentCard .dragHandle{cursor:grab;opacity:.5;padding:0 .2rem;user-select:none}
.agentCard .nm{font-weight:700;font-size:.9rem}
.agentCard .st{font-size:.72rem;opacity:.85}
.agentCard .task{font-size:.74rem;opacity:.75;margin-top:.25rem;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.agentCard .btns{display:flex;gap:.25rem;margin-top:.4rem;flex-wrap:wrap}
.agentCard .btns button{font-size:.7rem;background:#262e36;border:1px solid #39424b;color:#dfe6ec;border-radius:6px;padding:.15rem .4rem}
.agentCard .btns button.on{background:#2f6f4f;border-color:#2f6f4f}
.dot{width:9px;height:9px;border-radius:50%;display:inline-block;margin-right:.25rem}
.dot.working{background:var(--bits-accent)}.dot.done{background:#8a94a0}.dot.blocked{background:#e05252}.dot.paused{background:#c9a13b}
#swarmFeed{flex-grow:1;overflow-y:auto;padding:.75rem;display:flex;flex-direction:column;gap:.5rem;min-height:120px}
.msg{background:var(--bits-card);border:1px solid #2e363e;border-radius:var(--bits-radius);padding:.5rem .6rem;max-width:100%}
.msg .head{font-size:.75rem;opacity:.85;margin-bottom:.2rem;display:flex;gap:.4rem;align-items:center}
.msg .head b{cursor:pointer}
.msg .body{font-size:.88rem;line-height:1.45;white-space:pre-wrap;word-break:break-word}
.msg.user{align-self:flex-end;background:#23405e;border-color:#2f5b87;max-width:88%}
.msg.system{align-self:center;background:transparent;border-style:dashed;opacity:.9;font-size:.8rem;max-width:92%}
#swarmActivity{border-top:1px dashed #2a3138;padding:.35rem .75rem;font-size:.74rem;max-height:96px;overflow-y:auto;display:flex;flex-direction:column;gap:.2rem;background:color-mix(in srgb,var(--bits-panel) 80%,black)}
#swarmActivity div{opacity:.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#swarmActivity b{color:var(--bits-primary)}
#swarmInputBar{display:flex;gap:.4rem;padding:.6rem;border-top:1px solid #2a3138}
#swarmInput{flex-grow:1;background:var(--bits-card);color:var(--bits-text);border:1px solid #39424b;border-radius:8px;padding:.55rem;min-height:2.6rem;max-height:30vh;resize:vertical;font-size:.9rem;font-family:inherit}
#swarmSideTabs{display:flex;gap:.25rem;padding:.5rem;border-bottom:1px solid #2a3138}
#swarmSideTabs button{flex-grow:1;background:#222a31;border:1px solid #39424b;color:#dfe6ec;border-radius:6px;padding:.3rem;font-size:.78rem}
#swarmSideTabs button.on{background:#333d46;border-color:var(--bits-primary)}
#swarmSideBody{flex-grow:1;overflow-y:auto;padding:.6rem;min-height:0}
.bAddr{display:flex;gap:.3rem;margin-bottom:.4rem}
.bAddr input{flex-grow:1;min-width:0;background:#0f1317;color:#cfe3ff;border:1px solid #39424b;border-radius:6px;padding:.35rem;font-size:.78rem}
.bAddr button,.bRow button{background:#222a31;border:1px solid #39424b;color:#dfe6ec;border-radius:6px;padding:.3rem .45rem;font-size:.78rem}
.bRow{display:flex;gap:.3rem;margin-bottom:.4rem;flex-wrap:wrap;align-items:center}
.bFrame{width:100%;height:300px;border:1px solid #39424b;border-radius:8px;background:#fff}
.bReader{font-size:.8rem;line-height:1.5;background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.5rem;white-space:pre-wrap;word-break:break-word;max-height:280px;overflow-y:auto}
.bLinks{display:flex;flex-direction:column;gap:.25rem;margin-top:.4rem}
.bLinks button{text-align:left;background:var(--bits-card);border:1px solid #2e363e;color:#cfe3ff;border-radius:6px;padding:.3rem .45rem;font-size:.75rem}
.taskBox{width:100%;background:#0f1317;color:var(--bits-text);border:1px solid #39424b;border-radius:8px;padding:.45rem;font-size:.82rem;min-height:4rem;font-family:inherit}
.logBox{font-size:.74rem;opacity:.9;display:flex;flex-direction:column;gap:.25rem;margin-top:.4rem}
.logBox div{background:#0f1317;border:1px solid #242c33;border-radius:6px;padding:.3rem .45rem}
.modalBg{position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:200;display:flex;align-items:center;justify-content:center;padding:1rem}
.modal{background:var(--bits-card);border:1px solid #39424b;border-radius:12px;padding:1rem;width:560px;max-width:100%;max-height:90vh;overflow-y:auto;color:var(--bits-text);font-family:var(--bits-font)}
.modal input,.modal textarea,.modal select{width:100%;background:#0f1317;color:var(--bits-text);border:1px solid #39424b;border-radius:6px;padding:.45rem;margin:.25rem 0;font-size:.85rem;font-family:inherit}
.toolRow{display:flex;align-items:center;gap:.4rem;background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.35rem .5rem;margin-bottom:.3rem;cursor:grab;font-size:.82rem}
.toolRow.dragging{opacity:.45;outline:2px dashed var(--bits-primary)}
.toolRow .grip{opacity:.5}
.toolRow button{background:#222a31;border:1px solid #39424b;color:#fff;border-radius:6px;padding:.1rem .45rem}
.swarmLogoPreview{width:56px;height:56px;border-radius:12px;background:#fff;object-fit:contain;border:1px solid #39424b}
@media (max-width:980px){#swarmLayout{flex-direction:column;overflow-y:auto}#swarmRoster,#swarmSide{width:100%;min-width:0;max-width:none;overflow:visible}#swarmMain{min-height:70vh}#swarmFeed{max-height:60vh;min-height:30vh}.swarmDrag{display:none}#swarmBrand .co span#swarmCoTag{display:none}}
#swarmQuickBar{display:flex;gap:.35rem;padding:.35rem .75rem;border-bottom:1px solid #2a3138;flex-wrap:wrap;background:color-mix(in srgb,var(--bits-panel) 70%,black)}
#swarmQuickBar button{font-size:.72rem;background:#222a31;border:1px solid #39424b;color:#dfe6ec;border-radius:20px;padding:.2rem .6rem}
#swarmQuickBar button:hover{border-color:var(--bits-primary)}
#swarmModeBadge{font-size:.74rem;background:#222a31;border:1px solid var(--bits-primary);border-radius:20px;padding:.15rem .55rem;white-space:nowrap}
.skillRow{display:flex;gap:.4rem;align-items:flex-start;background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.45rem;margin-bottom:.35rem;font-size:.8rem}
.skillRow input[type=checkbox]{width:auto;margin-top:.2rem}
.modeCard{background:#0f1317;border:1px solid #2a3138;border-radius:10px;padding:.55rem;margin-bottom:.45rem}
.modeCard.active{border-color:var(--bits-primary)}
.histTabs{display:flex;gap:.3rem;margin-bottom:.45rem;flex-wrap:wrap}
.histTabs button{background:#222a31;border:1px solid #39424b;color:#dfe6ec;border-radius:6px;padding:.25rem .55rem;font-size:.78rem}
.histTabs button.on{background:#333d46;border-color:var(--bits-primary)}
.kvGrid{display:grid;grid-template-columns:1fr;gap:.25rem}
.chip{display:inline-block;background:#222a31;border:1px solid #39424b;border-radius:20px;padding:.1rem .5rem;font-size:.72rem;margin:.1rem .15rem .1rem 0}
`;
  document.head.appendChild(style);

  const root = document.createElement("div");
  root.id = "swarmRoot";
  root.innerHTML = `
<div id="swarmTopbar">
  <div id="swarmMenuRow">
    <div id="swarmBrand"><img id="swarmLogo" alt="logo"><div class="co"><b id="swarmCoName"></b><span id="swarmCoTag"></span></div></div>
    <span id="swarmModeBadge" title="Active workspace mode"></span><span id="swarmHaicBadge" style="font-size:.78rem;opacity:.9"></span>
    <span class="spacer"></span>
    <span id="swarmMenus"></span>
  </div>
  <div id="swarmToolbarRow"><span id="swarmToolbar" style="display:flex;gap:.4rem;flex-wrap:wrap;align-items:center"></span></div>
</div>
<div id="swarmLayout">
  <aside id="swarmRoster"></aside>
  <div class="swarmDrag" id="swarmDragL" title="drag to resize"></div>
  <section id="swarmMain">
    <div style="padding:.4rem .75rem;font-size:.76rem;opacity:.75;border-bottom:1px solid #2a3138">🌐 Main thread — ALL agents + you coordinate here. Click any agent name to open their breakout + browser tab.</div>
    <div id="swarmQuickBar"></div>
    <div id="swarmFeed"></div>
    <div id="swarmActivity" hidden></div>
    <div id="swarmInputBar">
      <textarea id="swarmInput" placeholder="Message the whole team… (e.g. 'Research the best mechanical keyboards under $100 and build a comparison table')"></textarea>
      <div style="display:flex;flex-direction:column;gap:.3rem">
        <button id="swarmSendBtn" class="primary" style="background:var(--bits-primary);border:1px solid var(--bits-primary);color:#1a1200;font-weight:700;border-radius:8px;padding:.5rem .8rem">Send ➤</button>
        <button id="swarmNudgeBtn" title="Run one step on every auto agent now" style="background:#222a31;border:1px solid #39424b;color:#dfe6ec;border-radius:8px;padding:.3rem .5rem;font-size:.75rem">⚡ step team</button>
      </div>
    </div>
  </section>
  <div class="swarmDrag" id="swarmDragR" title="drag to resize"></div>
  <aside id="swarmSide">
    <div id="swarmSideTabs">
      <button data-tab="chat">💬 Breakout</button>
      <button data-tab="browser">🌐 Browser</button>
      <button data-tab="task">🎯 Task</button>
      <button data-tab="profile">👤 Profile</button>
      <button data-tab="memory">🧠 Memory</button>
    </div>
    <div id="swarmSideBody"></div>
  </aside>
</div>
<footer id="swarmFooter"><span id="swarmFootBits" class="bitsBadge">BITS</span><span id="swarmFootCopy"></span><span class="circuits"></span><span id="swarmFootTag" style="opacity:.75"></span></footer>`;
  document.body.appendChild(root);
  applyBranding();
  applyLayout();
  buildToolbar();

  // ---- resizable panels (drag dividers) ----
  function makeResizable(handleId, key, dir) {
    const handle = $("#" + handleId);
    if (!handle) return;
    handle.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      handle.classList.add("active");
      handle.setPointerCapture(e.pointerId);
      const startX = e.clientX, startW = state.layout[key];
      const move = (ev) => {
        const dx = (ev.clientX - startX) * dir;
        state.layout[key] = Math.max(180, Math.min(key === "left" ? 520 : 720, startW + dx));
        applyLayout();
      };
      const up = () => {
        handle.classList.remove("active");
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
        save(); applyLayout();
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
    });
  }
  makeResizable("swarmDragL", "left", 1);
  makeResizable("swarmDragR", "right", -1);

// ---------------- customizable toolbar + application menus ----------------
// The header is two lines: line 1 = brand + menus, line 2 = the quick toolbar
// row (a customizable subset). Every tool below appears in a menu; ticked ones
// additionally appear in the quick row. Add new tools here:
// {id, label, title, onClick, menu}. Order + visibility of the quick row
// persist in state.layout.toolbar.
const SWARM_MENUS = [
  { id: "swarm", label: "🤖 Swarm", tools: ["startAll", "pauseAll", "away", "modes", "swarms"] },
  { id: "agents", label: "＋ Agents", tools: ["spawn", "skills", "memory", "history"] },
  { id: "tools", label: "🧰 Tools", tools: ["toolbox", "bridge", "hermes", "github", "services"] },
  { id: "workspace", label: "🛠️ Workspace", tools: ["brand", "components", "toolbarBtn", "app", "account"] },
];
TOOLBAR_TOOLS = [
  { id: "away", menu: "swarm", label: () => (state.away ? "🌙 Away: ON" : "🌙 Away: off"), title: "User steps away — HAIC coordinates", cls: () => (state.away ? "warn on" : "warn"),
    onClick: () => {
      state.away = !state.away;
      save(); renderTopbar();
      postGroup("system", "system", state.away ? `🌙 User stepped away. ${haic() ? `👑 ${haic().name} is HAIC and in charge — coordinate and keep working until tasks are done.` : "No HAIC set — agents, coordinate peer-to-peer and keep working."}` : "☀️ User is back. Normal coordination resumes.");
    } },
  { id: "startAll", menu: "swarm", label: () => "▶ Start all", title: "Auto-run every unfinished agent",
    onClick: () => {
      state.agents.forEach((a) => { if (a.status !== "done") { a.auto = true; a.status = a.status === "blocked" ? "working" : a.status; } });
      save(); renderRoster();
      postGroup("system", "system", "▶ All agents set to auto. They'll keep stepping until their tasks are done.");
      state.agents.slice(0, 2).forEach((a) => agentStep(a.id));
    } },
  { id: "pauseAll", menu: "swarm", label: () => "⏸ Pause all", title: "Pause all agents",
    onClick: () => {
      state.agents.forEach((a) => (a.auto = false));
      save(); renderRoster();
      postGroup("system", "system", "⏸ All agents paused.");
    } },
  { id: "spawn", menu: "agents", label: () => "＋ Spawn agent", title: "Spawn from the template library (14 specialties) or build custom", cls: () => "primary", onClick: () => showSpawnModal() },
  { id: "toolbox", menu: "tools", label: () => "🧰 Toolbox", title: "Built-in tools agents can run + MCP integrations", onClick: () => showToolboxModal() },
  { id: "bridge", menu: "tools", label: () => "🌐 External" + ((state.bridge.enabled || state.bridge.cloud) ? " ●" : ""), title: "Delegate to an outside agent (Claude Code, Codex, OpenClaw…) and let it coordinate with the swarm", onClick: () => showBridgeModal() },
  { id: "hermes", menu: "tools", label: () => "🧙 Hermes" + (state.bridge.hermesPaired ? " ●" : ""), title: "Step-by-step wizard: connect your Hermes agent to the bridge and bring it into the swarm", onClick: () => showHermesWizard() },
  { id: "github", menu: "tools", label: () => "🐙 GitHub" + (githubCfg().ready ? " ●" : ""), title: "Universal GitHub bridge: report via issues, deliver code via swarm/... branches + PRs", onClick: () => showGithubModal() },
  { id: "account", menu: "workspace", label: () => backendAccountLabel(), title: "Supabase account — sign in, switch user, sign out", onClick: () => showAccountModal() },
  { id: "services", menu: "tools", label: () => "🔌 Services" + (servicesReady() ? " ●" : ""), title: "Premium backends: Tavily search, Firecrawl reader, Gemini model — guided setup + tests", onClick: () => showServicesModal() },
  { id: "app", menu: "workspace", label: () => "📲 App", title: "Install this generator as an app + keep it running in the background", onClick: () => showAppModal() },
  { id: "brand", menu: "workspace", label: () => "🎨 Brand", title: "BITS branding: logo, colors, typography", onClick: () => showBrandModal() },
  { id: "components", menu: "workspace", label: () => "🧩 Modules", title: "Show/hide workspace modules", onClick: () => showComponentsModal() },
  { id: "toolbarBtn", menu: "workspace", label: () => "🔧 Toolbar", title: "Customize the quick toolbar row: reorder, show/hide", onClick: () => showToolbarModal() },
  { id: "modes", menu: "swarm", label: () => "🛠️ " + (activeMode()?.name || "Mode"), title: "Preset workspace modes — switch, customize, save as new", onClick: () => showModesModal() },
  { id: "skills", menu: "agents", label: () => "📚 Skills (" + (state.skills||[]).filter((s)=>s.enabled!==false).length + ")", title: "Skills library + built-in MCP importer", onClick: () => showSkillsModal() },
  { id: "memory", menu: "agents", label: () => "🧠 Memory", title: "Agent short/long-term memory + swarm collective memory (HAIC-curated)", onClick: () => showMemoryModal() },
  { id: "history", menu: "agents", label: () => "📜 History", title: "Comprehensive history: agent / swarm / user", onClick: () => showHistoryModal() },
  { id: "swarms", menu: "swarm", label: () => "💾 Swarms", title: "Save / restore this swarm with its experience", onClick: () => showSwarmsModal() },
];

buildToolbar = function () {
  const bar = $("#swarmToolbar");
  if (!bar) return;
  bar.innerHTML = "";
  // quick row = exactly the user's pinned subset (menus expose everything)
  const order = state.layout.toolbar.filter((id) => TOOLBAR_TOOLS.some((t) => t.id === id));
  state.layout.toolbar = order;
  for (const id of order) {
    const t = TOOLBAR_TOOLS.find((x) => x.id === id);
    if (!t) continue;
    const b = document.createElement("button");
    b.dataset.tool = id;
    const refresh = () => { b.innerHTML = t.label(); b.title = t.title || ""; b.className = (t.cls && t.cls()) || ""; };
    refresh();
    b.onclick = () => { t.onClick(); renderTopbar(); };
    bar.appendChild(b);
  }
}

let openMenuId = null;
buildMenus = function () {
  const bar = $("#swarmMenus");
  if (!bar) return;
  bar.innerHTML = "";
  for (const m of SWARM_MENUS) {
    const wrap = document.createElement("span");
    wrap.className = "swarmMenu";
    const btn = document.createElement("button");
    btn.textContent = m.label;
    btn.className = openMenuId === m.id ? "on" : "";
    btn.onclick = (e) => { e.stopPropagation(); openMenuId = openMenuId === m.id ? null : m.id; buildMenus(); if (openMenuId) armMenuCloser(); };
    wrap.appendChild(btn);
    if (openMenuId === m.id) {
      const drop = document.createElement("div");
      drop.className = "swarmMenuDrop";
      for (const id of m.tools) {
        const t = TOOLBAR_TOOLS.find((x) => x.id === id);
        if (!t) continue;
        const b = document.createElement("button");
        b.textContent = t.label();
        b.title = t.title || "";
        const cls = (t.cls && t.cls()) || ""; if (cls) b.className = cls;
        b.onclick = () => { openMenuId = null; t.onClick(); renderTopbar(); };
        drop.appendChild(b);
      }
      wrap.appendChild(drop);
    }
    bar.appendChild(wrap);
  }
}
function armMenuCloser() {
  const close = (e) => {
    if (e.key === "Escape" || !(e.target && e.target.closest && e.target.closest(".swarmMenu"))) {
      openMenuId = null;
      try { buildMenus(); } catch {}
      document.removeEventListener("click", close, true);
      document.removeEventListener("keydown", close, true);
    }
  };
  document.addEventListener("click", close, true);
  document.addEventListener("keydown", close, true);
}

// ---------------- modes: workspace presets with dedicated quick rows ----------------
function activeMode() { return state.modes[state.activeModeId] || state.modes.command; }
try { globalThis.__swarmActiveMode = activeMode; } catch {}
function renderQuickBar() {
  const bar = $("#swarmQuickBar");
  if (!bar) return;
  const m = activeMode();
  bar.innerHTML = "";
  const tag = document.createElement("span");
  tag.style.cssText = "font-size:.72rem;opacity:.7;align-self:center";
  tag.textContent = (m.icon || "") + " " + (m.name || "") + " ·";
  bar.appendChild(tag);
  (m.quickPrompts || []).forEach((q) => {
    const b = document.createElement("button");
    b.textContent = q.label;
    b.title = q.text;
    b.onclick = () => {
      const inp = $("#swarmInput");
      if (inp) { inp.value = (inp.value ? inp.value + " " : "") + q.text; inp.focus(); }
    };
    bar.appendChild(b);
  });
  const hint = document.createElement("span");
  hint.style.cssText = "font-size:.7rem;opacity:.55;align-self:center;margin-left:auto";
  hint.textContent = m.desc || "";
  bar.appendChild(hint);
}
function applyMode(id, opts = {}) {
  const m = state.modes[id];
  if (!m) return;
  state.activeModeId = id;
  state.layout.left = m.layout.left ?? state.layout.left;
  state.layout.right = m.layout.right ?? state.layout.right;
  state.layout.toolbar = [...m.layout.toolbar];
  state.layout.components = Object.assign({}, m.layout.components);
  // mode quick row is dedicated (menus always expose everything).
  save(); applyLayout(); buildToolbar(); renderTopbar(); renderQuickBar();
  if (!opts.silent) {
    postGroup("system", "system", `${m.icon || ""} Mode → **${m.name}**: ${m.desc || ""} Quick toolbar row + layout applied. Customize anything, then open the 🤖 Swarm menu → Modes → “Save current as new mode”.`);
    logHistory("swarm", "mode", "applied mode " + m.name);
    logHistory("user", "mode", "applied mode " + m.name);
  }
}
function saveCurrentAsMode(name) {
  name = String(name || "").trim().slice(0, 40) || ("Custom " + (Object.keys(state.modes).length + 1));
  const base = activeMode();
  const id = "custom-" + Math.random().toString(36).slice(2, 8);
  state.modes[id] = {
    id, name, icon: "✨", desc: "Customized from " + (base.name || "preset") + ".",
    preset: false,
    layout: JSON.parse(JSON.stringify({ left: state.layout.left, right: state.layout.right, toolbar: state.layout.toolbar, components: state.layout.components })),
    quickPrompts: JSON.parse(JSON.stringify(base.quickPrompts || [])),
    team: base.team ? [...base.team] : [],
  };
  state.activeModeId = id;
  save(); renderQuickBar(); renderTopbar();
  logHistory("swarm", "mode", "saved custom mode " + name);
  logHistory("user", "mode", "saved custom mode " + name);
  return id;
}
function modeStarterTeam(kind) {
  const t = agentTemplates().find((x) => x.key === kind) || agentTemplates()[1];
  return ensureAgentShape({
    id: uid(), name: t.name + " " + (state.agents.length + 1), emoji: t.emoji, color: t.color, img: t.img,
    persona: t.persona, task: t.task, subtasks: [], status: "working", statusNote: "mode team",
    auto: true, busy: false, lastStep: 0, isNew: true,
    breakout: [{ role: "agent", name: t.name, content: t.breakoutText, ts: now() }],
    browser: blankBrowser(),
    profile: { bio: t.bio, personality: t.personality, skills: [...(t.skills || [])], capabilities: [...(t.capabilities || [])], connections: [...(t.connections || [])], integrations: [...(t.integrations || [])] },
  });
}

// ---------------- branding + layout appliers ----------------
applyBranding = function () {
  const b = state.branding, root = $("#swarmRoot");
  if (!root) return;
  const vars = {
    "--bits-primary": b.primary, "--bits-secondary": b.secondary,
    "--bits-accent": b.accent, "--bits-bg": b.bg,
    "--bits-panel": b.panel, "--bits-card": b.card,
    "--bits-text": b.text, "--bits-font": b.font,
    "--bits-radius": (Number(b.radius) || 10) + "px",
  };
  for (const k in vars) {
    root.style.setProperty(k, vars[k]);
    document.documentElement.style.setProperty(k, vars[k]); // modals live outside #swarmRoot
  }
  const logo = $("#swarmLogo"), co = $("#swarmCoName"), tag = $("#swarmCoTag");
  if (logo) { logo.src = b.logoUrl || BITS_MASCOT_URL; logo.onerror = () => { logo.src = BITS_PLACEHOLDER_LOGO; }; }
  if (co) co.innerHTML = `Agent Swarm<span class="bitsBadge">${esc(b.companyName || "BITS")}</span>`;
  if (tag) tag.textContent = b.tagline || "";
  const footCopy = $("#swarmFootCopy"), footTag = $("#swarmFootTag"), footBits = $("#swarmFootBits");
  if (footCopy) footCopy.textContent = `© ${new Date().getFullYear()} ${b.companyName || "BITS"} — Agent Swarm`;
  if (footTag) footTag.textContent = b.tagline || "";
  if (footBits) footBits.textContent = b.companyName || "BITS";
}

applyLayout = function () {
  const r = $("#swarmRoster"), s = $("#swarmSide");
  if (r) { r.style.width = state.layout.left + "px"; r.hidden = !state.layout.components.roster; }
  if (s) s.style.width = state.layout.right + "px";
  const dl = $("#swarmDragL");
  if (dl) dl.style.display = state.layout.components.roster ? "" : "none";
  const act = $("#swarmActivity");
  if (act) act.hidden = !state.layout.components.activity;
  renderActivity();
}
  $("#swarmSendBtn").onclick = sendGroup;
  $("#swarmNudgeBtn").onclick = () => {
    const idle = state.agents.filter((a) => !a.busy && a.status !== "done");
    if (!idle.length) return;
    postGroup("system", "system", "⚡ Nudging the team — one step each.");
    idle.forEach((a, i) => setTimeout(() => agentStep(a.id, { forced: i === 0 }), i * 800));
  };
  $("#swarmInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendGroup(); }
  });
  $$("#swarmSideTabs button").forEach((b) => {
    b.onclick = () => { state.sideTab = b.dataset.tab; save(); renderSide(); };
  });

  // ---- drag & drop: reorder roster, or drop an agent onto the side panel to open it ----
  const rosterEl = $("#swarmRoster"), sideEl = $("#swarmSide");
  const afterCard = (container, y) => {
    return [...container.querySelectorAll(".agentCard:not(.dragging)")].reduce((closest, child) => {
      const box = child.getBoundingClientRect();
      const off = y - box.top - box.height / 2;
      return (off < 0 && off > closest.off) ? { off, el: child } : closest;
    }, { off: Number.NEGATIVE_INFINITY, el: null }).el;
  };
  rosterEl.addEventListener("dragover", (e) => {
    if (![...(e.dataTransfer.types || [])].includes("text/agent-id")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  });
  rosterEl.addEventListener("drop", (e) => {
    const id = e.dataTransfer.getData("text/agent-id");
    if (!id) return;
    e.preventDefault();
    const from = state.agents.findIndex((a) => a.id === id);
    if (from === -1) return;
    const [moved] = state.agents.splice(from, 1);
    const after = afterCard(rosterEl, e.clientY);
    if (!after) state.agents.push(moved);
    else state.agents.splice(state.agents.findIndex((a) => a.id === after.dataset.agentId), 0, moved);
    save(); renderRoster();
  });
  sideEl.addEventListener("dragover", (e) => {
    if ([...(e.dataTransfer.types || [])].includes("text/agent-id")) e.preventDefault();
  });
  sideEl.addEventListener("drop", (e) => {
    const id = e.dataTransfer.getData("text/agent-id");
    const a = id && agentById(id);
    if (!a) return;
    e.preventDefault();
    state.selectedAgentId = id; state.sideTab = "chat";
    save(); renderRoster(); renderSide();
  });
}

function renderTopbar() {
  const h = haic();
  const badge = $("#swarmHaicBadge");
  if (badge) badge.textContent = h ? `👑 HAIC: ${h.emoji} ${h.name}` : "no HAIC";
  const mb = $("#swarmModeBadge");
  if (mb) { const m = activeMode(); mb.textContent = (m.icon || "") + " " + (m.name || "Mode"); mb.title = (m.desc || "") + " — open the 🤖 Swarm menu to switch modes"; }
  buildToolbar();
  buildMenus();
  renderQuickBar();
  $$("#swarmSideTabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === state.sideTab));
}

// team activity strip (toggleable module under the main feed)
function renderActivity() {
  const el = $("#swarmActivity");
  if (!el || !state.layout.components.activity) return;
  const items = [];
  for (const a of state.agents) for (const l of (a.log || []).slice(-4)) items.push({ t: l.t, html: `<b>${esc(a.name)}</b> ${esc(l.text)}` });
  items.sort((x, y) => x.t - y.t);
  el.innerHTML = items.slice(-8).map((i) => `<div>${i.html}</div>`).join("") || `<div style="opacity:.6">activity will appear here…</div>`;
}

function renderRoster() {
  const el = $("#swarmRoster");
  if (!el) return;
  el.innerHTML = "";
  const h = haic();
  state.agents.forEach((a) => {
    const card = document.createElement("div");
    card.className = "agentCard" + (a.id === state.selectedAgentId ? " sel" : "");
    card.draggable = true;
    card.dataset.agentId = a.id;
    const dot = a.busy ? "paused" : a.auto ? a.status : "paused";
    card.innerHTML = `
<div class="row1">
  <span class="dragHandle" title="drag to reorder">⠿</span>
  <div class="av" style="background:${esc(a.color)}33;border:1px solid ${esc(a.color)};position:relative;overflow:hidden"><span>${esc(a.emoji || "🤖")}</span>${agentAvatarInner(a)}</div>
  <div style="min-width:0;flex-grow:1">
    <div class="nm">${esc(a.name)} ${a.id === state.haicId ? "👑" : ""} ${a.busy ? "⏳" : ""}</div>
    <div class="st"><span class="dot ${esc(dot)}"></span>${esc(a.auto ? (a.busy ? "working…" : a.status) : "paused")}${a.statusNote ? " · " + esc(a.statusNote) : ""} · tab: ${esc(a.browser.url ? new URL(a.browser.url).hostname.replace(/^www\./, "") : "empty")}</div>
  </div>
</div>
<div class="task">${esc(a.task || "(no task)")}</div>
<div class="task">${esc(((a.profile && a.profile.skills) || []).length ? ("skills: " + (a.profile.skills||[]).slice(0,4).map((s)=>{const sk=skillById(s); return sk?sk.name:s.replace(/^custom:/,"");}).join(", ")) : "no skills equipped — see 👤 Profile")}</div>
<div class="btns">
  <button data-act="open">💬 open</button>
  <button data-act="prof">👤 profile</button>
  <button data-act="auto" class="${a.auto ? "on" : ""}">${a.auto ? "⏸ auto" : "▶ auto"}</button>
  <button data-act="step">⚡ step</button>
  <button data-act="haic">${a.id === state.haicId ? "👑 un-HAIC" : "👑 HAIC"}</button>
  <button data-act="del">✕</button>
</div>`;
    card.querySelector('[data-act="open"]').onclick = (e) => { e.stopPropagation(); state.selectedAgentId = a.id; state.sideTab = "chat"; save(); renderRoster(); renderSide(); };
    card.querySelector('[data-act="prof"]').onclick = (e) => { e.stopPropagation(); state.selectedAgentId = a.id; state.sideTab = "profile"; save(); renderRoster(); renderSide(); };
    card.querySelector('[data-act="auto"]').onclick = (e) => { e.stopPropagation(); a.auto = !a.auto; if (a.auto && a.status === "done") a.status = "working"; save(); renderRoster(); if (a.auto) agentStep(a.id); };
    card.querySelector('[data-act="step"]').onclick = (e) => { e.stopPropagation(); agentStep(a.id, { forced: true }); };
    card.querySelector('[data-act="haic"]').onclick = (e) => {
      e.stopPropagation();
      state.haicId = state.haicId === a.id ? null : a.id;
      save(); renderTopbar(); renderRoster();
      postGroup("system", "system", state.haicId ? `👑 ${a.name} is now HAIC (Head Agent in Charge).${state.away ? " User is away — " + a.name + " leads." : ""}` : `👑 HAIC cleared.`);
    };
    card.querySelector('[data-act="del"]').onclick = async (e) => {
      e.stopPropagation();
      if (!confirm(`Delete agent ${a.name}?`)) return;
      state.agents = state.agents.filter((x) => x.id !== a.id);
      if (state.haicId === a.id) state.haicId = null;
      if (state.selectedAgentId === a.id) state.selectedAgentId = state.agents[0]?.id || null;
      save(); renderAll();
    };
    card.onclick = () => { state.selectedAgentId = a.id; state.sideTab = "chat"; save(); renderRoster(); renderSide(); };
    // drag to reorder (drop onto another card), or drop onto the side panel to open
    card.addEventListener("dragstart", (e) => {
      e.dataTransfer.setData("text/agent-id", a.id);
      e.dataTransfer.effectAllowed = "move";
      setTimeout(() => card.classList.add("dragging"), 0);
    });
    card.addEventListener("dragend", () => card.classList.remove("dragging"));
    el.appendChild(card);
  });
  const hint = document.createElement("div");
  hint.style.cssText = "font-size:.74rem;opacity:.7;padding:.25rem";
  hint.textContent = h ? `👑 ${h.name} leads${state.away ? " while you're away" : ""}.` : "Tip: set a 👑 HAIC before stepping away.";
  el.appendChild(hint);
}

// tiny safe markdown-ish renderer (links, bold, code, | tables |) — escape first, allow only http(s) links
function rich(text) {
  let h = esc(text);
  h = h.replace(/`([^`<>\n]+?)`/g, "<code>$1</code>");
  h = h.replace(/\*\*([^*<>\n]+?)\*\*/g, "<b>$1</b>");
  h = h.replace(/\[([^\]<>\n]+?)\]\((https?:\/\/[^()<>\s]+?)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  const lines = h.split("\n");
  const isRow = function (l) { return /^\s*\|.*\|\s*$/.test(l); };
  const isSep = function (l) { return /^\s*\|[\s:\-|]+\|\s*$/.test(l); };
  const splitCells = function (l) {
    const t = l.trim().replace(/^\||\|$/g, "");
    return t.split("|").map(function (c) { return c.trim(); });
  };
  let out = "", i = 0;
  while (i < lines.length) {
    if (isRow(lines[i]) && i + 1 < lines.length && isSep(lines[i + 1])) {
      let tbl = '<table style="border-collapse:collapse;margin:.4rem 0;font-size:.78rem"><tr>';
      const head = splitCells(lines[i]);
      for (let k = 0; k < head.length; k++) tbl += '<th style="border:1px solid #39424b;padding:.25rem .45rem;background:#222a31">' + head[k] + "</th>";
      tbl += "</tr>";
      i += 2;
      while (i < lines.length && isRow(lines[i]) && !isSep(lines[i])) {
        tbl += "<tr>";
        const row = splitCells(lines[i]);
        for (let k = 0; k < row.length; k++) tbl += '<td style="border:1px solid #39424b;padding:.25rem .45rem">' + row[k] + "</td>";
        tbl += "</tr>";
        i++;
      }
      out += tbl + "</table>";
    } else { out += lines[i]; if (i < lines.length - 1) out += "<br>"; i++; }
  }
  return out;
}

function renderGroup() {
  const feed = $("#swarmFeed");
  if (!feed) return;
  const nearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 220;
  feed.innerHTML = "";
  for (const m of state.group.slice(-200)) {
    const d = document.createElement("div");
    d.className = "msg " + (m.from === "user" ? "user" : m.from === "system" ? "system" : "");
    const time = new Date(m.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    if (m.from === "system") {
      d.innerHTML = `<div class="body">${rich(m.content)}</div>`;
    } else if (m.from === "user") {
      d.innerHTML = `<div class="head"><b>You</b><span>${esc(time)}</span></div><div class="body">${rich(m.content)}</div>`;
    } else {
      d.innerHTML = `<div class="head"><span style="position:relative;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;overflow:hidden;background:#222a31;flex-shrink:0"><span style="font-size:12px">${esc(m.emoji || "🤖")}</span>${agentAvatarInner(agentById(m.agentId) || { emoji: m.emoji, color: "#2b87ff" })}</span><b data-agent="${esc(m.agentId || "")}">${esc(m.name)}</b><span>${esc(time)}</span></div><div class="body">${rich(m.content)}</div>`;
      const b = d.querySelector("b[data-agent]");
      if (b && m.agentId) b.onclick = () => { state.selectedAgentId = m.agentId; state.sideTab = "chat"; save(); renderRoster(); renderSide(); };
    }
    feed.appendChild(d);
  }
  if (nearBottom) feed.scrollTop = feed.scrollHeight;
}

function renderSide() {
  renderTopbar();
  const body = $("#swarmSideBody");
  if (!body) return;
  $$("#swarmSideTabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === state.sideTab));
  const a = agentById(state.selectedAgentId);
  if (!a) { body.innerHTML = `<div style="opacity:.7;font-size:.85rem">No agent selected. Spawn one to begin.</div>`; return; }
  if (state.sideTab === "chat") renderBreakout(body, a);
  else if (state.sideTab === "browser") renderBrowser(body, a);
  else if (state.sideTab === "profile") renderProfile(body, a);
  else if (state.sideTab === "memory") renderMemory(body, a);
  else renderTask(body, a);
}

function renderBreakout(body, a) {
  // Preserve whatever the user is currently typing + focus, since background
  // agent steps re-render this panel at any time. Note: body may still hold
  // the *previous* agent's input when switching agents, so save prev into the
  // previous agent's draft slot, not the new agent's.
  const prev = captureInputState(body, "#swarmPrivateInput");
  const prevOwner = lastBreakoutAgentId;
  if (prev) {
    if (prevOwner) breakoutDrafts[prevOwner] = prev.value;
    else breakoutDrafts[a.id] = prev.value;
  }
  const sameAgent = !prevOwner || prevOwner === a.id;
  lastBreakoutAgentId = a.id;
  body.innerHTML = "";
  const head = document.createElement("div");
  head.style.cssText = "display:flex;align-items:center;gap:.5rem;margin-bottom:.5rem";
  head.innerHTML = `<div style="width:32px;height:32px;border-radius:8px;display:flex;align-items:center;justify-content:center;background:${esc(a.color)}33;border:1px solid ${esc(a.color)};position:relative;overflow:hidden">${esc(a.emoji)}${agentAvatarInner(a)}</div>
<div><b>${esc(a.name)}</b> ${a.id === state.haicId ? "👑" : ""}<div style="font-size:.72rem;opacity:.7">breakout thread · private 1:1 · auto ${a.auto ? "on" : "off"}</div></div>`;
  body.appendChild(head);
  const list = document.createElement("div");
  list.style.cssText = "display:flex;flex-direction:column;gap:.4rem;margin-bottom:.5rem";
  for (const m of a.breakout.slice(-80)) {
    const d = document.createElement("div");
    d.className = "msg " + (m.role === "user" ? "user" : "");
    d.style.cssText = m.role === "user" ? "" : "background:#1b2127;border:1px solid #2e363e;border-radius:10px;padding:.45rem .6rem";
    d.innerHTML = `<div style="font-size:.72rem;opacity:.75;margin-bottom:.15rem">${esc(m.name)} · ${esc(new Date(m.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }))}</div><div class="body" style="font-size:.84rem;white-space:pre-wrap">${rich(m.content)}</div>`;
    list.appendChild(d);
  }
  body.appendChild(list);
  const row = document.createElement("div");
  row.style.cssText = "display:flex;gap:.35rem";
  row.innerHTML = `<input id="swarmPrivateInput" placeholder="Message ${esc(a.name)} privately…" style="flex-grow:1;min-width:0;background:#0f1317;color:#e8ecef;border:1px solid #39424b;border-radius:8px;padding:.5rem;font-size:.84rem"><button id="swarmPrivateSend" style="background:#2f6f4f;border:1px solid #2f6f4f;color:#fff;border-radius:8px;padding:.4rem .7rem">➤</button>`;
  body.appendChild(row);
  const send = () => {
    const inp = $("#swarmPrivateInput");
    const v = inp.value.trim();
    if (!v) return;
    inp.value = "";
    breakoutDrafts[a.id] = "";
    replyPrivate(a, v);
  };
  row.querySelector("#swarmPrivateSend").onclick = send;
  const privateInp = row.querySelector("#swarmPrivateInput");
  // Restore this agent's own draft (not the previous agent's live value).
  privateInp.value = breakoutDrafts[a.id] ?? "";
  privateInp.addEventListener("input", () => { breakoutDrafts[a.id] = privateInp.value; });
  privateInp.addEventListener("keydown", (e) => { if (e.key === "Enter") send(); });
  // Restore focus + caret only when the same agent re-rendered mid-typing.
  // On an agent switch we intentionally leave focus alone.
  if (prev && prev.hadFocus && sameAgent) restoreInputState(privateInp, prev);
  // Only auto-scroll when the user wasn't typing (scrolling the container can
  // yank mobile keyboards / visual viewport while typing).
  if (!prev || !prev.hadFocus) body.scrollTop = body.scrollHeight;
}

function renderBrowserIfSelected(agent) {
  if (state.selectedAgentId === agent.id && state.sideTab === "browser") renderSide();
}

function renderBrowser(body, a) {
  const b = a.browser;
  const prev = captureInputState(body, "#swarmUrlInput");
  const prevOwner = lastBrowserAgentId;
  if (prev) {
    if (prevOwner) browserUrlDrafts[prevOwner] = prev.value;
    else browserUrlDrafts[a.id] = prev.value;
  }
  const sameAgent = !prevOwner || prevOwner === a.id;
  lastBrowserAgentId = a.id;
  const wasTyping = !!(prev && prev.hadFocus && sameAgent);
  body.innerHTML = "";
  const wrap = document.createElement("div");
  const host = b.url ? (() => { try { return new URL(b.url).hostname; } catch { return b.url; } })() : "new tab";
  wrap.innerHTML = `
<div style="font-size:.78rem;opacity:.8;margin-bottom:.35rem">${esc(a.emoji)} <b>${esc(a.name)}</b>'s browser tab · ${esc(host)} ${b.loading ? "⏳ loading…" : ""}</div>
<div class="bAddr"><input id="swarmUrlInput" value="${esc(b.url)}" placeholder="https://… or search terms"><button id="swarmGoBtn">Go</button></div>
<div class="bRow">
  <button id="swarmBackBtn">←</button><button id="swarmFwdBtn">→</button><button id="swarmReloadBtn">⟳</button>
  <button id="swarmViewBtn">${b.view === "live" ? "📖 reader" : "🖥️ live"}</button>
  <button id="swarmSearchBtn">🔎 search</button>
</div>
${b.error ? `<div style="font-size:.76rem;color:#ff9d9d;background:#2a1515;border:1px solid #5a2222;border-radius:6px;padding:.35rem .5rem;margin-bottom:.4rem">${esc(b.error)}</div>` : ""}
${b.view === "live" && b.url ? `<iframe class="bFrame" sandbox="allow-scripts allow-forms allow-popups allow-downloads" src="${esc(b.url)}"></iframe>` : `<div class="bReader">${esc(b.title ? b.title + "\n\n" : "")}${esc(b.text ? b.text.slice(0, 3000) : "(empty tab — navigate or search. The agent sees the full excerpt.)")}</div>`}
<div style="font-size:.74rem;opacity:.75;margin-top:.4rem">Agent-visible links (click to open):</div>
<div class="bLinks" id="swarmLinks"></div>`;
  body.appendChild(wrap);
  const linksEl = wrap.querySelector("#swarmLinks");
  (b.links || []).slice(0, 24).forEach((l, i) => {
    const btn = document.createElement("button");
    btn.textContent = `[${i}] ${l.label.slice(0, 90)}`;
    btn.title = l.url;
    btn.onclick = () => browserNavigate(a, l.url);
    linksEl.appendChild(btn);
  });
  if (!(b.links || []).length) linksEl.innerHTML = `<div style="font-size:.76rem;opacity:.6">(no links yet)</div>`;
  wrap.querySelector("#swarmGoBtn").onclick = () => {
    const v = wrap.querySelector("#swarmUrlInput").value.trim();
    if (!v) return;
    browserUrlDrafts[a.id] = "";
    if (/^https?:\//i.test(v) || /[\w-]+\.[\w-]+/.test(v) && !/\s/.test(v)) browserNavigate(a, v);
    else browserSearch(a, v);
  };
  const urlInp = wrap.querySelector("#swarmUrlInput");
  // If the user was mid-typing, keep their text + focus; otherwise show the tab url.
  if (wasTyping && prev) restoreInputState(urlInp, prev);
  else if (browserUrlDrafts[a.id] && browserUrlDrafts[a.id] !== b.url) {
    // restore an un-submitted typed draft (e.g. after a loading spinner re-render)
    urlInp.value = browserUrlDrafts[a.id];
  }
  urlInp.addEventListener("input", () => { browserUrlDrafts[a.id] = urlInp.value; });
  urlInp.addEventListener("keydown", (e) => { if (e.key === "Enter") wrap.querySelector("#swarmGoBtn").click(); });
  wrap.querySelector("#swarmBackBtn").onclick = () => browserGo(a, -1);
  wrap.querySelector("#swarmFwdBtn").onclick = () => browserGo(a, 1);
  wrap.querySelector("#swarmReloadBtn").onclick = () => b.url && browserNavigate(a, b.url, { keepHistory: true });
  wrap.querySelector("#swarmViewBtn").onclick = () => { b.view = b.view === "live" ? "reader" : "live"; save(); renderSide(); };
  wrap.querySelector("#swarmSearchBtn").onclick = () => {
    const v = wrap.querySelector("#swarmUrlInput").value.trim();
    if (v) browserSearch(a, v);
  };
}

function renderTask(body, a) {
  const prevTask = captureInputState(body, "#swarmTaskEdit");
  const prevOwner = lastTaskAgentId;
  if (prevTask) {
    if (prevOwner) taskDrafts[prevOwner] = prevTask.value;
    else taskDrafts[a.id] = prevTask.value;
  }
  const sameAgent = !prevOwner || prevOwner === a.id;
  lastTaskAgentId = a.id;
  const wasTypingTask = !!(prevTask && prevTask.hadFocus && sameAgent);
  body.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.innerHTML = `
<div style="font-size:.8rem;margin-bottom:.3rem"><b>${esc(a.name)}</b> ${a.id === state.haicId ? "👑 HAIC" : ""} · <span class="dot ${esc(a.busy ? "paused" : a.status)}"></span> ${esc(a.busy ? "working…" : a.status)} ${a.busy ? "⏳" : ""}</div>
<label style="font-size:.74rem;opacity:.8">Main multi-step task (agent works until done):</label>
<textarea class="taskBox" id="swarmTaskEdit" style="min-height:5rem">${esc(a.task || "")}</textarea>
<label style="font-size:.74rem;opacity:.8">Assigned subtasks (HAIC can add via group chat):</label>
<div id="swarmSubtasks" style="display:flex;flex-direction:column;gap:.25rem;margin:.3rem 0"></div>
<div class="bRow">
  <button id="swarmAutoBtn">${a.auto ? "⏸ pause auto" : "▶ auto-run"}</button>
  <button id="swarmStepBtn">⚡ step now</button>
  <button id="swarmDoneBtn">✅ mark done</button>
</div>
<div class="bRow"><button id="swarmHaicBtn">${a.id === state.haicId ? "remove HAIC 👑" : "make HAIC 👑"}</button></div>
<label style="font-size:.74rem;opacity:.8">Progress log:</label>
<div class="logBox" id="swarmLog"></div>`;
  body.appendChild(wrap);
  const taskEdit = wrap.querySelector("#swarmTaskEdit");
  if (wasTypingTask && prevTask) restoreInputState(taskEdit, prevTask);
  else if (taskDrafts[a.id] != null && taskDrafts[a.id] !== (a.task || "") && document.activeElement !== taskEdit) {
    // keep an un-saved typed draft if a background re-render happened mid-edit
    if (taskDrafts[a.id] !== taskEdit.value) taskEdit.value = taskDrafts[a.id];
  }
  taskEdit.addEventListener("input", () => { taskDrafts[a.id] = taskEdit.value; });
  taskEdit.onchange = (e) => {
    a.task = e.target.value;
    taskDrafts[a.id] = e.target.value;
    if (a.status === "done" && a.task) a.status = "working";
    save(); renderRoster();
  };
  const st = wrap.querySelector("#swarmSubtasks");
  (a.subtasks || []).forEach((t, i) => {
    const d = document.createElement("div");
    d.style.cssText = "font-size:.76rem;background:#0f1317;border:1px solid #2a3138;border-radius:6px;padding:.3rem .45rem;display:flex;gap:.4rem;align-items:center";
    d.innerHTML = `<span style="flex-grow:1">${esc((t.from ? t.from + ": " : "") + t.text)}</span><button data-i="${i}" style="background:#222a31;border:1px solid #39424b;color:#dfe6ec;border-radius:6px;padding:.1rem .4rem">✕</button>`;
    d.querySelector("button").onclick = () => { a.subtasks.splice(i, 1); save(); renderSide(); };
    st.appendChild(d);
  });
  if (!(a.subtasks || []).length) st.innerHTML = `<div style="font-size:.76rem;opacity:.6">(none)</div>`;
  wrap.querySelector("#swarmAutoBtn").onclick = () => { a.auto = !a.auto; if (a.auto && a.status === "done") a.status = "working"; save(); renderRoster(); renderSide(); if (a.auto) agentStep(a.id); };
  wrap.querySelector("#swarmStepBtn").onclick = () => agentStep(a.id, { forced: true });
  wrap.querySelector("#swarmDoneBtn").onclick = () => { a.status = "done"; a.auto = false; a.statusNote = "done"; save(); renderRoster(); renderSide(); postGroup("system", "system", `✅ ${a.name} marked done.`); };
  wrap.querySelector("#swarmHaicBtn").onclick = () => { state.haicId = state.haicId === a.id ? null : a.id; save(); renderTopbar(); renderRoster(); renderSide(); };
  const log = wrap.querySelector("#swarmLog");
  (a.log || []).slice(-30).reverse().forEach((l) => {
    const d = document.createElement("div");
    d.textContent = new Date(l.t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + " " + l.text;
    log.appendChild(d);
  });
  if (!(a.log || []).length) log.innerHTML = `<div style="opacity:.6">(no steps yet — hit ⚡ step now)</div>`;
}

async function sendGroup() {
  const inp = $("#swarmInput");
  const v = inp.value.trim();
  if (!v) return;
  inp.value = "";
  postGroup("user", "You", v);
  try {
    const t = v.slice(0, 300);
    if (/my name is|call me/i.test(v)) logHistory("user", "fact", t);
    else if (/i (like|love|prefer|hate|need|want)/i.test(v)) logHistory("user", "preference", t);
    else logHistory("user", "message", t.slice(0, 200));
  } catch {}
  // responsive reply: HAIC first, else first idle auto agent, else first idle agent
  const h = haic();
  const target = (h && !h.busy) ? h : state.agents.find((a) => a.auto && !a.busy && a.status !== "done") || state.agents.find((a) => !a.busy && a.status !== "done");
  if (target) setTimeout(() => agentStep(target.id, { forced: true }), 400);
}

// ---------------- modals ----------------
function modalShell(title) {
  const bg = document.createElement("div");
  bg.className = "modalBg";
  bg.innerHTML = `<div class="modal"><div style="display:flex;align-items:center;margin-bottom:.5rem"><b style="flex-grow:1">${esc(title)}</b><button data-x style="background:#222a31;border:1px solid #39424b;color:#fff;border-radius:6px;padding:.2rem .5rem">✕</button></div><div data-body></div></div>`;
  document.body.appendChild(bg);
  bg.querySelector("[data-x]").onclick = () => bg.remove();
  bg.addEventListener("mousedown", (e) => { if (e.target === bg) bg.remove(); });
  return { bg, body: bg.querySelector("[data-body]") };
}

function spawnAgentFromTemplate(t, opts = {}) {
  const a = ensureAgentShape({
    id: uid(), name: (opts.name || t.name).slice(0, 30), emoji: opts.emoji || t.emoji, color: t.color, img: opts.img || t.img || AVATAR_GENERIC,
    persona: opts.persona || t.persona, task: opts.task || t.task,
    subtasks: [], status: "working", statusNote: opts.note || "spawned", auto: opts.auto !== false,
    busy: false, lastStep: 0, isNew: true, breakout: [], browser: blankBrowser(),
    profile: { bio: t.bio || t.persona, personality: t.personality || "", skills: [...(t.skills || [])], capabilities: [...(t.capabilities || [])], connections: [...(t.connections || [])], integrations: [...(t.integrations || [])] },
  });
  a.breakout.push({ role: "agent", name: a.name, content: opts.greeting || t.breakoutText || `Hi, I'm ${a.name}. ${a.task}`, ts: now() });
  logHistory("swarm", "event", "spawned agent " + a.name + " (" + t.key + ")");
  logHistory("user", "event", "spawned agent " + a.name);
  state.agents.push(a);
  state.selectedAgentId = a.id; state.sideTab = "chat";
  postGroup("system", "system", `✨ Spawned ${a.emoji} ${a.name} — ${esc((t.bio || t.persona || "").slice(0, 140))} Task: ${esc((a.task || "").slice(0, 160))}`);
  save(); renderAll();
  if (a.auto) setTimeout(() => agentStep(a.id, { forced: true }), 600);
  return a;
}

function showSpawnModal(prefill) {
  const { bg, body } = modalShell("＋ Spawn agent — template library");
  const tpl = agentTemplates();
  body.innerHTML = `
<div style="font-size:.78rem;opacity:.85;margin-bottom:.4rem">Pick a preconfigured specialist (<b>Use</b> spawns instantly, <b>Customize</b> prefills the form below). Or build a custom agent from scratch.</div>
<div style="display:flex;gap:.35rem;margin-bottom:.45rem"><input id="spSearch" placeholder="🔎 filter templates… (try: code, research, writer)" style="flex-grow:1"><span id="spCount" style="font-size:.74rem;opacity:.7;align-self:center"></span></div>
<div id="spGrid" style="display:grid;grid-template-columns:1fr 1fr;gap:.4rem;max-height:38vh;overflow-y:auto;margin-bottom:.5rem"></div>
<div style="border-top:1px dashed #2a3138;margin:.4rem 0"></div>
<div style="font-size:.8rem;margin-bottom:.25rem"><b>Custom agent</b> ${prefill ? `<span style="font-size:.7rem;opacity:.7">(prefilled from ${esc(prefill.name)})</span>` : ""}</div>
<label style="font-size:.76rem">Name</label><input id="spName" value="${esc(prefill?.name || ("Agent " + (state.agents.length + 1)))}" maxlength="30">
<label style="font-size:.76rem">Avatar emoji</label><input id="spEmoji" value="${esc(prefill?.emoji || "🤖")}" maxlength="8">
<label style="font-size:.76rem">Persona (who are they?)</label><textarea id="spPersona" rows="2" placeholder="e.g. Skeptical fact-checker…">${esc(prefill?.persona || "")}</textarea>
<label style="font-size:.76rem">Multi-step task (they work until done)</label><textarea id="spTask" rows="3" placeholder="e.g. Plan a 5-day Tokyo trip under $1500 with real hotel/flight links…">${esc(prefill?.task || "")}</textarea>
<label style="font-size:.76rem">Skills (comma-separated ids — see 📚 Skills; blank = template defaults)</label><input id="spSkills" placeholder="e.g. code-writer, test-writer" value="${esc((prefill?.skills || []).join(", "))}">
<label style="font-size:.76rem"><input type="checkbox" id="spAuto" checked style="width:auto"> auto-run continuously</label>
<div style="display:flex;gap:.4rem;margin-top:.6rem"><button id="spGo" style="flex-grow:1;background:#2f6f4f;border:1px solid #2f6f4f;color:#fff;border-radius:8px;padding:.5rem">Spawn custom agent + open breakout</button></div>`;
  const grid = body.querySelector("#spGrid");
  const paint = (f) => {
    grid.innerHTML = "";
    const list = tpl.filter((t) => !f || (t.name + " " + t.persona + " " + t.key + " " + (t.capabilities || []).join(" ")).toLowerCase().includes(f.toLowerCase()));
    body.querySelector("#spCount").textContent = list.length + " / " + tpl.length;
    if (!list.length) grid.innerHTML = `<div style="font-size:.78rem;opacity:.6;grid-column:1/-1">No match — try "code" or clear the filter.</div>`;
    list.forEach((t) => {
      const d = document.createElement("div");
      d.style.cssText = "background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.45rem;font-size:.76rem";
      const sk = (t.skills || []).slice(0, 3).map((id) => { const s = skillById(id); return s ? s.icon + " " + s.name : id; }).join(" · ");
      d.innerHTML = `<div style="font-size:.85rem;display:flex;gap:.4rem;align-items:center"><span style="position:relative;display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:8px;overflow:hidden;background:${esc(t.color)}33;border:1px solid ${esc(t.color)};flex-shrink:0">${esc(t.emoji)}${agentAvatarInner(t)}</span><b>${esc(t.name)}</b></div>
<div style="opacity:.8;margin:.15rem 0">${esc((t.bio || t.persona || "").slice(0, 110))}</div>
<div style="opacity:.6;font-size:.7rem;margin-bottom:.3rem">${esc(sk)}</div>
<div style="display:flex;gap:.3rem"><button data-a="use" style="flex-grow:1;background:var(--bits-primary);border:1px solid var(--bits-primary);color:#1a1200;font-weight:700;border-radius:6px;padding:.3rem">Use</button><button data-a="custom" style="background:#222a31;border:1px solid #39424b;color:#fff;border-radius:6px;padding:.3rem .6rem">Customize</button></div>`;
      d.querySelector('[data-a="use"]').onclick = () => { spawnAgentFromTemplate(t); bg.remove(); };
      d.querySelector('[data-a="custom"]').onclick = () => { bg.remove(); showSpawnModal(t); };
      grid.appendChild(d);
    });
  };
  paint("");
  body.querySelector("#spSearch").oninput = (e) => paint(e.target.value.trim());
  body.querySelector("#spGo").onclick = () => {
    const skillIds = body.querySelector("#spSkills").value.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 12);
    const t = { key: "custom", name: body.querySelector("#spName").value.trim() || ("Agent " + (state.agents.length + 1)), emoji: body.querySelector("#spEmoji").value.trim() || "🤖", color: ["#7c5cff", "#2b87ff", "#1faa5c", "#d9732b", "#c2508a", "#e05299"][state.agents.length % 6], persona: body.querySelector("#spPersona").value.trim() || "Helpful team agent.", task: body.querySelector("#spTask").value.trim() || "Awaiting task from the user.", breakoutText: "", bio: body.querySelector("#spPersona").value.trim(), personality: "", skills: skillIds, capabilities: [], connections: [], integrations: [] };
    spawnAgentFromTemplate(t, { name: t.name, emoji: t.emoji, img: t.img, persona: t.persona, task: t.task, auto: body.querySelector("#spAuto").checked, note: "custom spawn" });
    bg.remove();
  };
}

// ---------------- brand / toolbar / modules customization ----------------
function showBrandModal() {
  const { bg, body } = modalShell("🎨 Brand — BITS");
  const b = state.branding;
  body.innerHTML = `
<div style="display:flex;gap:.7rem;align-items:center;margin-bottom:.5rem">
  <img id="brandPreview" class="swarmLogoPreview" src="${esc(b.logoUrl || BITS_PLACEHOLDER_LOGO)}">
  <div style="font-size:.76rem;opacity:.8">Logo, colors and type apply instantly across the workspace.<br>Shipped BITS assets live under <code>src/brand/</code> (mascot, logotype, favicon).</div>
</div>
<label style="font-size:.76rem">Company badge (shows in the topbar + footer copyright)</label><input id="brName" value="${esc(b.companyName)}">
<label style="font-size:.76rem">Tagline</label><input id="brTag" value="${esc(b.tagline)}">
<label style="font-size:.76rem">Logo — paste image URL, or pick a file (stored locally in your browser)</label>
<div style="display:flex;gap:.4rem"><input id="brLogo" style="flex-grow:1" value="${esc((b.logoUrl || "").startsWith("data:") ? "" : (b.logoUrl || ""))}" placeholder="https://…/logo.png"><button id="brFile" style="white-space:nowrap">📂 file…</button><input type="file" id="brFileInput" accept="image/*" hidden></div>
<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:.4rem;margin-top:.3rem">
  <div><label style="font-size:.76rem">Primary</label><input type="color" id="brPrimary" value="${esc(b.primary)}" style="height:2.2rem;padding:.15rem"></div>
  <div><label style="font-size:.76rem">Navy</label><input type="color" id="brSecondary" value="${esc(b.secondary)}" style="height:2.2rem;padding:.15rem"></div>
  <div><label style="font-size:.76rem">Accent</label><input type="color" id="brAccent" value="${esc(b.accent)}" style="height:2.2rem;padding:.15rem"></div>
  <div><label style="font-size:.76rem">Background</label><input type="color" id="brBg" value="${esc(b.bg)}" style="height:2.2rem;padding:.15rem"></div>
  <div><label style="font-size:.76rem">Panels</label><input type="color" id="brPanel" value="${esc(b.panel)}" style="height:2.2rem;padding:.15rem"></div>
  <div><label style="font-size:.76rem">Cards</label><input type="color" id="brCard" value="${esc(b.card)}" style="height:2.2rem;padding:.15rem"></div>
</div>
<label style="font-size:.76rem">Font stack</label>
<select id="brFont">
  <option value="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif">System</option>
  <option value="Georgia, 'Times New Roman', serif">Serif</option>
  <option value="'Inter', system-ui, sans-serif">Inter</option>
  <option value="'IBM Plex Sans', system-ui, sans-serif">Plex Sans</option>
  <option value="ui-monospace, 'SF Mono', Menlo, monospace">Mono</option>
</select>
<label style="font-size:.76rem">Corner roundness: <span id="brRadiusVal">${Number(b.radius) || 10}px</span></label>
<input type="range" id="brRadius" min="0" max="20" value="${Number(b.radius) || 10}">
<div style="display:flex;gap:.4rem;margin-top:.6rem">
  <button id="brReset" style="background:#222a31;border:1px solid #39424b;color:#fff;border-radius:8px;padding:.5rem">↺ defaults</button>
  <button id="brSave" class="primary" style="flex-grow:1;background:var(--bits-primary);border:1px solid var(--bits-primary);color:#1a1200;font-weight:700;border-radius:8px;padding:.5rem">Apply branding</button>
</div>`;
  const pick = (id) => body.querySelector(id);
  pick("#brFile").onclick = () => pick("#brFileInput").click();
  pick("#brFileInput").onchange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 400000) { alert("That file is over ~400KB — a smaller logo (or a URL) keeps local saves fast."); return; }
    const r = new FileReader();
    r.onload = () => { pick("#brandPreview").src = r.result; pick("#brLogo").value = ""; pick("#brandPreview").dataset.data = r.result; };
    r.readAsDataURL(f);
  };
  pick("#brRadius").oninput = (e) => { pick("#brRadiusVal").textContent = e.target.value + "px"; };
  pick("#brReset").onclick = () => { state.branding = defaultBranding(); save(); applyBranding(); renderTopbar(); bg.remove(); };
  pick("#brSave").onclick = () => {
    const dataLogo = pick("#brandPreview").dataset.data;
    state.branding = Object.assign({}, state.branding, {
      companyName: pick("#brName").value.trim() || "BITS",
      tagline: pick("#brTag").value.trim(),
      logoUrl: dataLogo || pick("#brLogo").value.trim() || BITS_MASCOT_URL,
      primary: pick("#brPrimary").value, secondary: pick("#brSecondary").value, accent: pick("#brAccent").value,
      bg: pick("#brBg").value, panel: pick("#brPanel").value, card: pick("#brCard").value,
      font: pick("#brFont").value, radius: Number(pick("#brRadius").value),
    });
    save(); applyBranding(); renderTopbar(); bg.remove();
    postGroup("system", "system", `🎨 Branding updated → ${state.branding.companyName}.`);
  };
}

function showToolbarModal() {
  const { bg, body } = modalShell("🔧 Quick toolbar row");
  body.innerHTML = `<div style="font-size:.78rem;opacity:.8;margin-bottom:.4rem">Line 1 up top holds the menus (everything is always there). Tick tools to pin them to the quick toolbar row on line 2. Drag rows (or use ↑ ↓) to reorder.</div><div id="toolRows"></div>
<div style="display:flex;gap:.4rem;margin-top:.5rem"><button id="toolReset" style="background:#222a31;border:1px solid #39424b;color:#fff;border-radius:8px;padding:.5rem">↺ defaults</button><button id="toolDone" style="flex-grow:1;background:var(--bits-primary);border:1px solid var(--bits-primary);color:#1a1200;font-weight:700;border-radius:8px;padding:.5rem">Done</button></div>`;
  const list = body.querySelector("#toolRows");
  let shown = new Set(state.layout.toolbar.filter((id) => TOOLBAR_TOOLS.some((t) => t.id === id)));
  let rows = [...shown, ...TOOLBAR_TOOLS.map((t) => t.id).filter((id) => !shown.has(id))];
  const commit = () => { state.layout.toolbar = rows.filter((id) => shown.has(id)); save(); buildToolbar(); };
  const paint = () => {
    list.innerHTML = "";
    rows.forEach((id, i) => {
      const t = TOOLBAR_TOOLS.find((x) => x.id === id);
      if (!t) return;
      const row = document.createElement("div");
      row.className = "toolRow";
      row.draggable = true;
      row.dataset.tool = id;
      const tmp = document.createElement("span"); tmp.textContent = t.label(); tmp.style.display = "none"; row.appendChild(tmp);
      row.innerHTML += `<input type="checkbox" data-a="show" ${shown.has(id) ? "checked" : ""} style="width:auto" title="pin to quick toolbar row"><span style="flex-grow:1">${esc(tmp.textContent || id)}</span>
<button data-a="up" ${i === 0 ? "disabled" : ""}>↑</button><button data-a="dn" ${i === rows.length - 1 ? "disabled" : ""}>↓</button>`;
      row.querySelector('[data-a="show"]').onchange = (e) => {
        if (e.target.checked) shown.add(id); else shown.delete(id);
        commit(); paint();
      };
      row.querySelector('[data-a="up"]').onclick = () => {
        [rows[i - 1], rows[i]] = [rows[i], rows[i - 1]];
        commit(); paint();
      };
      row.querySelector('[data-a="dn"]').onclick = () => {
        [rows[i + 1], rows[i]] = [rows[i], rows[i + 1]];
        commit(); paint();
      };
      row.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/tool-id", id); row.classList.add("dragging"); });
      row.addEventListener("dragend", () => row.classList.remove("dragging"));
      list.appendChild(row);
    });
    list.querySelectorAll(".toolRow").forEach((row) => {
      row.addEventListener("dragover", (e) => {
        if (![...(e.dataTransfer.types || [])].includes("text/tool-id")) return;
        e.preventDefault();
      });
      row.addEventListener("drop", (e) => {
        const id = e.dataTransfer.getData("text/tool-id");
        if (!id || id === row.dataset.tool) return;
        e.preventDefault();
        const a = rows.filter((x) => x !== id);
        a.splice(a.indexOf(row.dataset.tool), 0, id);
        rows = a;
        commit(); paint();
      });
    });
  };
  paint();
  body.querySelector("#toolReset").onclick = () => { state.layout.toolbar = [...defaultLayout().toolbar]; shown = new Set(state.layout.toolbar); rows = [...shown, ...TOOLBAR_TOOLS.map((t) => t.id).filter((id) => !shown.has(id))]; save(); buildToolbar(); paint(); };
  body.querySelector("#toolDone").onclick = () => bg.remove();
}

function showComponentsModal() {
  const { bg, body } = modalShell("🧩 Workspace modules");
  const c = state.layout.components;
  const row = (key, name, desc) => `
<label style="display:flex;gap:.5rem;align-items:flex-start;background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.5rem;margin-bottom:.4rem;font-size:.84rem">
<input type="checkbox" data-k="${key}" ${c[key] ? "checked" : ""} style="width:auto;margin-top:.15rem">
<span><b>${name}</b><br><span style="opacity:.7;font-size:.76rem">${desc}</span></span></label>`;
  body.innerHTML = `
${row("roster", "👥 Agent roster", "Left panel. Drag agent cards with ⠿ to reorder the team.")}
${row("activity", "📡 Activity strip", "Live feed of what every agent is doing, above the message box.")}
<div style="font-size:.78rem;opacity:.8;margin:.3rem 0">Panel widths: drag the <b>⋮ dividers</b> between roster / chat / inspector. <button id="cmpResetWidths" style="background:#222a31;border:1px solid #39424b;color:#fff;border-radius:6px;padding:.2rem .5rem">reset widths</button></div>
<div style="display:flex;gap:.4rem;margin-top:.5rem"><button id="cmpDone" style="flex-grow:1;background:var(--bits-primary);border:1px solid var(--bits-primary);color:#1a1200;font-weight:700;border-radius:8px;padding:.5rem">Done</button></div>`;
  body.querySelectorAll("input[data-k]").forEach((cb) => {
    cb.onchange = () => { state.layout.components[cb.dataset.k] = cb.checked; save(); applyLayout(); };
  });
  body.querySelector("#cmpResetWidths").onclick = () => { state.layout.left = 264; state.layout.right = 400; save(); applyLayout(); };
  body.querySelector("#cmpDone").onclick = () => bg.remove();
}

// ---------------- external-agent harness ----------------
// Two-way local loopback (autonomous, private) + cloud outbox (one-way, for
// remote agents) + copy/paste brief (works with everything). Protocol details
// for the outside agent live in src/external-agent/AGENT.md.
function bridgeBase() { return String(state.bridge.baseUrl || "").replace(/\/+$/, ""); }

function bridgeSnapshot() {
  return {
    v: 1, updatedAt: new Date().toISOString(), generator: window.generatorName,
    extAgent: state.bridge.extName,
    agents: state.agents.map((a) => ({
      name: a.name, emoji: a.emoji, status: a.status, note: a.statusNote || "",
      task: String(a.task || "").slice(0, 300),
      subtasks: (a.subtasks || []).map((t) => t.text),
    })),
    browsers: state.agents.map((a) => ({ agent: a.name, url: a.browser.url, title: String(a.browser.title || "").slice(0, 120) })),
    recent: state.group.slice(-15).map((m) => ({ from: m.name, text: String(m.content).slice(0, 400) })),
    questions: state.group.filter((m) => /\?\s*$/.test(String(m.content).trim())).slice(-5).map((m) => ({ from: m.name, text: String(m.content).slice(0, 300) })),
  };
}

function processExternalMessage(m) {
  const who = state.bridge.extName || "External Agent";
  const kind = (m && m.kind) || "note";
  const icons = { note: "💬", task: "📌", question: "❓", result: "📦" };
  const icon = icons[kind] || "💬";
  const text = String((m && m.text) || "").slice(0, 4000).trim();
  if (!text) return;
  if (kind === "task" && m.agent) {
    const target = state.agents.find((a) => a.name.toLowerCase() === String(m.agent).toLowerCase());
    if (target) {
      target.subtasks = target.subtasks || [];
      target.subtasks.push({ text, from: who, ts: now() });
      if (target.status === "done") target.status = "working";
      postGroup("system", "system", `${icon} ${who} → ${target.name}: ${text}`);
      save(); renderRoster();
      return;
    }
  }
  postGroup("agent", "🔌 " + who, `${icon} ${text}`);
  save();
}

async function bridgePollLocal() {
  const b = state.bridge, base = bridgeBase();
  let msgs = [];
  try {
    const res = await fetch(base + "/to-swarm", { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error("HTTP " + res.status);
    msgs = ((await res.json()).messages || []).filter((m) => m && m.text);
  } catch (e) { b.localStatus = "unreachable (" + (e.message || e) + ")"; return; }
  if (!msgs.length) { b.localStatus = "connected · queue empty"; return; }
  const ids = [];
  for (const m of msgs.slice(0, 10)) { processExternalMessage(m); if (m.id !== undefined) ids.push(m.id); }
  try {
    await fetch(base + "/ack", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) });
  } catch {}
  b.localStatus = "connected · consumed " + ids.length;
}

async function bridgePublishLocal() {
  const b = state.bridge;
  try {
    await fetch(bridgeBase() + "/swarm-state", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(bridgeSnapshot()), signal: AbortSignal.timeout(8000),
    });
    b.lastLocalPublish = now();
    if (!b.localStatus || b.localStatus.startsWith("unreachable")) b.localStatus = "connected";
  } catch (e) { b.localStatus = "publish failed (" + (e.message || e) + ")"; }
}

async function bridgePollTick() {
  const b = state.bridge;
  if (!b) return;
  const t = now();
  if (b.enabled) {
    if (t - (b.lastLocalPoll || 0) > Math.max(3, Number(b.pollSec) || 5) * 1000) {
      b.lastLocalPoll = t;
      await bridgePollLocal();
      if (t - (b.lastLocalPublish || 0) > 15000) await bridgePublishLocal();
      try { buildToolbar(); } catch {}
      save();
    }
  }
  if (b.cloud && b.cloudName && b.cloudKey && t - (b.lastCloudPoll || 0) > 30000) {
    b.lastCloudPoll = t;
    bridgePublishCloud(false);
  }
}
setInterval(bridgePollTick, 4000);

async function ensureCloudOutbox() {
  const b = state.bridge, r = getRoot();
  if (!r.uploadPlugin) throw new Error("upload plugin not ready");
  if (b.cloudName && b.cloudKey) return true;
  const name = "swarm-outbox-" + Math.random().toString(36).slice(2, 10).toLowerCase().replace(/[^a-z0-9]/g, "x");
  const res = await r.uploadPlugin.editable.set(name, JSON.stringify(bridgeSnapshot()));
  if (!res || res.error) throw new Error(res ? res.error : "unknown upload error");
  b.cloudName = name; b.cloudKey = res.editKey; save();
  return true;
}

function cloudOutboxUrl() {
  const b = state.bridge;
  return b.cloudName ? `https://editable.uploads.dev/file/${window.generatorName}/${b.cloudName}` : "";
}

async function bridgePublishCloud(force) {
  const b = state.bridge, r = getRoot();
  if (!b.cloudName || !b.cloudKey || !r.uploadPlugin) return;
  const snap = JSON.stringify(bridgeSnapshot());
  if (!force && snap === b.lastCloudText) return;
  const res = await r.uploadPlugin.editable.set(b.cloudName, snap, { editKey: b.cloudKey });
  if (res && !res.error) { b.lastCloudText = snap; b.lastCloudWrite = now(); save(); }
  else if (res && res.error && !res.superseded) { b.cloudStatus = res.error; }
}

function buildExternalBrief() {
  const L = [];
  L.push("# Swarm brief for external agent (" + new Date().toISOString() + ")");
  L.push("");
  L.push("Team: " + state.agents.map((a) => `${a.emoji} ${a.name} [${a.status}]`).join(", "));
  for (const a of state.agents) {
    L.push("");
    L.push(`## ${a.name} — task: ${a.task || "(none)"}`);
    (a.subtasks || []).forEach((t) => L.push(`- [ ] (${t.from}) ${t.text}`));
    if (a.browser.url) L.push(`Browser: ${a.browser.title} <${a.browser.url}>`);
  }
  L.push("");
  L.push("## Recent group chat");
  state.group.slice(-12).forEach((m) => L.push(`- **${m.name}:** ${String(m.content).slice(0, 300)}`));
  L.push("");
  L.push("Reply with: notes, `TASK @Agent: ...`, questions, or a full deliverable. Real artifacts only — never invent URLs or results.");
  return L.join("\n");
}

// ---------------- github bridge (universal, user-configured) ----------------
// Reports results + delivers code to ANY repo the user configures. Nothing is
// hard-coded: token/owner/repo are empty by default ("not configured") and live
// only in this browser (state.github → localStorage), sent only to api.github.com.
const GITHUB_TYPES = ["research", "code", "schema", "prompt", "status"];
const GITHUB_LABEL_COLORS = { swarm: "FEC705", research: "0E8A16", code: "1D76DB", schema: "5319E7", prompt: "FBCA04", status: "BFDADC" };

function githubCfg() {
  const g = state.github || {};
  const cfg = {
    token: String(g.token || "").trim(),
    owner: String(g.owner || "").trim(),
    repo: String(g.repo || "").trim(),
    baseBranch: String(g.baseBranch || "").trim() || "main",
    branchPrefix: ("branchPrefix" in g ? String(g.branchPrefix || "") : "swarm/") || "swarm/",
  };
  const missing = [];
  if (!cfg.token) missing.push("github_token");
  if (!cfg.owner) missing.push("github_owner");
  if (!cfg.repo) missing.push("github_repo");
  cfg.missing = missing;
  cfg.ready = missing.length === 0;
  cfg.nwo = cfg.owner && cfg.repo ? cfg.owner + "/" + cfg.repo : "";
  return cfg;
}

function githubNotConfiguredError(cfg) {
  return new Error("GitHub bridge is not configured (missing: " + cfg.missing.join(", ") + "). Open 🐙 GitHub in the 🧰 Tools menu and connect your own repo — nothing is shared until you do.");
}

async function ghApi(path, { method = "GET", body = null, allow = [] } = {}) {
  const cfg = githubCfg();
  if (!cfg.ready) throw githubNotConfiguredError(cfg);
  let res;
  try {
    res = await fetch("https://api.github.com" + path, {
      method,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: "Bearer " + cfg.token,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : null,
    });
  } catch (e) {
    throw new Error("Network failure reaching api.github.com (" + (e.message || e) + "). Check your connection and retry.");
  }
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok && !allow.includes(res.status)) {
    const msg = (data && data.message) || ("HTTP " + res.status);
    if (res.status === 401) throw new Error("Invalid GitHub token (401). Create a fresh fine-grained PAT and paste it into the 🐙 GitHub settings.");
    if (res.status === 403) throw new Error("GitHub refused the request (403: " + msg + "). The token may lack a permission or hit a rate/secondary limit — wait a minute and retry.");
    if (res.status === 404) throw new Error("GitHub repo not found (404). Check github_owner/github_repo spelling and that the token can access " + cfg.nwo + ".");
    throw new Error("GitHub API error (" + res.status + ": " + msg + ").");
  }
  return data;
}

// each "/"-separated segment encoded, slashes preserved (branch refs)
function ghRefEncode(ref) {
  return String(ref).split("/").map((s) => encodeURIComponent(s)).join("/");
}

function githubSlugify(s) {
  const slug = String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  return slug || "task";
}

function buildGithubBody({ task, result, files, next, agents, confidence, mode }) {
  const L = [
    "## Task",
    String(task || "(no task description provided)").slice(0, 4000),
    "",
    "## Result",
    String(result || "(no result text provided)").slice(0, 20000),
    "",
  ];
  if (files && files.length) {
    L.push("## Files" + (mode === "code" ? " (committed on the swarm branch — see the PR diff)" : ""), "");
    for (const f of files.slice(0, 40)) L.push("- `" + f.path + "` — " + (f.desc || "generated by the swarm"));
    L.push("");
  }
  L.push(
    "## Next recommended action",
    String(next || "Review and merge, or ask the swarm to iterate.").slice(0, 2000),
    "",
    "## Swarm metadata",
    "- agents involved: " + ((agents && agents.length ? agents.join(", ") : "?")),
    "- confidence: " + (["high", "medium", "low"].includes(confidence) ? confidence : "medium"),
    "- mode: " + (mode === "code" ? "code" : "report"),
    "- generator: perchance.org/" + window.generatorName,
    ""
  );
  return L.join("\n");
}

async function githubEnsureLabels(cfg, names) {
  for (const name of names) {
    await ghApi(`/repos/${cfg.owner}/${cfg.repo}/labels`, {
      method: "POST",
      body: { name, color: GITHUB_LABEL_COLORS[name] || "BFDADC", description: name === "swarm" ? "Posted by the Agent Swarm" : "Swarm " + name },
      allow: [422], // 422 = label already exists → fine
    });
  }
}

async function githubTestConnection() {
  const cfg = githubCfg();
  if (!cfg.ready) throw githubNotConfiguredError(cfg);
  const repo = await ghApi(`/repos/${cfg.owner}/${cfg.repo}`);
  return {
    fullName: repo.full_name,
    private: !!repo.private,
    defaultBranch: repo.default_branch,
    baseBranchOk: (repo.branches_url || "").length > 0,
    permissions: repo.permissions || null,
  };
}

// The reusable agent/user tool. mode: "report" (issue) | "code" (branch + PR).
// files: [{path, content, desc}]. When mode is omitted, files → code, else report.
async function githubPost({ mode, title, task, result, files, next, type, confidence, branch, agents }) {
  const cfg = githubCfg();
  if (!cfg.ready) throw githubNotConfiguredError(cfg);
  const short = String(title || task || "swarm update").replace(/^\[swarm\]\s*/i, "").trim().slice(0, 90) || "swarm update";
  const fullTitle = "[swarm] " + short;
  const typeLabel = GITHUB_TYPES.includes(String(type || "").toLowerCase()) ? String(type).toLowerCase() : "status";
  const conf = ["high", "medium", "low"].includes(String(confidence || "").toLowerCase()) ? String(confidence).toLowerCase() : "medium";
  const fileList = (Array.isArray(files) ? files : [])
    .filter((f) => f && f.path && f.content != null)
    .slice(0, 25)
    .map((f) => ({
      path: String(f.path).replace(/^\/+/, "").slice(0, 200),
      content: String(f.content).slice(0, 100000), // ~100KB cap per file
      desc: String(f.desc || "").slice(0, 200),
    }));
  for (const f of fileList) {
    if (!f.path || f.path.endsWith("/") || f.path.includes("..")) throw new Error("Unsafe file path rejected: '" + f.path + "'. Use relative repo paths like 'src/notes.md'.");
  }
  const useMode = mode === "code" || (!mode && fileList.length > 0) ? "code" : "report";
  if (useMode === "code" && !fileList.length) throw new Error("Code mode needs at least one file ({path, content}). Use report mode for text-only updates.");
  const body = buildGithubBody({ task, result, files: fileList, next, agents, confidence: conf, mode: useMode });

  if (useMode === "report") {
    await githubEnsureLabels(cfg, ["swarm", typeLabel]);
    const issue = await ghApi(`/repos/${cfg.owner}/${cfg.repo}/issues`, {
      method: "POST", body: { title: fullTitle, body, labels: ["swarm", typeLabel] },
    });
    const rec = { id: uid(), ts: now(), mode: "report", type: typeLabel, title: fullTitle, url: issue.html_url, number: issue.number, by: (agents || []).join(", ") };
    githubLogPost(rec);
    return { mode: "report", url: issue.html_url, number: issue.number, title: fullTitle };
  }

  // CODE MODE: dedicated swarm/... branch + PR into the base branch. Nothing is
  // ever pushed to human branches — swarm output stays clearly separated.
  const branchName = cfg.branchPrefix + githubSlugify(branch || short);
  const baseRef = await ghApi(`/repos/${cfg.owner}/${cfg.repo}/git/ref/heads/${ghRefEncode(cfg.baseBranch)}`);
  const baseSha = baseRef && baseRef.object && baseRef.object.sha;
  if (!baseSha) throw new Error("Couldn't resolve base branch '" + cfg.baseBranch + "'. Does it exist in " + cfg.nwo + "?");
  const created = await ghApi(`/repos/${cfg.owner}/${cfg.repo}/git/refs`, {
    method: "POST", body: { ref: "refs/heads/" + branchName, sha: baseSha }, allow: [422], // exists → update it
  });
  let headSha = baseSha;
  if (!created || !created.ref) {
    const existing = await ghApi(`/repos/${cfg.owner}/${cfg.repo}/git/ref/heads/${ghRefEncode(branchName)}`);
    headSha = existing && existing.object && existing.object.sha;
    if (!headSha) throw new Error("Branch '" + branchName + "' exists but its head couldn't be resolved.");
  }
  const treeEntries = [];
  for (const f of fileList) {
    const blob = await ghApi(`/repos/${cfg.owner}/${cfg.repo}/git/blobs`, { method: "POST", body: { content: f.content, encoding: "utf-8" } });
    if (!blob || !blob.sha) throw new Error("GitHub rejected file '" + f.path + "' (blob creation failed).");
    treeEntries.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
  }
  const headCommit = await ghApi(`/repos/${cfg.owner}/${cfg.repo}/git/commits/${headSha}`);
  if (!headCommit || !headCommit.tree || !headCommit.tree.sha) throw new Error("Couldn't read the branch head commit.");
  const tree = await ghApi(`/repos/${cfg.owner}/${cfg.repo}/git/trees`, { method: "POST", body: { base_tree: headCommit.tree.sha, tree: treeEntries } });
  const commit = await ghApi(`/repos/${cfg.owner}/${cfg.repo}/git/commits`, { method: "POST", body: { message: fullTitle, tree: tree.sha, parents: [headSha] } });
  await ghApi(`/repos/${cfg.owner}/${cfg.repo}/git/refs/heads/${ghRefEncode(branchName)}`, { method: "PATCH", body: { sha: commit.sha } });
  const prAttempt = await ghApi(`/repos/${cfg.owner}/${cfg.repo}/pulls`, {
    method: "POST", body: { title: fullTitle, head: branchName, base: cfg.baseBranch, body, maintainer_can_modify: true }, allow: [422],
  });
  let prUrl = prAttempt && prAttempt.html_url, prNumber = prAttempt && prAttempt.number;
  if (!prUrl) { // a PR from this branch is already open → reuse it
    const open = await ghApi(`/repos/${cfg.owner}/${cfg.repo}/pulls?state=open&head=${encodeURIComponent(cfg.owner + ":" + branchName)}`);
    if (open && open[0] && open[0].html_url) { prUrl = open[0].html_url; prNumber = open[0].number; }
    else throw new Error("Couldn't open a PR and found no existing open PR (" + ((prAttempt && prAttempt.message) || "unknown validation error") + ").");
  }
  const rec = { id: uid(), ts: now(), mode: "code", type: typeLabel, title: fullTitle, url: prUrl, number: prNumber, branch: branchName, by: (agents || []).join(", ") };
  githubLogPost(rec);
  return { mode: "code", url: prUrl, number: prNumber, branch: branchName, title: fullTitle };
}

function githubLogPost(rec) {
  state.githubLog = state.githubLog || [];
  state.githubLog.unshift(rec);
  state.githubLog = state.githubLog.slice(0, 20);
  logHistory("swarm", "github", (rec.mode === "code" ? "PR" : "Issue") + (rec.number ? " #" + rec.number : "") + " " + rec.title + " → " + rec.url);
  save();
}

// ---------------- Supabase backend (shared project, account required) ----------------
// Config: src/supabase-config.js (Project URL + anon public key — baked into the
// generator so EVERY visitor shares the one backend). Auth is REQUIRED once the
// config is filled in: the gate blocks the app until sign-in. Until then
// (placeholder config), the app runs local-only and the gate offers "continue offline".
let backendAccount = null; // { id, email, display } once signed in
let backendConfigured = false;
function backendAccountLabel() {
  if (!backendConfigured) return "👤 Account ○";
  if (!backendAccount) return "👤 Account";
  const d = String(backendAccount.display || backendAccount.email || "Account");
  return "👤 " + (d.length > 14 ? d.slice(0, 13) + "…" : d);
}
async function refreshBackendAccount() {
  try {
    if (!swarmBackend.isConfigured()) { backendConfigured = false; backendAccount = null; return null; }
    backendConfigured = true;
    backendAccount = await swarmBackend.currentAccount();
  } catch { backendConfigured = true; backendAccount = null; }
  try { renderTopbar(); } catch {}
  return backendAccount;
}
function hideAuthGate() { try { document.querySelector("#swarmAuthGate")?.remove(); } catch {} }
function showAuthGate(opts = {}) {
  const mustAuth = opts.mustAuth !== false;
  const notice = String(opts.notice || "");
  if (document.querySelector("#swarmAuthGate")) return;
  let mode = "in"; // in | up
  const gate = document.createElement("div");
  gate.id = "swarmAuthGate";
  gate.style.cssText = "position:fixed;inset:0;z-index:400;display:flex;align-items:center;justify-content:center;background:#0E141B;padding:1rem;overflow-y:auto";
  const paint = () => {
    const up = mode === "up";
    gate.innerHTML = `
    <div style="margin:auto;flex-shrink:0;width:400px;max-width:100%;background:#171d23;border:1px solid #39424b;border-radius:12px;padding:1.2rem;font-family:inherit;color:#EAF0F6">
      <div style="display:flex;align-items:center;gap:.5rem;margin-bottom:.3rem"><img src="${esc(BITS_MASCOT_URL)}" alt="" style="width:32px;height:32px;object-fit:contain"><b style="font-size:1rem">Agent Swarm</b><span class="bitsBadge">BITS</span></div>
      <div style="font-size:.8rem;opacity:.8;margin-bottom:.7rem">${mustAuth ? "Sign in to your Agent Swarm account to continue." : "The Supabase backend is not configured yet — the app is running local-only."}${notice ? " " + esc(notice) : ""}</div>
      <div style="display:flex;gap:.3rem;margin-bottom:.6rem">
        <button data-m="in" style="flex:1;padding:.4rem;border-radius:8px;border:1px solid ${up ? "#39424b" : "#FEC705"};background:${up ? "#222a31" : "#333d46"};color:#EAF0F6">Sign in</button>
        <button data-m="up" style="flex:1;padding:.4rem;border-radius:8px;border:1px solid ${up ? "#FEC705" : "#39424b"};background:${up ? "#333d46" : "#222a31"};color:#EAF0F6">Create account</button>
      </div>
      ${up ? `<input id="agName" placeholder="display name (e.g. Ada)" maxlength="40" style="width:100%;box-sizing:border-box;background:#0f1317;color:#EAF0F6;border:1px solid #39424b;border-radius:8px;padding:.5rem;margin-bottom:.4rem;font-size:.86rem">` : ""}
      <input id="agEmail" type="email" autocomplete="email" placeholder="you@example.com" style="width:100%;box-sizing:border-box;background:#0f1317;color:#EAF0F6;border:1px solid #39424b;border-radius:8px;padding:.5rem;margin-bottom:.4rem;font-size:.86rem">
      <input id="agPass" type="password" autocomplete="${up ? "new-password" : "current-password"}" placeholder="password (min 6 characters)" style="width:100%;box-sizing:border-box;background:#0f1317;color:#EAF0F6;border:1px solid #39424b;border-radius:8px;padding:.5rem;margin-bottom:.4rem;font-size:.86rem">
      <div id="agMsg" style="min-height:1.3rem;font-size:.78rem;margin-bottom:.3rem;color:#ffb3b3"></div>
      <button id="agGo" style="width:100%;padding:.55rem;border-radius:8px;border:1px solid #FEC705;background:#FEC705;color:#1a1200;font-weight:700;font-size:.9rem">${up ? "Create account" : "Sign in"}</button>
      ${mustAuth ? "" : `<button id="agOffline" style="width:100%;margin-top:.4rem;padding:.5rem;border-radius:8px;border:1px solid #39424b;background:#222a31;color:#EAF0F6">Continue offline (local-only)</button>
      <div style="font-size:.74rem;opacity:.75;margin-top:.6rem;line-height:1.6">To connect the backend:<br>1. Create a project at supabase.com<br>2. SQL Editor → run <code>src/supabase-schema.sql</code><br>3. Authentication → enable the Email provider<br>4. Paste the Project URL + anon key into <code>src/supabase-config.js</code></div>`}
    </div>`;
    gate.querySelectorAll("[data-m]").forEach((b) => { b.onclick = () => { mode = b.dataset.m; paint(); }; });
    const go = async () => {
      const msg = gate.querySelector("#agMsg");
      const email = gate.querySelector("#agEmail").value.trim();
      const pass = gate.querySelector("#agPass").value;
      const nameEl = gate.querySelector("#agName");
      const name = nameEl ? nameEl.value.trim() : "";
      const say = (t, ok) => { msg.textContent = t; msg.style.color = ok ? "#9fe6a8" : "#ffb3b3"; };
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { say("Enter a valid email address."); return; }
      if (pass.length < 6) { say("Password must be at least 6 characters."); return; }
      if (up && !name) { say("Pick a display name."); return; }
      say(up ? "Creating account…" : "Signing in…", true);
      try {
        if (up) {
          const res = await swarmBackend.signUp(email, pass, name);
          if (!res.session) { say("Account created — check your email for the confirmation link, then sign in.", true); mode = "in"; setTimeout(paint, 1800); return; }
          await swarmBackend.ensureProfile(name);
        } else {
          await swarmBackend.signIn(email, pass);
          await swarmBackend.ensureProfile("");
        }
        await refreshBackendAccount();
        hideAuthGate();
        renderTopbar();
        postGroup("system", "system", `👤 Signed in as <b>${esc(backendAccount.email)}</b> — cloud saves live in 💾 Swarms → ☁️ Cloud.`);
        logHistory("swarm", "auth", "signed in as " + backendAccount.email);
      } catch (e) { say("⚠ " + (e.message || e)); }
    };
    gate.querySelector("#agGo").onclick = go;
    gate.querySelector("#agPass").onkeydown = (e) => { if (e.key === "Enter") go(); };
    const off = gate.querySelector("#agOffline");
    if (off) off.onclick = () => { hideAuthGate(); postGroup("system", "system", "📴 Backend not configured — running local-only. Data stays in this browser."); };
  };
  paint();
  document.body.appendChild(gate);
}
async function initBackendAuth() {
  let configured = false;
  try { configured = swarmBackend.isConfigured(); } catch { configured = false; }
  backendConfigured = configured;
  if (!configured) { showAuthGate({ mustAuth: false }); return; }
  let session = null, netErr = null;
  try { session = await swarmBackend.getSession(); } catch (e) { netErr = e; console.warn("backend session check failed", e); }
  if (session) { await refreshBackendAccount(); return; }
  try { swarmBackend.onAuthChange(async (s) => { if (s) { hideAuthGate(); await refreshBackendAccount(); } }); } catch {}
  showAuthGate({ mustAuth: !netErr, notice: netErr ? "Could not reach Supabase (" + (netErr.message || netErr) + ") — you can continue offline." : "" });
}
function showAccountModal() {
  const { bg, body } = modalShell("👤 Account — Supabase backend");
  if (!backendConfigured) {
    body.innerHTML = `<div style="font-size:.82rem;line-height:1.7">Backend not configured yet.<br><br>1. Create a project at <b>supabase.com</b><br>2. SQL Editor → run <code>src/supabase-schema.sql</code> (creates <code>profiles</code> + <code>swarms</code> with row-level security)<br>3. Authentication → enable the <b>Email</b> provider<br>4. Paste the Project URL + anon public key into <code>src/supabase-config.js</code>, then reload.<br><br>Never use the <code>service_role</code> key in the app — it bypasses all security.</div>`;
    return;
  }
  if (!backendAccount) {
    body.innerHTML = `<div style="font-size:.82rem;margin-bottom:.5rem">You're signed out. The swarm requires an account.</div><button id="acIn" style="background:var(--bits-primary);border:1px solid var(--bits-primary);color:#1a1200;font-weight:700;border-radius:8px;padding:.5rem 1rem">Sign in / create account</button>`;
    body.querySelector("#acIn").onclick = () => { bg.remove(); showAuthGate({ mustAuth: true }); };
    return;
  }
  body.innerHTML = `
  <div style="font-size:.82rem;margin-bottom:.4rem">Signed in as <b>${esc(backendAccount.email)}</b></div>
  <label style="font-size:.76rem;opacity:.8">display name</label>
  <input id="acName" value="${esc(backendAccount.display || "")}" maxlength="40">
  <div id="acMsg" style="font-size:.78rem;min-height:1.2rem"></div>
  <div class="bRow"><button id="acSave">save name</button><button id="acOut">sign out</button></div>`;
  const say = (t, ok) => { const m = body.querySelector("#acMsg"); m.textContent = t; m.style.color = ok ? "#9fe6a8" : "#ffb3b3"; };
  body.querySelector("#acSave").onclick = async () => {
    const v = body.querySelector("#acName").value.trim().slice(0, 40);
    if (!v) { say("Name can't be empty."); return; }
    try { await swarmBackend.ensureProfile(v); await refreshBackendAccount(); say("Saved ✓", true); }
    catch (e) { say("⚠ " + (e.message || e)); }
  };
  body.querySelector("#acOut").onclick = async () => {
    if (!confirm("Sign out? The app will lock until you sign in again.")) return;
    try { await swarmBackend.signOut(); } catch (e) { say("⚠ " + (e.message || e)); return; }
    backendAccount = null; bg.remove(); renderTopbar(); showAuthGate({ mustAuth: true });
  };
}
function loadSnapshotIntoState(s) {
  state.agents = JSON.parse(JSON.stringify(s.agents));
  state.agents.forEach(ensureAgentShape);
  state.group = JSON.parse(JSON.stringify(s.group));
  state.swarmMemory = JSON.parse(JSON.stringify(s.swarmMemory));
  state.swarmHistory = JSON.parse(JSON.stringify(s.swarmHistory || []));
  if (s.modes) { state.modes = s.modes; state.activeModeId = s.activeModeId || "command"; }
  if (s.skills) state.skills = s.skills;
  state.selectedAgentId = state.agents[0]?.id || null;
  state.haicId = null;
  save(); renderAll();
}
async function renderCloudSection(body, afterEl) {
  const cloud = document.createElement("div");
  cloud.className = "modeCard";
  cloud.innerHTML = `<b>☁️ Cloud (Supabase)</b><div id="clBody" style="font-size:.78rem;opacity:.85;margin-top:.3rem">connecting…</div>`;
  body.insertBefore(cloud, afterEl ? afterEl.nextSibling : null);
  const el = cloud.querySelector("#clBody");
  if (!backendConfigured) { el.innerHTML = `Backend not configured — see 👤 Account for setup steps. Local saves below still work.`; return; }
  if (!backendAccount) {
    el.innerHTML = `<button id="clIn">Sign in to use cloud saves</button>`;
    el.querySelector("#clIn").onclick = () => showAuthGate({ mustAuth: true });
    return;
  }
  el.innerHTML = `<div style="display:flex;gap:.35rem;margin-bottom:.4rem"><input id="clName" placeholder="e.g. Keyboard-research crew v1" style="flex-grow:1"><button id="clGo" style="background:var(--bits-primary);border-color:var(--bits-primary);color:#1a1200;font-weight:700">save to cloud</button></div><div id="clList">loading…</div>`;
  const listEl = el.querySelector("#clList");
  const paintList = async () => {
    let rows = [];
    try { rows = await swarmBackend.cloudList(); }
    catch (e) { listEl.innerHTML = `⚠ Cloud load failed: ${esc(e.message || e)}`; return; }
    listEl.innerHTML = rows.length ? "" : `<div style="opacity:.65">No cloud saves yet — your swarms appear here, loadable on any device you sign in on.</div>`;
    for (const r of rows) {
      const d = document.createElement("div");
      d.style.cssText = "display:flex;gap:.35rem;align-items:center;background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.35rem .5rem;margin-bottom:.3rem";
      d.innerHTML = `<b style="flex-grow:1">☁️ ${esc(r.name)}</b><span style="font-size:.68rem;opacity:.6">${esc(new Date(r.updated_at || r.created_at).toLocaleString())}</span> <button data-a="load">↩ load</button> <button data-a="del">✕</button>`;
      d.querySelector('[data-a="load"]').onclick = async () => {
        if (!confirm(`Load cloud swarm "${r.name}"? Current unsaved swarm state will be replaced.`)) return;
        try {
          const full = await swarmBackend.cloudLoad(r.id);
          loadSnapshotIntoState(full.snapshot);
          try {
            const b = full.snapshot && full.snapshot.bridge;
            if (b && typeof b.hermesPaired === "boolean") {
              state.bridge = state.bridge || defaultBridge();
              state.bridge.hermesPaired = b.hermesPaired;
              if (b.extName) state.bridge.extName = b.extName;
              save(); renderTopbar();
            }
          } catch {}
          postGroup("system", "system", `↩ Loaded cloud swarm <b>${esc(r.name)}</b> — experience restored.`);
          logHistory("swarm", "cloud-load", "loaded cloud swarm " + r.name);
        } catch (e) { alert("Cloud load failed: " + (e.message || e)); }
      };
      d.querySelector('[data-a="del"]').onclick = async () => {
        if (!confirm(`Delete cloud swarm "${r.name}"?`)) return;
        try { await swarmBackend.cloudDelete(r.id); paintList(); }
        catch (e) { alert("Cloud delete failed: " + (e.message || e)); }
      };
      listEl.appendChild(d);
    }
  };
  el.querySelector("#clGo").onclick = async () => {
    const nameInput = el.querySelector("#clName");
    try {
      const snap = swarmSnapshot(nameInput.value);
      try { snap.bridge = { hermesPaired: !!(state.bridge && state.bridge.hermesPaired), extName: (state.bridge && state.bridge.extName) || "Hermes" }; } catch {}
      await swarmBackend.cloudSave(snap.name, snap);
      logHistory("swarm", "cloud-save", "swarm saved to cloud as " + snap.name);
      postGroup("system", "system", `☁️ Swarm saved to your cloud account as <b>${esc(snap.name)}</b> — load it on any signed-in device.`);
      nameInput.value = "";
      paintList();
    } catch (e) { alert("Cloud save failed: " + (e.message || e)); }
  };
  paintList();
}

function copyText(t, btn) {
  const done = () => { if (btn) { const o = btn.dataset.orig || btn.textContent; btn.dataset.orig = o; btn.textContent = "copied ✅"; setTimeout(() => { btn.textContent = o; }, 1500); } };
  const fallback = () => { const ta = document.createElement("textarea"); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } catch {} ta.remove(); done(); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done).catch(fallback);
  else fallback();
}

async function downloadSrcFile(path, filename) {
  const blob = await fetch(path).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.blob(); });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

function showBridgeModal() {
  const { bg, body } = modalShell("🌐 External agent harness");
  const b = state.bridge;
  const agentOpts = state.agents.map((a) => `<option value="${esc(a.name)}">${esc(a.emoji + " " + a.name)}</option>`).join("");
  body.innerHTML = `
<div style="font-size:.78rem;opacity:.85;margin-bottom:.5rem">Delegate to <b>Claude Code, Codex, OpenClaw, Hermes…</b> and let it coordinate with the swarm as a peer. Full protocol: <b>src/external-agent/AGENT.md</b>.</div>
<div style="background:#1a2b1d;border:1px solid var(--bits-primary);border-radius:8px;padding:.5rem;margin-bottom:.5rem;display:flex;gap:.5rem;align-items:center;flex-wrap:wrap"><span style="font-size:.82rem;flex-grow:1;min-width:12rem">🧙 <b>New here?</b> The Hermes wizard walks through download → start → test → pair, step by step.</span><button id="brgWizard" style="background:var(--bits-primary);border:1px solid var(--bits-primary);color:#1a1200;font-weight:700;border-radius:8px;padding:.45rem .8rem">launch wizard →</button></div>
<div style="background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.5rem;margin-bottom:.5rem">
  <b style="font-size:.84rem">① Local bridge — autonomous + private (recommended)</b>
  <div style="font-size:.76rem;opacity:.8;margin:.25rem 0">External agent runs <code>python3 bridge.py</code> (button below). Nothing leaves this machine.</div>
  <div style="display:flex;gap:.4rem;align-items:center;flex-wrap:wrap">
    <input id="brgUrl" style="flex-grow:1;min-width:12rem" value="${esc(b.baseUrl)}">
    <button id="brgTest">test</button>
    <label style="font-size:.8rem"><input type="checkbox" id="brgOn" ${b.enabled ? "checked" : ""} style="width:auto"> enabled</label>
  </div>
  <div style="display:flex;gap:.4rem;align-items:center;margin-top:.3rem;flex-wrap:wrap">
    <label style="font-size:.78rem">Agent name <input id="brgName" value="${esc(b.extName)}" style="width:9rem"></label>
    <label style="font-size:.78rem">poll every <input id="brgPoll" type="number" min="3" max="120" value="${Number(b.pollSec) || 5}" style="width:3.5rem">s</label>
    <span id="brgStatus" style="font-size:.76rem;opacity:.85">${esc(b.localStatus || "off")}</span>
  </div>
  <div style="display:flex;gap:.4rem;margin-top:.4rem;flex-wrap:wrap">
    <button id="brgDlPy">⬇ bridge.py</button>
    <button id="brgDlMd">⬇ AGENT.md</button>
    <button id="brgCopyCmd">copy start command</button>
  </div>
</div>
<div style="background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.5rem;margin-bottom:.5rem">
  <b style="font-size:.84rem">② Cloud outbox — for remote agents</b>
  <div style="font-size:.76rem;opacity:.8;margin:.25rem 0">Publishes team state to a public-by-URL file your agent <code>curl</code>s. Replies come back via paste (below). ⚠️ Anyone with the URL can read it — no secrets.</div>
  <div style="display:flex;gap:.4rem;align-items:center;flex-wrap:wrap">
    <label style="font-size:.8rem"><input type="checkbox" id="brgCloud" ${b.cloud ? "checked" : ""} style="width:auto"> publish outbox</label>
    <button id="brgCopyUrl" ${b.cloudName ? "" : "disabled"}>copy outbox URL</button>
    <button id="brgPush" ${b.cloudName ? "" : "disabled"}>publish now</button>
  </div>
  <div id="brgCloudUrl" style="font-size:.74rem;opacity:.8;margin-top:.25rem;word-break:break-all">${esc(cloudOutboxUrl() || "(enable to create)")}</div>
</div>
<div style="background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.5rem;margin-bottom:.5rem">
  <b style="font-size:.84rem">③ Brief + paste-back — works with everything</b>
  <div style="display:flex;gap:.4rem;margin:.3rem 0"><button id="brgCopyBrief" style="flex-grow:1">📋 copy brief for external agent</button></div>
  <textarea id="brgPaste" rows="3" placeholder="Paste the external agent's reply here…"></textarea>
  <div style="display:flex;gap:.4rem;margin-top:.3rem;flex-wrap:wrap">
    <select id="brgKind" style="width:auto"><option value="note">💬 note</option><option value="task">📌 team task</option><option value="question">❓ question</option><option value="result">📦 deliverable</option></select>
    <select id="brgAgent" style="width:auto"><option value="">(whole team)</option>${agentOpts}</select>
    <button id="brgInject" style="flex-grow:1;background:var(--bits-primary);border:1px solid var(--bits-primary);color:#1a1200;font-weight:700;border-radius:8px;padding:.5rem">inject into group chat ➤</button>
  </div>
</div>`;
  const pick = (id) => body.querySelector(id);
  const refreshStatus = () => {
    pick("#brgStatus").textContent = state.bridge.localStatus || (state.bridge.enabled ? "…" : "off");
    const dot = state.bridge.enabled || state.bridge.cloud;
    const tb = document.querySelector('#swarmToolbar [data-tool="bridge"]');
    if (tb) tb.textContent = "🌐 External" + (dot ? " ●" : "");
  };
  pick("#brgWizard").onclick = () => { bg.remove(); showHermesWizard(); };
  pick("#brgTest").onclick = async () => {
    pick("#brgStatus").textContent = "testing…";    try {
      const res = await fetch(bridgeBase() + "/status", { signal: AbortSignal.timeout(8000) });
      const j = await res.json();
      state.bridge.localStatus = `connected · queued ${j.queued ?? "?"}`;
    } catch (e) { state.bridge.localStatus = "unreachable (" + (e.message || e) + ") — is bridge.py running?"; }
    save(); refreshStatus();
  };
  pick("#brgOn").onchange = async (e) => {
    state.bridge.enabled = e.target.checked;
    state.bridge.baseUrl = pick("#brgUrl").value.trim() || state.bridge.baseUrl;
    state.bridge.extName = pick("#brgName").value.trim() || "Field Agent";
    state.bridge.pollSec = Math.max(3, Number(pick("#brgPoll").value) || 5);
    save(); buildToolbar(); refreshStatus();
    if (state.bridge.enabled) {
      postGroup("system", "system", `🔌 Local bridge ON → ${state.bridge.baseUrl} (agent: ${state.bridge.extName}).`);
      await bridgePollLocal();
      await bridgePublishLocal();
      refreshStatus(); save();
    } else {
      state.bridge.localStatus = "off";
      postGroup("system", "system", "🔌 Local bridge off.");
      save(); refreshStatus();
    }
  };
  pick("#brgCloud").onchange = async (e) => {
    try {
      if (e.target.checked) {
        await ensureCloudOutbox();
        state.bridge.cloud = true;
        await bridgePublishCloud(true);
        pick("#brgCloudUrl").textContent = cloudOutboxUrl();
        pick("#brgCopyUrl").disabled = false;
        pick("#brgPush").disabled = false;
        postGroup("system", "system", `📡 Cloud outbox live: ${cloudOutboxUrl()}`);
      } else {
        state.bridge.cloud = false;
        postGroup("system", "system", "📡 Cloud outbox paused (file stays published).");
      }
    } catch (err) {
      e.target.checked = false;
      state.bridge.cloud = false;
      alert("Couldn't create the outbox file: " + (err.message || err));
    }
    save(); buildToolbar(); refreshStatus();
  };
  pick("#brgCopyUrl").onclick = (e) => copyText(cloudOutboxUrl() + "\n# read it:\n# curl -s " + cloudOutboxUrl(), e.target);
  pick("#brgPush").onclick = async (e) => { e.target.disabled = true; await bridgePublishCloud(true); e.target.disabled = false; };
  pick("#brgDlPy").onclick = () => downloadSrcFile("src/external-agent/bridge.py", "bridge.py").catch((e) => alert("Download failed: " + (e.message || e)));
  pick("#brgDlMd").onclick = () => downloadSrcFile("src/external-agent/AGENT.md", "AGENT.md").catch((e) => alert("Download failed: " + (e.message || e)));
  pick("#brgCopyCmd").onclick = (e) => copyText("python3 bridge.py  # then open http://127.0.0.1:8471/ — swarm tab: 🌐 External → enable local bridge", e.target);
  pick("#brgCopyBrief").onclick = (e) => copyText(buildExternalBrief(), e.target);
  pick("#brgInject").onclick = () => {
    const text = pick("#brgPaste").value.trim();
    if (!text) return;
    processExternalMessage({ text, kind: pick("#brgKind").value, agent: pick("#brgAgent").value });
    pick("#brgPaste").value = "";
    save();
  };
}

// ---------------- universal github bridge UI ----------------
// Settings (empty by default → "not configured"), connection docs, a manual
// post form (mode picker included), and the recent-posts log.
function showGithubModal() {
  const { bg, body } = modalShell("🐙 GitHub bridge — report + deliver code to any repo");
  const render = () => {
    const cfg = githubCfg();
    const hasToken = !!(state.github && state.github.token);
    body.innerHTML = `
<div style="font-size:.78rem;opacity:.85;margin-bottom:.5rem">Post results as <b>issues</b> and deliver code as <b>swarm/… branches + PRs</b> to <b>any repository you choose</b>. Nothing is hard-coded — a fresh visitor sees an unconnected bridge until they enter their own settings below.</div>
<div style="border-radius:8px;padding:.5rem;margin-bottom:.5rem;font-size:.82rem;${cfg.ready ? "background:#1a2b1d;border:1px solid var(--bits-primary)" : "background:#2a2113;border:1px solid #8a6d2f"}">${cfg.ready
      ? `● Connected → <b>${esc(cfg.nwo)}</b> · base <b>${esc(cfg.baseBranch)}</b> · swarm branches <b>${esc(cfg.branchPrefix)}*</b>`
      : `○ <b>Not configured</b> — no repo or token. Nothing leaves this browser until you connect below.`}</div>
<div style="background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.5rem;margin-bottom:.5rem">
  <b style="font-size:.84rem">① Connection settings</b>
  <div style="font-size:.76rem;opacity:.75;margin:.25rem 0">Fine-grained PAT recommended (classic tokens work too, but scope a fine-grained one to a single repo). Stored <b>only in this browser</b>, sent only to api.github.com.</div>
  <label style="font-size:.78rem">Personal access token ${hasToken ? '<span style="opacity:.65">(saved ✓ — leave blank to keep)</span>' : ""}<input id="ghToken" type="password" placeholder="${hasToken ? "•••••••• (saved)" : "github_pat_…"}" autocomplete="off"></label>
  <div style="display:flex;gap:.4rem;flex-wrap:wrap">
    <label style="font-size:.78rem;flex:1;min-width:8rem">Owner (user or org)<input id="ghOwner" value="${esc(cfg.owner)}" placeholder="octocat" autocomplete="off" spellcheck="false"></label>
    <label style="font-size:.78rem;flex:1;min-width:8rem">Repo<input id="ghRepo" value="${esc(cfg.repo)}" placeholder="hello-world" autocomplete="off" spellcheck="false"></label>
  </div>
  <div style="display:flex;gap:.4rem;flex-wrap:wrap">
    <label style="font-size:.78rem;flex:1;min-width:8rem">Base branch (PR target)<input id="ghBase" value="${esc(cfg.baseBranch)}" autocomplete="off" spellcheck="false"></label>
    <label style="font-size:.78rem;flex:1;min-width:8rem">Swarm branch prefix<input id="ghPrefix" value="${esc(cfg.branchPrefix)}" title="All swarm code lands on {prefix}{task} branches — e.g. swarm/engines-schema — never on human branches" autocomplete="off" spellcheck="false"></label>
  </div>
  <div style="display:flex;gap:.4rem;margin-top:.4rem;flex-wrap:wrap;align-items:center">
    <button id="ghSave" style="flex-grow:1;background:var(--bits-primary);border:1px solid var(--bits-primary);color:#1a1200;font-weight:700;border-radius:8px;padding:.5rem">save settings</button>
    <button id="ghTest">test connection</button>
  </div>
  <div id="ghMsg" style="font-size:.76rem;opacity:.9;margin-top:.3rem;word-break:break-word"></div>
</div>
<div style="background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.5rem;margin-bottom:.5rem">
  <b style="font-size:.84rem">② How to connect your repo</b>
  <div style="font-size:.78rem;opacity:.85;margin-top:.25rem;line-height:1.55">
  1. Pick any repo you own (or create one). The swarm never touches anything else.<br>
  2. Create a token: <b>github.com → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token</b>, scoped to that one repo with <b>Contents: read + write</b>, <b>Issues: read + write</b>, <b>Pull requests: read + write</b>.<br>
  3. Paste the token + owner + repo above, save, then test.<br>
  4. <b>Branch prefix</b> (default <code>swarm/</code>) groups every swarm branch together (<code>swarm/engines-schema</code>, <code>swarm/research-tor-engines</code>) so swarm output is unambiguous next to human, Codex, or Bolt branches — the swarm only ever writes to its own prefixed branches and delivers via PR into your base branch.</div>
</div>
<div style="background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.5rem;margin-bottom:.5rem">
  <b style="font-size:.84rem">③ Post manually (agents use this same tool on their own)</b>
  <div style="display:flex;gap:.4rem;flex-wrap:wrap">
    <label style="font-size:.78rem">Mode <select id="ghMode" style="width:auto"><option value="auto">auto (files → code)</option><option value="report">report (issue)</option><option value="code">code (branch + PR)</option></select></label>
    <label style="font-size:.78rem">Type <select id="ghType" style="width:auto"><option>research</option><option>code</option><option>schema</option><option>prompt</option><option selected>status</option></select></label>
    <label style="font-size:.78rem">Confidence <select id="ghConf" style="width:auto"><option>high</option><option selected>medium</option><option>low</option></select></label>
  </div>
  <input id="ghTitle" placeholder="Short description — becomes [swarm] <title>">
  <input id="ghTask" placeholder="Task: what the swarm was asked to do">
  <textarea id="ghResult" rows="3" placeholder="Result: full output text"></textarea>
  <input id="ghNext" placeholder="Next recommended action (optional)">
  <input id="ghBranch" placeholder="Branch short name (optional — auto from title). Code mode only.">
  <textarea id="ghFiles" rows="3" placeholder='Files (code mode) — JSON array: [{"path":"src/x.js","content":"...","desc":"..."}]' spellcheck="false"></textarea>
  <div style="display:flex;gap:.4rem;margin-top:.3rem"><button id="ghPost" style="flex-grow:1;background:#2f6f4f;border:1px solid #2f6f4f;color:#fff;border-radius:8px;padding:.5rem">post to GitHub ➤</button></div>
  <div id="ghPostMsg" style="font-size:.78rem;margin-top:.3rem;word-break:break-word"></div>
</div>
<div style="background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.5rem">
  <b style="font-size:.84rem">④ Recent GitHub posts (${(state.githubLog || []).length})</b>
  <div style="margin-top:.3rem;display:flex;flex-direction:column;gap:.25rem">${(state.githubLog || []).map((r) => `<div style="font-size:.76rem;background:#0f1317;border:1px solid #2a3138;border-radius:6px;padding:.3rem .45rem"><b>${r.mode === "code" ? "PR" : "Issue"}</b>${r.number ? " #" + r.number : ""} · ${esc(r.title)} · <a href="${esc(r.url)}" target="_blank" rel="noopener" style="color:#7db8ff">${esc(r.url)}</a>${r.branch ? ` · <code>${esc(r.branch)}</code>` : ""}<div style="opacity:.6">${new Date(r.ts).toLocaleString()}${r.by ? " · " + esc(r.by) : ""}</div></div>`).join("") || `<div style="font-size:.76rem;opacity:.6">Nothing posted yet.</div>`}</div>
</div>`;
    const pick = (id) => body.querySelector(id);
    const say = (t, ok) => { pick("#ghMsg").innerHTML = t; pick("#ghMsg").style.color = ok === false ? "#ff9d9d" : ok ? "#9fe6a8" : ""; };
    pick("#ghSave").onclick = () => {
      const g = state.github || (state.github = defaultGithub());
      const tok = pick("#ghToken").value.trim();
      if (tok) g.token = tok; // blank keeps the saved token
      g.owner = pick("#ghOwner").value.trim();
      g.repo = pick("#ghRepo").value.trim();
      g.baseBranch = pick("#ghBase").value.trim() || "main";
      g.branchPrefix = pick("#ghPrefix").value.trim() || "swarm/";
      save(); renderTopbar(); render();
      say(githubCfg().ready ? "Saved ✓ — bridge connected. Test it below." : "Saved — still not configured (missing: " + githubCfg().missing.join(", ") + ").", githubCfg().ready);
    };
    pick("#ghTest").onclick = async () => {
      say("Testing…");
      try {
        const info = await githubTestConnection();
        say(`Connected ✓ — <b>${esc(info.fullName)}</b> (${info.private ? "private" : "public"}, default branch ${esc(info.defaultBranch || "?")}). Issue, code, and PR writes use your token's repo permissions.`, true);
      } catch (e) { say("Test failed: " + esc(e.message || e), false); }
      save(); renderTopbar();
    };
    pick("#ghPost").onclick = async () => {
      const out = pick("#ghPostMsg");
      out.textContent = "Posting…";
      let files = [];
      const rawFiles = pick("#ghFiles").value.trim();
      if (rawFiles) {
        try {
          files = JSON.parse(rawFiles);
          if (!Array.isArray(files)) throw new Error("must be a JSON array");
        } catch (e) { out.innerHTML = `<span style="color:#ff9d9d">Files JSON invalid: ${esc(e.message || e)}. Expected [{"path":"…","content":"…"}].</span>`; return; }
      }
      const modeSel = pick("#ghMode").value;
      try {
        const res = await githubPost({
          mode: modeSel === "auto" ? null : modeSel,
          title: pick("#ghTitle").value.trim(),
          task: pick("#ghTask").value.trim(),
          result: pick("#ghResult").value,
          files, next: pick("#ghNext").value.trim(),
          type: pick("#ghType").value, confidence: pick("#ghConf").value,
          branch: pick("#ghBranch").value.trim() || null,
          agents: ["you (manual)"],
        });
        out.innerHTML = `${res.mode === "code" ? "PR" : "Issue"} posted ✓ — <a href="${esc(res.url)}" target="_blank" rel="noopener" style="color:#7db8ff">${esc(res.url)}</a>`;
        postGroup("system", "system", `🐙 GitHub ${res.mode === "code" ? "PR" : "issue"} posted: <a href="${esc(res.url)}" target="_blank" rel="noopener">${esc(res.url)}</a>`);
        save(); renderTopbar(); render();
      } catch (e) { out.innerHTML = `<span style="color:#ff9d9d">Post failed: ${esc(e.message || e)}</span>`; }
    };
  };
  render();
}

// ---------------- hermes setup wizard ----------------
// Step-by-step: name the agent → pick a path → connect → pair/verify → done.
function hermesStartCmd(port, dir) {
  return `python3 bridge.py --port ${port} --dir ${dir}  # then open http://127.0.0.1:${port}/`;
}

function buildHermesPrompt(name, baseUrl, pairCode) {
  return [
    `You are ${name}, an outside agent working ALONGSIDE a browser-based swarm (Atlas, Scout, Forge, Cipher). The swarm lives in the user's browser tab; you are its shell: files, builds, tests, long computations.`,
    ``,
    `Swarm bridge: ${baseUrl}  (dashboard: ${baseUrl}/)`,
    `1. Read state first, every time:  curl -s ${baseUrl}/swarm-state | python3 -m json.tool`,
    `2. Pair now (proves the loop works):  curl -s -X POST ${baseUrl}/to-swarm -H 'Content-Type: application/json' -d '{"kind":"note","text":"pair ${pairCode} — ${name} online, shell ready."}'`,
    `   then tell the user to press "Check for pair message" in the 🧙 Hermes wizard.`,
    `3. Coordinate: claim one lane per message (note/task/question/result). Assign browser work precisely: {"kind":"task","agent":"Scout","text":"…with URLs"}. Paste full artifacts in text — never links to them, never invented URLs/results.`,
    `4. Batch, don't stream. If /swarm-state goes stale (>2 min), the tab is closed: say so and stop queueing.`,
    `Full protocol: src/external-agent/AGENT.md.`,
  ].join("\n");
}

async function hermesCheckPair(baseUrl, code) {
  const base = String(baseUrl || "").replace(/\/+$/, "");
  const res = await fetch(base + "/to-swarm", { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const msgs = ((await res.json()).messages || []);
  const hit = msgs.find((m) => String(m.text || "").includes(code));
  if (!hit) return { found: false, queued: msgs.length };
  processExternalMessage({ text: hit.text, kind: hit.kind, agent: hit.agent });
  try {
    await fetch(base + "/ack", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: [hit.id] }) });
  } catch {}
  save();
  return { found: true, queued: msgs.length };
}

function markHermesPaired(name) {
  const b = state.bridge;
  b.extName = name || b.extName || "Hermes";
  b.hermesPaired = true;
  save(); buildToolbar();
  postGroup("system", "system", `🔌 <b>${esc(b.extName)}</b> is paired and in the swarm — it will coordinate as a peer (${esc(b.extName)} messages arrive with a 🔌 tag).`);
  logHistory("swarm", "bridge", "Hermes paired: " + b.extName);
  logHistory("user", "bridge", "paired Hermes agent: " + b.extName);
}

function showHermesWizard() {
  const { bg, body } = modalShell("🧙 Hermes setup wizard");
  const w = {
    step: 0,
    name: state.bridge.extName || "Hermes",
    path: state.bridge.enabled ? "local" : (state.bridge.cloud ? "cloud" : "local"),
    port: Number((state.bridge.baseUrl.match(/:(\d+)\/?$/) || [])[1] || 8471),
    dir: "./swarm-drop",
    pairCode: "PAIR-" + Math.random().toString(36).slice(2, 7).toUpperCase().replace(/[^A-Z0-9]/g, "X"),
    status: "", injected: false,
  };
  const steps = ["Agent", "Connect", "Verify", "Done"];
  const render = () => {
    const dots = steps.map((s, i) => `<span style="font-size:.72rem;padding:.15rem .5rem;border-radius:12px;${i === w.step ? "background:var(--bits-primary);color:#1a1200;font-weight:700" : i < w.step ? "background:#2f6f4f;color:#fff" : "background:#222a31;color:#9aa3ab"}">${i + 1}. ${s}</span>`).join(" ");
    let html = `<div style="display:flex;gap:.3rem;flex-wrap:wrap;margin-bottom:.5rem">${dots}</div>`;
    if (w.step === 0) {
      html += `<div style="font-size:.82rem;margin-bottom:.4rem"><b>Who is joining the swarm?</b><div style="font-size:.76rem;opacity:.75">Hermes is your outside agent (shell, files, builds, tests). The wizard connects it through the bridge so it coordinates as a peer.</div></div>
<label style="font-size:.76rem">Agent name (shown as 🔌 Name in chat)</label><input id="hzName" value="${esc(w.name)}" maxlength="30">
<div style="font-size:.82rem;margin:.45rem 0 .25rem"><b>How should Hermes reach this tab?</b></div>
<label style="display:block;font-size:.8rem;background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.45rem;margin-bottom:.3rem"><input type="radio" name="hzPath" value="local" ${w.path === "local" ? "checked" : ""} style="width:auto"> <b>Local bridge</b> — autonomous + private, recommended. Hermes runs on this machine.</label>
<label style="display:block;font-size:.8rem;background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.45rem;margin-bottom:.3rem"><input type="radio" name="hzPath" value="cloud" ${w.path === "cloud" ? "checked" : ""} style="width:auto"> <b>Cloud outbox</b> — Hermes is remote. It curls a public-by-URL file; replies paste back.</label>
<label style="display:block;font-size:.8rem;background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.45rem;margin-bottom:.3rem"><input type="radio" name="hzPath" value="paste" ${w.path === "paste" ? "checked" : ""} style="width:auto"> <b>Paste-only</b> — no bridge. Copy a brief, paste Hermes' reply back.</label>`;
    } else if (w.step === 1 && w.path === "local") {
      html += `<div style="font-size:.82rem;margin-bottom:.3rem"><b>Local bridge for ${esc(w.name)}</b><div style="font-size:.76rem;opacity:.75">① Download the files ② start the bridge ③ send the prompt to Hermes ④ enable + test below.</div></div>
<div style="display:flex;gap:.35rem;flex-wrap:wrap;margin-bottom:.35rem"><button id="hzDlPy">⬇ bridge.py</button><button id="hzDlMd">⬇ AGENT.md</button><button id="hzDlHermes">⬇ HERMES.md</button></div>
<label style="font-size:.76rem">Port</label><input id="hzPort" type="number" min="1024" max="65535" value="${w.port}">
<label style="font-size:.76rem">Mirror directory (state.json / queue.json / log.jsonl land here)</label><input id="hzDir" value="${esc(w.dir)}">
<div style="display:flex;gap:.35rem;margin:.3rem 0;flex-wrap:wrap"><button id="hzCopyCmd">copy start command</button><button id="hzCopyPrompt">copy Hermes prompt</button></div>
<div style="font-size:.74rem;opacity:.8;background:#0f1317;border:1px solid #2a3138;border-radius:6px;padding:.35rem .5rem;margin-bottom:.35rem"><code>python3 bridge.py --port ${w.port} --dir ${esc(w.dir)}</code></div>
<div style="display:flex;gap:.35rem;align-items:center;flex-wrap:wrap"><button id="hzTest">test connection</button><label style="font-size:.8rem"><input type="checkbox" id="hzOn" ${state.bridge.enabled ? "checked" : ""} style="width:auto"> bridge enabled</label><span id="hzStatus" style="font-size:.76rem;opacity:.85">${esc(w.status || state.bridge.localStatus || "not tested yet")}</span></div>`;
    } else if (w.step === 1 && w.path === "cloud") {
      html += `<div style="font-size:.82rem;margin-bottom:.3rem"><b>Cloud outbox for ${esc(w.name)}</b><div style="font-size:.76rem;opacity:.75">⚠️ Anyone with the URL can read it — no secrets. Replies come back when you paste them below.</div></div>
<div style="display:flex;gap:.35rem;flex-wrap:wrap;margin-bottom:.3rem"><button id="hzCloudGo">enable + publish outbox</button><button id="hzPush">publish now</button><button id="hzCopyUrl">copy URL + curl</button></div>
<div id="hzCloudUrl" style="font-size:.74rem;opacity:.8;word-break:break-all;margin-bottom:.35rem">${esc(cloudOutboxUrl() || "(not enabled yet)")}</div>
<div style="display:flex;gap:.35rem;margin-bottom:.3rem"><button id="hzCopyCloudPrompt" style="flex-grow:1">copy Hermes cloud prompt</button></div>
<textarea id="hzPaste" rows="3" placeholder="Paste ${esc(w.name)}'s reply here…"></textarea>
<div style="display:flex;gap:.35rem;margin-top:.3rem;flex-wrap:wrap"><select id="hzKind" style="width:auto"><option value="note">💬 note</option><option value="task">📌 team task</option><option value="question">❓ question</option><option value="result">📦 deliverable</option></select><button id="hzInject" style="flex-grow:1;background:var(--bits-primary);border:1px solid var(--bits-primary);color:#1a1200;font-weight:700;border-radius:8px;padding:.5rem">inject into group chat ➤</button></div>`;
    } else if (w.step === 1 && w.path === "paste") {
      html += `<div style="font-size:.82rem;margin-bottom:.3rem"><b>Paste-only handoff for ${esc(w.name)}</b><div style="font-size:.76rem;opacity:.75">Works with everything — no servers, no URLs.</div></div>
<div style="display:flex;gap:.35rem;margin-bottom:.3rem"><button id="hzCopyBrief" style="flex-grow:1">📋 copy brief for ${esc(w.name)}</button></div>
<textarea id="hzPaste" rows="4" placeholder="Paste ${esc(w.name)}'s reply here…"></textarea>
<div style="display:flex;gap:.35rem;margin-top:.3rem;flex-wrap:wrap"><select id="hzKind" style="width:auto"><option value="note">💬 note</option><option value="task">📌 team task</option><option value="question">❓ question</option><option value="result">📦 deliverable</option></select><button id="hzInject" style="flex-grow:1;background:var(--bits-primary);border:1px solid var(--bits-primary);color:#1a1200;font-weight:700;border-radius:8px;padding:.5rem">inject into group chat ➤</button></div>`;
    } else if (w.step === 2) {
      if (w.path === "local") {
        html += `<div style="font-size:.82rem;margin-bottom:.3rem"><b>Verify the loop — both directions</b><div style="font-size:.76rem;opacity:.75">Ask ${esc(w.name)} to run the pair command, then check. This proves Hermes can reach the swarm AND the swarm hears it.</div></div>
<div style="font-size:.74rem;opacity:.8">Pair code (Hermes posts this exact text):</div>
<div style="display:flex;gap:.35rem;align-items:center;margin:.3rem 0"><code id="hzCode" style="font-size:1rem;background:#0f1317;border:1px solid var(--bits-primary);border-radius:6px;padding:.35rem .6rem">${esc(w.pairCode)}</code><button id="hzCopyPair">copy pair curl</button></div>
<div style="display:flex;gap:.35rem;align-items:center;flex-wrap:wrap"><button id="hzCheck">check for pair message</button><span id="hzStatus" style="font-size:.76rem;opacity:.85">${esc(w.status || "waiting…")}</span></div>`;
      } else {
        html += `<div style="font-size:.82rem;margin-bottom:.3rem"><b>Verify</b><div style="font-size:.76rem;opacity:.75">${w.injected ? "✅ A reply from " + esc(w.name) + " is already in the group chat — the loop works." : "Inject one reply from " + esc(w.name) + " on the previous step (or skip — you can do it any time from 🌐 External)."}</div></div>
<div style="display:flex;gap:.35rem"><button id="hzBack1">← back to connect</button></div>`;
      }
    } else {
      const b = state.bridge;
      const how = w.path === "local" ? `local bridge → ${esc(b.baseUrl)}${b.enabled ? " (enabled)" : " (not enabled yet — flip it on in 🌐 External)"}` : w.path === "cloud" ? `cloud outbox ${b.cloud ? "(publishing)" : "(not enabled yet)"}` : "paste-only (no bridge)";
      html += `<div style="font-size:.9rem;margin-bottom:.3rem">🎉 <b>${esc(w.name)} ${w.path === "local" && b.hermesPaired ? "is in the swarm" : "is set up"}</b></div>
<div style="font-size:.78rem;opacity:.85;background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.5rem;margin-bottom:.4rem">Path: ${how}<br>Next: give it work in the main thread ("@${esc(w.name)} …" or a FIELD TASK), or open 🌐 External for the dashboard, outbox and paste-back.</div>
<div style="display:flex;gap:.35rem;flex-wrap:wrap"><button id="hzDash" ${w.path === "local" ? "" : "hidden"}>open bridge dashboard</button><button id="hzApp">📲 keep it running in background →</button></div>`;
    }
    html += `<div style="display:flex;gap:.35rem;margin-top:.6rem"><button id="hzBack" ${w.step === 0 ? "disabled" : ""}>← back</button><span style="flex-grow:1"></span>${w.step < 3 ? `<button id="hzNext" style="background:var(--bits-primary);border:1px solid var(--bits-primary);color:#1a1200;font-weight:700;border-radius:8px;padding:.5rem .9rem">next →</button>` : `<button id="hzDone" style="background:#2f6f4f;border:1px solid #2f6f4f;color:#fff;border-radius:8px;padding:.5rem .9rem">finish ✓</button>`}</div>`;
    body.innerHTML = html;
    // wire step 0
    const nm = body.querySelector("#hzName");
    if (nm) nm.oninput = () => { w.name = nm.value.trim() || "Hermes"; };
    body.querySelectorAll('input[name="hzPath"]').forEach((r) => { r.onchange = () => { w.path = r.value; }; });
    // wire step 1 local
    const q = (s) => body.querySelector(s);
    if (q("#hzDlPy")) q("#hzDlPy").onclick = () => downloadSrcFile("src/external-agent/bridge.py", "bridge.py").catch((e) => alert("Download failed: " + (e.message || e)));
    if (q("#hzDlMd")) q("#hzDlMd").onclick = () => downloadSrcFile("src/external-agent/AGENT.md", "AGENT.md").catch((e) => alert("Download failed: " + (e.message || e)));
    if (q("#hzDlHermes")) q("#hzDlHermes").onclick = () => downloadSrcFile("src/external-agent/HERMES.md", "HERMES.md").catch((e) => alert("Download failed: " + (e.message || e)));
    if (q("#hzPort")) q("#hzPort").onchange = (e) => { w.port = Math.max(1024, Number(e.target.value) || 8471); render(); };
    if (q("#hzDir")) q("#hzDir").onchange = (e) => { w.dir = e.target.value.trim() || "./swarm-drop"; };
    if (q("#hzCopyCmd")) q("#hzCopyCmd").onclick = (e) => copyText(hermesStartCmd(w.port, (q("#hzDir") || {}).value || w.dir), e.target);
    if (q("#hzCopyPrompt")) q("#hzCopyPrompt").onclick = (e) => copyText(buildHermesPrompt(w.name, "http://127.0.0.1:" + w.port, w.pairCode), e.target);
    if (q("#hzTest")) q("#hzTest").onclick = async (e) => {
      e.target.disabled = true; q("#hzStatus").textContent = "testing…";
      try {
        const res = await fetch("http://127.0.0.1:" + w.port + "/status", { signal: AbortSignal.timeout(8000) });
        const j = await res.json();
        q("#hzStatus").textContent = `connected · queued ${j.queued ?? "?"}`;
        w.status = q("#hzStatus").textContent;
      } catch (err) { q("#hzStatus").textContent = "unreachable — is bridge.py running on port " + w.port + "?"; w.status = q("#hzStatus").textContent; }
      e.target.disabled = false;
    };
    if (q("#hzOn")) q("#hzOn").onchange = async (e) => {
      state.bridge.enabled = e.target.checked;
      state.bridge.baseUrl = "http://127.0.0.1:" + w.port;
      state.bridge.extName = w.name;
      save(); buildToolbar();
      if (state.bridge.enabled) {
        q("#hzStatus").textContent = "enabling…";
        await bridgePollLocal(); await bridgePublishLocal();
        q("#hzStatus").textContent = state.bridge.localStatus || "enabled";
        postGroup("system", "system", `🔌 Local bridge ON → ${state.bridge.baseUrl} (agent: ${state.bridge.extName}).`);
      } else { state.bridge.localStatus = "off"; q("#hzStatus").textContent = "off"; }
      save();
    };
    // wire step 1 cloud / paste
    if (q("#hzCloudGo")) q("#hzCloudGo").onclick = async (e) => {
      e.target.disabled = true;
      try {
        await ensureCloudOutbox();
        state.bridge.cloud = true; state.bridge.extName = w.name;
        await bridgePublishCloud(true);
        q("#hzCloudUrl").textContent = cloudOutboxUrl();
        postGroup("system", "system", `📡 Cloud outbox live for ${w.name}: ${cloudOutboxUrl()}`);
        save(); buildToolbar();
      } catch (err) { alert("Couldn't create the outbox file: " + (err.message || err)); }
      e.target.disabled = false;
    };
    if (q("#hzPush")) q("#hzPush").onclick = async (e) => { e.target.disabled = true; await bridgePublishCloud(true); e.target.disabled = false; };
    if (q("#hzCopyUrl")) q("#hzCopyUrl").onclick = (e) => copyText(cloudOutboxUrl() + "\n# Hermes reads it:\n# curl -s " + cloudOutboxUrl(), e.target);
    if (q("#hzCopyCloudPrompt")) q("#hzCopyCloudPrompt").onclick = (e) => copyText(`You are ${w.name}, an outside agent working ALONGSIDE a browser swarm. Read team state: curl -s ${cloudOutboxUrl()}\nReplies go back when the user pastes them into the swarm — end every move with a clearly marked reply block (NOTE / TASK @Name / QUESTION / RESULT) the user can copy straight in. Never invent URLs or results. Full protocol: src/external-agent/AGENT.md.`, e.target);
    if (q("#hzCopyBrief")) q("#hzCopyBrief").onclick = (e) => copyText(`You are ${w.name}, an outside agent working ALONGSIDE a browser swarm.\n\n${buildExternalBrief()}\n\nReply with NOTE / TASK @Name / QUESTION / full RESULT. Real artifacts only — never invent URLs or results.`, e.target);
    const injectBox = q("#hzPaste");
    if (q("#hzInject")) q("#hzInject").onclick = () => {
      const text = injectBox.value.trim();
      if (!text) return;
      processExternalMessage({ text, kind: q("#hzKind").value, agent: "" });
      injectBox.value = ""; w.injected = true; save();
      if (w.step === 2) render();
    };
    // wire step 2
    if (q("#hzCopyPair")) q("#hzCopyPair").onclick = (e) => copyText(`curl -s -X POST http://127.0.0.1:${w.port}/to-swarm -H 'Content-Type: application/json' -d '{"kind":"note","text":"pair ${w.pairCode} — ${w.name} online, shell ready."}'`, e.target);
    if (q("#hzBack1")) q("#hzBack1").onclick = () => { w.step = 1; render(); };
    if (q("#hzCheck")) q("#hzCheck").onclick = async (e) => {
      e.target.disabled = true; q("#hzStatus").textContent = "checking…";
      try {
        const r = await hermesCheckPair("http://127.0.0.1:" + w.port, w.pairCode);
        if (r.found) {
          markHermesPaired(w.name);
          q("#hzStatus").textContent = "✅ paired — both directions work";
          w.status = "";
          setTimeout(() => { w.step = 3; render(); }, 800);
        } else {
          q("#hzStatus").textContent = `not yet (queue has ${r.queued} message(s)) — ask ${w.name} to run the pair curl, then check again`;
        }
      } catch (err) { q("#hzStatus").textContent = "unreachable — is bridge.py running on port " + w.port + "?"; }
      e.target.disabled = false;
    };
    // wire step 3 + nav
    if (q("#hzDash")) q("#hzDash").onclick = () => window.open("http://127.0.0.1:" + w.port + "/", "_blank");
    if (q("#hzApp")) q("#hzApp").onclick = () => { bg.remove(); showAppModal(); };
    if (q("#hzBack")) q("#hzBack").onclick = () => { if (w.step > 0) { w.step--; w.status = ""; render(); } };
    if (q("#hzNext")) q("#hzNext").onclick = () => {
      if (w.step === 0) { state.bridge.extName = w.name; save(); }
      if (w.step === 1 && w.path === "local") { state.bridge.baseUrl = "http://127.0.0.1:" + w.port; state.bridge.extName = w.name; save(); }
      if (w.step === 2 && w.path !== "local" && !state.bridge.hermesPaired) markHermesPaired(w.name);
      w.step++; w.status = ""; render();
    };
    if (q("#hzDone")) q("#hzDone").onclick = () => bg.remove();
  };
  render();
}

// ---------------- install-as-app + background keep-alive ----------------
function wakePref() {
  try { return localStorage.getItem(WAKE_PREF_KEY) === "on"; } catch { return false; }
}
function setWakePref(on) {
  try { localStorage.setItem(WAKE_PREF_KEY, on ? "on" : "off"); } catch {}
}
function wakeLockHeld() { return !!__wakeLock; }

async function ensureWakeLock() {
  if (!("wakeLock" in navigator)) return { ok: false, reason: "unsupported (needs Chrome/Edge/Safari 16.4+)" };
  try { if (__wakeLock) { try { await __wakeLock.release(); } catch {} __wakeLock = null; } } catch {}
  try {
    __wakeLock = await navigator.wakeLock.request("screen");
    try {
      __wakeLock.addEventListener("release", () => {
        __wakeLock = null;
        // the OS can release it (e.g. low battery) — re-acquire while visible + wanted
        if (wakePref() && !document.hidden) {
          setTimeout(() => ensureWakeLock().catch(() => {}), 2000);
        }
      });
    } catch {}
    return { ok: true };
  } catch (e) { return { ok: false, reason: String((e && e.message) || e) }; }
}

async function releaseWakeLock() {
  try { if (__wakeLock) { try { await __wakeLock.release(); } catch {} } } catch {}
  __wakeLock = null;
}

function backgroundChecklist() {
  return [
    "Install this generator as an app (📲 App → Install) so it gets its own window.",
    "Keep the app window open — browsers cannot run code with every window closed.",
    "Turn Wake Lock ON (below) so the screen/sleep doesn't pause the swarm.",
    "Enable the bridge (🧙 Hermes wizard): local for same-machine, cloud outbox for remote.",
    "Desktop: set the OS to never sleep while plugged in. Android: battery usage → Unrestricted for the browser. iPhone: keep the app in the foreground.",
    "On return: the tab auto-polls on visible; check 🌐 External status if Hermes seems quiet.",
  ].join("\n");
}

function showAppModal() {
  const { bg, body } = modalShell("📲 App + background");
  const render = () => {
    const standalone = window.matchMedia && window.matchMedia("(display-mode: standalone)").matches;
    const canPrompt = !!window.__swarmInstallEvt;
    const canNative = !!(navigator.install && !canPrompt);
    const b = state.bridge;
    const hb = `bridge: ${b.enabled ? ("local " + (b.localStatus || "on")) : "local off"} · ${b.cloud ? "cloud publishing" : "cloud off"} · last poll ${b.lastLocalPoll ? Math.max(0, Math.round((now() - b.lastLocalPoll) / 1000)) + "s ago" : "never"}`;
    body.innerHTML = `
<div style="font-size:.82rem;margin-bottom:.35rem"><b>Install as an app</b> <span style="font-size:.72rem;opacity:.7">${standalone ? "· running as installed app ✓" : "· running in browser"}</span>
<div style="font-size:.76rem;opacity:.75">Opens at perchance.org/${esc(window.generatorName)}/ in its own window, named “Agent Swarm”, with the generator icon.</div></div>
<div style="display:flex;gap:.35rem;flex-wrap:wrap;margin-bottom:.3rem"><button id="appInstall" style="flex-grow:1;background:var(--bits-primary);border:1px solid var(--bits-primary);color:#1a1200;font-weight:700;border-radius:8px;padding:.5rem">install app</button></div>
<div id="appInstallMsg" style="font-size:.74rem;opacity:.8;margin-bottom:.45rem">${canPrompt ? "Ready — the browser offers installation right now." : canNative ? "Ready — one tap installs." : "If no prompt appears: Chrome desktop → address-bar install icon or ⋮ → “Install…”. Android Chrome → ⋮ → “Add to Home screen”. iPhone Safari → Share → “Add to Home Screen”."}</div>
<div style="font-size:.82rem;margin:.4rem 0 .25rem"><b>Keep it running in the background</b><div style="font-size:.76rem;opacity:.75">Browsers throttle hidden tabs and cannot run with every window closed — this setup keeps the swarm alive as long as the OS allows.</div></div>
<div style="background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.5rem;margin-bottom:.35rem">
<div style="display:flex;gap:.35rem;align-items:center;flex-wrap:wrap"><b style="font-size:.8rem;flex-grow:1">☀️ Wake Lock — ${wakeLockHeld() ? "ON (screen stays awake)" : wakePref() ? "wanted, re-acquiring…" : "OFF"}</b><button id="appWake">${wakePref() ? "turn OFF" : "turn ON"}</button></div>
<div style="font-size:.74rem;opacity:.75;margin-top:.2rem">${"wakeLock" in navigator ? "Re-acquires automatically when the tab becomes visible. The OS can still release it (low battery)." : "Not supported in this browser — keep the tab visible and the device plugged in instead."}</div>
<div style="font-size:.74rem;opacity:.8;margin-top:.25rem">heartbeat · ${esc(hb)}</div>
</div>
<div style="font-size:.82rem;margin:.3rem 0 .25rem"><b>Background checklist</b></div>
<ol style="font-size:.76rem;opacity:.85;margin:.1rem 0 .3rem;padding-left:1.2rem">${backgroundChecklist().split("\n").map((l) => `<li>${esc(l)}</li>`).join("")}</ol>
<div style="display:flex;gap:.35rem;flex-wrap:wrap"><button id="appCopy">copy checklist</button><button id="appHermes">🧙 connect Hermes →</button></div>`;
    body.querySelector("#appInstall").onclick = async (e) => {
      const msg = body.querySelector("#appInstallMsg");
      try {
        if (window.__swarmInstallEvt) {
          window.__swarmInstallEvt.prompt();
          const choice = await window.__swarmInstallEvt.userChoice;
          if (choice && choice.outcome === "accepted") { window.__swarmInstallEvt = null; msg.textContent = "Installed ✓ — look for the app window / home-screen icon."; }
          else msg.textContent = "Install dismissed — you can retry any time from this button.";
        } else if (navigator.install) {
          await navigator.install();
          msg.textContent = "Install requested — check your app window / home-screen icon.";
        } else {
          msg.textContent = "No install prompt available right now (already installed, or this browser needs the manual steps above).";
        }
      } catch (err) { msg.textContent = "Install failed: " + (err.message || err); }
    };
    body.querySelector("#appWake").onclick = async () => {
      if (wakePref()) { setWakePref(false); await releaseWakeLock(); }
      else {
        setWakePref(true);
        const r = await ensureWakeLock();
        if (!r.ok) body.querySelector("#appWake").insertAdjacentHTML("afterend", `<span style="font-size:.74rem;color:#ff9d9d">${esc(r.reason)}</span>`);
      }
      save(); render();
    };
    body.querySelector("#appCopy").onclick = (e) => copyText(backgroundChecklist(), e.target);
    body.querySelector("#appHermes").onclick = () => { bg.remove(); showHermesWizard(); };
  };
  render();
}
function activeMode() { return state.modes[state.activeModeId] || state.modes.command; }
function renderQuickBar() {
  const bar = (typeof document !== "undefined") && document.querySelector("#swarmQuickBar");
  if (!bar) return;
  try {
    const m = activeMode();
    bar.innerHTML = "";
    const tag = document.createElement("span");
    tag.style.cssText = "font-size:.72rem;opacity:.7;align-self:center";
    tag.textContent = (m.icon || "") + " " + (m.name || "") + " ·";
    bar.appendChild(tag);
    (m.quickPrompts || []).forEach((q) => {
      const b = document.createElement("button");
      b.textContent = q.label; b.title = q.text;
      b.onclick = () => { const inp = document.querySelector("#swarmInput"); if (inp) { inp.value = (inp.value ? inp.value + " " : "") + q.text; inp.focus(); } };
      bar.appendChild(b);
    });
    const hint = document.createElement("span");
    hint.style.cssText = "font-size:.7rem;opacity:.55;align-self:center;margin-left:auto";
    hint.textContent = m.desc || "";
    bar.appendChild(hint);
  } catch (e) { console.warn("renderQuickBar failed", e); }
}
function applyMode(id, opts = {}) {
  const m = state.modes[id];
  if (!m) return;
  state.activeModeId = id;
  state.layout.left = m.layout.left ?? state.layout.left;
  state.layout.right = m.layout.right ?? state.layout.right;
  state.layout.toolbar = [...m.layout.toolbar];
  state.layout.components = Object.assign({}, m.layout.components);
  save();
  try { applyLayout(); buildToolbar(); renderTopbar(); renderQuickBar(); } catch (e) { console.warn(e); }
  if (!opts.silent) {
    postGroup("system", "system", (m.icon || "") + " Mode → **" + m.name + "**: " + (m.desc || "") + " Toolbar + layout applied. Customize anything, then save as your own mode.");
    logHistory("swarm", "mode", "applied mode " + m.name);
    logHistory("user", "mode", "applied mode " + m.name);
  }
}
function saveCurrentAsMode(name) {
  name = String(name || "").trim().slice(0, 40) || ("Custom " + (Object.keys(state.modes).length + 1));
  const base = activeMode();
  const id = "custom-" + Math.random().toString(36).slice(2, 8);
  state.modes[id] = {
    id, name, icon: "✨", desc: "Customized from " + (base.name || "preset") + ".",
    preset: false,
    layout: JSON.parse(JSON.stringify({ left: state.layout.left, right: state.layout.right, toolbar: state.layout.toolbar, components: state.layout.components })),
    quickPrompts: JSON.parse(JSON.stringify(base.quickPrompts || [])),
    team: base.team ? [...base.team] : [],
  };
  state.activeModeId = id;
  save();
  try { renderQuickBar(); renderTopbar(); } catch (e) {}
  logHistory("swarm", "mode", "saved custom mode " + name);
  logHistory("user", "mode", "saved custom mode " + name);
  return id;
}
function modeStarterTeam(kind) {
  const t = agentTemplates().find((x) => x.key === kind) || agentTemplates()[1];
  return ensureAgentShape({
    id: uid(), name: t.name + " " + (state.agents.length + 1), emoji: t.emoji, color: t.color, img: t.img,
    persona: t.persona, task: t.task, subtasks: [], status: "working", statusNote: "mode team",
    auto: true, busy: false, lastStep: 0, isNew: true,
    breakout: [{ role: "agent", name: t.name, content: t.breakoutText, ts: now() }],
    browser: blankBrowser(),
    profile: { bio: t.bio, personality: t.personality, skills: [...(t.skills || [])], capabilities: [...(t.capabilities || [])], connections: [...(t.connections || [])], integrations: [...(t.integrations || [])] },
  });
}

// ---------------- profiles / memory / skills / history / swarms ----------------
function renderProfile(body, a) {
  ensureAgentShape(a);
  const prof = a.profile;
  body.innerHTML = "";
  const wrap = document.createElement("div");
  const skillNames = (prof.skills || []).map((id) => { const s = skillById(id); return s ? s.icon + " " + s.name : "🌱 " + String(id).replace(/^custom:/, ""); });
  wrap.innerHTML = `
<div style="display:flex;gap:.6rem;align-items:center;font-size:.82rem;margin-bottom:.4rem"><span style="position:relative;display:inline-flex;align-items:center;justify-content:center;width:52px;height:52px;border-radius:12px;overflow:hidden;background:${esc(a.color)}33;border:1px solid ${esc(a.color)};flex-shrink:0;font-size:1.6rem">${esc(a.emoji)}${agentAvatarInner(a)}</span><span><b>${esc(a.name)}</b> ${a.id === state.haicId ? "👑 HAIC" : ""} · agent profile<br><span style="font-size:.68rem;opacity:.65">bulb portrait: ${esc((a.img || "").split("/").pop() || "mascot")}</span></span></div>
<div style="font-size:.74rem;opacity:.75;margin-bottom:.4rem">Viewed + edited by you or the 👑 HAIC. The agent itself can only <b>add</b> skills it learns on the job (logged in History).</div>
<label style="font-size:.74rem;opacity:.8">Display name</label>
<input id="pfName" value="${esc(a.name)}" maxlength="30">
<label style="font-size:.74rem;opacity:.8">Avatar emoji</label>
<input id="pfEmoji" value="${esc(a.emoji)}" maxlength="8">
<label style="font-size:.74rem;opacity:.8">Bio / characteristics (who is this agent?)</label>
<textarea id="pfBio" rows="3" class="taskBox">${esc(prof.bio || "")}</textarea>
<label style="font-size:.74rem;opacity:.8">Personality</label>
<textarea id="pfPers" rows="2" class="taskBox">${esc(prof.personality || "")}</textarea>
<label style="font-size:.74rem;opacity:.8">Capabilities (one per line)</label>
<textarea id="pfCap" rows="3" class="taskBox">${esc((prof.capabilities || []).join("\n"))}</textarea>
<label style="font-size:.74rem;opacity:.8">Connections — who/what does it work with? (one per line)</label>
<textarea id="pfConn" rows="2" class="taskBox">${esc((prof.connections || []).join("\n"))}</textarea>
<label style="font-size:.74rem;opacity:.8">Integrations — tools, sites, MCP services (one per line)</label>
<textarea id="pfInt" rows="2" class="taskBox">${esc((prof.integrations || []).join("\n"))}</textarea>
<div style="font-size:.76rem;margin:.4rem 0"><b>Equipped skills</b> (${(prof.skills || []).length}) — managed in 📚 Skills library:</div>
<div id="pfSkills" style="margin-bottom:.4rem">${skillNames.length ? skillNames.map((s) => `<span class="chip">${esc(s)}</span>`).join("") : `<span style="font-size:.76rem;opacity:.6">(none — equip some below)</span>`}</div>
<div class="bRow"><button id="pfEquip">📚 equip skills…</button><button id="pfSave">💾 save profile</button></div>
<div style="font-size:.72rem;opacity:.7;margin-top:.3rem">Agent history: ${(a.history || []).length} events · long-term memory: ${(a.memory.long || []).length} · <button id="pfHist" style="font-size:.72rem">view agent history</button></div>`;
  body.appendChild(wrap);
  const q = (s) => wrap.querySelector(s);
  q("#pfSave").onclick = () => {
    a.name = q("#pfName").value.trim().slice(0, 30) || a.name;
    a.emoji = q("#pfEmoji").value.trim().slice(0, 8) || a.emoji;
    prof.bio = q("#pfBio").value.trim().slice(0, 800);
    a.persona = prof.bio;
    prof.personality = q("#pfPers").value.trim().slice(0, 500);
    const lines = (v) => v.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 20);
    prof.capabilities = lines(q("#pfCap").value);
    prof.connections = lines(q("#pfConn").value);
    prof.integrations = lines(q("#pfInt").value);
    save(); renderRoster(); renderSide();
    logHistory("agent:" + a.id, "profile", "profile updated by user");
    logHistory("swarm", "event", a.name + "'s profile was updated");
    postGroup("system", "system", `👤 ${a.name}'s profile updated.`);
  };
  q("#pfEquip").onclick = () => showSkillsModal(a.id);
  q("#pfHist").onclick = () => showHistoryModal("agent:" + a.id);
}

function renderMemory(body, a) {
  ensureAgentShape(a);
  body.innerHTML = "";
  const wrap = document.createElement("div");
  const isHaic = state.haicId === a.id;
  const pend = (state.swarmMemory.facts.concat(state.swarmMemory.lessons)).filter((m) => m.pending).length;
  wrap.innerHTML = `
<div style="display:flex;gap:.4rem;align-items:center;font-size:.82rem;margin-bottom:.3rem"><span style="position:relative;display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:8px;overflow:hidden;background:${esc(a.color)}33;border:1px solid ${esc(a.color)};flex-shrink:0">${esc(a.emoji)}${agentAvatarInner(a)}</span><span><b>${esc(a.name)}</b> ${isHaic ? "👑 HAIC" : ""} · memory</span></div>
<div style="font-size:.74rem;opacity:.75;margin-bottom:.4rem">Short-term = working notes (auto, last 24). Long-term = durable learnings (agent + you + HAIC can add; agent self-adds via <code>memory_add</code>). Swarm memory is collective and <b>managed by the 👑 HAIC</b>${pend ? ` — <b>${pend} pending review</b>` : ""}.</div>
<label style="font-size:.74rem;opacity:.8">Add long-term memory for ${esc(a.name)}</label>
<div style="display:flex;gap:.3rem"><input id="mmAdd" placeholder="e.g. User prefers aisle seats; verified AA.com checkout flow" style="flex-grow:1"><button id="mmGo">＋</button></div>
<div style="font-size:.76rem;margin:.45rem 0 .2rem"><b>Long-term (${(a.memory.long || []).length})</b></div>
<div id="mmLong" style="display:flex;flex-direction:column;gap:.25rem"></div>
<div style="font-size:.76rem;margin:.45rem 0 .2rem"><b>Short-term (${(a.memory.short || []).length})</b></div>
<div id="mmShort" style="display:flex;flex-direction:column;gap:.25rem"></div>
<div class="bRow" style="margin-top:.5rem"><button id="mmSwarm">🌐 swarm collective memory…</button></div>`;
  body.appendChild(wrap);
  const paint = () => {
    const L = wrap.querySelector("#mmLong"); L.innerHTML = "";
    (a.memory.long || []).slice().reverse().slice(0, 40).forEach((m, i) => {
      const d = document.createElement("div");
      d.style.cssText = "font-size:.75rem;background:#0f1317;border:1px solid #2a3138;border-radius:6px;padding:.3rem .45rem;display:flex;gap:.4rem;align-items:center";
      d.innerHTML = `<span style="flex-grow:1">${esc(m.text)} <span style="opacity:.55">· ${esc(m.by || "")}</span></span><button data-i="${i}">✕</button>`;
      d.querySelector("button").onclick = () => { const idx = a.memory.long.length - 1 - i; a.memory.long.splice(idx, 1); save(); paint(); };
      L.appendChild(d);
    });
    if (!(a.memory.long || []).length) L.innerHTML = `<div style="font-size:.75rem;opacity:.6">(nothing learned yet — it accumulates as the agent works)</div>`;
    const S = wrap.querySelector("#mmShort"); S.innerHTML = "";
    (a.memory.short || []).slice().reverse().slice(0, 12).forEach((m) => {
      const d = document.createElement("div");
      d.style.cssText = "font-size:.74rem;background:#0f1317;border:1px solid #242c33;border-radius:6px;padding:.28rem .45rem;opacity:.9";
      d.textContent = m.text;
      S.appendChild(d);
    });
    if (!(a.memory.short || []).length) S.innerHTML = `<div style="font-size:.75rem;opacity:.6">(no working notes yet)</div>`;
  };
  paint();
  wrap.querySelector("#mmGo").onclick = () => {
    const v = wrap.querySelector("#mmAdd").value.trim();
    if (!v) return;
    addAgentMemory(a, "long", v, "user");
    addLog(a, "🧠 user added memory: " + v.slice(0, 120));
    wrap.querySelector("#mmAdd").value = "";
    paint(); renderRoster();
  };
  wrap.querySelector("#mmSwarm").onclick = () => showMemoryModal(a.id);
}

function mcpStatusLine() {
  const n = (state.mcp.servers || []).length;
  const on = (state.mcp.servers || []).filter((s) => s.enabled !== false).length;
  return n ? `${on}/${n} MCP source(s) connected · ${(state.skills || []).length} skills in library` : `${(state.skills || []).length} skills in library · no MCP sources yet`;
}

function showModesModal() {
  const { bg, body } = modalShell("🛠️ Workspace modes");
  const render = () => {
    body.innerHTML = "";
    const intro = document.createElement("div");
    intro.style.cssText = "font-size:.78rem;opacity:.85;margin-bottom:.5rem";
    intro.innerHTML = `Each mode configures <b>layout + quick toolbar row + modules + starter team + quick prompts</b>. Switch freely — your team is preserved. Tweak anything, then save it as your own mode. <b>Active: ${(activeMode().icon || "")} ${esc(activeMode().name)}</b>`;
    body.appendChild(intro);
    Object.values(state.modes).forEach((m) => {
      const card = document.createElement("div");
      card.className = "modeCard" + (m.id === state.activeModeId ? " active" : "");
      const tools = (m.layout.toolbar || []).join(", ");
      card.innerHTML = `
<div style="display:flex;gap:.4rem;align-items:center"><b style="flex-grow:1">${esc(m.icon || "")} ${esc(m.name)}</b>${m.preset ? `<span style="font-size:.68rem;opacity:.6">preset</span>` : `<span style="font-size:.68rem;opacity:.6">custom</span>`}</div>
<div style="font-size:.76rem;opacity:.8;margin:.2rem 0">${esc(m.desc || "")}</div>
<div style="font-size:.7rem;opacity:.65">quick row: ${esc(tools)} · panels ${state.layout ? "" : ""}L${m.layout.left}/R${m.layout.right} · team: ${esc((m.team || []).join("+") || "current")}</div>
<div style="font-size:.72rem;opacity:.75;margin:.2rem 0">quick: ${(m.quickPrompts || []).map((q) => esc(q.label)).join(" · ") || "(none)"}</div>
<div class="bRow" style="margin-top:.35rem">
  <button data-a="apply">${m.id === state.activeModeId ? "✓ active" : "switch to this mode"}</button>
  <button data-a="team">＋ load starter team</button>
  ${m.preset ? "" : `<button data-a="del">✕ delete</button>`}
</div>`;
      card.querySelector('[data-a="apply"]').onclick = () => { applyMode(m.id); bg.remove(); };
      card.querySelector('[data-a="team"]').onclick = () => {
        const kinds = m.team || [];
        kinds.forEach((k) => state.agents.push(modeStarterTeam(k)));
        if (!agentById(state.selectedAgentId)) state.selectedAgentId = state.agents[0]?.id;
        save(); renderAll();
        postGroup("system", "system", `${m.icon || ""} Loaded <b>${esc(m.name)}</b> starter team (${kinds.join(", ")}).`);
        logHistory("swarm", "mode", "loaded starter team for " + m.name);
      };
      const del = card.querySelector('[data-a="del"]');
      if (del) del.onclick = () => {
        if (!confirm(`Delete mode "${m.name}"?`)) return;
        delete state.modes[m.id];
        if (state.activeModeId === m.id) state.activeModeId = "command";
        save(); render();
      };
      body.appendChild(card);
    });
    const save2 = document.createElement("div");
    save2.style.cssText = "background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.5rem;margin-top:.3rem";
    save2.innerHTML = `<b style="font-size:.82rem">💾 Save current workspace as a new mode</b>
<div style="font-size:.75rem;opacity:.75">Captures your current panel widths, quick toolbar row, modules, and this mode's quick prompts.</div>
<div style="display:flex;gap:.35rem;margin-top:.3rem"><input id="modeName" placeholder="e.g. Night-shift triage" style="flex-grow:1"><button id="modeSave" style="background:var(--bits-primary);border:1px solid var(--bits-primary);color:#1a1200;font-weight:700;border-radius:8px;padding:.45rem .8rem">save mode</button></div>`;
    body.appendChild(save2);
    save2.querySelector("#modeSave").onclick = () => {
      const id = saveCurrentAsMode(save2.querySelector("#modeName").value);
      applyMode(id, { silent: true });
      postGroup("system", "system", `✨ Saved new mode <b>${esc(state.modes[id].name)}</b> — quick row + layout + modules captured.`);
      bg.remove();
    };
  };
  render();
}

function showProfileModal(agentId) {
  const a = agentById(agentId || state.selectedAgentId);
  if (!a) return;
  state.selectedAgentId = a.id; state.sideTab = "profile";
  save(); renderRoster(); renderSide();
}

function showSkillsModal(focusAgentId) {
  const { bg, body } = modalShell("📚 Skills library + MCP service");
  const paint = () => {
    body.innerHTML = "";
    const top = document.createElement("div");
    top.style.cssText = "font-size:.78rem;opacity:.85;margin-bottom:.45rem";
    top.innerHTML = `Skills equip agents (see 👤 Profile). Enabled skills are injected into agent prompts. Agents can <b>self-learn</b> new ones mid-task (logged). <b>MCP status:</b> ${esc(mcpStatusLine())}`;
    body.appendChild(top);
    if (focusAgentId && agentById(focusAgentId)) {
      const a = agentById(focusAgentId);
      const eq = document.createElement("div");
      eq.style.cssText = "background:#0f1317;border:1px solid var(--bits-primary);border-radius:8px;padding:.5rem;margin-bottom:.5rem";
      eq.innerHTML = `<b style="font-size:.82rem">🎯 Equip for ${esc(a.emoji)} ${esc(a.name)}</b><div style="font-size:.74rem;opacity:.75">tick skills, then Apply. The agent keeps them in its profile.</div><div id="eqList"></div><div class="bRow" style="margin-top:.3rem"><button id="eqApply">apply to ${esc(a.name)}</button></div>`;
      body.appendChild(eq);
      const list = eq.querySelector("#eqList");
      (state.skills || []).forEach((s) => {
        if (s.enabled === false) return;
        const lab = document.createElement("label");
        lab.style.cssText = "display:flex;gap:.4rem;align-items:center;font-size:.78rem;background:#151c25;border:1px solid #2a3138;border-radius:6px;padding:.3rem .45rem;margin-bottom:.25rem";
        lab.innerHTML = `<input type="checkbox" data-skill="${esc(s.id)}" ${(a.profile.skills || []).includes(s.id) ? "checked" : ""} style="width:auto"><span>${esc(s.icon || "🧰")} <b>${esc(s.name)}</b> <span style="opacity:.65">— ${esc(s.desc || "")}</span></span>`;
        list.appendChild(lab);
      });
      eq.querySelector("#eqApply").onclick = () => {
        a.profile.skills = [...list.querySelectorAll("input[data-skill]:checked")].map((i) => i.dataset.skill);
        save(); renderRoster(); renderSide(); paint();
        logHistory("agent:" + a.id, "skill", "skills equipped by user: " + (a.profile.skills.join(", ") || "(none)"));
        postGroup("system", "system", `📚 ${a.name} equipped: ${(a.profile.skills.map((id) => { const s = skillById(id); return s ? s.name : id; }).join(", ")) || "(none)"}.`);
      };
    }
    const lib = document.createElement("div");
    lib.innerHTML = `<b style="font-size:.82rem">Library (${(state.skills || []).length})</b>`;
    body.appendChild(lib);
    (state.skills || []).forEach((s) => {
      const row = document.createElement("div");
      row.className = "skillRow";
      row.innerHTML = `<input type="checkbox" ${s.enabled !== false ? "checked" : ""} title="enabled"><div style="flex-grow:1"><b>${esc(s.icon || "")} ${esc(s.name)}</b> <span style="opacity:.6;font-size:.72rem">${esc(s.preset ? "preset" : (s.source || "custom"))}${s.learnedBy ? " · learned by " + esc(s.learnedBy) : ""}</span><div style="opacity:.8;font-size:.76rem">${esc(s.desc || "")}</div><div style="opacity:.7;font-size:.72rem">${esc(s.instructions || "")}</div></div><button data-a="edit" title="edit">✎</button><button data-a="del">✕</button>`;
      row.querySelector("input").onchange = (e) => { s.enabled = e.target.checked; save(); renderRoster(); paint(); };
      row.querySelector('[data-a="edit"]').onclick = () => {
        const nm = prompt("Skill name:", s.name);
        if (nm === null) return;
        const ds = prompt("One-line description:", s.desc || "");
        if (ds === null) return;
        const ins = prompt("Instructions (injected into agent prompts):", s.instructions || "");
        if (ins === null) return;
        if (nm.trim()) s.name = nm.trim().slice(0, 60);
        s.desc = (ds || "").trim().slice(0, 220);
        if (ins.trim()) s.instructions = ins.trim().slice(0, 1200);
        save(); paint();
        logHistory("swarm", "skill", "edited skill: " + s.name);
      };
      row.querySelector('[data-a="del"]').onclick = () => {
        if (!s.preset || confirm(`Delete preset skill "${s.name}"?`)) {
          state.skills = state.skills.filter((x) => x.id !== s.id);
          state.agents.forEach((ag) => { ag.profile.skills = (ag.profile.skills || []).filter((id) => id !== s.id); });
          save(); renderRoster(); paint();
        }
      };
      body.appendChild(row);
    });
    // one-click packs
    const packs = document.createElement("div");
    packs.style.cssText = "background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.5rem;margin:.4rem 0";
    packs.innerHTML = `<b style="font-size:.82rem">📦 One-click skill packs</b><div style="font-size:.75rem;opacity:.75;margin:.2rem 0">Enable a whole bundle at once. Missing skills are added, existing ones are enabled.</div><div id="packList" style="display:flex;gap:.35rem;flex-wrap:wrap"></div>`;
    body.appendChild(packs);
    skillPacks().forEach((p) => {
      const b = document.createElement("button");
      const missing = p.skills.filter((id) => !state.skills.some((s) => s.id === id)).length;
      b.style.cssText = "background:#222a31;border:1px solid #39424b;color:#fff;border-radius:8px;padding:.4rem .6rem;font-size:.78rem";
      b.textContent = `${p.icon} ${p.name}${missing ? ` (+${missing})` : ""}`;
      b.title = p.desc + " — " + p.skills.join(", ");
      b.onclick = () => {
        let added = 0;
        const fresh = defaultSkills();
        for (const id of p.skills) {
          let s = state.skills.find((x) => x.id === id);
          if (!s) { s = fresh.find((x) => x.id === id); if (s) { state.skills.push({ ...s }); added++; } }
          if (s) s.enabled = true;
        }
        save(); paint();
        logHistory("swarm", "skill", `enabled pack ${p.name} (+${added} new)`);
        postGroup("system", "system", `📦 Skill pack <b>${esc(p.name)}</b> enabled (${p.skills.length} skills).`);
      };
      packs.querySelector("#packList").appendChild(b);
    });
    const add = document.createElement("div");
    add.style.cssText = "background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.5rem;margin:.4rem 0";
    add.innerHTML = `<b style="font-size:.82rem">＋ New skill — 3 ways (pick the easiest)</b>
<div style="display:flex;gap:.35rem;margin:.3rem 0;flex-wrap:wrap"><button id="skTpl">📋 fill from template…</button><button id="skAi">✨ draft with AI…</button></div>
<input id="skName" placeholder="name e.g. Contract reviewer">
<input id="skDesc" placeholder="one-line description">
<textarea id="skInstr" rows="2" placeholder="instructions injected into the agent prompt…"></textarea>
<div style="display:flex;gap:.35rem;margin-top:.25rem;align-items:center"><button id="skAdd" style="flex-grow:1;background:var(--bits-primary);border:1px solid var(--bits-primary);color:#1a1200;font-weight:700;border-radius:8px;padding:.45rem">add skill</button><span id="skMsg" style="font-size:.74rem;opacity:.8"></span></div>`;
    body.appendChild(add);
    add.querySelector("#skTpl").onclick = () => {
      const examples = [
        { name: "Meeting notes", desc: "Decisions + owners + dates.", instr: "Turn any discussion into: Decisions, Owners + due dates, Open questions. Keep under 10 lines." },
        { name: "API tester", desc: "curl + expected status/body.", instr: "For any API: give curl command, expected status + 2 key fields, and what to check on failure. Use the fetch tool to verify." },
        { name: "Regex helper", desc: "Pattern + 3 test strings.", instr: "For regex tasks: give the pattern in backticks, explain each token in one line, plus 3 matching + 2 non-matching examples." },
        { name: "Trip planner", desc: "Itinerary with real links.", instr: "Plan trips as day-by-day tables with links, prices, transit times. Cite only real URLs from tabs/chat." },
        { name: "SQL helper", desc: "Schema-first queries.", instr: "For SQL: ask for schema first (or use SQLite MCP via bridge), then write SELECTs with LIMITs. Explain each join in one line." },
      ];
      const pick = prompt("Template (type a number):\n" + examples.map((e, i) => `${i + 1}. ${e.name} — ${e.desc}`).join("\n"));
      const i = Number(pick) - 1;
      if (examples[i]) { add.querySelector("#skName").value = examples[i].name; add.querySelector("#skDesc").value = examples[i].desc; add.querySelector("#skInstr").value = examples[i].instr; }
    };
    add.querySelector("#skAi").onclick = async (e) => {
      const what = prompt("What should the skill do? (one line, e.g. 'review contracts for risky clauses')");
      if (!what) return;
      e.target.disabled = true; add.querySelector("#skMsg").textContent = "drafting…";
      try {
        const r = getRoot();
        const raw = await r.aiTextPlugin({ instruction: `Write a swarm skill as JSON {"name":"<=40 chars","desc":"one line <=120 chars","instructions":"2-3 sentences, imperative, how the agent should use it"}. Skill idea: ${what}. Respond with JSON ONLY.` });
        const t = (raw?.generatedText ?? raw?.text ?? String(raw || ""));
        const m = t.match(/\{[\s\S]*\}/);
        if (!m) throw new Error("no JSON");
        const j = JSON.parse(m[0]);
        if (j.name) add.querySelector("#skName").value = String(j.name).slice(0, 40);
        if (j.desc) add.querySelector("#skDesc").value = String(j.desc).slice(0, 200);
        if (j.instructions) add.querySelector("#skInstr").value = String(j.instructions).slice(0, 800);
        add.querySelector("#skMsg").textContent = "draft ready — review + Add ✓";
      } catch (err) { add.querySelector("#skMsg").textContent = "AI draft failed: " + (err.message || err); }
      e.target.disabled = false;
    };
    add.querySelector("#skAdd").onclick = () => {
      const nm = add.querySelector("#skName").value.trim().slice(0, 40);
      if (!nm) return;
      const id = "skill-" + Math.random().toString(36).slice(2, 8);
      state.skills.push({ id, name: nm, icon: "🧰", desc: add.querySelector("#skDesc").value.trim().slice(0, 200), instructions: add.querySelector("#skInstr").value.trim().slice(0, 800) || nm, enabled: true, preset: false, source: "manual" });
      save(); paint();
      logHistory("swarm", "skill", "skill added: " + nm);
    };
    const mcp = document.createElement("div");
    mcp.style.cssText = "background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.5rem;margin:.4rem 0";
    mcp.innerHTML = `<b style="font-size:.82rem">🔌 MCP servers — one-click connect (all free)</b>
<div style="font-size:.75rem;opacity:.78;margin:.2rem 0">Free = open-source and/or generous free tier. <b>Connect</b> imports ready-made skills instantly (works offline). The <code>config</code> line shows how to run the real server for shell agents (paste into 🌐 External bridge docs).</div>
<div style="display:flex;gap:.35rem;margin:.3rem 0"><input id="mcpFilter" placeholder="🔎 filter servers… (try: search, github, local)" style="flex-grow:1"></div>
<div id="mcpCatalog" style="display:grid;grid-template-columns:1fr 1fr;gap:.35rem;max-height:300px;overflow-y:auto"></div>
<div style="border-top:1px dashed #2a3138;margin:.45rem 0"></div>
<div style="font-size:.78rem"><b>Custom source</b> — paste an MCP skills URL (JSON) or raw JSON:</div>
<div style="display:flex;gap:.35rem;margin-top:.3rem"><input id="mcpUrl" placeholder="https://…/skills.json" style="flex-grow:1"><button id="mcpFetch">fetch</button></div>
<textarea id="mcpRaw" rows="2" placeholder='{"skills":[{"name":"PDF reader","description":"…","instructions":"…"}]}'></textarea>
<div style="display:flex;gap:.35rem;margin-top:.3rem;align-items:center;flex-wrap:wrap"><button id="mcpImport">⬇ import custom skills</button><span id="mcpMsg" style="font-size:.74rem;opacity:.8"></span></div>
<div style="font-size:.76rem;margin-top:.35rem"><b>Connected sources (${(state.mcp.servers || []).length})</b></div><div id="mcpList"></div>`;
    body.appendChild(mcp);
    const mlist = mcp.querySelector("#mcpList");
    const paintMcp = () => {
      mlist.innerHTML = "";
      (state.mcp.servers || []).forEach((sv) => {
        const d = document.createElement("div");
        d.style.cssText = "font-size:.76rem;background:#151c25;border:1px solid #2a3138;border-radius:6px;padding:.3rem .45rem;margin-bottom:.25rem;display:flex;gap:.4rem;align-items:center";
        d.innerHTML = `<input type="checkbox" ${sv.enabled !== false ? "checked" : ""} style="width:auto"><span style="flex-grow:1">🔌 <b>${esc(sv.name)}</b> <span style="opacity:.65">${esc(sv.url || sv.config || "catalog")} · ${esc(sv.status || "")}</span></span><button>✕</button>`;
        d.querySelector("input").onchange = (e) => { sv.enabled = e.target.checked; save(); };
        d.querySelector("button").onclick = () => { state.mcp.servers = state.mcp.servers.filter((x) => x.id !== sv.id); save(); paintMcp(); renderTopbar(); };
        mlist.appendChild(d);
      });
      if (!(state.mcp.servers || []).length) mlist.innerHTML = `<div style="font-size:.75rem;opacity:.6">(none yet — Connect one above in one click)</div>`;
    };
    const catEl = mcp.querySelector("#mcpCatalog");
    const paintCatalog = (f) => {
      catEl.innerHTML = "";
      const connectedIds = new Set((state.mcp.servers || []).map((s) => s.mcpId));
      mcpCatalog().filter((c) => !f || (c.name + " " + c.desc + " " + c.cat + " " + c.id).toLowerCase().includes(f.toLowerCase())).forEach((c) => {
        const d = document.createElement("div");
        const connected = connectedIds.has(c.id);
        d.style.cssText = "background:#151c25;border:1px solid " + (connected ? "var(--bits-primary)" : "#2a3138") + ";border-radius:8px;padding:.45rem;font-size:.74rem";
        d.innerHTML = `<div><b>${esc(c.icon)} ${esc(c.name)}</b> <span style="opacity:.6;font-size:.68rem">${esc(c.cat)} · ${esc(c.free)}</span></div>
<div style="opacity:.8;margin:.15rem 0">${esc(c.desc)}</div>
<div style="opacity:.6;font-size:.68rem;margin-bottom:.3rem"><code style="word-break:break-all">${esc(c.config)}</code></div>
<div style="opacity:.7;font-size:.7rem;margin-bottom:.3rem">skills: ${c.skills.map((s) => esc(s.name)).join(" · ")}</div>
<div style="display:flex;gap:.3rem"><button data-a="go" style="flex-grow:1;${connected ? "background:#222a31;border:1px solid #39424b;color:#fff" : "background:var(--bits-primary);border:1px solid var(--bits-primary);color:#1a1200;font-weight:700"};border-radius:6px;padding:.3rem">${connected ? "✓ connected — add again" : "one-click connect"}</button><button data-a="cfg" title="copy server config">📋</button></div>`;
        d.querySelector('[data-a="cfg"]').onclick = (e) => copyText(c.config + "\n# skills: " + c.skills.map((s) => s.name).join(", "), e.target);
        d.querySelector('[data-a="go"]').onclick = () => {
          let n = 0;
          for (const s of c.skills) {
            if (state.skills.some((x) => x.name.toLowerCase() === s.name.toLowerCase())) continue;
            state.skills.push({ id: "mcp-" + c.id.replace(/^mcp-/, "") + "-" + Math.random().toString(36).slice(2, 6), name: s.name, icon: c.icon, desc: s.desc || ("via " + c.name), instructions: s.instr || s.name, enabled: true, preset: false, source: c.name });
            n++;
          }
          if (!connected) state.mcp.servers.push({ id: uid(), mcpId: c.id, name: c.icon + " " + c.name, url: "", config: c.config, enabled: true, status: "connected " + new Date().toLocaleTimeString(), ts: now() });
          else { const sv = state.mcp.servers.find((x) => x.mcpId === c.id); if (sv) sv.status = "updated " + new Date().toLocaleTimeString(); }
          save(); paintMcp(); renderTopbar(); paintCatalog(mcp.querySelector("#mcpFilter").value.trim());
          logHistory("swarm", "mcp", `connected ${c.name} (+${n} skills)`);
          postGroup("system", "system", `🔌 Connected <b>${esc(c.name)}</b> — ${n ? n + " new skill(s) added" : "skills already present, re-enabled"}. Config: <code>${esc(c.config)}</code>`);
        };
        catEl.appendChild(d);
      });
      if (!catEl.children.length) catEl.innerHTML = `<div style="font-size:.75rem;opacity:.6;grid-column:1/-1">No match.</div>`;
    };
    mcp.querySelector("#mcpFilter").oninput = (e) => paintCatalog(e.target.value.trim());
    paintCatalog(""); paintMcp();
    const parseSkills = (txt) => {
      txt = String(txt || "").trim();
      if (!txt) return [];
      try {
        const j = JSON.parse(txt);
        const arr = Array.isArray(j) ? j : (j.skills || j.tools || [j]);
        return arr.map((s) => ({
          name: String(s.name || s.title || "Untitled skill").slice(0, 60),
          desc: String(s.description || s.desc || "").slice(0, 220),
          instr: String(s.instructions || s.prompt || s.description || s.name || "").slice(0, 800),
        })).filter((s) => s.name);
      } catch {
        const lines = txt.split("\n").map((l) => l.trim()).filter((l) => /^[-*]|\d+\./.test(l));
        return lines.slice(0, 20).map((l) => ({ name: l.replace(/^[-*\d. ]+/, "").slice(0, 60) || "Skill", desc: "", instr: l.slice(0, 500) }));
      }
    };
    mcp.querySelector("#mcpFetch").onclick = async (e) => {
      const url = mcp.querySelector("#mcpUrl").value.trim();
      const msg = mcp.querySelector("#mcpMsg");
      if (!url) { msg.textContent = "paste a URL first"; return; }
      e.target.disabled = true; msg.textContent = "fetching…";
      try {
        const r = getRoot();
        const fetcher = r.superFetch ? ((u) => r.superFetch(u)) : ((u) => fetch(u));
        const res = await fetcher(url);
        const txt = await res.text();
        mcp.querySelector("#mcpRaw").value = txt.slice(0, 20000);
        msg.textContent = `fetched ${txt.length} chars — review + import ↓`;
        state.mcp.servers.push({ id: uid(), name: new URL(url).hostname, url, enabled: true, status: "fetched " + new Date().toLocaleTimeString(), ts: now() });
        save(); paintMcp();
        logHistory("swarm", "mcp", "fetched MCP source " + url);
      } catch (err) { msg.textContent = "fetch failed: " + (err.message || err); }
      e.target.disabled = false;
    };
    mcp.querySelector("#mcpImport").onclick = () => {
      const parsed = parseSkills(mcp.querySelector("#mcpRaw").value);
      const msg = mcp.querySelector("#mcpMsg");
      if (!parsed.length) { msg.textContent = "nothing parseable found"; return; }
      let n = 0;
      for (const s of parsed) {
        if (state.skills.some((x) => x.name.toLowerCase() === s.name.toLowerCase())) continue;
        state.skills.push({ id: "mcp-" + Math.random().toString(36).slice(2, 8), name: s.name, icon: "🔌", desc: s.desc || "Imported via MCP", instructions: s.instr || s.name, enabled: true, preset: false, source: "mcp" });
        n++;
      }
      save(); paint();
      logHistory("swarm", "mcp", "imported " + n + " skills via MCP");
      postGroup("system", "system", `🔌 MCP import: <b>${n}</b> new skill(s) available to the swarm.`);
    };
  };
  paint();
}

function showToolboxModal() {
  const { bg, body } = modalShell("🧰 Toolbox — what agents can actually run");
  body.innerHTML = "";
  const intro = document.createElement("div");
  intro.style.cssText = "font-size:.78rem;opacity:.85;margin-bottom:.45rem";
  intro.innerHTML = `Built-in tools run <b>autonomously</b> inside agent steps (no approval clicks). Skills = knowledge; <b>tools = actions</b>. MCP servers below extend both. Try: <code>{"type":"calc","expr":"(1200-89)*1.07"}</code> or <code>{"type":"fetch","url":"https://…"}</code>.`;
  body.appendChild(intro);
  const grid = document.createElement("div");
  grid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:.35rem;margin-bottom:.5rem";
  builtinToolbox().forEach((t) => {
    const d = document.createElement("div");
    d.style.cssText = "background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.45rem;font-size:.75rem";
    d.innerHTML = `<div><b>${esc(t.icon)} ${esc(t.name)}</b></div><div style="opacity:.8;margin:.15rem 0">${esc(t.desc)}</div><div style="opacity:.65;font-size:.68rem"><code style="word-break:break-all">${esc(t.usage)}</code></div>`;
    grid.appendChild(d);
  });
  body.appendChild(grid);
  const row = document.createElement("div");
  row.style.cssText = "display:flex;gap:.35rem;flex-wrap:wrap";
  row.innerHTML = `<button id="tbTryCalc">🧮 try calc now</button><button id="tbSkills">📚 open Skills</button><button id="tbMcp">🔌 open MCP catalog</button><span id="tbMsg" style="font-size:.74rem;opacity:.8;align-self:center"></span>`;
  body.appendChild(row);
  row.querySelector("#tbTryCalc").onclick = () => {
    try {
      const v = runCalc("(1200-89)*1.07");
      row.querySelector("#tbMsg").textContent = `(1200-89)*1.07 = ${v} ✓`;
    } catch (e) { row.querySelector("#tbMsg").textContent = "calc failed: " + (e.message || e); }
  };
  row.querySelector("#tbSkills").onclick = () => { bg.remove(); showSkillsModal(); };
  row.querySelector("#tbMcp").onclick = () => { bg.remove(); showSkillsModal(); setTimeout(() => { const el = document.querySelector("#mcpFilter"); if (el) { el.focus(); el.scrollIntoView({ block: "center" }); } }, 150); };
}

function showMemoryModal(focusAgentId) {
  const { bg, body } = modalShell("🧠 Memory — agents + swarm collective");
  const render = () => {
    body.innerHTML = "";
    const h = haic();
    const intro = document.createElement("div");
    intro.style.cssText = "font-size:.78rem;opacity:.85;margin-bottom:.45rem";
    intro.innerHTML = `Each agent keeps <b>short-term</b> (working notes, auto) + <b>long-term</b> (durable learnings). The swarm keeps <b>collective facts + lessons</b>, curated by ${h ? `👑 ${esc(h.name)}` : "<b>the HAIC (none set)</b>"}. Non-HAIC proposals wait for HAIC approval.`;
    body.appendChild(intro);
    const pend = (state.swarmMemory.facts.concat(state.swarmMemory.lessons)).filter((m) => m.pending);
    if (pend.length) {
      const pbox = document.createElement("div");
      pbox.style.cssText = "background:#2a2113;border:1px solid var(--bits-primary);border-radius:8px;padding:.5rem;margin-bottom:.45rem";
      pbox.innerHTML = `<b style="font-size:.8rem">⏳ Pending HAIC review (${pend.length})</b><div id="pendList"></div>`;
      body.appendChild(pbox);
      const pl = pbox.querySelector("#pendList");
      pend.forEach((m) => {
        const d = document.createElement("div");
        d.style.cssText = "font-size:.76rem;background:#0f1317;border:1px solid #2a3138;border-radius:6px;padding:.3rem .45rem;margin-top:.25rem;display:flex;gap:.35rem;align-items:center";
        d.innerHTML = `<span style="flex-grow:1">${esc(m.text)} <span style="opacity:.55">· proposed by ${esc(m.by)}</span></span><button data-a="ok">approve</button><button data-a="no">✕</button>`;
        d.querySelector('[data-a="ok"]').onclick = () => { m.pending = false; save(); logHistory("swarm", "memory", "HAIC approved: " + m.text); render(); };
        d.querySelector('[data-a="no"]').onclick = () => {
          state.swarmMemory.facts = state.swarmMemory.facts.filter((x) => x.id !== m.id);
          state.swarmMemory.lessons = state.swarmMemory.lessons.filter((x) => x.id !== m.id);
          save(); render();
        };
        pl.appendChild(d);
      });
    }
    const mk = (title, arr, kind) => {
      const sec = document.createElement("div");
      sec.innerHTML = `<div style="font-size:.8rem;margin:.4rem 0 .25rem"><b>${title} (${arr.filter((m) => !m.pending).length})</b></div><div class="kvGrid"></div>
<div style="display:flex;gap:.3rem;margin-top:.25rem"><input placeholder="add ${kind}…" style="flex-grow:1"><button>＋</button></div>`;
      const grid = sec.querySelector(".kvGrid");
      arr.filter((m) => !m.pending).slice().reverse().slice(0, 30).forEach((m) => {
        const d = document.createElement("div");
        d.style.cssText = "font-size:.76rem;background:#0f1317;border:1px solid #2a3138;border-radius:6px;padding:.3rem .45rem;display:flex;gap:.35rem;align-items:center";
        d.innerHTML = `<span style="flex-grow:1">${esc(m.text)} <span style="opacity:.55">· ${esc(m.by)}</span></span><button>✕</button>`;
        d.querySelector("button").onclick = () => {
          state.swarmMemory.facts = state.swarmMemory.facts.filter((x) => x.id !== m.id);
          state.swarmMemory.lessons = state.swarmMemory.lessons.filter((x) => x.id !== m.id);
          save(); render();
        };
        grid.appendChild(d);
      });
      sec.querySelector("button").onclick = () => {
        const v = sec.querySelector("input").value.trim();
        if (!v) return;
        addSwarmMemory(v, h ? h.name : "user", { force: true });
        render();
      };
      body.appendChild(sec);
    };
    mk("🌐 Swarm facts", state.swarmMemory.facts, "fact");
    mk("📌 Swarm lessons / rules", state.swarmMemory.lessons, "lesson");
    const per = document.createElement("div");
    per.innerHTML = `<div style="font-size:.8rem;margin:.5rem 0 .25rem"><b>👤 Per-agent memory</b></div>`;
    body.appendChild(per);
    state.agents.forEach((a) => {
      ensureAgentShape(a);
      const d = document.createElement("div");
      d.style.cssText = "font-size:.78rem;background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.4rem .5rem;margin-bottom:.3rem;display:flex;gap:.4rem;align-items:center";
      d.innerHTML = `<span style="flex-grow:1">${esc(a.emoji)} <b>${esc(a.name)}</b> <span style="opacity:.65">short ${(a.memory.short || []).length} · long ${(a.memory.long || []).length}</span></span><button>open 🧠</button>`;
      d.querySelector("button").onclick = () => { state.selectedAgentId = a.id; state.sideTab = "memory"; save(); renderRoster(); renderSide(); bg.remove(); };
      per.appendChild(d);
    });
    if (focusAgentId) { /* opened from an agent — hint */ }
  };
  render();
}

function historyEntries(scope) {
  if (scope === "swarm") return (state.swarmHistory || []).slice().reverse().slice(0, 200);
  if (scope === "user") return (state.userHistory || []).slice().reverse().slice(0, 200);
  if (scope && scope.startsWith("agent:")) {
    const a = agentById(scope.slice(6));
    return ((a && a.history) || []).slice().reverse().slice(0, 200);
  }
  return [];
}

function showHistoryModal(initialScope) {
  const { bg, body } = modalShell("📜 History — agent / swarm / user");
  let scope = initialScope || "swarm";
  const render = () => {
    body.innerHTML = "";
    const tabs = document.createElement("div");
    tabs.className = "histTabs";
    const mkTab = (id, label) => {
      const b = document.createElement("button");
      b.textContent = label;
      b.className = scope === id ? "on" : "";
      b.onclick = () => { scope = id; render(); };
      tabs.appendChild(b);
    };
    mkTab("swarm", `🌐 Swarm (${(state.swarmHistory || []).length})`);
    mkTab("user", `🙋 User (${(state.userHistory || []).length})`);
    state.agents.forEach((a) => mkTab("agent:" + a.id, `${a.emoji} ${a.name} (${(a.history || []).length})`));
    body.appendChild(tabs);
    const list = document.createElement("div");
    list.style.cssText = "display:flex;flex-direction:column;gap:.25rem;max-height:55vh;overflow-y:auto";
    const entries = historyEntries(scope);
    if (!entries.length) list.innerHTML = `<div style="font-size:.8rem;opacity:.6">No history here yet. Work the team — completions, skills learned, memories, mode changes and saves all accumulate here so experience compounds.</div>`;
    entries.forEach((e) => {
      const d = document.createElement("div");
      d.style.cssText = "font-size:.76rem;background:#0f1317;border:1px solid #2a3138;border-radius:6px;padding:.35rem .5rem";
      d.innerHTML = `<div style="opacity:.6;font-size:.68rem">${esc(new Date(e.ts).toLocaleString())} · ${esc(e.kind || "")}${e.by ? " · " + esc(e.by) : ""}</div><div>${esc(e.text)}</div>`;
      list.appendChild(d);
    });
    body.appendChild(list);
    const foot = document.createElement("div");
    foot.style.cssText = "display:flex;gap:.35rem;margin-top:.45rem";
    foot.innerHTML = `<button id="hExp">⬇ export JSON</button><button id="hClear">clear this view</button>`;
    body.appendChild(foot);
    foot.querySelector("#hExp").onclick = (e) => copyText(JSON.stringify(entries.slice(0, 100), null, 2), e.target);
    foot.querySelector("#hClear").onclick = () => {
      if (!confirm("Clear this history view? (Profiles + memories are kept.)")) return;
      if (scope === "swarm") state.swarmHistory = [];
      else if (scope === "user") state.userHistory = [];
      else { const a = agentById(scope.slice(6)); if (a) a.history = []; }
      save(); render();
    };
  };
  render();
}

function swarmSnapshot(name) {
  return {
    id: uid(), name: String(name || ("Swarm " + new Date().toLocaleString())).slice(0, 60), ts: now(),
    agents: JSON.parse(JSON.stringify(state.agents)),
    group: JSON.parse(JSON.stringify(state.group.slice(-200))),
    swarmMemory: JSON.parse(JSON.stringify(state.swarmMemory)),
    swarmHistory: JSON.parse(JSON.stringify((state.swarmHistory || []).slice(-200))),
    modes: JSON.parse(JSON.stringify(state.modes)),
    activeModeId: state.activeModeId,
    skills: JSON.parse(JSON.stringify(state.skills)),
  };
}

function showSwarmsModal() {
  const { bg, body } = modalShell("💾 Saved swarms — preserve + reuse experience");
  const render = () => {
    body.innerHTML = "";
    const intro = document.createElement("div");
    intro.style.cssText = "font-size:.78rem;opacity:.85;margin-bottom:.45rem";
    intro.innerHTML = `A saved swarm keeps <b>agents + profiles + memories + collective memory + history + skills + modes</b> — reload it later and the team resumes with its experience intact. ${(state.swarms || []).length} saved.`;
    body.appendChild(intro);
    const saver = document.createElement("div");
    saver.style.cssText = "display:flex;gap:.35rem;margin-bottom:.5rem";
    saver.innerHTML = `<input id="svName" placeholder="e.g. Keyboard-research crew v1" style="flex-grow:1"><button id="svGo" style="background:var(--bits-primary);border:1px solid var(--bits-primary);color:#1a1200;font-weight:700;border-radius:8px;padding:.45rem .8rem">save current swarm</button>`;
    body.appendChild(saver);
    saver.querySelector("#svGo").onclick = () => {
      const snap = swarmSnapshot(saver.querySelector("#svName").value);
      state.swarms.push(snap);
      save(); render();
      logHistory("swarm", "save", "swarm saved as " + snap.name);
      logHistory("user", "save", "saved swarm " + snap.name);
      postGroup("system", "system", `💾 Swarm saved as <b>${esc(snap.name)}</b> (${snap.agents.length} agents, ${snap.swarmMemory.facts.length + snap.swarmMemory.lessons.length} collective memories).`);
    };
    renderCloudSection(body, saver);

    (state.swarms || []).slice().reverse().forEach((s) => {
      const card = document.createElement("div");
      card.className = "modeCard";
      card.innerHTML = `
<div style="display:flex;gap:.4rem;align-items:center"><b style="flex-grow:1">💾 ${esc(s.name)}</b><span style="font-size:.68rem;opacity:.6">${esc(new Date(s.ts).toLocaleString())}</span></div>
<div style="font-size:.74rem;opacity:.75">${s.agents.length} agents · ${s.group.length} messages · ${(s.swarmMemory.facts.length + s.swarmMemory.lessons.length)} collective memories · ${(s.swarmHistory || []).length} history events · ${(s.skills || []).length} skills</div>
<div style="font-size:.74rem;opacity:.75">team: ${esc(s.agents.map((a) => (a.emoji || "") + " " + a.name).join(", ").slice(0, 160))}</div>
<div class="bRow" style="margin-top:.3rem"><button data-a="load">↩ load (replace current)</button><button data-a="exp">⬇ export</button><button data-a="del">✕</button></div>`;
      card.querySelector('[data-a="load"]').onclick = () => {
        if (!confirm(`Load "${s.name}"? Current unsaved swarm state will be replaced.`)) return;
        loadSnapshotIntoState(s);
        bg.remove();
        postGroup("system", "system", `↩ Loaded saved swarm <b>${esc(s.name)}</b> — experience restored.`);
        logHistory("swarm", "load", "loaded saved swarm " + s.name);
      };
      card.querySelector('[data-a="exp"]').onclick = (e) => copyText(JSON.stringify(s, null, 2), e.target);
      card.querySelector('[data-a="del"]').onclick = () => {
        if (!confirm(`Delete saved swarm "${s.name}"?`)) return;
        state.swarms = state.swarms.filter((x) => x.id !== s.id);
        save(); render();
      };
      body.appendChild(card);
    });
    if (!(state.swarms || []).length) {
      const d = document.createElement("div");
      d.style.cssText = "font-size:.78rem;opacity:.65";
      d.textContent = "Nothing saved yet — name the current swarm above and save it before a big experiment.";
      body.appendChild(d);
    }
  };
  render();
}

// ---------------- Premium services (Tavily + Firecrawl + Gemini) ----------------
// Keys live ONLY in this browser (state.services → localStorage), same pattern as
// the GitHub PAT — never in the repo. Agents prefer these backends automatically,
// with silent fallback to built-in DuckDuckGo search / reader when unconfigured.
function servicesCfg() {
  const s = state.services || {};
  const t = String(s.tavily || "").trim(), f = String(s.firecrawl || "").trim(), g = String(s.gemini || "").trim();
  return {
    tavily: { key: t, ready: t.length > 10 },
    firecrawl: { key: f, ready: f.length > 10 },
    gemini: { key: g, ready: g.length > 20 },
  };
}
function servicesReady() { const c = servicesCfg(); return c.tavily.ready || c.firecrawl.ready || c.gemini.ready; }
function svcFetch(url, opts) {
  const r = getRoot();
  return (r.superFetch ? r.superFetch(url, opts) : fetch(url, opts));
}
async function tavilySearch(query, opts = {}) {
  const { key } = servicesCfg().tavily;
  if (!key) throw new Error("Tavily not configured (🧰 Tools → 🔌 Services).");
  const res = await svcFetch("https://api.tavily.com/search", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ api_key: key, query: String(query).slice(0, 400), search_depth: "advanced", max_results: opts.maxResults || 6, include_answer: true, include_raw_content: false }),
  });
  if (!res.ok) throw new Error("Tavily HTTP " + res.status);
  const j = await res.json();
  const results = (j.results || []).filter((r) => r.url).map((r) => ({ title: String(r.title || r.url).slice(0, 120), url: r.url, snippet: String(r.content || "").slice(0, 400) }));
  if (!results.length) throw new Error("Tavily returned no results");
  return { answer: String(j.answer || "").slice(0, 800), results };
}
async function firecrawlArticle(url) {
  const { key } = servicesCfg().firecrawl;
  if (!key) throw new Error("Firecrawl not configured (🧰 Tools → 🔌 Services).");
  const res = await svcFetch("https://api.firecrawl.dev/v1/scrape", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({ url, formats: ["markdown"], onlyMainContent: true }),
  });
  if (!res.ok) throw new Error("Firecrawl HTTP " + res.status);
  const j = await res.json();
  const md = String((j.data && j.data.markdown) || "");
  if (md.length < 40) throw new Error("Firecrawl returned an empty page");
  const links = [];
  const seen = new Set();
  md.replace(/\[([^\]]{1,90})\]\((https?:[^)\s]+)\)/g, (m, label, href) => {
    try {
      const abs = new URL(href, url).href;
      if (!seen.has(abs) && links.length < 60) { seen.add(abs); links.push({ label: String(label).trim(), url: abs }); }
    } catch {}
    return m;
  });
  const h1 = md.match(/^#\s+(.+)$/m);
  return { title: (h1 ? h1[1].trim().slice(0, 140) : url), text: md.slice(0, 12000), links };
}
const GEMINI_MODEL = "gemini-2.0-flash";
async function geminiGenerate(prompt, opts = {}) {
  const { key } = servicesCfg().gemini;
  if (!key) throw new Error("Gemini not configured (🧰 Tools → 🔌 Services).");
  const res = await svcFetch("https://generativelanguage.googleapis.com/v1beta/models/" + (opts.model || GEMINI_MODEL) + ":generateContent?key=" + encodeURIComponent(key), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: String(prompt).slice(0, 12000) }] }], generationConfig: { maxOutputTokens: opts.maxTokens || 1024, temperature: opts.temperature === undefined ? 0.7 : opts.temperature } }),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error("Gemini HTTP " + res.status + (res.status === 400 ? " (bad key or model)" : res.status === 429 ? " (quota — retry later)" : "") + " " + t.slice(0, 120));
  }
  const j = await res.json();
  const parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
  const text = parts.map((p) => p.text || "").join("").trim();
  if (!text) throw new Error("Gemini returned an empty response");
  return text.slice(0, 4000);
}
// Guided setup wizard: account creation walkthrough + key + live test per service,
// plus the full-project checklist. This IS the automated setup script.
function showServicesModal(tab) {
  const { body } = modalShell("🔌 Services — premium backends for your agents");
  state.setupChecklist = state.setupChecklist || {};
  const DEFS = [
    { id: "tavily", icon: "🔎", name: "Tavily", tagline: "Premium search answers for Scout — cited, agent-ready.", free: "1,000 requests/month free · no credit card required", url: "https://tavily.com/", prefix: "tvly-", placeholder: "tvly-…",
      where: "Dashboard → API Keys → Copy (starts with tvly-).",
      powers: "browser_search returns an AI answer + cited sources instead of raw DuckDuckGo links." },
    { id: "firecrawl", icon: "📥", name: "Firecrawl", tagline: "Any page → clean markdown, JS rendered.", free: "1,000 credits/month free · no credit card required", url: "https://www.firecrawl.dev/", prefix: "fc-", placeholder: "fc-…",
      where: "Dashboard → API Keys → Copy (starts with fc-). Testing below uses ~1 credit.",
      powers: "browser_navigate + fetch_text return clean article markdown with links, even on JS-heavy pages." },
    { id: "gemini", icon: "✨", name: "Google Gemini", tagline: "Second-opinion model for agents + future memory embeddings.", free: "Free tier with a Google account · usage quotas apply", url: "https://aistudio.google.com/", keyUrl: "https://aistudio.google.com/apikey", prefix: "AIza", placeholder: "AIza…",
      where: "Google AI Studio → Get API Key → Create API key (starts with AIza).",
      powers: "New gemini_ask agent tool + future pgvector memory embeddings. Never leaves this browser." },
  ];
  const CHECKS = [
    ["sb-project", "Create the Supabase project", "supabase.com → New project (free tier)."],
    ["sb-email", "Enable the Email auth provider", "Supabase → Authentication → Sign In/Up → Email ON."],
    ["sb-sql", "Run src/supabase-schema.sql", "Supabase → SQL Editor → paste + Run (profiles + swarms + RLS)."],
    ["sb-keys", "Paste Project URL + anon key", "src/supabase-config.js in the repo, then reload this page."],
    ["sb-login", "Create your account + sign in", "Use the in-app gate → Create account (check email if confirmation is ON)."],
    ["sb-cloud", "Cloud save + load on a 2nd device", "💾 Swarms → ☁️ Cloud → save here, load on your phone."],
    ["svc-tavily", "Connect Tavily", "Tab ← step 1–4, ~2 min."],
    ["svc-firecrawl", "Connect Firecrawl", "Tab ← step 1–4, ~2 min."],
    ["svc-gemini", "Connect Gemini", "Tab ← step 1–4, ~2 min."],
    ["vps", "Provision the Oracle ARM VM", "Always-Free Ampere (2 OCPU / 12 GB), Ubuntu 24.04 ARM, SSH working."],
    ["vps-docker", "Install Docker + Compose on the VPS", "One-liner in the checklist file (src/SETUP_CHECKLIST.md §D)."],
    ["vps-runner", "Runner tab live (Chromium + bridge.py)", "Generator page loaded headless, signed in, heartbeat row updating."],
    ["ops-uptime", "UptimeRobot monitor on the runner", "50 monitors free — ping the heartbeat endpoint every 5 min."],
    ["ops-telegram", "Telegram done-pings (optional)", "BotFather → bot token → runner env; Away-mode pings to your phone."],
  ];
  let active = tab && (DEFS.some((d) => d.id === tab) || tab === "checklist") ? tab : "tavily";
  const render = () => {
    body.innerHTML = "";
    const tabs = document.createElement("div");
    tabs.className = "histTabs";
    [...DEFS.map((d) => ({ id: d.id, label: d.icon + " " + d.name })), { id: "checklist", label: "✅ Checklist" }].forEach((t) => {
      const b = document.createElement("button");
      b.textContent = t.label;
      if (t.id === active) b.className = "on";
      b.onclick = () => { active = t.id; render(); };
      tabs.appendChild(b);
    });
    body.appendChild(tabs);
    const cfg = servicesCfg();
    if (active === "checklist") {
      const done = CHECKS.filter(([id]) => state.setupChecklist[id]).length;
      const head = document.createElement("div");
      head.style.cssText = "font-size:.82rem;margin-bottom:.5rem";
      head.innerHTML = `<b>Full-project setup — ${done}/${CHECKS.length} done.</b> <span style="opacity:.7">Ticks persist in this browser. Full details: <code>src/SETUP_CHECKLIST.md</code> in the repo.</span>`;
      body.appendChild(head);
      CHECKS.forEach(([id, label, hint]) => {
        const row = document.createElement("div");
        row.className = "skillRow";
        const svcTab = id.startsWith("svc-") ? id.slice(4) : null;
        row.innerHTML = `<input type="checkbox" ${state.setupChecklist[id] ? "checked" : ""} style="width:auto;margin-top:.2rem"><div style="flex-grow:1"><b>${esc(label)}</b><div style="opacity:.7;font-size:.76rem">${esc(hint)}</div></div>${svcTab ? `<button data-a="go">open →</button>` : ""}`;
        row.querySelector("input").onchange = (e) => { state.setupChecklist[id] = e.target.checked; save(); render(); };
        const go = row.querySelector('[data-a="go"]');
        if (go) go.onclick = () => { active = svcTab; render(); };
        body.appendChild(row);
      });
      return;
    }
    const d = DEFS.find((x) => x.id === active);
    const cur = cfg[d.id] || { key: "", ready: false };
    const wrap = document.createElement("div");
    wrap.innerHTML = `
    <div style="font-size:.85rem;margin-bottom:.3rem"><b>${d.icon} ${esc(d.name)}</b> — ${esc(d.tagline)}</div>
    <div style="font-size:.76rem;opacity:.8;margin-bottom:.5rem">${esc(d.free)} · Powers: ${esc(d.powers)}</div>
    <div style="font-size:.8rem;line-height:1.7;background:#0f1317;border:1px solid #2a3138;border-radius:8px;padding:.55rem .7rem;margin-bottom:.5rem">
      <b>Step 1 — create your account:</b> open <a href="${esc(d.url)}" target="_blank" rel="noopener" style="color:#7db8ff">${esc(d.url)}</a> → Sign up (free tier).<br>
      <b>Step 2 — get the key:</b> ${esc(d.where)}${d.keyUrl ? ` Key page: <a href="${esc(d.keyUrl)}" target="_blank" rel="noopener" style="color:#7db8ff">open →</a>` : ""}<br>
      <b>Step 3 — paste it below</b> (stays in this browser only, like the GitHub PAT) → Save → <b>Step 4 — Test</b>.
    </div>
    <div style="display:flex;gap:.35rem;margin-bottom:.4rem"><input id="svKey" type="password" placeholder="${esc(d.placeholder)}" value="${esc(cur.key)}" style="flex-grow:1"><button id="svSave">save</button><button id="svTest">test</button>${cur.ready ? `<button id="svClear">disconnect</button>` : ""}</div>
    <div id="svMsg" style="font-size:.78rem;min-height:1.2rem"></div>
    <div id="svStatus" style="font-size:.8rem;margin-top:.2rem">${cur.ready ? `Status: <b style="color:#9fe6a8">● Connected</b> — agents use ${esc(d.name)} automatically, with fallback.` : `Status: <b style="color:#c9a13b">○ Not connected</b> — agents use built-in backends for now.`}</div>`;
    body.appendChild(wrap);
    const say = (t, ok) => { const m = wrap.querySelector("#svMsg"); m.textContent = t; m.style.color = ok ? "#9fe6a8" : "#ffb3b3"; };
    wrap.querySelector("#svSave").onclick = () => {
      const v = wrap.querySelector("#svKey").value.trim();
      if (!v) { say("Paste a key first."); return; }
      if (d.prefix && !v.startsWith(d.prefix)) { say(`Hmm — ${d.name} keys usually start with "${d.prefix}". Saved anyway; Test will confirm.`); }
      else say("Saved. Now press Test.", true);
      state.services[d.id] = v; save(); render();
    };
    const clr = wrap.querySelector("#svClear");
    if (clr) clr.onclick = () => { if (!confirm(`Disconnect ${d.name}? Agents fall back to built-ins.`)) return; state.services[d.id] = ""; save(); render(); };
    wrap.querySelector("#svTest").onclick = async (e) => {
      const btn = e.target;
      btn.disabled = true;
      say("Testing…", true);
      try {
        if (d.id === "tavily") {
          const r = await tavilySearch("what is the capital of France", { maxResults: 1 });
          say(`✓ Tavily works — answer: "${r.answer.slice(0, 80) || r.results[0].title.slice(0, 80)}"`, true);
        } else if (d.id === "firecrawl") {
          const r = await firecrawlArticle("https://example.com");
          say(`✓ Firecrawl works — got "${r.title.slice(0, 60)}" (${r.text.length} chars, ~1 credit used).`, true);
        } else {
          const r = await geminiGenerate("Reply with exactly: OK");
          say(`✓ Gemini works — replied: "${r.slice(0, 60)}"`, true);
        }
        state.setupChecklist["svc-" + d.id] = true; save();
      } catch (err) { say("⚠ Test failed: " + (err.message || err)); }
      btn.disabled = false;
    };
  };
  render();
}
function renderAll() { applyBranding(); applyLayout(); renderTopbar(); renderRoster(); renderGroup(); renderSide(); renderQuickBar(); }

// debug / test hook
window.__swarm = {
  get state() { return state; },
  agentById, haic, agentStep, replyPrivate, browserNavigate, browserSearch,
  runCalc, genImageForAgent, spawnAgentFromTemplate,
  agentTemplates, skillPacks, mcpCatalog, builtinToolbox, defaultSkills,
  postGroup, save, renderAll, applyBranding, applyLayout, buildToolbar, buildMenus,
  showBrandModal, showToolbarModal, showComponentsModal, showBridgeModal, showToolboxModal,
  showHermesWizard, showAppModal, markHermesPaired, hermesCheckPair, buildHermesPrompt, hermesStartCmd,
  wakePref, setWakePref, wakeLockHeld, ensureWakeLock, releaseWakeLock, backgroundChecklist,
  showSpawnModal, showModesModal, showSkillsModal, showMemoryModal, showHistoryModal, showSwarmsModal,
  activeMode, applyMode, saveCurrentAsMode, modeStarterTeam,
  ensureAgentShape, addAgentMemory, addSwarmMemory, logHistory,
  bridgeSnapshot, buildExternalBrief, processExternalMessage, bridgePollTick,
  githubCfg, githubTestConnection, githubPost, buildGithubBody, githubSlugify, showGithubModal,
  showAccountModal, loadSnapshotIntoState, refreshBackendAccount, initBackendAuth,
  showServicesModal, tavilySearch, firecrawlArticle, geminiGenerate, servicesCfg, servicesReady,
};

// ---------------- boot ----------------
window.addEventListener("beforeinstallprompt", (e) => {
  try { e.preventDefault(); } catch {}
  window.__swarmInstallEvt = e; // consumed by 📲 App → Install
});
window.addEventListener("appinstalled", () => {
  window.__swarmInstallEvt = null;
  try {
    postGroup("system", "system", "📲 Installed as an app — it now has its own window. Keep it open + Wake Lock on for background runs.");
    logHistory("swarm", "app", "generator installed as app");
  } catch {}
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  try {
    if (wakePref()) {
      ensureWakeLock().catch(() => {});
    }
    if (state.bridge && state.bridge.enabled) bridgePollTick();
  } catch {}
});
(async function boot() {
  await waitForReady();
  try { getRoot().aiTextPlugin?.({ preload: true }); } catch {}
  try { document.querySelector("#swarmBoot")?.remove(); } catch {}
  ensureShell();
  if (!agentById(state.selectedAgentId)) state.selectedAgentId = state.agents[0]?.id || null;
  renderAll();
  try { await initBackendAuth(); } catch (e) { console.warn("backend auth init failed", e); }
  if (wakePref()) {
    try { await ensureWakeLock(); } catch {}
  }
  console.log("[swarm] ready with", state.agents.length, "agents");
})();
