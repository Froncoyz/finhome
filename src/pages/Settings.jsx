import { useState } from 'react';
import { ArrowDown, ArrowDownUp, ArrowUp, Copy, GripVertical, Plus } from 'lucide-react';
import { friendly, supabase } from '../lib/supabase.js';
import { useApp } from '../lib/store.jsx';
import { centsToText, parsePesos } from '../lib/money.js';
import { Button, Card, Field, Form, Heading, Notice, Page, Person, Segmented } from '../components/ui.jsx';

function Invite() {
  const { act, notify } = useApp();
  const [invite, setInvite] = useState(null);
  const copy = () => navigator.clipboard.writeText(invite.code).then(() => notify('Invite code copied', true), () => notify('Press and hold the code to copy it.'));
  return (
    <Card><Heading>Invite your partner</Heading>
      <p className="mb-3 text-muted">Your partner creates an account, chooses “I have a code”, then enters this. It works once, for 48 hours.</p>
      {invite ? <div className="flex items-center gap-3"><output className="num flex-1 rounded-xl bg-sunken p-3 text-center text-xl font-bold tracking-widest">{invite.code}</output><Button variant="secondary" aria-label="Copy code" onClick={copy}><Copy size={20} /></Button></div>
        : <Button onClick={() => act(supabase.rpc('create_invite').single()).then(setInvite).catch((e) => notify(e.message))}>Create invite code</Button>}
    </Card>
  );
}
function Categories() {
  const { data, act, open, notify } = useApp();
  const active = data.categories.filter((c) => !c.archived);
  const archived = data.categories.filter((c) => c.archived);
  const [order, setOrder] = useState(null); // a list of ids while arranging
  const [busy, setBusy] = useState(false);
  const [dragged, setDragged] = useState(null);
  const move = (id, to) => setOrder((old) => { const next = old.filter((x) => x !== id); next.splice(to, 0, id); return next; });
  const save = async () => {
    setBusy(true);
    try { await act(supabase.rpc('reorder_categories', { p_ids: [...order, ...archived.map((c) => c.id)] }), 'Category order saved'); setOrder(null); } catch (e) { notify(e.message); } finally { setBusy(false); }
  };
  const grid = 'grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3';
  const box = 'flex min-h-14 w-full items-center gap-2 rounded-xl border border-line px-4 text-left';
  const tag = (c) => (c.archived ? 'Archived' : c.essential ? 'Essential' : '');
  const list = order ? order.map((id) => data.categories.find((c) => c.id === id)).filter(Boolean) : [...active, ...archived];
  return (
    <Card><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Categories</h2>
      {order ? <div className="flex gap-2"><Button variant="secondary" onClick={() => setOrder(null)}>Cancel</Button><Button disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save order'}</Button></div>
        : <div className="flex gap-2"><Button variant="secondary" onClick={() => setOrder(active.map((c) => c.id))}><ArrowDownUp size={18} aria-hidden />Arrange</Button><Button onClick={() => open('category')}><Plus size={18} aria-hidden />Add</Button></div>}</div>
      {order && <p className="mb-3 text-sm text-muted">Drag a category, or use its arrows. This order is used when you add an expense.</p>}
      <ul className={grid}>{list.map((c, i) => (order ? (
        <li key={c.id} draggable onDragStart={() => setDragged(c.id)} onDragEnd={() => setDragged(null)} onDragOver={(e) => { e.preventDefault(); if (dragged && dragged !== c.id) move(dragged, i); }} className={`${box} cursor-grab !pr-1 !pl-3 ${dragged === c.id ? 'bg-sunken' : ''}`}>
          <GripVertical size={18} className="shrink-0 text-muted" aria-hidden /><span className="num w-5 text-sm text-muted">{i + 1}</span><span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
          <button type="button" aria-label={`Move ${c.name} earlier`} disabled={i === 0} onClick={() => move(c.id, i - 1)} className="grid size-11 place-items-center rounded-lg hover:bg-sunken disabled:opacity-30"><ArrowUp size={18} /></button>
          <button type="button" aria-label={`Move ${c.name} later`} disabled={i === list.length - 1} onClick={() => move(c.id, i + 1)} className="grid size-11 place-items-center rounded-lg hover:bg-sunken disabled:opacity-30"><ArrowDown size={18} /></button>
        </li>
      ) : (
        <li key={c.id}><button type="button" onClick={() => open('category', { category: c })} className={`${box} hover:bg-sunken`}><span className="min-w-0 flex-1 truncate font-medium">{c.name}</span><span className="text-sm text-muted">{tag(c)}</span></button></li>
      )))}</ul></Card>
  );
}
export default function Settings() {
  const { household, members, partner, profile, prefs, session, userId, act, open, notify } = useApp();
  const [name, setName] = useState(profile.display_name);
  const [house, setHouse] = useState(household.name);
  const [share, setShare] = useState(centsToText(household.default_slot1_bp));
  const [dark, setDark] = useState(document.documentElement.classList.contains('dark'));
  const [mail, setMail] = useState(null);
  const [link, setLink] = useState(null);
  const changePassword = async () => {
    setLink({ text: 'Sending…', busy: true });
    const { error } = await supabase.auth.resetPasswordForEmail(session.user.email, { redirectTo: window.location.origin });
    setLink(error ? { text: friendly(error), bad: true } : { text: `Link sent to ${session.user.email}. Check Spam too.` });
  };
  const theme = (v) => { document.documentElement.classList.toggle('dark', v === 'dark'); setDark(v === 'dark'); try { localStorage.setItem('theme', v); } catch { /* private browsing */ } };
  const savePrefs = (row) => act(supabase.from('notification_preferences').update(row).eq('user_id', userId), 'Reminder settings updated').catch((e) => notify(e.message));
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
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card className="flex flex-col"><Heading>Your profile</Heading><Form fill submit="Save name" onSubmit={() => act(supabase.from('profiles').update({ display_name: name.trim() }).eq('id', userId), 'Name updated')}><Field label="Name"><input className="field" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></Field><Field label="Email"><input className="field text-muted" readOnly value={session.user.email} /></Field></Form></Card>
        <Card className="flex flex-col"><Heading action={<span className="flex flex-wrap gap-3 text-sm">{members.map((m) => <Person key={m.user_id} id={m.user_id} />)}</span>}>Household</Heading>
          <Form fill submit="Save household" onSubmit={async () => { const bp = parsePesos(share); if (bp === null || bp > 10000) throw new Error('Enter a share from 0 to 100%.'); await act(supabase.from('households').update({ name: house.trim(), default_slot1_bp: bp }).eq('id', household.id), 'Household updated'); }}>
            <Field label="Household name"><input className="field" required maxLength={80} value={house} onChange={(e) => setHouse(e.target.value)} /></Field>
            <Field label={`Default split: ${members[0].name}'s share (%)`} hint={partner && parsePesos(share) !== null && parsePesos(share) <= 10000 ? `${members[1].name}'s share: ${centsToText(10000 - parsePesos(share))}%` : undefined}><input className="field" inputMode="decimal" value={share} onChange={(e) => /^\d{0,3}\.?\d{0,2}$/.test(e.target.value) && setShare(e.target.value)} /></Field>
          </Form></Card>
        <Card className="flex flex-col gap-4 [&>div:first-child]:mb-0 "><Heading>Email reminders</Heading>
          <Segmented label="Email reminders" value={prefs?.email_enabled ? 'on' : 'off'} onChange={(v) => savePrefs({ email_enabled: v === 'on' })} options={[['on', 'On'], ['off', 'Off']]} />
          <Field label="Remind me before the due date"><select className="field" value={prefs?.advance_days ?? 3} onChange={(e) => savePrefs({ advance_days: Number(e.target.value) })}>{[1, 3, 5, 7].map((d) => <option key={d} value={d}>{d} day{d > 1 ? 's' : ''} before</option>)}</select></Field>
          <p className="text-sm text-muted">You also get an email on the due date, and once after it if still unpaid. Sent at 8:00 AM.</p>
          <Button variant="secondary" className="mt-auto min-h-12 w-full" onClick={testEmail}>Send me a test email</Button>{mail && <Notice tone={mail.bad ? 'bad' : 'info'}>{mail.text}</Notice>}</Card>
        <Card className="flex flex-col gap-3 [&>div:first-child]:mb-0"><Heading>Password</Heading><p className="text-sm text-muted">We send a link to your email to confirm it is you. Open the link to choose a new password.</p>{link && <Notice tone={link.bad ? 'bad' : 'info'}>{link.text}</Notice>}<Button variant="secondary" className="mt-auto min-h-12 w-full" disabled={link?.busy} onClick={changePassword}>Change password</Button></Card>
        <Card className="flex flex-col gap-3 [&>div:first-child]:mb-0"><Heading>Appearance</Heading><p className="text-sm text-muted">This applies to this device only.</p><div className="mt-auto"><Segmented label="Theme" value={dark ? 'dark' : 'light'} onChange={theme} options={[['light', 'Light'], ['dark', 'Dark']]} /></div></Card>
        <Card className="flex flex-col gap-3 [&>div:first-child]:mb-0"><Heading>Your devices</Heading><p className="text-sm text-muted">Use the same email and password on your phone, laptop or any other device.</p><Button variant="secondary" className="mt-auto min-h-12 w-full" onClick={() => open('logOut')}>Log out</Button></Card>
      </div>
      <Categories />
    </Page>
  );
}
