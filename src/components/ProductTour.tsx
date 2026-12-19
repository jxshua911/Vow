import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

const tourSteps = [
  { title: 'Welcome to VOW', body: 'VOW turns what you want to achieve into a personalised plan. You choose the goal; VOW helps you work out the steps.' },
  { title: 'Your dashboard', body: 'Start here to see your active goals, this week’s sessions, completed work and what is coming up next.' },
  { title: 'Your goals', body: 'Each goal has a clear outcome and a plan built around your starting point, timeframe and available commitment.' },
  { title: 'Milestones', body: 'Milestones break a bigger outcome into meaningful stages, so progress is easier to understand.' },
  { title: 'Scheduled tasks and action steps', body: 'Your plan becomes practical work: sessions, tasks and smaller actions you can complete one at a time.' },
  { title: 'Proof of Progress', body: 'Record activities and reflections against a goal or milestone. These are your own records — VOW does not independently verify them.' },
  { title: 'Weekly reviews', body: 'Review what worked, what got in the way and what should change. Adjust the plan to fit real life rather than treating a missed day as failure.' },
  { title: 'Calendar and profile', body: 'Use Calendar to see your commitments. Profile is where you manage your account, language, reminders and preferences. You can replay this guide at any time.' },
];

export function ProductTour({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const key = `vow:tutorial-complete:${userId}`;
    void supabase.auth.getUser().then(({ data }) => {
      if (cancelled) return;
      const metadata = data.user?.user_metadata as Record<string, unknown> | undefined;
      if (localStorage.getItem(key) !== 'true' && metadata?.vow_tutorial_completed !== true) {
        setOpen(true);
      }
    }).catch(() => {
      if (!cancelled && localStorage.getItem(key) !== 'true') setOpen(true);
    });
    const replay = () => { setIndex(0); setOpen(true); };
    window.addEventListener('vow:replay-tour', replay);
    return () => { cancelled = true; window.removeEventListener('vow:replay-tour', replay); };
  }, [userId]);

  async function finish() {
    setOpen(false);
    try { localStorage.setItem(`vow:tutorial-complete:${userId}`, 'true'); } catch { /* best effort */ }
    const { data } = await supabase.auth.getUser();
    if (data.user) {
      const { error } = await supabase.auth.updateUser({
        data: { ...data.user.user_metadata, vow_tutorial_completed: true },
      });
      if (error) console.warn('[VOW] Tutorial completion could not be synced across devices:', error.message);
    }
  }

  if (!open) return null;
  const current = tourSteps[index];

  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="vow-tour-title">
    <section className="w-full max-w-lg border border-vow-border bg-vow-bg p-6 shadow-2xl">
      <div className="flex items-center justify-between gap-4 mb-6">
        <p className="vow-label">Your VOW guide · {index + 1} of {tourSteps.length}</p>
        <button type="button" onClick={() => void finish()} className="text-xs text-vow-muted underline underline-offset-4">Skip guide</button>
      </div>
      <div className="flex gap-1 mb-7" aria-hidden="true">{tourSteps.map((step, i) => <span key={step.title} className={`h-1 flex-1 rounded-full ${i <= index ? 'bg-vow-ink' : 'bg-vow-border'}`} />)}</div>
      <h2 id="vow-tour-title" className="vow-heading text-2xl text-vow-ink mb-3">{current.title}</h2>
      <p className="text-sm leading-relaxed text-vow-muted min-h-20">{current.body}</p>
      <div className="flex gap-3 mt-8">
        {index > 0 && <button type="button" onClick={() => setIndex((value) => Math.max(0, value - 1))} className="vow-btn-ghost">Back</button>}
        {index < tourSteps.length - 1
          ? <button type="button" onClick={() => setIndex((value) => Math.min(tourSteps.length - 1, value + 1))} className="vow-btn-primary flex-1">Next</button>
          : <button type="button" onClick={() => void finish()} className="vow-btn-primary flex-1">Start using VOW</button>}
      </div>
    </section>
  </div>;
}
