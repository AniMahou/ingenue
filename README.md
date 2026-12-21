# Ingénue

**Your docs make sense to everyone who already knows the answer. Ingénue tests them on someone who doesn't.**

*An ingénue is the newcomer who knows nothing yet. That is exactly who your pages should work for.*

Ingénue is an Atlassian Forge app for Confluence, built for Codegeist 2026. It sends in an AI newcomer who knows
nothing about your team except what your pages say. The newcomer tries to do the job, and must quote a page for every
step. Where the pages run out it stops, asks one precise question, and waits. When a teammate answers and approves the
new line, a **different** newcomer, with no memory of the question, tries the task again. Only that proves the fix.

## Try it in five minutes

1. Install Ingénue on a Confluence site: **[install link: added after the production deploy]**.
2. Open **Apps > Ingénue**. Pick a space and click **Add or reset the sample handbook**. It adds six short pages
   for a made-up company, Brightloaf. Two of them leave out a step on purpose.
3. Choose **Brightloaf handbook: your first week** as the starting page and click **Send a newcomer**.
4. Watch three newcomers walk their tasks. Two hit a wall: they cannot find how to get a database account, or where
   the deploy key is. Each wall shows the line they were on, the question, and what they searched for.
5. Answer a question in the app, or reply to the comment Ingénue left on that exact line of the page.
6. Read the drafted line, edit it if you like, and click **Add to page and send someone new**. A newcomer who has
   never seen the question tries again and finishes.

A full run costs about two to four US cents of Forge LLM usage. To show the app without spending anything, click
**Keep as the recording** at the end of a finished run. **Watch the recording** then replays it at live speed.

## Ask Rovo

Ingénue ships a Rovo agent with four actions. Open Rovo chat on any page and try:

- "Send a newcomer through this page."
- "Where did the newcomer get stuck?"
- "Accounts come from #data-access. Karim approves them the same day."
- "Approve the fix for the database task."

Answering and approving show a confirmation card first. Approving publishes the line as you, so it carries your name
in the page history.

## Use it from any MCP client

The same tools are available through Atlassian's MCP server. A site admin turns on **Expose tools to MCP-compatible
apps** for Ingénue under **Admin > Settings > Connected apps**. Then, for example in Claude Code:

```
claude mcp add --transport http ingenue https://mcp.atlassian.com/forge/7a1b6599-7319-460d-b1aa-6129df4ad5c9
```

While you edit the docs in your editor, ask your assistant "What did Ingénue find in my latest run?"

## How it works

| Part | Job |
|---|---|
| Planner (AI) | Picks the first jobs from your onboarding page |
| Newcomer (AI) | Searches, reads and takes one step at a time |
| Quote checker (plain code) | Refuses a step unless its quote is on a page the newcomer has read |
| Editor (AI) | Turns a teammate's answer into the missing line |
| You | Answer, edit and approve. Nothing is published without you |

The rules live in code, not in the prompt (`src/core/newcomer.ts`). The newcomer cannot:

- take a step without a word-for-word quote
- claim something it needs unless a page, its starter kit or an earlier step provides it
- mention a channel, link, address or command that no page mentions
- finish while a numbered instruction is skipped
- report a wall before it has searched for the missing thing

## What it does not do

The newcomer does not install software or log in anywhere. It checks whether the pages give enough information for each
step, assuming each step works as written. It cannot tell that a clear instruction is out of date.

## Safety

- Every screen, Rovo action and MCP tool takes the caller from the Forge context, and only opens runs that person
  started. Tool inputs written by a language model are treated as hints, never as identity.
- The list of pages a run may read is built with the starting user's own permissions.
- Nothing reaches a page until a person approves it, and the approved line is escaped before it is written.
- Page text is data to the agents. The newcomer's tools only search and read. It has no tool that writes.
- A run is bounded: searches per newcomer are capped, and a task gets at most eight newcomers.

## Privacy

The app calls no outside service. The AI is Atlassian-hosted Claude through Forge LLMs. Agents only read the starting
page and the pages under it that the person who started the run can see. Only that person can open the run. Results
expire after 90 days.

## Develop

```
npm install
npm test                            # the quote checker, the rules and the replay
npm --prefix static/app install
npm --prefix static/app run dev     # the screen with sample data, no Confluence needed
npm --prefix static/app run build
forge register && forge deploy && forge install
```

MIT licensed.
