import { useState } from 'react';
import { Copy, Plus } from 'lucide-react';
import { supabase } from '../lib/supabase.js';
import { useApp } from '../lib/store.jsx';
import { centsToText, parsePesos } from '../lib/money.js';
import { Button, Card, Field, Form, Heading, Notice, Page, Person, Row, Segmented } from '../components/ui.jsx';

function Invite() {
  const { act, notify } = useApp();
  const [invite, setInvite] = useState(null);
  const copy = () => navigator.clipboard.writeText(invite.code).then(() => notify('Code copied'), () => notify('Press and hold the code to copy it.'));
  return (
    <Card><Heading>Invite your partner</Heading>
      <p className="mb-3 text-muted">Your partner creates an account, chooses “I have a code”, then enters this. It works once, for 48 hours.</p>
      {invite ? <div className="flex items-center gap-3"><output className="num flex-1 rounded-xl bg-sunken p-3 text-center text-xl font-bold tracking-widest">{invite.code}</output><Button variant="secondary" aria-label="Copy code" onClick={copy}><Copy size={20} /></Button></div>
        : <Button onClick={() => act(supabase.rpc('create_invite').single()).then(setInvite).catch((e) => notify(e.message))}>Create invite code</Button>}
    </Card>
  );
}
export default function Settings() {
  const { data, household, members, partner, profile, prefs, session, userId, act, open, notify } = useApp();
  const [name, setName] = useState(profile.display_name);
  const [house, setHouse] = useState(household.name);
  const [share, setShare] = useState(centsToText(household.default_slot1_bp));
  const [dark, setDark] = useState(document.documentElement.classList.contains('dark'));
  const [mail, setMail] = useState(null);
  const theme = (v) => { document.documentElement.classList.toggle('dark', v === 'dark'); setDark(v === 'dark'); try { localStorage.setItem('theme', v); } catch { /* private browsing */ } };
  const savePrefs = (row) => act(supabase.from('notification_preferences').update(row).eq('user_id', userId), 'Saved').catch((e) => notify(e.message));
  const testEmail = async () => {
    setMail({ text: 'Sending…' });
    try {
      const { data: s } = await supabase.auth.getSession();
      const res = await fetch('/api/test-email', { method: 'POST', headers: { Authorization: `Bearer ${s.session?.access_token}` } });
      const body = await res.json();
      setMail({ text: body.message, bad: !res.ok });
    } catch { setMail({ text: 'Emails work only on your published Netlify site.', bad: true }); }
  };
  return (
    <Page title="Settings">
      {!partner && <Invite />}
      <div className="grid items-start gap-4 md:grid-cols-2">
        <Card><Heading>Your profile</Heading><Form submit="Save name" onSubmit={() => act(supabase.from('profiles').update({ display_name: name.trim() }).eq('id', userId), 'Saved')}><Field label="Name" hint={session.user.email}><input className="field" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></Field></Form></Card>
        <Card><Heading>Household</Heading>
          <Form submit="Save household" onSubmit={async () => { const bp = parsePesos(share); if (bp === null || bp > 10000) throw new Error('Enter a share from 0 to 100%.'); await act(supabase.from('households').update({ name: house.trim(), default_slot1_bp: bp }).eq('id', household.id), 'Saved'); }}>
            <Field label="Household name"><input className="field" required maxLength={80} value={house} onChange={(e) => setHouse(e.target.value)} /></Field>
            <Field label={`Default split: ${members[0].name}'s share (%)`} hint={partner && parsePesos(share) !== null && parsePesos(share) <= 10000 ? `${members[1].name}'s share: ${centsToText(10000 - parsePesos(share))}%` : undefined}><input className="field" inputMode="decimal" value={share} onChange={(e) => /^\d{0,3}\.?\d{0,2}$/.test(e.target.value) && setShare(e.target.value)} /></Field>
          </Form><p className="mt-4 flex flex-wrap gap-4 text-sm">{members.map((m) => <Person key={m.user_id} id={m.user_id} />)}</p></Card>
        <Card className="grid grid-cols-1 gap-4"><Heading>Email reminders</Heading>
          <Segmented label="Email reminders" value={prefs?.email_enabled ? 'on' : 'off'} onChange={(v) => savePrefs({ email_enabled: v === 'on' })} options={[['on', 'On'], ['off', 'Off']]} />
          <Field label="Remind me before the due date"><select className="field" value={prefs?.advance_days ?? 3} onChange={(e) => savePrefs({ advance_days: Number(e.target.value) })}>{[1, 3, 5, 7].map((d) => <option key={d} value={d}>{d} day{d > 1 ? 's' : ''} before</option>)}</select></Field>
          <p className="text-sm text-muted">You also get an email on the due date, and once after it if still unpaid. Sent at 8:00 AM.</p>
          <Button variant="secondary" onClick={testEmail}>Send me a test email</Button>{mail && <Notice tone={mail.bad ? 'bad' : 'info'}>{mail.text}</Notice>}</Card>
        <Card className="grid grid-cols-1 gap-4"><Heading>Appearance</Heading><Segmented label="Theme" value={dark ? 'dark' : 'light'} onChange={theme} options={[['light', 'Light'], ['dark', 'Dark']]} /><Button variant="secondary" onClick={() => supabase.auth.signOut({ scope: 'local' })}>Log out</Button></Card>
      </div>
      <Card><Heading action={<Button variant="quiet" className="!px-2" onClick={() => open('category')}><Plus size={18} aria-hidden />Add</Button>}>Categories</Heading>
        <ul className="grid gap-x-8 sm:grid-cols-2 xl:grid-cols-3">{[...data.categories].sort((a, b) => a.archived - b.archived).map((c) => <Row key={c.id} title={c.name} onClick={() => open('category', { category: c })} right={<span className="text-sm font-medium text-muted">{c.archived ? 'Archived' : c.essential ? 'Essential' : ''}</span>} />)}</ul></Card>
    </Page>
  );
}
