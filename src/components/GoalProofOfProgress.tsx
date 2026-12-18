import { useCallback, useEffect, useState } from 'react';
import type { GoalEvidence, Milestone } from '@/types/database';
import { formatDateLong } from '@/lib/dates';
import { deleteGoalEvidence, getGoalEvidence, recordGoalEvidence, updateGoalEvidence } from '@/lib/goalVerification';

type EntryKind = 'activity' | 'reflection';
type Draft = { kind: EntryKind; title: string; details: string; milestoneId: string; observedAt: string };
const emptyDraft = (): Draft => ({ kind: 'activity', title: '', details: '', milestoneId: '', observedAt: localDateTimeValue(new Date().toISOString()) });

function localDateTimeValue(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function entryText(entry: GoalEvidence, key: 'title' | 'details') {
  const value = entry.evidence?.[key];
  return typeof value === 'string' ? value : '';
}

export function GoalProofOfProgress({ goalId, milestones, readOnly = false }: { goalId: string; milestones: Milestone[]; readOnly?: boolean }) {
  const [entries, setEntries] = useState<GoalEvidence[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const rows = await getGoalEvidence(goalId);
      setEntries(rows);
      setError('');
    } catch (loadError) {
      console.error('[VOW] Could not load proof of progress:', loadError);
      setError('Your progress history could not be loaded. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [goalId]);

  useEffect(() => {
    if (readOnly) {
      setLoading(false);
      return;
    }
    void load();
    const refresh = () => { void load(); };
    window.addEventListener('vow:refresh', refresh);
    return () => window.removeEventListener('vow:refresh', refresh);
  }, [load, readOnly]);

  function startNewEntry() {
    setEditingId(null);
    setDraft(emptyDraft());
    setError('');
    setShowForm(true);
  }

  function startEdit(entry: GoalEvidence) {
    setEditingId(entry.id);
    setDraft({
      kind: entry.evidence_type === 'reflection' ? 'reflection' : 'activity',
      title: entryText(entry, 'title'),
      details: entryText(entry, 'details'),
      milestoneId: entry.milestone_id || '',
      observedAt: localDateTimeValue(entry.observed_at),
    });
    setError('');
    setShowForm(true);
  }

  function closeForm() {
    if (saving) return;
    setShowForm(false);
    setEditingId(null);
    setDraft(emptyDraft());
    setError('');
  }

  async function saveEntry(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || readOnly) return;
    setSaving(true);
    setError('');
    try {
      if (editingId) {
        await updateGoalEvidence({
          id: editingId,
          goalId,
          milestoneId: draft.milestoneId || null,
          evidenceType: draft.kind,
          title: draft.title,
          details: draft.details,
          observedAt: draft.observedAt,
        });
      } else {
        await recordGoalEvidence({
          goalId,
          milestoneId: draft.milestoneId || null,
          evidenceType: draft.kind,
          title: draft.title,
          details: draft.details,
          observedAt: draft.observedAt,
        });
      }
      setShowForm(false);
      setEditingId(null);
      setDraft(emptyDraft());
      await load();
      window.dispatchEvent(new Event('vow:refresh'));
    } catch (saveError) {
      console.error('[VOW] Could not save proof of progress:', saveError);
      setError(saveError instanceof Error ? saveError.message : 'Your progress entry could not be saved. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function removeEntry(entry: GoalEvidence) {
    if (readOnly || deletingId) return;
    if (!window.confirm('Delete this progress record? This cannot be undone.')) return;
    setDeletingId(entry.id);
    setError('');
    try {
      await deleteGoalEvidence(entry.id, goalId);
      setEntries(current => current.filter(item => item.id !== entry.id));
      window.dispatchEvent(new Event('vow:refresh'));
    } catch (deleteError) {
      console.error('[VOW] Could not delete proof of progress:', deleteError);
      setError('This progress record could not be deleted. Please try again.');
    } finally {
      setDeletingId(null);
    }
  }

  return <section className="mb-10 border-t border-vow-border pt-8">
    <div className="flex flex-wrap items-start justify-between gap-4 mb-3">
      <div>
        <p className="vow-label mb-2">Proof of Progress</p>
        <h2 className="vow-heading text-xl text-vow-ink">Keep a record of the work.</h2>
      </div>
      {!readOnly && <button type="button" onClick={startNewEntry} className="vow-btn-primary text-xs">Record progress</button>}
    </div>
    <p className="text-sm text-vow-muted leading-relaxed max-w-2xl mb-5">Log an activity, a result, or a reflection and connect it to a milestone. These records are private and self-reported — VOW does not independently verify them.</p>

    {error && !showForm && <p role="alert" className="text-sm text-red-600 mb-4">{error}</p>}
    {showForm && <form onSubmit={saveEntry} className="border border-vow-border p-4 sm:p-5 mb-6 space-y-4">
      <div className="flex items-center justify-between gap-3"><h3 className="vow-heading text-lg text-vow-ink">{editingId ? 'Edit progress record' : 'New progress record'}</h3><button type="button" onClick={closeForm} disabled={saving} className="vow-btn-ghost text-xs">Cancel</button></div>
      <div><label htmlFor="progress-kind" className="vow-label block mb-2">Record type</label><select id="progress-kind" value={draft.kind} onChange={event => setDraft(current => ({ ...current, kind: event.target.value as EntryKind }))} className="vow-input"><option value="activity">Activity — something I did</option><option value="reflection">Reflection — something I learned</option></select></div>
      <div><label htmlFor="progress-title" className="vow-label block mb-2">Title</label><input id="progress-title" value={draft.title} onChange={event => setDraft(current => ({ ...current, title: event.target.value }))} maxLength={120} required className="vow-input" placeholder={draft.kind === 'activity' ? 'e.g. Completed a 30-minute practice session' : 'e.g. I found a better way to approach this'} /></div>
      <div><label htmlFor="progress-details" className="vow-label block mb-2">What happened?</label><textarea id="progress-details" value={draft.details} onChange={event => setDraft(current => ({ ...current, details: event.target.value }))} maxLength={2000} rows={4} required className="vow-input resize-y" placeholder={draft.kind === 'activity' ? 'What did you work on? What can you point to as a result?' : 'What did you learn? What will you carry into the next step?'} /><p className="text-[11px] text-vow-muted mt-1">{draft.details.length}/2000 characters</p></div>
      {milestones.length > 0 && <div><label htmlFor="progress-milestone" className="vow-label block mb-2">Link to a milestone <span className="normal-case tracking-normal">(optional)</span></label><select id="progress-milestone" value={draft.milestoneId} onChange={event => setDraft(current => ({ ...current, milestoneId: event.target.value }))} className="vow-input"><option value="">No milestone selected</option>{milestones.map(milestone => <option key={milestone.id} value={milestone.id}>{milestone.title}</option>)}</select></div>}
      <div><label htmlFor="progress-date" className="vow-label block mb-2">When did it happen?</label><input id="progress-date" type="datetime-local" value={draft.observedAt} max={localDateTimeValue(new Date(Date.now() + 5 * 60_000).toISOString())} onChange={event => setDraft(current => ({ ...current, observedAt: event.target.value }))} required className="vow-input" /></div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex flex-wrap gap-2"><button type="submit" disabled={saving || readOnly} className="vow-btn-primary">{saving ? 'Saving…' : editingId ? 'Save changes' : 'Save progress'}</button><button type="button" onClick={closeForm} disabled={saving} className="vow-btn-ghost">Cancel</button></div>
    </form>}

    {loading ? <p className="text-sm text-vow-muted">Loading progress history…</p> : entries.length === 0 ? <div className="border border-vow-border p-6 text-center"><p className="text-sm text-vow-ink mb-1">{readOnly ? 'Reconnect to view your saved progress.' : 'Nothing recorded yet.'}</p><p className="text-xs text-vow-muted">{readOnly ? 'Your progress history is available when you are back online.' : 'Your progress is more than a percentage. Start recording the work behind it.'}</p></div> : <div className="border-t border-vow-border">{entries.map(entry => {
      const milestone = milestones.find(item => item.id === entry.milestone_id);
      const kind = entry.evidence_type === 'reflection' ? 'Reflection' : 'Activity';
      return <article key={entry.id} className="border-b border-vow-border py-5">
        <div className="flex items-start justify-between gap-3 mb-2"><div className="min-w-0"><p className="text-[11px] uppercase tracking-wider text-vow-muted">{kind} · {formatDateLong(entry.observed_at)}</p><h3 className="text-sm font-medium text-vow-ink mt-1 break-words">{entryText(entry, 'title')}</h3></div>{!readOnly && <div className="flex shrink-0 items-center gap-3"><button type="button" onClick={() => startEdit(entry)} className="text-xs text-vow-muted hover:text-vow-ink">Edit</button><button type="button" onClick={() => void removeEntry(entry)} disabled={deletingId === entry.id} className="text-xs text-vow-muted hover:text-vow-ink disabled:opacity-40">{deletingId === entry.id ? 'Deleting…' : 'Delete'}</button></div>}</div>
        <p className="text-sm text-vow-muted leading-relaxed whitespace-pre-wrap break-words">{entryText(entry, 'details')}</p>
        {milestone && <p className="text-xs text-vow-muted mt-3 border-l border-vow-border pl-3">Milestone: {milestone.title}</p>}
      </article>;
    })}</div>}
  </section>;
}
