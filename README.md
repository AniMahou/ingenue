# Ingénue

**Your docs make sense to everyone who already knows the answer. Ingénue tests them on someone who doesn't.**

*An ingénue is the newcomer who knows nothing yet. That is exactly who your pages should work for.*

Ingénue is an Atlassian Forge app for Confluence, built for Codegeist 2026. It sends in an AI newcomer who knows
nothing about your team except what your pages say. The newcomer tries to do the job, and must quote a page for every
step. Where the pages run out it stops, asks one precise question, and waits. When a teammate answers and approves the
new line, a **different** newcomer, with no memory of the question, tries the task again. Only that proves the fix.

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

## Privacy

The app calls no outside service. The AI is Atlassian-hosted Claude through Forge LLMs. Agents only read the starting
page and the pages under it that the person who started the run can see. Only that person can open the run. Results
expire after 90 days.

## Develop

```
npm install
npm test
npm --prefix static/app install
npm --prefix static/app run dev     # the screen with sample data, no Confluence needed
npm --prefix static/app run build
forge register && forge deploy && forge install
```

MIT licensed.
