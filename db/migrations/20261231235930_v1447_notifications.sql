-- v1.4.47 notifications flow: deep link to the exact item + review replies.
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS link TEXT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS manager_reply TEXT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS admin_reply TEXT;
