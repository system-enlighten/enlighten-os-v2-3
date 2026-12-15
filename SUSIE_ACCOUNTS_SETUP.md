# Susie: Accounts entry skill

Everyone's personal assistant ("Talk to <name>") now has an **Accounts entry** mode, for both Enlighten and Retina.

## How it works
1. Open Talk to Susie. Accounts entry is the default mode for staff.
2. Tap the round mic once. It keeps listening until you tap it again (it restarts by itself when Chrome's speech service pauses, and pauses while the tab is in the background).
3. Talk normally and pause after each sentence, for example "Petrol 400 for the scooty, site visit". Susie drafts it straight away and shows one line, for example: ₹400 · Petrol and travel · Pradeep's float · Enlighten · bill pending.
4. Options appear under the draft (Company: Enlighten / Retina, Paid by: UPI / Cash / …). Tap one, or just say it ("Enlighten").
5. Tap Post, or say "post it". You can also type instead, and attach a bill photo, which Susie reads with your next sentence.
6. Posting saves it. Two tasks are created in the normal task list (Studio Operations):
   - **Review entry: …** for the Accounts owner (Accounts → Tasks → Reminder settings).
   - **Collect bill: …** for the person who logged it, when the bill is pending. It completes itself when the bill is attached.
5. Accounts → Team & Tasks shows **Assistant entries** for both companies: to check, bills to collect, spend this month per company, float balances and cash in hand. "Checked, post it" or "Reject" (with a reason) closes the review task.

The admin and the Accounts team see and review entries for both companies. Others see their own entries and their float.

## Training the skill
`server/skills/accounts-desk.js` holds the skill: RULES (what each entry type means, how to tell Enlighten from Retina, what to ask) and EXAMPLES (worked conversations). To improve Susie, add an example from a real correction. Every person's assistant uses the same skill.

## Deploy
1. Apply `supabase/migrations/202612150037_assistant_account_entries.sql`.
2. Uses the existing `OPENAI_API_KEY`. Optional: `OPENAI_ASSISTANT_ACCOUNTS_MODEL` (defaults to `OPENAI_RECEIPT_MODEL`).
3. Saving needs `SUPABASE_DIRECT_OPERATIONAL_WRITES=1` and `SUPABASE_WIH_WRITES=1` (same as Susie's task timers).
4. Set the Accounts owner in Accounts → Tasks → Reminder settings, or review tasks are not assigned (entries still appear in the review list).

## Not yet
- Retina entries are recorded and reviewed here; posting them into Retina's own books waits for Retina's move to Supabase.
- Posting an entry does not yet create the matching transaction in the Accounts journal; Accounts records it there after checking.
- Bill photos are stored with the entry (up to 3 MB), not in Google Drive.
- Asking Susie questions about the books ("how much is left in Pradeep's float?") is not built yet.

## Private assistant conversations

Apply `supabase/migrations/202612150038_assistant_conversations.sql` before publishing the frontend and server update. **Private chat** keeps a general conversation and a separate conversation for each of the staff member’s accessible assigned tasks. The Accounts entry mode remembers its own transcript. The dialogue views reload recent messages and can load earlier ones.

Conversation replies use the existing server-side `OPENAI_API_KEY`. To configure a separate chat model, set `OPENAI_ASSISTANT_CHAT_MODEL`. Saved billing entries and work logs continue through their existing review and access rules. The chat table is available only through the authenticated server routes.
