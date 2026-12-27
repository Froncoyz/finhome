// Decides who gets which reminder. Used by the scheduled Netlify function.
import { dueItems } from './finance.js';
import { formatPeso } from './money.js';
import { formatDate, todayManila } from './dates.js';

const CATCH_UP_DAYS = 7; // an overdue reminder that failed can still be retried within this many days

export function remindersFor(data, userId, advanceDays, today) {
  const out = [];
  for (const item of dueItems(data, today, advanceDays)) {
    if (item.owner_id && item.owner_id !== userId) continue;
    if (item.days > 0) out.push({ ...item, reminder: 'advance' });
    else if (item.days === 0) out.push({ ...item, reminder: 'due' });
    else if (item.days >= -CATCH_UP_DAYS) out.push({ ...item, reminder: 'overdue' });
  }
  return out;
}

const escape = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function reminderEmail(name, items, appUrl) {
  const overdue = items.filter((i) => i.days < 0).length;
  const subject = overdue ? `${overdue} overdue payment${overdue > 1 ? 's' : ''} in FinHome` : `${items.length} payment${items.length > 1 ? 's' : ''} coming up in FinHome`;
  const text = [`Hi ${name},`, '', 'These payments are not marked paid yet:', '',
    ...items.map((i) => `- ${i.name}: ${formatPeso(i.amount)}, due ${formatDate(i.due_date)} (${i.status})`),
    '', `Open FinHome: ${appUrl}`, '', 'You can turn these emails off in Settings.'].join('\n');
  const rows = items.map((i) => `<tr><td style="padding:12px 0;border-bottom:1px solid #d0d3c9"><strong>${escape(i.name)}</strong><br><span style="color:${i.days < 0 ? '#ab241c' : '#505b75'}">${i.status} · ${formatDate(i.due_date)}</span></td><td style="padding:12px 0;border-bottom:1px solid #d0d3c9;text-align:right"><strong>${formatPeso(i.amount)}</strong></td></tr>`).join('');
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#1b2747;line-height:1.5"><p>Hi ${escape(name)},</p><p>These payments are not marked paid yet:</p><table style="width:100%;border-collapse:collapse">${rows}</table><p style="margin-top:24px"><a href="${escape(appUrl)}" style="background:#304b8e;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">Open FinHome</a></p><p style="color:#505b75;font-size:13px">You can turn these emails off in Settings.</p></div>`;
  return { subject, text, html };
}

// `store` reads and writes the database; `sendMail` sends one email. Both are swapped out in tests.
export async function runReminders({ store, sendMail, appUrl, now = new Date() }) {
  const today = todayManila(now);
  const result = { sent: 0, failed: 0 };
  for (const household of await store.loadHouseholds()) {
    for (const member of household.members) {
      if (!member.email_enabled) continue;
      const claimed = [];
      try {
        for (const item of remindersFor(household.data, member.user_id, member.advance_days, today)) {
          // The unique key in the log means only one run can claim each reminder.
          const logId = await store.claim(member.user_id, item);
          if (logId) claimed.push({ logId, item });
        }
        if (!claimed.length) continue;
        const to = await store.emailFor(member.user_id);
        await sendMail({ to, ...reminderEmail(member.display_name, claimed.map((c) => c.item), appUrl) });
        result.sent += 1;
      } catch (error) {
        result.failed += 1;
        console.error('Reminder failed:', error.message);
        await store.finish(claimed.map((c) => c.logId), 'failed', String(error.message).slice(0, 300)).catch(() => {});
        continue;
      }
      await store.finish(claimed.map((c) => c.logId), 'sent', null)
        .catch((error) => console.error('Email sent, but the log was not updated:', error.message));
    }
  }
  return result;
}
