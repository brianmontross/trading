// Pluggable email delivery. Pick one with EMAIL_TRANSPORT:
//   console  – log to stdout (default)
//   file     – write .html/.txt/.json files to EMAIL_OUTBOX_DIR (good for demos)
//   sendgrid – SENDGRID_API_KEY
//   postmark – POSTMARK_TOKEN
//   resend   – RESEND_API_KEY
//   smtp     – SMTP_URL, needs `npm i nodemailer`
//   memory   – keeps messages in an array (tests)
// All need EMAIL_FROM, e.g. "AgentMatch <matches@yourdomain.com>".

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function parseFrom(from) {
  const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from || '');
  return m ? { name: m[1].replace(/^"|"$/g, ''), email: m[2] } : { name: undefined, email: from };
}

async function postJson(url, headers, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${url} -> ${res.status}: ${text.slice(0, 300)}`);
  try { return JSON.parse(text); } catch { return {}; }
}

export function createTransport(env = process.env) {
  const kind = (env.EMAIL_TRANSPORT || 'console').toLowerCase();
  const from = env.EMAIL_FROM || 'AgentMatch <matches@agentmatch.local>';

  switch (kind) {
    case 'memory': {
      const sent = [];
      return { kind, sent, async send(msg) { sent.push(msg); return { id: `mem-${sent.length}` }; } };
    }
    case 'console':
      return {
        kind,
        async send(msg) {
          console.log(`\n[email] to=${msg.to} subject="${msg.subject}"\n${msg.text}\n`);
          return { id: `console-${Date.now()}` };
        },
      };
    case 'file': {
      const dir = env.EMAIL_OUTBOX_DIR || 'data/outbox';
      mkdirSync(dir, { recursive: true });
      return {
        kind,
        async send(msg) {
          const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${msg.kind}-${Math.random().toString(36).slice(2, 7)}`;
          writeFileSync(join(dir, `${id}.html`), msg.html);
          writeFileSync(join(dir, `${id}.txt`), `To: ${msg.to}\nFrom: ${from}\nSubject: ${msg.subject}\n\n${msg.text}`);
          return { id };
        },
      };
    }
    case 'sendgrid':
      return {
        kind,
        async send(msg) {
          const f = parseFrom(from);
          await postJson('https://api.sendgrid.com/v3/mail/send', { authorization: `Bearer ${env.SENDGRID_API_KEY}` }, {
            personalizations: [{ to: [{ email: msg.to, name: msg.toName || undefined }] }],
            from: { email: f.email, name: f.name },
            subject: msg.subject, headers: msg.headers,
            content: [{ type: 'text/plain', value: msg.text }, { type: 'text/html', value: msg.html }],
          });
          return { id: null };
        },
      };
    case 'postmark':
      return {
        kind,
        async send(msg) {
          const r = await postJson('https://api.postmarkapp.com/email', { 'x-postmark-server-token': env.POSTMARK_TOKEN, accept: 'application/json' }, {
            From: from, To: msg.to, Subject: msg.subject, HtmlBody: msg.html, TextBody: msg.text, MessageStream: 'outbound',
            Headers: Object.entries(msg.headers || {}).map(([Name, Value]) => ({ Name, Value })),
          });
          return { id: r.MessageID };
        },
      };
    case 'resend':
      return {
        kind,
        async send(msg) {
          const r = await postJson('https://api.resend.com/emails', { authorization: `Bearer ${env.RESEND_API_KEY}` }, {
            from, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text, headers: msg.headers,
          });
          return { id: r.id };
        },
      };
    case 'smtp': {
      let transporter;
      return {
        kind,
        async send(msg) {
          if (!transporter) {
            const nodemailer = await import('nodemailer').catch(() => {
              throw new Error('EMAIL_TRANSPORT=smtp requires `npm install nodemailer`');
            });
            transporter = nodemailer.default.createTransport(env.SMTP_URL);
          }
          const info = await transporter.sendMail({ from, to: msg.to, subject: msg.subject, html: msg.html, text: msg.text, headers: msg.headers });
          return { id: info.messageId };
        },
      };
    }
    default:
      throw new Error(`Unknown EMAIL_TRANSPORT "${kind}"`);
  }
}
