CREATE TABLE IF NOT EXISTS counts (
  day TEXT NOT NULL,
  version TEXT NOT NULL,
  mode TEXT NOT NULL,
  score INTEGER NOT NULL,
  cause TEXT NOT NULL,
  run TEXT NOT NULL,
  back TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, version, mode, score, cause, run, back)
);
CREATE TABLE IF NOT EXISTS day_total (
  day TEXT PRIMARY KEY,
  n INTEGER NOT NULL
);
