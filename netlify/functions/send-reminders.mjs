import { adminClient, appUrl, mailer, reminderStore } from '../lib/server.mjs';
import { runReminders } from '../../src/lib/reminders.js';

export default async () => {
  const result = await runReminders({ store: reminderStore(adminClient()), sendMail: mailer(), appUrl: appUrl() });
  console.log(`Reminders finished. Emails sent: ${result.sent}. Failed: ${result.failed}.`);
};

// 00:00 UTC = 8:00 AM in Manila
export const config = { schedule: '0 0 * * *' };
