CREATE TABLE users (
  id uuid PRIMARY KEY,
  username text NOT NULL,
  username_key text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);
CREATE INDEX sessions_expiry ON sessions (expires_at);

CREATE TABLE decks (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users,
  name text NOT NULL,
  commander_name text NOT NULL,
  commander_image text,
  commander_artist text,
  archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id)
);
CREATE INDEX decks_user ON decks (user_id);

CREATE TABLE games (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  host_id uuid NOT NULL REFERENCES users,
  status text NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby', 'active', 'finished', 'cancelled')),
  starting_life smallint NOT NULL CHECK (starting_life > 0),
  winner_id uuid,
  final_turn smallint CHECK (final_turn BETWEEN 1 AND 999),
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  CHECK (status NOT IN ('active', 'finished') OR started_at IS NOT NULL),
  CHECK ((status = 'finished') = (finished_at IS NOT NULL)),
  CHECK (finished_at >= started_at),
  CHECK (status = 'finished' OR (winner_id IS NULL AND final_turn IS NULL))
);
CREATE UNIQUE INDEX games_one_open_per_host ON games (host_id) WHERE status IN ('lobby', 'active');

CREATE TABLE game_players (
  game_id uuid NOT NULL REFERENCES games ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users,
  deck_id uuid NOT NULL,
  seat smallint NOT NULL CHECK (seat >= 0),
  PRIMARY KEY (game_id, user_id),
  UNIQUE (game_id, seat),
  FOREIGN KEY (deck_id, user_id) REFERENCES decks (id, user_id)
);
CREATE INDEX game_players_user ON game_players (user_id);
CREATE INDEX game_players_deck ON game_players (deck_id);

ALTER TABLE games ADD CONSTRAINT games_winner_played
  FOREIGN KEY (id, winner_id) REFERENCES game_players (game_id, user_id);
