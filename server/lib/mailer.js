// Sends email from the outreach Gmail account over SMTP (Gmail App Password).
import nodemailer from 'nodemailer';
import crypto from 'node:crypto';
import config from './config.js';

let transporter = null;
let testTransport = null;

export function setTestTransport(fn) {
  testTransport = fn;
}

function getTransporter() {
  if (!config.mail.user || !config.mail.appPassword) {
    throw new Error('Email is not set up. Add GMAIL_ADDRESS and GMAIL_APP_PASSWORD to .env.');
  }
  transporter ||= nodemailer.createTransport({
    host: config.mail.smtpHost,
    port: config.mail.smtpPort,
    secure: config.mail.smtpPort === 465,
    auth: { user: config.mail.user, pass: config.mail.appPassword },
  });
  return transporter;
}

export function newMessageId() {
  const domain = (config.mail.user.split('@')[1] || 'local.invalid').toLowerCase();
  return `<${crypto.randomUUID()}@${domain}>`;
}

/**
 * @param {{to:string, subject:string, text:string, inReplyTo?:string, references?:string[], fromName?:string}} msg
 * @returns {Promise<{messageId:string}>}
 */
export async function sendEmail({ to, subject, text, inReplyTo, references = [], fromName }) {
  const messageId = newMessageId();
  const mail = {
    from: { name: fromName || config.mail.fromName || config.mail.user, address: config.mail.user },
    to,
    subject,
    text,
    messageId,
    headers: {},
  };
  if (inReplyTo) {
    mail.inReplyTo = inReplyTo;
    mail.references = [...references, inReplyTo].filter((v, i, a) => v && a.indexOf(v) === i).join(' ');
  }
  if (testTransport) {
    await testTransport(mail);
  } else {
    await getTransporter().sendMail(mail);
  }
  return { messageId };
}

export function emailReady() {
  return Boolean(testTransport || (config.mail.user && config.mail.appPassword));
}
