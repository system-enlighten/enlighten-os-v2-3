# Accounts Tasks deployment

For a new environment, apply `supabase/migrations/202612040023_accounts_recurring_tasks.sql` before deploying. If both `enlighten_operational.accounts_schedule` and `enlighten_operational.accounts_recurring_tasks` already exist, skip this migration. Apps Script needs no update.

The production Vercel deployment registers one daily check at 04:00 UTC (9:30 am IST). It creates period tasks and sends due reminders. The route requires Vercel's `CRON_SECRET` and the existing operational Accounts write configuration. Email uses the application's existing Gmail sender and its `MOM_MAIL_CLIENT_ID`, `MOM_MAIL_CLIENT_SECRET`, and `MOM_MAIL_REFRESH_TOKEN` settings.

In **Accounts → Tasks → Reminder settings**, select the Accounts owner and the management recipients. The owner defaults to the only active Accounts member when there is exactly one. Add the GSTR-3B filing and GSTR-2B review schedules for each applicable GST registration. Reminder and due days fall in the month after the reporting period.

The accountant reviews each weekly report, adds pending supplier bills and notes, and completes it to save the report snapshot. **Email to management** sends the completed report to the selected recipients. The accountant can also copy or download the report.
