import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { supabase } from '@/lib/supabase';
import type { View } from './AppShell';

const tourSteps = [
  {
    view: 'dashboard',
    target: '[data-vow-tour="dashboard"]',
    title: 'Your dashboard',
    body: 'See your active goals, upcoming sessions and progress in one place. It helps you understand what needs attention next.',
  },
  {
    view: 'goals',
    target: '[data-vow-tour="create-goal"]',
    title: 'Start with a goal',
    body: 'Choose what you want to achieve. VOW asks about your starting point, timeframe and availability before building a plan.',
  },
  {
    view: 'goals',
    target: '[data-vow-tour="personalised-plan"]',
    fallbackTarget: '[data-vow-tour="goal-detail"]',
    title: 'Your personalised plan',
    body: 'Open a saved goal to see its plan, milestones and schedule. These sections appear once the plan is active.',
    openFirstGoal: true,
  },
  {
    view: 'goals',
    target: '[data-vow-tour="sessions-progress"]',
    skipIfMissing: true,
    title: 'Work through sessions',
    body: 'Open a planned session, follow its steps and record the work you complete.',
  },
  {
    view: 'goals',
    target: '[data-vow-tour="adapt-plan"]',
    skipIfMissing: true,
    title: 'Adapt when life changes',
    body: 'Reschedule a session or ask the Planning Assistant to adjust the remaining plan. Completed work stays recorded.',
  },
  {
    view: 'review',
    target: '[data-vow-tour="weekly-review"]',
    title: 'Learn from each week',
    body: 'Reflect on what worked, what got in the way and what should change next. Weekly reviews use goal and session activity, not private journal entries.',
  },
] as const;

type Spotlight = { top: number; left: number; width: number; height: number };

export function ProductTour({ userId, onNavigate }: { userId: string; onNavigate: (view: View) => void }) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [spotlight, setSpotlight] = useState<Spotlight | null>(null);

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

  useEffect(() => {
    if (!open) return;
    const step = tourSteps[index];
    setSpotlight(null);
    onNavigate(step.view);
    let disposed = false;
    let timer = 0;
    let attempts = 0;
    let frame = 0;
    let activeTarget: HTMLElement | null = null;

    const locateTarget = () => {
      if (disposed) return;
      // Goals may still be loading when the tour reaches this step. Re-dispatch
      // until the detail screen exists instead of losing the one-time event.
      if ('openFirstGoal' in step && step.openFirstGoal) {
        window.dispatchEvent(new CustomEvent('vow:tour-open-first-goal'));
      }
      const target = document.querySelector<HTMLElement>(step.target)
        || ('fallbackTarget' in step ? document.querySelector<HTMLElement>(step.fallbackTarget) : null);
      if (!target) {
        setSpotlight(null);
        if (attempts < 50) {
          attempts += 1;
          timer = window.setTimeout(locateTarget, 160);
        }
        return;
      }

      if (target !== activeTarget) {
        activeTarget = target;
        target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      }
      if (frame) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        frame = window.requestAnimationFrame(() => {
          if (disposed || !target.isConnected) return;
          const rect = target.getBoundingClientRect();
          setSpotlight({
            top: Math.max(6, rect.top - 7),
            left: Math.max(6, rect.left - 7),
            width: Math.min(window.innerWidth - 12, rect.width + 14),
            height: Math.min(window.innerHeight - 12, rect.height + 14),
          });
        });
      });
    };

    const observer = new MutationObserver(locateTarget);
    if (document.body) observer.observe(document.body, { childList: true, subtree: true });
    timer = window.setTimeout(locateTarget, 220);
    window.addEventListener('resize', locateTarget);
    window.addEventListener('scroll', locateTarget, true);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      if (frame) window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', locateTarget);
      window.removeEventListener('scroll', locateTarget, true);
    };
  }, [open, index, onNavigate]);

  function nextStep() {
    setIndex((current) => {
      let next = Math.min(tourSteps.length - 1, current + 1);
      while (next < tourSteps.length - 1) {
        const candidate = tourSteps[next] as { target: string; skipIfMissing?: boolean };
        if (!candidate.skipIfMissing || document.querySelector(candidate.target)) break;
        next += 1;
      }
      return next;
    });
  }

  async function finish() {
    setOpen(false);
    setSpotlight(null);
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
  const spotlightStyle: CSSProperties | undefined = spotlight ? {
    top: spotlight.top,
    left: spotlight.left,
    width: spotlight.width,
    height: spotlight.height,
    boxShadow: '0 0 0 9999px rgba(0,0,0,.66)',
  } : undefined;

  return <>
    {spotlight && <div aria-hidden="true" className="pointer-events-none fixed z-[100] rounded-sm border-2 border-white transition-[top,left,width,height] duration-200" style={spotlightStyle} />}
    <div className="fixed inset-x-0 bottom-0 z-[101] p-3 sm:p-5" role="dialog" aria-modal="true" aria-labelledby="vow-tour-title">
      <section className="mx-auto w-full max-w-xl border border-vow-border bg-vow-bg p-5 sm:p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between gap-4">
          <p className="vow-label">Your VOW guide · {index + 1} of {tourSteps.length}</p>
          <button type="button" onClick={() => void finish()} className="shrink-0 text-xs text-vow-muted underline underline-offset-4">Exit guide</button>
        </div>
        <div className="mb-5 flex gap-1" aria-hidden="true">{tourSteps.map((step, i) => <span key={step.title} className={`h-1 flex-1 rounded-full ${i <= index ? 'bg-vow-ink' : 'bg-vow-border'}`} />)}</div>
        <h2 id="vow-tour-title" className="vow-heading mb-2 text-xl text-vow-ink sm:text-2xl">{current.title}</h2>
        <p className="min-h-14 text-sm leading-relaxed text-vow-muted">{current.body}</p>
        <div className="mt-6 flex gap-3">
          {index > 0 && <button type="button" onClick={() => setIndex((value) => Math.max(0, value - 1))} className="vow-btn-ghost">Back</button>}
          {index < tourSteps.length - 1
            ? <button type="button" onClick={nextStep} className="vow-btn-primary flex-1">Next</button>
            : <button type="button" onClick={() => void finish()} className="vow-btn-primary flex-1">Finish guide</button>}
        </div>
      </section>
    </div>
  </>;
}
