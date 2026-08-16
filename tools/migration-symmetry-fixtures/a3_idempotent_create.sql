-- up
CREATE TABLE IF NOT EXISTS a3_idempotent_table (
  id INTEGER PRIMARY KEY
);

-- down
DROP TABLE a3_idempotent_table;
