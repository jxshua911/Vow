import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import type { JournalEntry, Goal } from '@/types/database';
import { formatDateLong } from '@/lib/dates';
import { PageHeader, NewButton } from './AppShell';
import { translateUiText, useLanguage } from '@/lib/i18n';
import { Link2, Trash2, X } from '@/lib/ui-icons';

function Modal({ onClose, title, children }: { onClose: () => void; title: string; children: React.ReactNode }) {
  return <div className="fixed inset-0 bg-black/20 flex items-center justify-center p-4 z-50" role="dialog" aria-modal="true" aria-label={title}><div className="bg-vow-bg border border-vow-border p-6 max-w-xl w-full max-h-[90vh] overflow-y-auto"><div className="flex items-center justify-between mb-6"><h2 className="vow-heading text-lg text-vow-ink">{title}</h2><button type="button" onClick={onClose} className="text-vow-muted hover:text-vow-ink" aria-label="Close"><X className="w-4 h-4" /></button></div>{children}</div></div>;
}

export function JournalPage({ embedded = false }: { embedded?: boolean }) {
  const { session } = useAuth();
  const language = useLanguage();
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCompose, setShowCompose] = useState(false);
  const [editingEntry, setEditingEntry] = useState<JournalEntry | null>(null);
  const [actionError, setActionError] = useState('');
  const [savingEntry, setSavingEntry] = useState(false);
  const [deletingEntryId, setDeletingEntryId] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!session) {
      setEntries([]);
      setGoals([]);
      setLoading(false);
      return;
    }
    try {
      const [entriesRes, goalsRes] = await Promise.all([
        supabase.from('journal_entries').select('*').eq('user_id', session.user.id).order('created_at', { ascending: false }),
        supabase.from('goals').select('*').eq('user_id', session.user.id).in('status', ['active', 'locked', 'completed']).order('created_at', { ascending: false }),
      ]);
      if (entriesRes.error) throw entriesRes.error;
      if (goalsRes.error) throw goalsRes.error;
      setEntries(entriesRes.data || []);
      setGoals(goalsRes.data || []);
      setActionError('');
    } catch (error) {
      console.error('[VOW] Journal load failed:', error);
      setActionError('VOW could not load your journal. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [session]);
  useEffect(() => { void load(); }, [load]);
  async function handleDelete(id: string) {
    if (!session || deletingEntryId) return;
    if (!confirm('Delete this journal entry? This cannot be undone.')) return;
    setDeletingEntryId(id);
    setActionError('');
    try {
      const { error } = await supabase.from('journal_entries').delete().eq('id', id).eq('user_id', session.user.id);
      if (error) throw error;
      await load();
    } catch (error) {
      console.error('[VOW] Journal delete failed:', error);
      setActionError('Could not delete this journal entry. Please try again.');
    } finally {
      setDeletingEntryId(null);
    }
  }
  async function handleCreate(body: string, tag: string | null, linkedGoalId: string | null) {
    if (!session || savingEntry) return;
    setSavingEntry(true);
    setActionError('');
    try {
      const { error } = await supabase.from('journal_entries').insert({ user_id: session.user.id, body, tag, linked_goal_id: linkedGoalId });
      if (error) throw error;
      setShowCompose(false);
      await load();
    } catch (error) {
      console.error('[VOW] Journal create failed:', error);
      setActionError('Could not save your journal entry. Please try again.');
    } finally {
      setSavingEntry(false);
    }
  }
  async function handleUpdate(id: string, body: string, tag: string | null, linkedGoalId: string | null) {
    if (!session || savingEntry) return;
    setSavingEntry(true);
    setActionError('');
    try {
      const { error } = await supabase.from('journal_entries')
        .update({ body, tag, linked_goal_id: linkedGoalId })
        .eq('id', id)
        .eq('user_id', session.user.id);
      if (error) throw error;
      setEditingEntry(null);
      await load();
    } catch (error) {
      console.error('[VOW] Journal update failed:', error);
      setActionError('Could not save your journal changes. Please try again.');
    } finally {
      setSavingEntry(false);
    }
  }
  if (loading) return <div>{!embedded && <PageHeader title="Journal" />}<div className="text-vow-muted text-sm">Loading...</div></div>;
  const activeGoals = goals.filter((goal) => goal.status === 'active' || goal.status === 'locked');
  const promptGoal = activeGoals[0];
  const prompt = promptGoal
    ? translateUiText(language, 'What did you do today that moved “{goal}” forward? What got in the way, and what will you change next?')
        .replace('{goal}', promptGoal.outcome)
    : null;
  const entryCtaLabel = entries.length > 0 ? 'New Entry' : 'Create Entry';
  return <div>
    {embedded ? <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0 flex-1"><h2 className="vow-heading text-2xl text-vow-ink mb-1">Journal</h2><p className="text-xs text-vow-muted">Reflect honestly and keep the story behind your commitments.</p></div><NewButton onClick={() => setShowCompose(true)} label={entryCtaLabel} tourTarget="journal-entry" /></div> : <PageHeader title="Journal" subtitle="Reflect honestly and keep the story behind your commitments." action={<NewButton onClick={() => setShowCompose(true)} label={entryCtaLabel} tourTarget="journal-entry" />} />}
    <p className="text-xs text-vow-muted mb-8 leading-relaxed max-w-xl">Your journal entries are private and are not included in weekly reviews.</p>
    {prompt && !embedded && <section className="border border-vow-border p-5 mb-8"><div className="flex items-start gap-3"><div className="w-4 h-4 mt-0.5 shrink-0 border border-vow-ink rounded-full" aria-hidden="true" /><div className="min-w-0 flex-1"><p className="vow-label mb-2">Reflect on your active goal</p><p className="text-sm text-vow-ink leading-relaxed" data-i18n-ignore>{prompt}</p></div></div></section>}
    {!showCompose && !editingEntry && actionError && <p className="mb-5 text-sm text-vow-muted" role="alert">{actionError}</p>}
    {entries.length === 0 ? <div className="border-t border-vow-border pt-12 text-center"><p className="vow-heading text-xl text-vow-ink mb-2">No journal entries yet</p><p className="text-vow-muted text-sm">Use the <span className="text-vow-ink font-medium">{entryCtaLabel}</span> button above to write your first reflection.</p></div> : <div className="border-t border-vow-border">{entries.map((entry) => { const linkedGoal = goals.find((g) => g.id === entry.linked_goal_id); return <div key={entry.id} className="border-b border-vow-border py-6 group"><div className="flex items-start justify-between gap-3 mb-3"><div className="text-xs text-vow-muted">{formatDateLong(entry.created_at)}</div><div className="flex items-center gap-3">
<button type="button" onClick={() => setEditingEntry(entry)} className="text-xs text-vow-muted hover:text-vow-ink transition-colors">Edit</button>
<button type="button" onClick={() => void handleDelete(entry.id)} disabled={deletingEntryId === entry.id} className="text-vow-muted hover:text-vow-ink transition-colors disabled:opacity-40" aria-label="Delete entry">{deletingEntryId === entry.id ? 'Deleting…' : <Trash2 className="w-3.5 h-3.5" />}</button>
</div></div><p className="text-sm text-vow-ink whitespace-pre-wrap leading-relaxed" data-i18n-ignore>{entry.body}</p><div className="flex items-center gap-3 mt-3 flex-wrap">{entry.tag && <span className="text-xs text-vow-muted border border-vow-border px-2 py-0.5" data-i18n-ignore>{entry.tag}</span>}{linkedGoal && <span className="text-xs text-vow-ink flex items-center gap-1 border-b border-vow-border" data-i18n-ignore><Link2 className="w-3 h-3" />{linkedGoal.outcome}</span>}</div></div>; })}</div>}
    {showCompose && <ComposeModal goals={goals} titleLabel={entryCtaLabel} onCreate={handleCreate} onClose={() => { setShowCompose(false); setActionError(''); }} error={actionError} saving={savingEntry} />}
    {editingEntry && <ComposeModal goals={goals} titleLabel="Edit Journal Entry" initialEntry={editingEntry} onCreate={(body, tag, linkedGoalId) => handleUpdate(editingEntry.id, body, tag, linkedGoalId)} onClose={() => { setEditingEntry(null); setActionError(''); }} error={actionError} saving={savingEntry} />}
  </div>;
}

function ComposeModal({ goals, titleLabel, onCreate, onClose, initialEntry, error, saving }: { goals: Goal[]; titleLabel: string; onCreate: (body: string, tag: string | null, linkedGoalId: string | null) => Promise<void>; onClose: () => void; initialEntry?: JournalEntry; error?: string; saving?: boolean }) {
  const language = useLanguage();
  const [body, setBody] = useState(initialEntry?.body || '');
  const [tag, setTag] = useState(initialEntry?.tag || '');
  const [linkedGoalId, setLinkedGoalId] = useState<string | null>(initialEntry?.linked_goal_id || null); const selectedGoal = goals.find((goal) => goal.id === linkedGoalId);
  function handleSubmit(e: React.FormEvent) { e.preventDefault(); if (!body.trim() || saving) return; void onCreate(body.trim(), tag.trim() || null, linkedGoalId); }
  return <Modal onClose={onClose} title={titleLabel}><form onSubmit={handleSubmit} className="space-y-5"><div><label className="vow-label block mb-2">Entry</label><textarea value={body} onChange={(e) => setBody(e.target.value)} rows={6} required autoFocus className="vow-input resize-none" placeholder={selectedGoal ? translateUiText(language, 'Reflect on “{goal}”…').replace('{goal}', selectedGoal.outcome) : 'Write freely...'} /></div><div><label className="vow-label block mb-2">Link to goal</label><select value={linkedGoalId || ''} onChange={(e) => setLinkedGoalId(e.target.value || null)} className="vow-input"><option value="">No goal — private reflection</option>{goals.map((g) => <option key={g.id} value={g.id} data-i18n-ignore>{g.outcome}</option>)}</select></div><div><label className="vow-label block mb-2">Tag (optional)</label><input value={tag} onChange={(e) => setTag(e.target.value)} className="vow-input" placeholder="e.g. reflection" /></div>{error && <p className="text-sm text-vow-muted" role="alert">{error}</p>}<div className="flex gap-3 pt-2"><button type="button" onClick={onClose} disabled={saving} className="vow-btn-ghost">Cancel</button><button type="submit" disabled={!body.trim() || saving} className="vow-btn-primary flex-1">{saving ? 'Saving…' : initialEntry ? "Save changes" : "Save reflection"}</button></div></form></Modal>;
}
