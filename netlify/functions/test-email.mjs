import { randomUUID } from 'node:crypto';
import { adminClient, appUrl, mailer } from '../lib/server.mjs';
import { todayManila } from '../../src/lib/dates.js';

const reply = (status, message) => Response.json({ message }, { status });

export default async (request) => {
  if (request.method !== 'POST') return reply(405, 'Not allowed.');
  try {
    const db = adminClient();
    const token = (request.headers.get('authorization') ?? '').replace(/^Bearer /, '');
    const { data, error } = token ? await db.auth.getUser(token) : { error: true };
    if (error || !data?.user?.email) return reply(401, 'Please log in again.');
    const user = data.user;

    // At most 3 test emails per hour per person
    const since = new Date(Date.now() - 3600000).toISOString();
    const { count, error: countError } = await db.from('notification_log').select('id', { count: 'exact', head: true })
      .eq('user_id', user.id).eq('reminder_type', 'test').gte('created_at', since);
    if (countError) throw new Error(countError.message);
    if (count >= 3) return reply(429, 'You sent 3 test emails already. Try again in an hour.');

    const { data: log, error: logError } = await db.from('notification_log')
      .insert({ user_id: user.id, item_key: `test:${randomUUID()}`, due_date: todayManila(), reminder_type: 'test' }).select('id').single();
    if (logError) throw new Error(logError.message);
    try {
      await mailer()({ to: user.email, subject: 'FinHome test email', text: `Your email reminders are working.\n\nOpen FinHome: ${appUrl()}` });
      await db.from('notification_log').update({ status: 'sent' }).eq('id', log.id);
    } catch (mailError) {
      await db.from('notification_log').update({ status: 'failed', error: mailError.message.slice(0, 300) }).eq('id', log.id);
      throw mailError;
    }
    return reply(200, `Test email sent to ${user.email}.`);
  } catch (error) {
    console.error('Test email failed:', error.message);
    return reply(500, 'The email could not be sent. Check the function log in Netlify.');
  }
};

export const config = { path: '/api/test-email' };
