import brand from '../brand.json' with { type: 'json' };

const ENDPOINT = 'https://api.scaleway.com/transactional-email/v1alpha1/regions/fr-par/emails';

const escape = (value) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/** `lines` are paragraphs, or lists of texts. The same content goes out as plain text and as HTML. */
export function layout({ lines, button, footer = [] }) {
  const text = [
    ...lines.map((line) => (Array.isArray(line) ? line.map((item) => `- ${item}`).join('\n') : line)),
    `${button.label}: ${button.url}`,
    ...footer.map(({ label, url }) => (url ? `${label}: ${url}` : label)),
  ].join('\n\n');
  const paragraph = 'margin:0 0 16px;font-size:16px;line-height:1.5';
  const body = lines.map((line) =>
    Array.isArray(line)
      ? `<ul style="margin:0 0 16px;padding-left:20px;font-size:16px;line-height:1.6">${line.map((item) => `<li>${escape(item)}</li>`).join('')}</ul>`
      : `<p style="${paragraph}">${escape(line)}</p>`).join('');
  const foot = footer.map(({ label, url }) => (url ? `<a style="color:#5b21b6" href="${escape(url)}">${escape(label)}</a>` : escape(label))).join('<br>');
  const html = `<!doctype html><html lang="hu"><body style="margin:0;padding:24px;background:#ffffff;color:#121017;font-family:Helvetica,Arial,sans-serif">
<div style="max-width:520px;margin:0 auto"><p style="margin:0 0 24px;font-size:22px;font-weight:bold;color:#7c3aed">${escape(brand.shortName)}</p>${body}
<p style="margin:24px 0"><a style="display:inline-block;padding:12px 24px;border-radius:6px;background:#7c3aed;color:#ffffff;font-weight:bold;text-decoration:none" href="${escape(button.url)}">${escape(button.label)}</a></p>
<p style="margin:32px 0 0;font-size:13px;line-height:1.7;color:#5f5a6b">${foot}</p></div></body></html>`;
  return { text, html };
}

/** Returns a function that sends through Scaleway, or null while its keys are not set; then the app offers no e-mail at all. */
export function createMailer({ SCW_SECRET_KEY, SCW_PROJECT_ID, MAIL_FROM = brand.mail } = {}, request = fetch) {
  if (!SCW_SECRET_KEY || !SCW_PROJECT_ID) return null;
  return async function send({ to, subject, text, html, headers = {} }) {
    const response = await request(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Auth-Token': SCW_SECRET_KEY },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        project_id: SCW_PROJECT_ID,
        from: { email: MAIL_FROM, name: brand.shortName },
        to: [{ email: to }],
        subject,
        text,
        html,
        additional_headers: Object.entries(headers).map(([key, value]) => ({ key, value })),
      }),
    });
    const answer = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`Scaleway, HTTP ${response.status}: ${answer.message ?? 'nincs magyarázat'}`);
    if (answer.emails?.[0]?.status === 'failed') throw new Error('Scaleway: a levél nem ment el');
  };
}
