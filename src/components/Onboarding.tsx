import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { ArrowRight, ArrowLeft } from '@/lib/ui-icons';
import { GoalPlanner } from './GoalPlanner';
import { getTimeZoneLabel, getUserTimeZone } from '@/lib/dates';
import type { UserSettings } from '@/types/database';
import { BrandLogo } from './BrandLogo';
import { userFacingError } from '@/lib/userFacingError';
import { useAuth } from '@/lib/auth';
import { getLanguageDirection, SUPPORTED_VOW_LANGUAGES, type SupportedLanguage } from '@/lib/i18n';
import { setNotificationPreferences } from '@/lib/notifications';

interface OnboardingProps { userId: string; initialLanguage: SupportedLanguage; onLanguagePreview: (language: string) => void; onComplete: () => void; }

const supportedLanguages = SUPPORTED_VOW_LANGUAGES;
const interests = ['Sport & fitness', 'Learning & education', 'Technology', 'Creative arts', 'Business', 'Travel & outdoors', 'Music', 'Personal growth'];
const suggestedGoals = ['Build a consistent exercise routine', 'Improve at football', 'Learn a new language', 'Pass an important exam', 'Build my first website', 'Read more consistently'];

export function Onboarding({ userId, initialLanguage, onLanguagePreview, onComplete }: OnboardingProps) {
  const { updateDisplayName } = useAuth();
  const [step, setStep] = useState(0);
  const [language, setLanguage] = useState<SupportedLanguage>(initialLanguage);
  const [name, setName] = useState('');
  const [selectedInterests, setSelectedInterests] = useState<string[]>([]);
  const [rawGoal, setRawGoal] = useState('');
  const [timezone] = useState(getUserTimeZone());
  
  const [quietHoursEnabled, setQuietHoursEnabled] = useState(false);
  const [quietHoursStart, setQuietHoursStart] = useState('22:00');
  const [quietHoursEnd, setQuietHoursEnd] = useState('07:00');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPlanner, setShowPlanner] = useState(false);
  const [firstGoalCreated, setFirstGoalCreated] = useState(false);

  const stepLabels = ['Welcome', 'Your name', 'Your interests', 'Your goal', 'Your rhythm'];

  function toggleInterest(value: string) {
    setSelectedInterests((current) => current.includes(value)
      ? current.filter((item) => item !== value)
      : [...current, value]);
  }

  async function handleComplete() {
    if (!rawGoal.trim()) {
      setError('Choose a suggested goal or write your own before continuing.');
      setStep(3);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const cleanName = name.trim().slice(0, 80);
      if (cleanName) {
        const { error: nameError } = await updateDisplayName(cleanName);
        if (nameError) throw nameError;
      }

      const settings: Partial<UserSettings> = {
        user_id: userId,
        display_name: cleanName || null,
        timezone,
        preferred_session_times: null,
        preferred_language: language,
        coaching_tone: 'honest_encouraging',
        onboarding_complete: false,
      };
      const { error: settingsError } = await supabase.from('user_settings').upsert(settings);
      if (settingsError) throw settingsError;
      await setNotificationPreferences({ quietHoursEnabled, quietHoursStart, quietHoursEnd });

      // Interests are optional profile context, not authorization data.
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (authData.user) {
        const { error: metadataError } = await supabase.auth.updateUser({
          data: { ...authData.user.user_metadata, vow_interests: selectedInterests },
        });
        if (metadataError) throw metadataError;
      }

      try { localStorage.setItem('vow:language', language); } catch { /* The saved profile remains the source of truth. */ }
      setShowPlanner(true);
    } catch (err) {
      setError(userFacingError(err, 'We could not save your onboarding details. Please try again.'));
    } finally {
      setSaving(false);
    }
  }

  async function finishSetupLater() {
    setSaving(true);
    setError(null);
    try {
      const { data, error: completionError } = await supabase
        .from('user_settings')
        .update({ onboarding_complete: true, preferred_language: language, timezone })
        .eq('user_id', userId)
        .select('user_id')
        .maybeSingle();
      if (completionError) throw completionError;
      if (!data) throw new Error('Your setup details could not be found. Please save them again.');
      try { localStorage.setItem('vow:language', language); } catch { /* The saved profile remains the source of truth. */ }
      onComplete();
    } catch (err) {
      setError(userFacingError(err, 'VOW could not finish setting up your account. Please try again.'));
    } finally {
      setSaving(false);
    }
  }

  async function signOutFromOnboarding() {
    try {
      const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
      if (signOutError) throw signOutError;
    } catch (err) {
      setError(userFacingError(err, 'VOW could not sign you out. Please try again.'));
    }
  }

  async function finishAfterFirstGoal() {
    setFirstGoalCreated(true);
    const { error: completionError } = await supabase
      .from('user_settings')
      .update({ onboarding_complete: true })
      .eq('user_id', userId);
    if (completionError) {
      setShowPlanner(false);
      setStep(4);
      setError('Your first goal was created, but VOW could not finish setting up your account. Select “Finish setup” to retry.');
      return;
    }
    onComplete();
  }

  const direction = getLanguageDirection(language);

  return <>
    <div aria-hidden={showPlanner} dir={direction} className={`min-h-screen bg-vow-bg flex flex-col items-center justify-center px-6 py-10 transition-opacity ${showPlanner ? 'opacity-40' : ''}`}>
      <div className="w-full max-w-xl">
        <div className="flex justify-end mb-3"><button type="button" onClick={() => void signOutFromOnboarding()} className="text-xs text-vow-muted underline underline-offset-4">Sign out</button></div>
        <div className="text-center mb-10">
          <BrandLogo className="mx-auto w-28 h-auto mb-5" />
          <p className="vow-label">Make your VOW. Keep your VOW.</p>
        </div>

        <div className="flex items-center justify-center gap-2 mb-8" aria-label={`Step ${step + 1} of 5`}>
          {stepLabels.map((label, index) => <div key={label} className={`h-1 rounded-full transition-all ${index === step ? 'w-10 bg-vow-ink' : index < step ? 'w-7 bg-vow-ink' : 'w-7 bg-vow-border'}`} />)}
        </div>
        <p className="vow-label mb-3">Step {step + 1} of 5 · {stepLabels[step]}</p>

        {step === 0 && <section>
          <h1 className="vow-heading text-3xl text-vow-ink mb-3">A good goal deserves a good plan.</h1>
          <p className="text-sm text-vow-muted leading-relaxed mb-7">VOW helps turn what you want to achieve into a personalised, step-by-step plan — so you know what to do, how to do it, and what comes next.</p>
          <label className="vow-label block mb-2" htmlFor="vow-language">Choose your language</label>
          <select id="vow-language" value={language} onChange={(event) => { setLanguage(event.target.value as SupportedLanguage); onLanguagePreview(event.target.value); }} className="vow-input mb-2">
            {supportedLanguages.map((item) => <option key={item.code} value={item.code}>{item.nativeName}</option>)}
          </select>
          <p className="text-xs text-vow-muted mb-7">Choose the language you would like to use throughout VOW.</p>
          <button type="button" onClick={() => setStep(1)} className="vow-btn-primary w-full">Let's begin <ArrowRight className="w-4 h-4" /></button>
        </section>}

        {step === 1 && <section>
          <h1 className="vow-heading text-2xl text-vow-ink mb-3">What should we call you?</h1>
          <p className="text-sm text-vow-muted mb-6">Your name helps VOW make your experience feel personal. You can change it later.</p>
          <label className="vow-label block mb-2" htmlFor="vow-onboarding-name">Your name <span className="normal-case tracking-normal text-vow-muted">(optional)</span></label>
          <input id="vow-onboarding-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} autoComplete="given-name" className="vow-input mb-7" placeholder="Your name" />
          <div className="flex gap-3"><button type="button" onClick={() => setStep(0)} className="vow-btn-ghost"><ArrowLeft className="w-4 h-4" />Back</button><button type="button" onClick={() => setStep(2)} className="vow-btn-primary flex-1">Continue <ArrowRight className="w-4 h-4" /></button></div>
        </section>}

        {step === 2 && <section>
          <h1 className="vow-heading text-2xl text-vow-ink mb-3">What are you interested in?</h1>
          <p className="text-sm text-vow-muted mb-6">Choose anything that matters to you. This is optional context to help VOW understand your interests — not a box you have to fit into.</p>
          <div className="grid grid-cols-2 gap-2 mb-7">{interests.map((item) => <button key={item} type="button" aria-pressed={selectedInterests.includes(item)} onClick={() => toggleInterest(item)} className={`border px-3 py-3 text-sm text-start transition-colors ${selectedInterests.includes(item) ? 'border-vow-ink text-vow-ink bg-vow-surface' : 'border-vow-border text-vow-muted'}`}>{item}</button>)}</div>
          <div className="flex gap-3"><button type="button" onClick={() => setStep(1)} className="vow-btn-ghost"><ArrowLeft className="w-4 h-4" />Back</button><button type="button" onClick={() => setStep(3)} className="vow-btn-primary flex-1">Continue <ArrowRight className="w-4 h-4" /></button></div>
          <button type="button" onClick={() => setStep(3)} className="w-full text-xs text-vow-muted mt-4 underline underline-offset-4">Skip for now</button>
        </section>}

        {step === 3 && <section>
          <h1 className="vow-heading text-2xl text-vow-ink mb-3">What would you like to work towards?</h1>
          <p className="text-sm text-vow-muted leading-relaxed mb-6">Choose a starting point or write your own. You don't need to have the whole plan figured out — that's what VOW helps with.</p>
          <label className="vow-label block mb-2" htmlFor="vow-first-goal">Your goal</label>
          <textarea id="vow-first-goal" value={rawGoal} onChange={(event) => setRawGoal(event.target.value)} rows={3} className="vow-input resize-none mb-4" placeholder="Describe what you want to achieve..." />
          <p className="text-xs text-vow-muted mb-2">Some ideas</p>
          <div className="flex flex-wrap gap-2 mb-7">{suggestedGoals.map((goal) => <button key={goal} type="button" onClick={() => setRawGoal(goal)} className="text-xs px-3 py-2 border border-vow-border text-vow-muted hover:text-vow-ink hover:border-vow-ink">{goal}</button>)}</div>
          <div className="flex gap-3"><button type="button" onClick={() => setStep(2)} className="vow-btn-ghost"><ArrowLeft className="w-4 h-4" />Back</button><button type="button" onClick={() => setStep(4)} disabled={!rawGoal.trim()} className="vow-btn-primary flex-1">Continue <ArrowRight className="w-4 h-4" /></button></div>
        </section>}

        {step === 4 && <section>
          <h1 className="vow-heading text-2xl text-vow-ink mb-3">Build a rhythm that works.</h1>
          <p className="text-sm text-vow-muted leading-relaxed mb-7">VOW uses your device timezone for scheduling. You can change your check-in rhythm later — consistency should support you, not nag you.</p>
          <div className="mb-6"><label className="vow-label block mb-2">Your timezone</label><div className="vow-input flex items-center min-h-11 text-sm">{getTimeZoneLabel(timezone)}</div><p className="text-xs text-vow-muted mt-2">Detected from your device.</p></div>
          <div className="mb-6"><p className="text-xs text-vow-muted">You can manage session reminders in Profile after setup.</p></div>
          <div className="border border-vow-border p-4 mb-7"><label className="flex items-center justify-between gap-4 text-sm text-vow-ink"><span><span className="block font-medium">Quiet hours</span><span className="block text-xs text-vow-muted mt-1">Pause session reminders during the hours you choose.</span></span><input type="checkbox" checked={quietHoursEnabled} onChange={(event) => setQuietHoursEnabled(event.target.checked)} aria-label="Enable quiet hours" /></label>{quietHoursEnabled && <div className="grid grid-cols-2 gap-3 mt-4"><label className="text-xs text-vow-muted">Start<input type="time" value={quietHoursStart} onChange={(event) => setQuietHoursStart(event.target.value)} className="vow-input mt-1" /></label><label className="text-xs text-vow-muted">End<input type="time" value={quietHoursEnd} onChange={(event) => setQuietHoursEnd(event.target.value)} className="vow-input mt-1" /></label></div>}</div>
          {error && <p role="alert" className="text-sm text-vow-ink mb-4 border-l-2 border-vow-ink pl-3">{error}</p>}
          <div className="flex gap-3"><button type="button" onClick={() => setStep(3)} className="vow-btn-ghost"><ArrowLeft className="w-4 h-4" />Back</button><button type="button" onClick={() => firstGoalCreated ? void finishAfterFirstGoal() : void handleComplete()} disabled={saving} className="vow-btn-primary flex-1">{saving ? 'Saving your details…' : firstGoalCreated ? 'Finish setup' : 'Create my first plan'} <ArrowRight className="w-4 h-4" /></button></div>
          {!firstGoalCreated && <button type="button" onClick={() => void finishSetupLater()} disabled={saving} className="w-full mt-4 text-xs text-vow-muted underline underline-offset-4 disabled:opacity-50">Create my first plan later</button>}
        </section>}
      </div>
    </div>
    {showPlanner && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-2 sm:p-4" role="dialog" aria-modal="true" aria-label="Plan your first goal">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto border border-vow-border bg-vow-bg p-4 shadow-xl sm:p-6">
        <div className="flex items-center justify-between gap-3 mb-4"><button type="button" onClick={() => setShowPlanner(false)} className="text-xs text-vow-muted underline underline-offset-4">Back to setup</button><button type="button" onClick={() => void signOutFromOnboarding()} className="text-xs text-vow-muted underline underline-offset-4">Sign out</button></div>
        <GoalPlanner
        userId={userId}
        initialGoal={rawGoal}
        initialWhy=""
        onCreated={() => void finishAfterFirstGoal()}
        onCancel={() => setShowPlanner(false)}
      />
      </div>
    </div>}
  </>;
}
