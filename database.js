const initSqlJs = require('sql.js');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'squash_league.db');

let db;

// Initialize database
async function initDatabase() {
  const SQL = await initSqlJs();

  // Load existing database or create new one
  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  // Create tables
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      surname TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      nickname TEXT,
      phone TEXT,
      is_admin INTEGER DEFAULT 0,
      season_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

   db.run(`
    CREATE TABLE IF NOT EXISTS leagues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      is_active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS seasons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      league_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      registration_deadline DATETIME,
      is_active INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (league_id) REFERENCES leagues(id) ON DELETE CASCADE
    )
  `);

   db.run(`
    CREATE TABLE IF NOT EXISTS matches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_type_id INTEGER DEFAULT 1,
      season_id INTEGER,
      league_id INTEGER,
      player1_id INTEGER NOT NULL,
      player2_id INTEGER,
      player3_id INTEGER,
      player4_id INTEGER,
      proposed_datetime DATETIME,
      confirmed_datetime DATETIME,
      player1_confirmed INTEGER DEFAULT 0,
      player2_confirmed INTEGER DEFAULT 0,
      player3_confirmed INTEGER DEFAULT 0,
      player4_confirmed INTEGER DEFAULT 0,
      status TEXT DEFAULT 'open',
      sets_to_win INTEGER DEFAULT 2,
      points_per_set INTEGER DEFAULT 11,
      is_ranking INTEGER DEFAULT 1,
      duration_hours INTEGER DEFAULT 1,
      max_players INTEGER DEFAULT 2,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (match_type_id) REFERENCES match_types(id),
      FOREIGN KEY (season_id) REFERENCES seasons(id),
      FOREIGN KEY (league_id) REFERENCES leagues(id),
      FOREIGN KEY (player1_id) REFERENCES users(id),
      FOREIGN KEY (player2_id) REFERENCES users(id),
      FOREIGN KEY (player3_id) REFERENCES users(id),
      FOREIGN KEY (player4_id) REFERENCES users(id)
    )
  `);
  
  // Add new columns if they don't exist (migration)
  try {
    db.run("ALTER TABLE matches ADD COLUMN duration_hours INTEGER DEFAULT 1");
  } catch (e) {}
  try {
    db.run("ALTER TABLE matches ADD COLUMN max_players INTEGER DEFAULT 2");
  } catch (e) {}
  try {
    db.run("ALTER TABLE matches ADD COLUMN player3_id INTEGER REFERENCES users(id)");
  } catch (e) {}
  try {
    db.run("ALTER TABLE matches ADD COLUMN player4_id INTEGER REFERENCES users(id)");
  } catch (e) {}
  try {
    db.run("ALTER TABLE matches ADD COLUMN player3_confirmed INTEGER DEFAULT 0");
  } catch (e) {}
  try {
    db.run("ALTER TABLE matches ADD COLUMN player4_confirmed INTEGER DEFAULT 0");
  } catch (e) {}

  db.run(`
    CREATE TABLE IF NOT EXISTS match_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id INTEGER NOT NULL,
      player1_sets INTEGER DEFAULT 0,
      player2_sets INTEGER DEFAULT 0,
      player1_confirmed INTEGER DEFAULT 0,
      player2_confirmed INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (match_id) REFERENCES matches(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS match_sets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id INTEGER NOT NULL,
      set_number INTEGER NOT NULL,
      player1_points INTEGER,
      player2_points INTEGER,
      FOREIGN KEY (match_id) REFERENCES matches(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      message TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (match_id) REFERENCES matches(id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS join_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      league_id INTEGER,
      season_id INTEGER,
      message TEXT,
      status TEXT DEFAULT 'pending',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (league_id) REFERENCES leagues(id),
      FOREIGN KEY (season_id) REFERENCES seasons(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS memberships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      league_id INTEGER NOT NULL,
      season_id INTEGER,
      status TEXT DEFAULT 'active',
      joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (league_id) REFERENCES leagues(id),
      FOREIGN KEY (season_id) REFERENCES seasons(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      link TEXT,
      is_read INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS tournaments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      tournament_type TEXT DEFAULT 'single_elimination',
      start_date DATETIME,
      end_date DATETIME,
      registration_deadline DATETIME,
      max_participants INTEGER,
      is_active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS tournament_participants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tournament_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      seed INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id),
      UNIQUE(tournament_id, user_id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS tournament_matches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tournament_id INTEGER NOT NULL,
      round INTEGER NOT NULL,
      match_order INTEGER NOT NULL,
      player1_id INTEGER,
      player2_id INTEGER,
      winner_id INTEGER,
      player1_score INTEGER DEFAULT 0,
      player2_score INTEGER DEFAULT 0,
      status TEXT DEFAULT 'pending',
      scheduled_datetime DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
      FOREIGN KEY (player1_id) REFERENCES users(id),
      FOREIGN KEY (player2_id) REFERENCES users(id),
      FOREIGN KEY (winner_id) REFERENCES users(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      is_active INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS user_dismissed_announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      announcement_id INTEGER NOT NULL,
      dismissed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (announcement_id) REFERENCES announcements(id) ON DELETE CASCADE,
      UNIQUE(user_id, announcement_id)
    )
  `);
    
  // Typy rozgrywek - jasna definicja z ID
  db.run(`
    CREATE TABLE IF NOT EXISTS match_types (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      icon TEXT DEFAULT '🎾',
      color TEXT DEFAULT '#28a745',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);
  
  // Dodaj typy rozgrywek jeśli nie istnieją
  const matchTypesCount = db.prepare('SELECT COUNT(*) as count FROM match_types').get();
  if (matchTypesCount.count === 0) {
    db.run("INSERT INTO match_types (id, name, description, icon, color) VALUES (1, 'Spotkanie towarzyskie', 'Mecz towarzyski bez wynikow', '🎾', '#28a745')");
    db.run("INSERT INTO match_types (id, name, description, icon, color) VALUES (2, 'Spotkanie punktowe', 'Rozgrywka punktowa - licza sie sety', '⭐', '#FFD700')");
    db.run("INSERT INTO match_types (id, name, description, icon, color) VALUES (3, 'Mecz ligowy', 'Mecz rankingowy liczacy sie do ligi', '🏆', '#6f42c1')");
    db.run("INSERT INTO match_types (id, name, description, icon, color) VALUES (4, 'Na punkty', 'Graj na punkty z kazdym, bez ligi', '🎯', '#e91e63')");
  }
  
  // Migracja - dodaj kolumnę match_type_id do matches (dla istniejących rekordów)
  try {
    db.run("ALTER TABLE matches ADD COLUMN match_type_id INTEGER DEFAULT 1");
  } catch (e) {}

  const adminExists = db.exec("SELECT * FROM users WHERE email = 'admin@gsl.pl'");
  if (adminExists.length === 0 || adminExists[0].values.length === 0) {
    const hashedPassword = bcrypt.hashSync('admin123', 10);
    db.run('INSERT INTO users (name, surname, email, password, is_admin) VALUES (?, ?, ?, ?, ?)', 
      ['Admin', 'GSL', 'admin@gsl.pl', hashedPassword, 1]);
  }

  saveDatabase();
  return db;
}

function saveDatabase() {
  if (db) {
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(DB_PATH, buffer);
  }
}

// Helper functions to mimic better-sqlite3 API
const dbHelpers = {
  prepare(sql) {
    return {
      get: (...params) => {
        const stmt = db.prepare(sql);
        stmt.bind(params);
        if (stmt.step()) {
          const row = stmt.getAsObject();
          stmt.free();
          return row;
        }
        stmt.free();
        return undefined;
      },
      all: (...params) => {
        const stmt = db.prepare(sql);
        stmt.bind(params);
        const results = [];
        while (stmt.step()) {
          results.push(stmt.getAsObject());
        }
        stmt.free();
        return results;
      },
      run: (...params) => {
        db.run(sql, params);
        saveDatabase();
        return { lastInsertRowid: db.exec("SELECT last_insert_rowid()")[0]?.values[0]?.[0] };
      }
    };
  },
  exec(sql) {
    db.run(sql);
    saveDatabase();
  },
  pragma(pragma) {
    db.run(`PRAGMA ${pragma}`);
  }
};

// Sync wrapper for Express
function getDb() {
  return dbHelpers;
}

module.exports = { initDatabase, getDb, saveDatabase };
