import React, { useState } from 'react';
import { supabase } from './supabase.js';

// The login / sign-up screen shown when no one is signed in. Email + password via
// Supabase Auth. Sign-up sends a confirmation email (then sign in). One account
// here unlocks the Station and every tool, since they share the session.

export default function Auth() {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setErr(''); setMsg('');
    if (!email || !pw) { setErr('Enter your email and password.'); return; }
    if (mode === 'signup' && pw.length < 8) { setErr('Use at least 8 characters for your password.'); return; }
    setBusy(true);
    try {
      if (mode === 'signup') {
        const { error } = await supabase.auth.signUp({ email: email.trim(), password: pw });
        if (error) throw error;
        setMsg('Account created — check your email to confirm, then sign in.');
        setMode('login'); setPw('');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: pw });
        if (error) throw error;
        // success: onAuthStateChange flips the gate to the app
      }
    } catch (e2) {
      setErr(e2.message || String(e2));
    } finally {
      setBusy(false);
    }
  };

  const login = mode === 'login';
  return (
    <div className="sign">
      <div className="card">
        <div className="brand"><span className="logo">◆</span>Trade-Disk</div>
        <p className="c-say">{login ? 'Sign in to see your day.' : 'Create your account to get started.'}</p>
        <form onSubmit={submit}>
          <label htmlFor="email">Email</label>
          <input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com" />
          <label htmlFor="pw">Password</label>
          <input id="pw" type="password" autoComplete={login ? 'current-password' : 'new-password'} value={pw} onChange={(e) => setPw(e.target.value)} placeholder="••••••••" />
          {err && <div className="msg down" role="alert">{err}</div>}
          {msg && <div className="msg up" role="status">{msg}</div>}
          <button className="btn main" type="submit" disabled={busy}>{busy ? 'Please wait…' : login ? 'Sign in' : 'Create account'}</button>
        </form>
        <div className="turn">{login ? 'No account yet? ' : 'Already have an account? '}<button onClick={() => { setMode(login ? 'signup' : 'login'); setErr(''); setMsg(''); }}>{login ? 'Create one' : 'Sign in'}</button></div>
      </div>
    </div>
  );
}
