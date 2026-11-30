CREATE TABLE mqtt_settings (
 id INTEGER PRIMARY KEY CHECK(id=1),
 broker TEXT NOT NULL,
 topic TEXT NOT NULL,
 client_id TEXT NOT NULL,
 username TEXT NOT NULL,
 password TEXT NOT NULL,
 period INTEGER NOT NULL CHECK(period > 0)
) STRICT;
PRAGMA user_version = 2;
