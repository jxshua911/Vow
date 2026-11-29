import { useEffect, useRef, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { ArrowLeft } from '@/lib/ui-icons';
import { supportSubmissionOutcome } from '@/lib/supportSubmission';

type Props = { onBack: () => void; onLegal: () => void };
type Status = 'idle' | 'sending' | 'success' | 'saved' | 'error';

export function SupportPage({ onBack, onLegal }: Props) {
  const { session, displayName } = useAuth();
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [reason, setReason] = useState('Bug or technical issue'); const [message, setMessage] = useState(''); const [status, setStatus] = useState<Status>('idle'); const [notice, setNotice] = useState(''); const requestIdRef = useRef<string | null>(null);
  useEffect(() => { if (session?.user.email) setEmail((current) => current || session.user.email || ''); if (displayName && displayName !== 'there') setName((current) => current || displayName); }, [session?.user.email, displayName]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (status === 'sending') return;
    const text = message.trim(); if (!text) { setNotice('Please enter a message before submitting.'); setStatus('error'); return; }
    setStatus('sending');
    setNotice('');
    const requestId = requestIdRef.current ?? crypto.randomUUID();
    requestIdRef.current = requestId;
    try {
      const { data, error } = await supabase.functions.invoke('vow-support', { body: { request_id: requestId, name: name.trim(), email: email.trim(), issue: reason, message: text } });
      let result: unknown = data;
      let httpStatus: number | undefined;
      if (error) {
        const context = (error as { context?: unknown }).context;
        if (context instanceof Response) {
          httpStatus = context.status;
          result = await context.clone().json().catch(() => null);
        }
      }
      const outcome = supportSubmissionOutcome(result, httpStatus);
      setNotice(outcome.message);
      setStatus(outcome.status);
      if (outcome.clearForm) { requestIdRef.current = null; setMessage(''); }
    } catch {
      const outcome = supportSubmissionOutcome(null);
      setNotice(outcome.message);
      setStatus(outcome.status);
    }
  }
  return <div className="min-h-screen bg-vow-bg"><header className="border-b border-vow-border bg-vow-bg" style={{ paddingTop: 'env(safe-area-inset-top)' }}><div className="mx-auto flex h-14 max-w-3xl items-center gap-4 px-4 sm:px-8"><button type="button" onClick={onBack} className="flex h-11 shrink-0 items-center gap-2 border border-vow-border px-3 text-sm text-vow-muted transition-colors hover:border-vow-ink hover:text-vow-ink" aria-label="Back to profile"><ArrowLeft className="h-4 w-4" /> Back</button><span className="text-sm font-medium text-vow-ink">Support</span></div></header><main className="mx-auto max-w-3xl px-4 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:px-8"><h1 className="vow-heading text-xl text-vow-ink mb-1">How can we help?</h1><p className="text-xs text-vow-muted mb-4">Report an issue, ask a question, or send feedback.</p><section className="border border-vow-border p-4">{(status === 'success' || status === 'saved') && <div role="status" className="mb-4 border-l-2 border-vow-ink bg-vow-surface/60 px-3 py-2 text-xs leading-5">{notice}</div>}{status === 'error' && <div role="alert" className="mb-4 border-l-2 border-vow-ink bg-vow-surface/60 px-3 py-2 text-xs leading-5">{notice}</div>}<form onSubmit={submit} className="space-y-3"><label className="block"><span className="vow-label">Name</span><input required name="name" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} className="vow-input mt-2" placeholder="Your name" /></label><label className="block"><span className="vow-label">Email</span><input required type="email" name="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} className="vow-input mt-2" placeholder="you@example.com" /></label><label className="block"><span className="vow-label">Issue type</span><select value={reason} onChange={(event) => setReason(event.target.value)} name="reason" className="vow-input mt-2"><option>Bug or technical issue</option><option>Account / login</option><option>Subscription / Premium</option><option>Privacy request</option><option>Account deletion</option><option>Feedback</option><option>Other</option></select></label><label className="block"><span className="vow-label">Message</span><textarea required minLength={1} name="message" value={message} onChange={(event) => setMessage(event.target.value)} rows={3} className="vow-input mt-1 resize-y leading-5" placeholder="Tell us what happened and what you need help with." /></label><button type="submit" disabled={status === 'sending'} className="vow-btn-primary disabled:opacity-50">{status === 'sending' ? 'Sending…' : 'Send support request'}</button></form></section><button type="button" onClick={onLegal} className="mt-3 w-full border border-vow-border p-3 text-left text-sm text-vow-muted transition-colors hover:border-vow-ink hover:text-vow-ink"><span className="block font-medium text-vow-ink">Terms, Privacy &amp; Copyright</span><span className="mt-1 block text-xs">Open the EULA, privacy policy, and copyright information.</span></button></main></div>;
}
