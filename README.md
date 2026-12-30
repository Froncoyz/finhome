# FinHome

> **Already using FinHome?** Go straight to [Update an app that is already online](#update-an-app-that-is-already-online).

A household finance app for two: shared and personal expenses, income, loans, savings, emergency funds and email reminders.

**How the parts fit together**

| Part | What it does | Where it lives |
| --- | --- | --- |
| Screens (React) | What you see and tap | Netlify |
| Backend (Supabase) | Accounts, database, receipt photos, security rules | Supabase |
| Reminder function | Runs once a day and sends emails | Netlify |

You do not run a server. Supabase is the backend, and the `supabase/setup.sql` file builds it for you.

---

## Part 1. Create the backend (Supabase)

1. Go to <https://supabase.com> and sign in.
2. Create a **New project**. Name it `finhome`, choose the Singapore region, and save the database password somewhere safe. The app does not need this password.
3. Wait until the project is ready.
4. In the left menu, open **SQL Editor** and start a new query.
5. Open `supabase/setup.sql` on your computer, copy **everything**, and paste it.
6. Press **Run**. Supabase may ask you to confirm because the script changes security rules. That is expected. Success looks like "Success. No rows returned".
7. Open **Table Editor**. You should see tables such as `expenses` and `loans`.

Run `setup.sql` only once per project. If it fails, nothing is saved, so you can fix the problem and run it again.

## Part 2. Copy three values

| Value | Where to find it | Secret? |
| --- | --- | --- |
| Project URL (`https://xxxx.supabase.co`) | **Connect** button at the top of the project | No |
| Publishable key (`sb_publishable_...`) | **Settings > API Keys** | No |
| Secret key (`sb_secret_...`) | **Settings > API Keys** | **Yes** |

The secret key can skip every security rule. Paste it only into Netlify. Never put it in GitHub, a chat, or a name starting with `VITE_`.

## Part 3. Prepare the email sender (Gmail)

1. Create a separate Gmail account for the app, or use one you own.
2. In your Google Account, open **Security** and turn on **2-Step Verification**.
3. Open <https://myaccount.google.com/apppasswords> and create an app password named `FinHome`.
4. Copy the 16 letters. This is your `SMTP_PASS`. It is not your normal Gmail password.

## Part 4. Try it on your computer (optional)

You need Node.js 22 or newer.

```bash
npm install
cp .env.example .env
npm run dev
```

In `.env`, fill in only the two `VITE_` values. Open the address shown, usually <http://localhost:5173>. The test email button works only on the published site.

Other commands: `npm test` runs all tests, and `npm run build` makes the published version.

## Part 5. Put the code on GitHub

1. On GitHub, create a **private** repository named `finhome`. Do not add a README.
2. Inside the project folder, run:

```bash
git init
git add .
git status
git commit -m "FinHome first version"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/finhome.git
git push -u origin main
```

At `git status`, check that `.env` is **not** in the list.

## Part 6. Publish on Netlify

1. In Netlify, choose **Add new project > Import an existing project > GitHub**, then pick `finhome`.
2. Choose a project name. Your address will be `https://THAT-NAME.netlify.app`.
3. Leave the build settings as they are. `netlify.toml` already sets `npm run build` and `dist`.
4. Before you deploy, add these environment variables:

| Name | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | Your Project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Your publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | Your secret key (`sb_secret_...`). Mark it as secret. |
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `465` |
| `SMTP_USER` | Your app's Gmail address |
| `SMTP_PASS` | The 16-letter app password. Mark it as secret. |
| `EMAIL_FROM` | `FinHome <your-app-email@gmail.com>` |
| `APP_URL` | `https://THAT-NAME.netlify.app` |

5. Press **Deploy** and wait for it to finish.

If you change a variable later, deploy again: **Deploys > Trigger deploy**.

## Part 7. Connect Supabase to your address

1. In Supabase, open **Authentication > URL Configuration**.
2. Set **Site URL** to `https://THAT-NAME.netlify.app`.
3. Under **Redirect URLs**, add `https://THAT-NAME.netlify.app/**` and `http://localhost:5173/**`.
4. Open **Authentication > Emails > SMTP Settings** and turn on custom SMTP.
5. Use the same Gmail details: sender email, sender name `FinHome`, host `smtp.gmail.com`, port `465`, your Gmail address, and the app password.

Do not skip steps 4 and 5. Supabase's built-in email sends only to members of your Supabase team, so your partner's confirmation email would not arrive.

## Part 8. First use

1. Open your site, create your account, and confirm it from your email.
2. Create the household.
3. Open **Settings > Create invite code**.
4. Your partner creates an account, chooses **I have a code**, and enters it.
5. After you have both joined, open Supabase **Authentication > Sign In / Providers** and turn off new sign-ups, so strangers cannot make accounts.
6. On your phone, use the browser menu and choose **Add to Home Screen**.

## Part 9. Check the email reminders

1. In the app, open **Settings** and press **Send me a test email**. Check Spam too.
2. Add a recurring bill due today.
3. In Netlify, open **Functions > send-reminders** and press **Run now**.
4. The log on the same page should say `Emails sent: 1` or more.
5. Press **Run now** again. It should say `Emails sent: 0`, because each reminder is sent only once.

It then runs by itself every day at 8:00 AM Manila time.

---

## Update an app that is already online

Do these in order. Your records stay as they are.

1. In Supabase, open **SQL Editor** and start a new query.
2. Run the update files you have not run yet, one at a time and in this order. Do **not** run `setup.sql` again.
   - `supabase/update-1.sql`: audit logs, savings accounts, set-aside money, category order
   - `supabase/update-2.sql`: locked audit logs and protection from double entries
   - `supabase/update-3.sql`: joint and individual income and budgets
   - "This update is already installed" means you can skip that file.
3. Copy the new project files over your current project folder and replace the old ones.
4. In that folder, run:

```bash
git add .
git commit -m "Update FinHome"
git push
```

5. Netlify publishes the new version by itself. Then refresh FinHome twice.

---

## Common problems

| What you see | What to do |
| --- | --- |
| "FinHome is not connected yet" | The two `VITE_` values are missing. Add them in Netlify, then deploy again. |
| "Your data could not be loaded" | Check that `setup.sql` ran in the same project as your URL and key. |
| Confirmation email does not arrive | Check Spam, then Part 7 steps 4 and 5. |
| The email link opens `localhost` | Fix the **Site URL** in Part 7. |
| "The database needs an update" | Run `supabase/update-1.sql`, `supabase/update-2.sql` and `supabase/update-3.sql` in the SQL Editor. |
| "Wrong email or password" | Use the password you made in FinHome, not your Gmail password or the Gmail app password. Or choose **Forgot password?** on the login page. |
| The password link opens the wrong site or `localhost` | Fix the **Site URL** and **Redirect URLs** in Part 7. |
| Your partner sees a Netlify "This site is private" page | In Netlify, open **Project configuration > General > Visitor access > Project visibility** and choose **Public**. |
| Test email fails | Check the `test-email` log in Netlify. `535` means the Gmail address or app password is wrong. |
| `Missing environment variable` | Add the named variable in Netlify, then deploy again. |

## Test checklist

Use two real accounts, plus a third outside account before you turn off sign-ups.

- [ ] Partner A creates a household. Partner B joins with the code.
- [ ] Using the same code again shows "invalid or expired".
- [ ] A adds a ₱100 shared expense. B sees it, and B owes A ₱50.
- [ ] B records a ₱50 settlement. The balance becomes ₱0.
- [ ] B can open A's income but has no Edit or Delete button.
- [ ] A adds a loan and a partial payment. The remaining balance is right.
- [ ] Deposit to a joint savings goal. Withdrawing too much is refused.
- [ ] Pay an expense from the emergency fund. Its balance drops, and nobody owes anyone.
- [ ] Delete that expense. The money returns to the fund.
- [ ] Mark a recurring bill paid. The next due date appears.
- [ ] A receipt photo opens for both partners.
- [ ] The outside account sees only the "Set up your household" page and none of your records.
- [ ] Password reset works from the email link.

## Good to know

- Totals are computed from your records each time, so both of you always see the same numbers.
- "50/50" and percentage splits give a leftover centavo to the person who paid.
- A loan payment covers the oldest unpaid installment first. Extra goes to the next ones.
- "Twice a month" repeats 15 days apart in the calendar, such as the 15th and 30th.
- A budget applies to every month until you change it.
- **Audit Logs** list who added, edited or deleted a record. Entries cannot be edited or deleted, even with the secret key. Records from before the update are listed as added.
- FinHome refuses the same record twice within 5 seconds, and warns you when a new record looks like an old one.
- Joint income is divided between you by percent. Each share counts in that person's totals, and it does not change who owes whom.
- A joint budget counts shared expenses. An individual budget counts only its owner's personal expenses, so no expense is counted twice.
- To change your password, open **Settings > Change password**, then use the link in your email.
- Money set aside for a budget belongs to one month. It is a record only. It becomes spending when you add an expense.
- A savings account's balance now is money you already had, so it does not change this month's totals.
- An archived fund must have a zero balance.
- An overdue reminder that failed is retried for up to 7 days.
- After changing a file in `supabase/migrations`, run `npm run setup-sql` to rebuild `setup.sql` for new projects.
