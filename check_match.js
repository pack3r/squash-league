const Database = require('better-sqlite3');
const path = require('path');
const db = new Database(path.join(__dirname, 'squash_league.db'));

const matches = db.prepare('SELECT id, status, match_type_id, max_players, player1_id, player2_id, player3_id, player4_id FROM matches ORDER BY id DESC LIMIT 5').all();

console.log('Ostatnie mecze:');
matches.forEach(m => {
  console.log(`ID: ${m.id}, Status: ${m.status}, Typ: ${m.match_type_id}, Max graczy: ${m.max_players}`);
  console.log(`  Gracze: p1=${m.player1_id}, p2=${m.player2_id}, p3=${m.player3_id}, p4=${m.player4_id}`);
  
  const playersJoined = [m.player1_id, m.player2_id, m.player3_id, m.player4_id].filter(id => id).length;
  const opponentsNeeded = (m.max_players || 2) - playersJoined;
  console.log(`  Liczba graczy: ${playersJoined}, Potrzeba: ${opponentsNeeded}`);
});
