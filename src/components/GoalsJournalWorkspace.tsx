import type { ReactNode } from 'react';
import { GoalsPage } from './Goals';
import { JournalPage } from './Journal';

export function GoalsJournalWorkspace({ children }: { children?: ReactNode }) {
  return (
    <div className="space-y-16">
      <GoalsPage />
      {children}
      <section className="border-t border-vow-border pt-10">
        <JournalPage embedded />
      </section>
    </div>
  );
}
