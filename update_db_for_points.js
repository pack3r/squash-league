// Migracja bazy danych - dodanie tabeli dla wyników "Na punkty" każdy z każdym
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const DB_PATH = path.join(__dirname, 'squash_league.db');

async function migrate() {
  const SQL = await initSqlJs();
  const fileBuffer = fs.readFileSync(DB_PATH);
  const db = new SQL.Database(fileBuffer);

  // Dodaj tabelę dla wyników par w meczach "Na punkty"
  try {
    db.run(`
      CREATE TABLE IF NOT EXISTS match_pair_results (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id INTEGER NOT NULL,
        player_a_id INTEGER NOT NULL,
        player_b_id INTEGER NOT NULL,
        player_a_sets INTEGER DEFAULT 0,
        player_b_sets INTEGER DEFAULT 0,
        UNIQUE(match_id, player_a_id, player_b_id),
        FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
        FOREIGN KEY (player_a_id) REFERENCES users(id),
        FOREIGN KEY (player_b_id) REFERENCES users(id)
      )
    `);
    console.log('✓ Tabela match_pair_results została utworzona');
  } catch (e) {
    console.log('Tabela match_pair_results już istnieje lub błąd:', e.message);
  }

  // Zapisz zmiany
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync(DB_PATH, buffer);
  console.log('Migracja zakończona pomyślnie!');
}

migrate().catch(e => {
  console.error('Błąd migracji:', e);
  process.exit(1);
});
