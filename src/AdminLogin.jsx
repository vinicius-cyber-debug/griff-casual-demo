import React, { useEffect, useRef, useState } from 'react';
import { useStore } from './store.jsx';
import './admin-login.css';

const screens = {
  login: ['Entrar no painel', 'Use o e-mail da sua conta de equipe e sua senha.'],
  first: ['Primeiro acesso', 'Informe o e-mail cadastrado pela gerência para receber o link e definir sua senha.'],
  recover: ['Recuperar senha', 'Informe seu e-mail de acesso para receber o link de recuperação.'],
  setup: ['Definir sua senha', 'Escolha a senha que você vai usar para entrar no painel.'],
  expired: ['Solicite um novo link', 'Você pode solicitar outro link usando o e-mail da sua conta.']
};

function PasswordField({ id, label, value, onChange, creating, hint, invalid }) {
  const [visible, setVisible] = useState(false);
  return <div className="ad-field griff-login-field">
    <label htmlFor={id}>{label}</label>
    <div className="griff-password-input">
      <input id={id} name={id} type={visible ? 'text' : 'password'} value={value}
        onChange={e => onChange(e.target.value)} autoComplete={creating ? 'new-password' : 'current-password'}
        minLength={creating ? 8 : undefined} required aria-invalid={invalid || undefined}
        aria-describedby={hint ? id + '-hint' : undefined}/>
      <button type="button" aria-controls={id} aria-label={(visible ? 'Ocultar ' : 'Mostrar ') + label.toLowerCase()}
        onClick={() => setVisible(!visible)}>{visible ? 'Ocultar' : 'Mostrar'}</button>
    </div>
    {hint && <small id={id + '-hint'}>{hint}</small>}
  </div>;
}

export default function AdminLogin() {
  const store = useStore();
  const [mode, setMode] = useState(() => location.hash === '#/admin/recuperar' ? 'recover' : 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [mismatch, setMismatch] = useState(false);
  const lock = useRef(false);
  const heading = useRef(null);
  const screen = store.passwordLinkError ? 'expired' : store.passwordSetup ? 'setup' : mode;
  const previousScreen = useRef(screen);
  const requesting = screen === 'first' || screen === 'recover';
  const [title, description] = screens[screen];
  useEffect(() => {
    if (previousScreen.current !== screen) {
      heading.current?.focus();
      previousScreen.current = screen;
    }
  }, [screen]);

  function switchMode(next) {
    if (next === 'login' && location.hash === '#/admin/recuperar') {
      history.replaceState(history.state, '', location.pathname + location.search + '#/admin');
    }
    setMode(next);
    setError('');
    setPassword('');
    setConfirmation('');
    setMismatch(false);
    setSent(false);
  }

  async function leaveSetup(next) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await store.cancelPasswordSetup(next);
      switchMode(next);
    } catch (cause) {
      setError(cause.message || 'Não foi possível voltar. Tente novamente.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (lock.current) return;
    setError('');
    if (screen === 'setup' && password !== confirmation) {
      setMismatch(true);
      setError('Digite a mesma senha nos dois campos.');
      event.currentTarget.elements.namedItem('confirm-password')?.focus();
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      if (requesting) {
        await store.requestPassword(email.trim());
        setSent(true);
      } else if (screen === 'setup') {
        await store.setPassword(password);
        setPassword('');
        setConfirmation('');
      } else {
        await store.signIn(email.trim(), password);
      }
    } catch (cause) {
      setError(cause.message || 'Não foi possível concluir. Tente novamente.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const feedback = error || (screen === 'expired' ? store.passwordLinkError : screen === 'login' ? store.authError : '');
  return <div className="ad-login griff-login">
    <aside className="ad-login-story griff-login-brand" aria-label="Griff Casual">
      <a className="ad-logo" href="#inicio" aria-label="Griff Casual, voltar à vitrine">
        <img src="images/griff-original.jpg" alt=""/>
        <span>GRIFF<small>CASUAL</small></span>
      </a>
    </aside>
    <main className="ad-login-main">
      <a href="#inicio" className="ad-login-back">← Voltar à vitrine</a>
      <div className="ad-login-card">
        <h1 ref={heading} tabIndex="-1">{title}</h1>
        <p>{description}</p>
        {feedback && <div className="ad-error" role="alert">{feedback}</div>}
        {screen === 'expired' ? <div className="griff-login-controls">
          <button type="button" className="ad-button primary" disabled={busy} onClick={() => leaveSetup('recover')}>Solicitar outro link</button>
          <button type="button" className="griff-login-link" disabled={busy} onClick={() => leaveSetup('login')}>Voltar para entrar</button>
        </div> : <form onSubmit={submit} aria-busy={busy}>
          {screen !== 'setup' && <div className="ad-field griff-login-field">
            <label htmlFor="staff-email">E-mail da equipe</label>
            <input id="staff-email" name="username" type="email" autoComplete="username"
              autoCapitalize="none" spellCheck="false" value={email} required
              onChange={e => {setEmail(e.target.value); setError(''); setSent(false);}}/>
          </div>}
          {screen === 'login' && <PasswordField key="login" id="password" label="Senha" value={password}
            onChange={value => {setPassword(value); setError('');}}/>}
          {screen === 'setup' && <>
            <PasswordField key="new" id="new-password" label="Nova senha" creating hint="Use pelo menos 8 caracteres."
              value={password} onChange={value => {setPassword(value); setError(''); setMismatch(false);}}/>
            <PasswordField id="confirm-password" label="Confirmação da senha" creating value={confirmation} invalid={mismatch}
              onChange={value => {setConfirmation(value); setError(''); setMismatch(false);}}/>
          </>}
          {sent && requesting && <div className="ad-login-success" role="status">
            Se houver uma conta para este e-mail, você receberá um link para definir a senha. Confira também a pasta de spam.
          </div>}
          <button className="ad-button primary" type="submit" disabled={busy}>
            {busy ? 'Aguarde…' : requesting ? (sent ? 'Reenviar link' : 'Enviar link') : screen === 'setup' ? 'Salvar senha e entrar' : 'Entrar'}
            <span aria-hidden="true">→</span>
          </button>
          <div className="griff-login-controls">
            {screen === 'login' ? <>
              <button type="button" className="griff-login-link" disabled={busy} onClick={() => switchMode('first')}>Primeiro acesso</button>
              <button type="button" className="griff-login-link" disabled={busy} onClick={() => switchMode('recover')}>Esqueci minha senha</button>
            </> : <button type="button" className="griff-login-link" disabled={busy}
              onClick={() => screen === 'setup' ? leaveSetup('login') : switchMode('login')}>Voltar para entrar</button>}
          </div>
        </form>}
        {screen === 'login' && <div className="ad-login-demo"><a href="?demo=1#/admin">Abrir demonstração com dados fictícios ↗</a></div>}
      </div>
    </main>
  </div>;
}
