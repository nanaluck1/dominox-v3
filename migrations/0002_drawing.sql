-- Status drawing per turnamen: none → paired → grouped → locked
ALTER TABLE tournaments ADD COLUMN draw_status TEXT NOT NULL DEFAULT 'none';
CREATE INDEX idx_registrants_pair ON registrants(pair_id);
