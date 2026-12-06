/**
 * Ticket attachments go through a server action, and Vercel refuses request bodies over 4.5 MB before the
 * action runs, so a file is at most 4 MB. Shared by the browser check and the server check.
 */
export const maxTicketAttachmentBytes = 4 * 1024 * 1024;
