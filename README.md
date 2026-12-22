<p align="center"><img src="docs/icon.svg" width="88" alt="Ingénue logo"></p>

# Ingénue

**Before you hand a ticket to a person or an AI, make sure it has everything they need.**

Ingénue is an Atlassian Forge app for Jira and Confluence, built for Codegeist 2026.
**[Install it on your site][install]**

## The problem

You write a ticket: *"If it is too late to cancel, show them a message."* It makes perfect sense to you.

Then someone picks it up. How late is too late? What should the message say? They message you, wait, and lose the
afternoon. An AI assistant is worse: it doesn't ask. It guesses.

The person who wrote the ticket can't see the gap, because they already know the answer. You need someone who doesn't.

## Meet Eir and Mimir

<table>
<tr>
<td width="110" align="center"><img src="docs/eir.svg" width="88" alt="Eir"></td>
<td><b>Eir goes first.</b> She walks in on her first day, every day. She reads your ticket and your team's pages, plans
the work, and stops where the words run out. Then she asks you, so nobody has to guess later.</td>
</tr>
<tr>
<td align="center"><img src="docs/mimir.svg" width="88" alt="Mimir"></td>
<td><b>Mimir comes after.</b> He never met Eir and never heard your answer. All he has is what is written down now. If he
can plan the whole job, your ticket really is ready. If he can't, he will tell you.</td>
</tr>
</table>

They don't write your code. They make sure whoever does can start.

## How it works

**1. Eir reads the ticket and asks what is missing.** She has to quote the line she can't carry out, and search your
Confluence pages before she asks.

<img src="docs/eir-asks.png" width="560" alt="A Jira ticket about cancelling a cake order. Eir asks how late is too late to cancel, and what the message should say.">

**2. You answer the way you would in chat.** Ingénue turns it into one clear line. You can edit it, and nothing is added
until you say so.

<img src="docs/your-answer.png" width="560" alt="The answer written up as one line, with a button to add it and send someone new.">

**3. Mimir reads the ticket fresh.** Your answer is now part of it. Here he finds one more gap: who is "the right
person", and what is a "big" order?

<img src="docs/mimir-asks.png" width="560" alt="The ticket now holds the answer. Mimir asks what counts as a big order and who should be told.">

**4. When nobody has a question left, it is ready.** Every step of the plan shows the sentence it came from. This is a
different ticket, after its questions were answered.

<img src="docs/ready.png" width="560" alt="A ticket marked Ready to start, with three planned steps and a quote under each.">

## It works on your handbook too

In Confluence, Eir and Mimir try a new hire's first tasks using only your pages. Where a page leaves out a step, they hit
a wall. You answer, the page gets the missing line, and the next newcomer agent tries again.

<img src="docs/confluence.png" width="560" alt="Eir hits a wall connecting to the test database. After the missing line is added, Mimir finishes.">

You can also ask the Ingénue agent in **Rovo** chat, or any **MCP** client, "Where did the newcomer agent get stuck?"

## Try it

You need a site with Confluence and Jira, and admin rights to install.

1. **[Install Ingénue][install]** on Confluence, then connect it to Jira.
2. Open **Apps > Ingénue** in Confluence, pick a space, and click **Add or reset the sample handbook**. You get six short
   pages for a made-up company. Two of them leave out a step on purpose.
3. Click **Send a newcomer** and watch.
4. In Jira, open a ticket, click the apps button next to its title, and choose **Ingénue**. Pick the same space and click
   **Check this ticket**. A vague ticket is the most fun.

## Why you can trust it

- **No quote, no step.** Plain code checks that every quote is really in your ticket or pages. The AI cannot talk its way
  past it.
- **Nothing gets skipped.** If a newcomer agent passes over a sentence of your ticket, the code points it out.
- **You decide.** Nothing is written to a ticket or page until you approve it, and the change is made in your name.
- **Your permissions count.** A newcomer agent only reads pages that the person who sent it can open.
- **No outside services.** The AI is Claude, hosted by Atlassian through Forge LLMs.

One honest limit: the newcomer agents check whether the words are enough. They can't tell if a clear instruction is out of date.

## Privacy

Ingénue keeps its checks in Forge storage on Atlassian: the ticket text, the quotes, your answers, and account IDs, never
people's names or email addresses. Checks are deleted after 90 days. The space you last picked, and a run you keep as a
recording, stay until you change them. Nothing is sent outside Atlassian.

## For developers

```
npm install && npm test
npm --prefix static/app install
npm --prefix static/app run dev      # sample data, no Atlassian site needed. Add ?ticket for the Jira panel
npm --prefix static/app run build
forge register && forge deploy && forge install
```

The rules live in [`src/core/checker.ts`](src/core/checker.ts) (tickets) and
[`src/core/newcomer.ts`](src/core/newcomer.ts) (pages). To use the tools from Claude Code, a site admin first turns on
**Expose tools to MCP-compatible apps** for Ingénue under **Admin > Settings > Connected apps**:

```
claude mcp add --transport http ingenue https://mcp.atlassian.com/forge/7a1b6599-7319-460d-b1aa-6129df4ad5c9
```

MIT licensed.

[install]: https://developer.atlassian.com/console/install/7a1b6599-7319-460d-b1aa-6129df4ad5c9?signature=AYABeCz%2BCDxV4r00fAK1cJ0lxGwAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBbLb5dlVjDY8onxd441Yj1QAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDGZRigUoTBvDCUbptQIBEIA7oDvmEZyP15pYuNd1MiMB0X04C%2BaXN4wq%2BpkVlkiLTcX2OA5tUoQ2zjAzKq6r7JFqEDiyhWg%2FdeLleswAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGkfvuMFneQRM0sXymrFWHoAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM9LvZ8Hw4%2B6Gx0dyVAgEQgDuLQglQ6d%2F%2BCqDoJUVDFGlhwP9VNLj8XFxp%2BJGrgfWMyYIqFYXo6yZK1dPhjZiBT6nGvlujkN6JVW8GWgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAUHBlOtwXCmWtVi9OLwYBiMAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAykMVXWKRFqmLhGEP8CARCAO%2Bu7pFpplw1Fp%2BVKCrdlx%2FzS77QxiqMVtDEoLzu%2BAQIubqr3TsVXVqnBkiDipkC6W4NOzI0ENZiiSUmrAgAAAAAMAAAQAAAAAAAAAAAAAAAAAGRj5ApWwyQA8tnFIKZ6HQr%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADI4ZXFsu5GOJdX1WqT1MNOt%2FbH3YFPWsYln4eKPxC%2FhjvzNIzX%2FrVySdEeKkWrtLZMomXLDhYCJyEKoMA0SzJomrdU%3D&product=confluence&product=jira
