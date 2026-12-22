-- The image before the current one, so that changing it never throws away something already paid for.
ALTER TABLE items ADD COLUMN previous_key TEXT;
