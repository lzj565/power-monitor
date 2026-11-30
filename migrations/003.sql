CREATE TABLE tariff_settings (
 id INTEGER PRIMARY KEY CHECK(id=1),
 config TEXT NOT NULL
) STRICT;
PRAGMA user_version = 3;
