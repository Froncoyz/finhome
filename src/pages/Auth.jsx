import { useState } from 'react';
import { friendly, supabase } from '../lib/supabase.js';
import { useApp } from '../lib/store.jsx';
import { Button, Field, Form, Notice, Segmented, Weave } from '../components/ui.jsx';

function Frame({ title, intro, children }) {
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center gap-6 p-5">
      <div><p className="mb-6 flex items-center gap-2.5 text-lg font-bold"><img src="/icon.svg" alt="" className="size-9 rounded-xl" />FinHome</p>
        <h1 className="text-3xl font-bold tracking-tight">{title}</h1>{intro && <p className="mt-2 text-muted">{intro}</p>}</div>
      <div className="card overflow-hidden"><Weave className="block bg-hero" /><div className="p-5">{children}</div></div>
    </main>
  );
}
function Password({ label, hint, ...props }) {
  const [show, setShow] = useState(false);
  return (
    <div className="grid grid-cols-1 gap-1.5"><Field label={label} hint={hint}><input className="field" type={show ? 'text' : 'password'} required autoCapitalize="none" autoCorrect="off" spellCheck={false} {...props} /></Field>
      <label className="flex min-h-9 w-fit items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand" checked={show} onChange={(e) => setShow(e.target.checked)} />Show password</label></div>
  );
}
const run = async (promise) => { const { data, error } = await promise; if (error) throw new Error(friendly(error)); return data; };

export function Auth() {
  const [mode, setMode] = useState('login');
  const [v, setV] = useState({ name: '', email: '', password: '' });
  const [done, setDone] = useState('');
  const bind = (key) => ({ value: v[key], onChange: (e) => setV({ ...v, [key]: e.target.value }) });
  const go = (m) => { setMode(m); setDone(''); };
  const submit = async () => {
    const email = v.email.trim();
    if (mode === 'login') await run(supabase.auth.signInWithPassword({ email, password: v.password }));
    else if (mode === 'signup') {
      const data = await run(supabase.auth.signUp({ email, password: v.password, options: { data: { display_name: v.name.trim() }, emailRedirectTo: window.location.origin } }));
      if (!data.session) setDone('Check your email and open the link to confirm your account. Then log in here.');
    } else {
      await run(supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin }));
      setDone('If this email has an account, a password reset link is on its way.');
    }
  };
  const text = { login: ['Welcome back', 'Log in'], signup: ['Create your account', 'Create account'], reset: ['Reset your password', 'Send reset link'] }[mode];
  return (
    <Frame title={text[0]} intro={mode === 'signup' ? 'You and your partner each make your own account.' : undefined}>
      {done ? <Notice tone="info">{done}</Notice> : (
        <Form key={mode} onSubmit={submit} submit={text[1]}>
          {mode === 'signup' && <Field label="Your name"><input className="field" required maxLength={60} autoComplete="name" {...bind('name')} /></Field>}
          <Field label="Email"><input className="field" type="email" required autoComplete="email" {...bind('email')} /></Field>
          {mode !== 'reset' && <Password label="Password" hint={mode === 'signup' ? 'At least 8 characters. This is only for FinHome, not your Gmail password.' : undefined} minLength={mode === 'signup' ? 8 : undefined} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} {...bind('password')} />}
        </Form>
      )}
      <div className="mt-3 flex flex-wrap justify-center gap-x-2">
        {mode !== 'login' && <Button variant="quiet" onClick={() => go('login')}>Back to log in</Button>}
        {mode === 'login' && <><Button variant="quiet" onClick={() => go('signup')}>Create account</Button><Button variant="quiet" onClick={() => go('reset')}>Forgot password?</Button></>}
      </div>
    </Frame>
  );
}

export function NewPassword() {
  const { session, setRecovery, notify } = useApp();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [others, setOthers] = useState(false);
  const save = async () => {
    if (password !== again) throw new Error('The two passwords do not match.');
    await run(supabase.auth.updateUser({ password }));
    if (others) await run(supabase.auth.signOut({ scope: 'others' }));
    window.history.replaceState(null, '', '/');
    setRecovery(false);
    notify('Password changed. Use it on all your devices.', true);
  };
  return (
    <Frame title="Choose a new password" intro={session?.user?.email}>
      <Form submit="Save new password" onSubmit={save}>
        <Password label="New password" hint="At least 8 characters." minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <Password label="New password again" minLength={8} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5 shrink-0 accent-brand" checked={others} onChange={(e) => setOthers(e.target.checked)} />Log out my other devices</label>
      </Form>
    </Frame>
  );
}

export function Onboarding() {
  const { act, profile } = useApp();
  const [mode, setMode] = useState('create');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  return (
    <Frame title={`Hi${profile ? `, ${profile.display_name}` : ''}. Set up your household`} intro="Only one of you creates it. The other joins with an invite code.">
      <div className="grid gap-5">
        <Segmented label="Household setup" value={mode} onChange={setMode} options={[['create', 'Create new'], ['join', 'I have a code']]} />
        {mode === 'create' ? (
          <Form key="c" submit="Create household" onSubmit={() => act(supabase.rpc('create_household', { p_name: name }), 'Household created')}>
            <Field label="Household name"><input className="field" required maxLength={80} placeholder="Our home" value={name} onChange={(e) => setName(e.target.value)} /></Field></Form>
        ) : (
          <Form key="j" submit="Join household" onSubmit={() => act(supabase.rpc('join_household', { p_code: code }), 'You joined the household')}>
            <Field label="Invite code" hint="Your partner can find this in Settings."><input className="field uppercase" required autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} /></Field></Form>
        )}
        <Button variant="quiet" onClick={() => supabase.auth.signOut({ scope: 'local' })}>Log out</Button>
      </div>
    </Frame>
  );
}
