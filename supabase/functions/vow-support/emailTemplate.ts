export type SupportEmailInput = {
  name: string;
  email: string;
  issue: string;
  message: string;
  submissionId: string;
  receivedAt: string;
};

function escapeHtml(value: string): string {
  const entities: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;',
  };
  return value.replace(/[&<>\'"]/g, (character) => entities[character] || character);
}

function normalizeIssueForSubject(issue: string): string {
  return issue.normalize('NFKC').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
    || 'Support request';
}

export function buildSupportEmail(input: SupportEmailInput) {
  const name = input.name.normalize('NFKC').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Not provided';
  const email = input.email.normalize('NFKC').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Not provided';
  const issue = normalizeIssueForSubject(input.issue);
  const receivedAt = new Date(input.receivedAt).toISOString();
  const subject = `[VOW Support] ${issue}`;
  const text = [
    'New support request',
    '',
    `Name: ${name}`,
    `Email: ${email}`,
    `Issue: ${issue}`,
    '',
    'Message',
    input.message,
    '',
    `Reference: ${input.submissionId}`,
    `Received: ${receivedAt}`,
  ].join('\n');

  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;color:#111;background:#fff;line-height:1.5"><h1 style="font-size:20px;font-weight:600;margin:0 0 20px">New support request</h1><table style="border-collapse:collapse;width:100%;font-size:14px"><tr><th scope="row" style="padding:7px 18px 7px 0;text-align:left;vertical-align:top">Name</th><td style="padding:7px 0">${escapeHtml(name)}</td></tr><tr><th scope="row" style="padding:7px 18px 7px 0;text-align:left;vertical-align:top">Email</th><td style="padding:7px 0">${escapeHtml(email)}</td></tr><tr><th scope="row" style="padding:7px 18px 7px 0;text-align:left;vertical-align:top">Issue</th><td style="padding:7px 0">${escapeHtml(issue)}</td></tr></table><h2 style="font-size:15px;margin:26px 0 8px">Message</h2><div style="white-space:pre-wrap;border-left:2px solid #111;padding:2px 0 2px 14px">${escapeHtml(input.message)}</div><p style="font-size:12px;color:#555;margin-top:26px">Reference: ${escapeHtml(input.submissionId)}<br>Received: ${escapeHtml(receivedAt)}</p></div>`;

  return { subject, text, html };
}
