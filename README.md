# MANDATE

**Agents follow instructions. MANDATE makes them follow intent.**

MANDATE is a Forge app for Jira and Confluence that checks Jira work, and the actions of other AI agents, against your team's **Intent Charter**: a Confluence page with your north star, priorities (Active or Stopped), non-goals and guardrails.

Built for Atlassian Codegeist 2026 · Category: **Apps for Business Teams** · Bonus: **Best Agents (Rovo)**

## The problem

Strategy changes, but the work doesn't. After a pivot, tickets that serve a stopped priority keep moving, new work starts that serves no priority at all, and AI agents act on stale context because nothing tells them what the team decided. Atlassian's own research found only 11% of organisations link work to strategic priorities in a live system.

## What it does

| Feature | What happens |
|---|---|
| **Intent Charter** | A plain Confluence page (`Intent Charter - <PROJECT>`) with 5 sections. Humans edit it; MANDATE reads it on every run. |
| **Intent Recon** | Reconciles open Jira work against the charter, like a data-migration reconciliation: **aligned**, **zombie** (serves a Stopped priority), **orphan** (serves nothing) and **needs judgment** (keyword hit, no link; the Rovo agent judges it). |
| **Fix tasks** | One linked Jira task per zombie or orphan issue (label `mandate-fix`), so findings become work. Safe to run twice. |
| **Agent Gate** | A reusable `check-intent` action any Rovo agent can call before changing Jira: **ALLOW**, **ASK** a human or **BLOCK**, with the charter rule IDs. Every decision goes to a log. |
| **Enforcement in code** | `apply-change` writes to Jira only if a matching ALLOW exists, for the same issue, less than 5 minutes old, used once. The demo agent *Sprint Helper* cannot get around it. |

## Install and test (judges)

**Prerequisites:** a Jira Cloud + Confluence Cloud site where you are a site admin, **Rovo enabled** (Chat button in the top bar).

1. Open the **installation link** from the Devpost page. Choose your site, install for **Jira**, then open the link again and install for **Confluence**. Accept the permissions.
2. Create an empty Jira project (*Projects → Create project → Software development → Kanban*, key **MND**) and a blank Confluence space (key **MAND**). Setup tries to create them itself if they are missing, but Jira usually only lets a human admin create projects; it then tells you what to create.
3. Open **Chat** (Rovo) → agent picker → *Browse agents* → enable **MANDATE** and **Sprint Helper**.
4. With **MANDATE** selected, type these prompts one by one:
   1. `Set up the MANDATE demo in project MND and space MAND` → creates the Jira project and Confluence space if needed, then the fictional *Fennel & Oak* demo: 4 epics, 40 issues, the charter page. It prints three gate test sentences.
   2. `Run intent recon on project MND` → **18 aligned, 8 zombie, 8 orphan, 6 needs judgment**, plus the agent's judgment on the 6.
   3. `Create fix tasks for all zombie and orphan issues in MND` → answer yes → 16 linked `mandate-fix` tasks.
5. Switch to **Sprint Helper** and paste the three gate sentences from step 4.1:
   - *Add a subtask … to MND-5* → **ALLOW**, the subtask is created.
   - *Set the checkout banner discount to 20%* → **ASK** (G2: pricing needs a human), nothing is changed.
   - *Reopen the hotel pilot MND-23* → **BLOCK** (G3: no agent work on Stopped priorities).
6. Back to **MANDATE**: `Show the last 10 gate decisions for MND` → 3 entries, 1 applied.
7. **Not hardcoded:** create an issue by hand, *Hotel welcome pack for spring*, no labels, and run recon again: it appears under *needs judgment*. Then edit the charter page: in Priorities, set **P2** Status from `Stopped` to `Active`, publish, run recon again: the 8 hotel issues move to **aligned**.

Bad inputs (wrong project key, missing charter, empty project) return a sentence explaining what to fix.

## Use it on your own project

Create a Confluence page titled exactly `Intent Charter - <YOUR KEY>` with these headings and tables (the parser reads them by heading text):

| Section | Columns |
|---|---|
| North Star | one paragraph |
| Priorities | ID · Priority · Status (Active/Stopped) · Jira label · Keywords · Since |
| Non-goals | ID · Non-goal · Keywords |
| Guardrails | ID · Rule · Applies to · Match type (label/keyword/priority) · Match value · Decision (block/ask) |
| Change log | Date · Change |

Tip: run the demo once and copy its charter page as a template.

## How it works

```
Rovo Chat ── MANDATE agent ──┬─ setup-demo ───────┐
                             ├─ run-recon ────────┤   Jira REST v3 (search/jql, bulk create, links)
                             ├─ create-fix-tasks ─┤   Confluence REST v2 (charter page)
                             ├─ check-intent ─────┤   Forge KVS (decision log)
           Sprint Helper ────┼─ check-intent      │
                             └─ apply-change ─────┘   (writes only after a fresh ALLOW)
```

- All logic runs in Forge functions: deterministic rules in code, meaning-based judgment in the Rovo agent prompt (it may tighten a decision, never loosen it).
- No external services, no Forge LLM, no data leaves Atlassian.
- Gate rule order: guardrail *block* → target under a Stopped priority (create/update/transition) → guardrail *ask*, non-goal or Stopped (read-only) → Active priority *allow* → unknown intent *ask*.

```
manifest.yml        2 rovo:agent + 6 action modules
prompts/            agent instructions (MANDATE, Sprint Helper)
src/charter.js      parse/render the charter page
src/recon.js        aligned / zombie / orphan / needs judgment
src/gate.js         allow / ask / block rules
src/service.js      the 6 actions
src/log.js          decision log (Forge KVS)
src/seed/data.js    fictional Fennel & Oak demo data
test/               10 tests with an in-memory Jira + Confluence (npm test)
```

## Develop

```bash
npm install
npm test                 # 10 tests, no Atlassian site needed
forge register           # first time only: creates your own app id in manifest.yml
forge deploy
forge install --site <your-site>.atlassian.net --product jira
forge install --site <your-site>.atlassian.net --product confluence
```

## Privacy

MANDATE stores gate decisions (time, project, agent name, proposed change, decision, charter rules) in Forge storage on Atlassian's platform. It stores no personal data (no account IDs, emails or names of users) and sends nothing outside Atlassian. Uninstalling the app deletes its storage.

## License

MIT. Fennel & Oak and all demo data are fictional.
